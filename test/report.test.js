import assert from "node:assert/strict";
import { test } from "node:test";
import { renderChart } from "../src/chart.js";
import { toJson } from "../src/export.js";
import { limitOf } from "../src/limit.js";
import { alongside, lanes } from "../src/overlap.js";
import { parseSample } from "../src/proc.js";
import { renderReport } from "../src/report.js";
import { lowest, pointsIn, readLog, summarize, toPoints } from "../src/stats.js";
import { toSteps } from "../src/steps.js";
import { lowDisk, renderSummary, sparkline } from "../src/summary.js";

const raw = (busy, idle, rx, sectors) => ({
  stat: `cpu  ${busy} 0 0 ${idle} 0 0 0 0 0 0\ncpu0 1 0 0 1 0 0 0 0 0 0\ncpu1 1 0 0 1 0 0 0 0 0 0\nintr 1`,
  meminfo: "MemTotal:       1000 kB\nMemFree:  100 kB\nMemAvailable:    400 kB\n",
  net: `h\nh\n    lo: 999 0 0 0 0 0 0 0 999 0\n  eth0: ${rx} 0 0 0 0 0 0 0 10 0\n`,
  disk: `8 0 sda 1 0 ${sectors} 0 1 0 4 0 0 0 0\n8 1 sda1 1 0 ${sectors} 0 1 0 4 0 0 0 0\n`,
  psiCpu: "some avg10=0.00 avg60=0.00 avg300=0.00 total=500000\n",
  psiMemory: "",
  psiIo: "",
  space: { bsize: 4096, blocks: 1000, bfree: 300, bavail: 200 },
});

test("turns counters into rates, without loopback and partitions", () => {
  const [p] = toPoints([parseSample(raw(0, 0, 0, 0), 1000), parseSample(raw(150, 50, 4000, 8), 3000)]);
  assert.equal(p.cpu, 75);
  assert.equal(p.mem, 600 * 1024);
  assert.equal(p.rx, 2000);
  assert.equal(p.read, 2048);
  assert.equal(p.waitCpu, 0);
  assert.equal(p.waitMemory, null);
  assert.equal(p.diskUsed, 700 * 4096);
});

test("gives each point to the step that covers the middle of its interval", () => {
  const points = [1000, 2000, 3000].map((t) => ({ t, dt: 1000, cpu: t / 100, mem: 1, rx: 10, tx: 0, read: 0, write: 0 }));
  const inStep = pointsIn(points, 1000, 3000);
  assert.deepEqual(inStep.map((p) => p.t), [2000, 3000]);
  assert.equal(summarize(inStep).cpuMean, 25);
  assert.equal(summarize(inStep).rx, 20);
  assert.equal(summarize([]), null);
});

test("ignores a log line that was cut off", () => {
  assert.equal(readLog('{"t":1}\n{"t":').samples.length, 1);
});

test("closes the running step at the end and drops this post step and steps that have not started", () => {
  const steps = toSteps(
    [
      { name: "a", started_at: "2026-01-01T00:00:00Z", completed_at: "2026-01-01T00:00:05Z", conclusion: "failure" },
      { name: "Run o/b@3d3c42e5aac5ba805825da76410c181273ba90b1", started_at: "2026-01-01T00:00:05Z", completed_at: null },
      { name: "c", started_at: null },
      { name: "Post Run this", status: "in_progress", started_at: "2026-01-01T00:00:09Z" },
    ],
    Date.parse("2026-01-01T00:00:09.500Z"),
  );
  assert.deepEqual(steps.map((s) => [s.name, (s.end - s.start) / 1000, s.failed]), [["a", 5, true], ["Run o/b@3d3c42e", 4, false]]);
});

const quiet = { dt: 1000, cpu: 2, rx: 0, tx: 0, waitCpu: 0, waitMemory: 0, waitIo: 0 };
const runner = { cores: 4, memTotal: 16e9 };
const limit = (...points) => limitOf(points.map((p) => ({ ...quiet, ...p })), runner);

test("names the cause that covers at least half of a step", () => {
  assert.equal(limit({}, {}, {}), "idle");
  assert.equal(limit({ cpu: 25 }, { cpu: 26 }, { cpu: 31 }), "oneCore");
  assert.equal(limit({ cpu: 50 }, { cpu: 60 }, { cpu: 40 }), "someCores");
  assert.equal(limit({ cpu: 70 }, { cpu: 100, waitIo: 60 }, { cpu: 99 }), "cpu");
  assert.equal(limit({ waitIo: 1 }, { waitIo: 91 }, { waitIo: 55 }), "disk");
  assert.equal(limit({ rx: 60e6 }, { rx: 90e6 }, {}), "network");
  assert.equal(limit({ cpu: 100, waitMemory: 50 }, { waitMemory: 30 }, {}), "memory");
  assert.equal(limit({ cpu: 60, mem: 15.5e9 }, { mem: 15.9e9 }, { mem: 14e9 }), "memory");
  assert.equal(limit({ cpu: 100 }, { waitIo: 90 }, {}), "mixed");
});

test("counts one free core as a full CPU on runners with four or more cores", () => {
  // Jest and Vitest start one worker fewer than there are cores: about 3.2 busy cores of 4.
  assert.equal(limit({ cpu: 78 }, { cpu: 81 }, { cpu: 74 }), "cpu");
  assert.equal(limit({ cpu: 68 }, { cpu: 70 }, { cpu: 66 }), "someCores");
  const on = (cores, cpu) => limitOf([cpu, cpu, cpu].map((c) => ({ ...quiet, cpu: c })), { cores, memTotal: 16e9 });
  assert.equal(on(2, 50), "oneCore");
  assert.equal(on(3, 66), "someCores");
  assert.equal(on(6, 81), "cpu");
  assert.equal(on(16, 80), "someCores");
  assert.equal(on(16, 86), "cpu");
});

test("does not name a cause that it cannot know", () => {
  assert.equal(limit({ cpu: 100 }, { cpu: 100 }), null);
  assert.equal(limitOf([], runner), null);
  const unknown = { waitCpu: null, waitMemory: null, waitIo: null };
  assert.equal(limit(unknown, unknown, unknown), "mixed");
});

test("draws the wait times only when the kernel reports them", () => {
  const job = { start: 0, end: 1000, cores: 4, memTotal: 1, steps: [] };
  const chart = (p) => renderChart({ ...job, points: [{ ...quiet, t: 1000, mem: 0, read: 0, write: 0, ...p }] }, { width: 1000 });
  assert.ok(chart({}).includes("Waiting for"));
  assert.ok(chart({}).includes("Top: all of the runner's memory"));
  assert.ok(!chart({ waitIo: null }).includes("Waiting for"));
});

test("warns when the disk runs low, and draws its space only when it was measured", () => {
  assert.equal(lowDisk({ diskSize: 150e9, diskFreeMin: 80e9 }), false);
  assert.equal(lowDisk({ diskSize: 150e9, diskFreeMin: 5e9 }), true);
  assert.equal(lowDisk({ diskSize: 10e9, diskFreeMin: 0.9e9 }), true);
  assert.equal(lowDisk({ diskSize: null, diskFreeMin: null }), false);
  const job = { start: 0, end: 1000, cores: 4, memTotal: 1, steps: [], diskSize: 150e9, diskFreeMin: 5e9 };
  const point = { ...quiet, t: 1000, mem: 0, read: 0, write: 0, diskUsed: 145e9, diskUse: 96.7 };
  assert.ok(renderChart({ ...job, points: [point] }, { width: 1000 }).includes("Free at the lowest: 5.0 GB"));
  assert.ok(!renderChart({ ...job, points: [{ ...point, diskUsed: null, diskUse: null }] }, { width: 1000 }).includes("Disk space"));
  const summary = renderSummary({ ...job, job: "j", points: [point] }, "");
  assert.ok(summary.includes("[!WARNING]"));
  assert.ok(summary.includes("disk 97% used at most, 5.0 GB free"));
  const json = toJson({ ...job, job: "j", workflow: "w", repository: "o/r", runUrl: "u", note: "", points: [point] });
  assert.deepEqual([json.runner.diskUsedMaxPercent, json.samples[0].diskUsedPercent], [96.7, 96.7]);
});

test("writes the numbers with their units, and null for what was not measured", () => {
  const job = { job: "j", workflow: "w", repository: "o/r", runUrl: "u", start: 0, end: 4000, cores: 4, memTotal: 16e9, note: "", diskSize: null, diskFreeMin: null };
  const points = [1000, 2000, 3000, 4000].map((t) => ({ ...quiet, t, cpu: 100, mem: 8e9, read: 0, write: 2e6, waitIo: null, diskUsed: null }));
  const out = toJson({ ...job, points, steps: [{ name: "build", start: 0, end: 4000, failed: false }, { name: "tiny", start: 4000, end: 4000, failed: false }] });
  assert.equal(out.format, "senritsu/2");
  assert.deepEqual(
    [out.steps[0].limitedBy, out.steps[0].seconds, out.steps[0].cpuMeanPercent, out.steps[0].diskWrittenBytes, out.steps[0].waitDiskMeanPercent],
    ["cpu", 4, 100, 8e6, null],
  );
  assert.equal(out.steps[1].cpuMeanPercent, null);
  assert.deepEqual([out.samples[0].startSeconds, out.samples[0].diskWriteBytesPerSecond, out.samples[0].waitDiskPercent], [0, 2e6, null]);
  assert.ok(out.definitions.limitedBy.cpu);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(out)));
});

const hostile = `</script><img src=x onerror=alert(1)> | \`x\``;
const data = {
  job: hostile, workflow: "w", repository: "o/r", runUrl: "u", start: 0, end: 3000, cores: 4, memTotal: 16e9, note: "",
  points: [1000, 2000, 3000].map((t) => ({ t, dt: 1000, cpu: 100, mem: 8e9, rx: 1, tx: 1, read: 1, write: 1 })),
  steps: [{ name: hostile, start: 0, end: 3000, failed: false }],
};

test("step names cannot break out of the chart or the summary", () => {
  assert.ok(!renderChart(data, { width: 1000 }).includes("<img"));
  const row = renderSummary(data, "").split("\n").find((l) => l.includes("3s |"));
  assert.ok(!row.includes("<img"));
  assert.equal(row.split("|").length, 10);
});

test("sparkline keeps its width", () => {
  assert.equal(sparkline([0, 50, 100]), "▁▅█");
  assert.equal(sparkline(Array(500).fill(100)).length, 16);
});

test("handles a job of many hours", () => {
  // 120,000 samples: 33 hours at one sample a second, or under 7 hours at the shortest interval.
  const n = 120_000;
  const points = Array.from({ length: n }, (_, i) => ({ ...quiet, t: (i + 1) * 1000, mem: 1, read: 1, write: 1, diskUsed: 1, diskUse: 50 }));
  const job = { ...data, job: "long", end: n * 1000, diskSize: 2, diskFreeMin: 1, points, steps: [{ name: "long", start: 0, end: n * 1000, failed: false }] };
  globalThis.CLIENT_JS = ""; // The build puts the browser code here.
  assert.doesNotThrow(() => renderReport(job));
  assert.doesNotThrow(() => toJson(job));
  assert.doesNotThrow(() => renderSummary(job, ""));
  assert.equal(lowest([...points.map(() => 5), null, 3]), 3);
  assert.equal(lowest([null, undefined]), null);
});

test("gives steps that run at the same time rows of their own, and says so", () => {
  const at = (start, end, name = `s${start}`) => ({ name, start: start * 1000, end: end * 1000, failed: false });
  const one = [at(0, 4), at(4, 4), at(4, 9)];
  assert.deepEqual(lanes(one), { lane: [0, 0, 0], count: 1 });
  assert.deepEqual(alongside(one), [[], [], []]);
  // A parallel group of two steps, then a background step beside two more steps.
  const steps = [at(0, 10), at(0, 5), at(0, 10, "Parallel group"), at(10, 30), at(10, 18), at(18, 30)];
  assert.deepEqual(lanes(steps), { lane: [0, 1, 2, 0, 1, 1], count: 3 });
  assert.deepEqual(alongside(steps)[1], [0, 2]);
  assert.deepEqual(alongside(steps)[3], [4, 5]);

  const points = Array.from({ length: 30 }, (_, i) => ({ ...quiet, t: (i + 1) * 1000, mem: 1, read: 0, write: 0 }));
  const job = { ...data, job: "j", end: 30000, points };
  const rows = (s) => [...renderChart({ ...job, steps: s }, { width: 1000 }).matchAll(/<\/title><rect x="[^"]*" y="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(rows(steps), [4, 32, 60, 4, 32, 32]);
  assert.deepEqual(rows(one), [4, 4, 4]);
  assert.ok(renderSummary({ ...job, steps }, "").includes("s10 ∥"));
  assert.ok(!renderSummary({ ...job, steps: one }, "").includes("∥"));
  assert.deepEqual(toJson({ ...job, steps }).steps[3].ranWithSteps, [5, 6]);
});
