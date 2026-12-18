// The numbers behind the report, for scripts and AI agents. Field names carry their units, so the
// file can be read without this code.
import { LIMITS, limitOf } from "./limit.js";
import { alongside } from "./overlap.js";
import { diskUseMax } from "./summary.js";
import { pointsIn, summarize } from "./stats.js";

export const FORMAT = "senritsu/2";

const DEFINITIONS = {
  cpuPercent: "Share of all cores that were busy. 100 means every core.",
  waitCpuPercent: "Share of the time in which at least one task was ready to run but had no core.",
  waitDiskPercent: "Share of the time in which at least one task was waiting for the disk.",
  waitMemoryPercent: "Share of the time in which at least one task was waiting for memory to be freed.",
  waitScope:
    "Where wait times were read: a cgroup such as /system.slice (the runner and Docker's containers, without the kernel's own threads), / for the job's own container, or system for the whole machine.",
  memoryUsedBytes: "MemTotal minus MemAvailable.",
  diskUsedBytes: "Used space on the disk that holds the workspace. Most of it is what the runner image came with.",
  diskUsedPercent: "Share of the disk that holds the workspace that was in use, as df counts it.",
  diskUsedChangeBytes: "How much the used disk space grew during the step. Negative when files were deleted.",
  ranWithSteps:
    "Numbers of the steps that ran at the same time as this one, as background steps or in a parallel group. The figures of such a step are for the whole runner, so they include those steps' use.",
  overhead: "What senritsu's own sampler used while the steps ran. samplerNice is its scheduling priority: 19 is the lowest.",
  samples: "One row per sampling interval. startSeconds counts from the start of the job.",
  limitedBy: Object.fromEntries(Object.entries(LIMITS).map(([key, l]) => [key, l.help])),
};

const r1 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 10) / 10);
const whole = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v));
const iso = (ms) => new Date(ms).toISOString();

// Wait times are null when the kernel does not report them.
function meanOf(points, key) {
  const known = points.filter((p) => p[key] !== null && p[key] !== undefined);
  const time = known.reduce((sum, p) => sum + p.dt, 0);
  return time > 0 ? known.reduce((sum, p) => sum + p[key] * p.dt, 0) / time : null;
}

function stepRow(s, i, data, along) {
  const points = pointsIn(data.points, s.start, s.end);
  const v = summarize(points);
  // Measured from the sample just before the step, so that its first second counts too.
  const before = data.points[data.points.indexOf(points[0]) - 1] ?? points[0];
  const usedFrom = before?.diskUsed;
  const usedTo = points.at(-1)?.diskUsed;
  return {
    number: i + 1,
    name: s.name,
    startedAt: iso(s.start),
    startSeconds: r1((s.start - data.start) / 1000),
    seconds: r1((s.end - s.start) / 1000),
    failed: s.failed,
    ranWithSteps: along[i].map((j) => j + 1),
    samples: points.length,
    limitedBy: limitOf(points, data),
    cpuMeanPercent: r1(v?.cpuMean),
    cpuMaxPercent: r1(v?.cpuMax),
    memoryMaxBytes: whole(v?.memMax),
    downloadedBytes: whole(v?.rx),
    uploadedBytes: whole(v?.tx),
    diskReadBytes: whole(v?.read),
    diskWrittenBytes: whole(v?.write),
    waitCpuMeanPercent: r1(meanOf(points, "waitCpu")),
    waitDiskMeanPercent: r1(meanOf(points, "waitIo")),
    waitMemoryMeanPercent: r1(meanOf(points, "waitMemory")),
    diskUsedChangeBytes: Number.isFinite(usedFrom) && Number.isFinite(usedTo) ? usedTo - usedFrom : null,
  };
}

export function toJson(data) {
  const along = alongside(data.steps);
  return {
    format: FORMAT,
    job: data.job,
    workflow: data.workflow,
    repository: data.repository,
    runUrl: data.runUrl,
    startedAt: iso(data.start),
    seconds: r1((data.end - data.start) / 1000),
    note: data.note || null,
    runner: {
      cores: data.cores,
      memoryBytes: data.memTotal,
      diskBytes: data.diskSize ?? null,
      diskFreeMinBytes: data.diskFreeMin ?? null,
      diskUsedMaxPercent: r1(diskUseMax(data)),
      waitScope: data.pressure ?? "system",
    },
    overhead: data.overhead ?? null,
    steps: data.steps.map((s, i) => stepRow(s, i, data, along)),
    samples: data.points.map((p) => ({
      startSeconds: r1((p.t - p.dt - data.start) / 1000),
      seconds: r1(p.dt / 1000),
      cpuPercent: p.cpu,
      memoryUsedBytes: p.mem,
      downloadBytesPerSecond: p.rx,
      uploadBytesPerSecond: p.tx,
      diskReadBytesPerSecond: p.read,
      diskWriteBytesPerSecond: p.write,
      waitCpuPercent: p.waitCpu ?? null,
      waitDiskPercent: p.waitIo ?? null,
      waitMemoryPercent: p.waitMemory ?? null,
      diskUsedBytes: p.diskUsed ?? null,
      diskUsedPercent: p.diskUse ?? null,
    })),
    definitions: DEFINITIONS,
  };
}
