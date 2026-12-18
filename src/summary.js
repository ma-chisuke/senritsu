import { bytes, duration, escapeHtml, percent } from "./format.js";
import { limitLabel, limitOf } from "./limit.js";
import { alongside } from "./overlap.js";
import { pointsIn, summarize } from "./stats.js";

const BLOCKS = "▁▂▃▄▅▆▇█";
const SPARK_WIDTH = 16;

export function sparkline(values, width = SPARK_WIDTH) {
  const n = Math.min(width, values.length);
  let out = "";
  for (let i = 0; i < n; i++) {
    const part = values.slice(
      Math.floor((i * values.length) / n),
      Math.floor(((i + 1) * values.length) / n),
    );
    const mean = part.reduce((a, b) => a + b, 0) / part.length;
    out += BLOCKS[Math.min(7, Math.floor((mean / 100) * 8))];
  }
  return out;
}

// Step names can hold text from outside, such as a pull request title.
const cell = (s) => escapeHtml(s.replace(/\s+/g, " ")).replace(/[|\\`*_[\]~$@#]/g, (c) => `&#${c.charCodeAt(0)};`);

/** True when the free space fell below 5% of the disk, or below 1 GB on a small disk. */
export const lowDisk = ({ diskFreeMin, diskSize }) =>
  diskFreeMin !== null && diskFreeMin !== undefined && diskFreeMin < Math.max(1e9, diskSize * 0.05);

/** The most of the disk that was in use, in %. Most of it is what the runner image came with. */
export const diskUseMax = ({ diskFreeMin, diskSize }) =>
  diskFreeMin === null || diskFreeMin === undefined || !(diskSize > 0) ? null : (100 * (diskSize - diskFreeMin)) / diskSize;

export const diskFact = (data) =>
  diskUseMax(data) === null ? null : `disk ${percent(diskUseMax(data))} used at most, ${bytes(data.diskFreeMin)} free`;

export function renderSummary(data, reportUrl, jsonUrl = "") {
  const { job, points, steps, cores, memTotal } = data;
  const lines = [`### ${cell(job)}`, ""];
  const facts = [duration(data.end - data.start), `${cores} cores`, `${bytes(memTotal)} memory`, diskFact(data)].filter(Boolean);
  if (jsonUrl) facts.unshift(`[Data (JSON)](${jsonUrl})`);
  if (reportUrl) facts.unshift(`**[Open the timeline](${reportUrl})**`);
  lines.push(facts.join(" · "), "");
  if (lowDisk(data)) lines.push("> [!WARNING]", "> The disk ran low on space.", "");

  const along = alongside(steps);
  const rows = steps
    .map((s, i) => ({ ...s, together: along[i].length > 0, points: pointsIn(points, s.start, s.end) }))
    .filter((s) => s.points.length > 0);
  if (rows.length > 0) {
    lines.push(
      "| Step | Time | Limited by | CPU avg / max | CPU over time | Memory max | Downloaded | Disk written |",
      "|---|--:|---|--:|---|--:|--:|--:|",
    );
    for (const s of rows) {
      const v = summarize(s.points);
      lines.push(
        `| ${s.failed ? "❌ " : ""}${cell(s.name)}${s.together ? " ∥" : ""} | ${duration(s.end - s.start)} | ${limitLabel(limitOf(s.points, data))} | ${percent(v.cpuMean)} / ${percent(v.cpuMax)} | \`${sparkline(s.points.map((p) => p.cpu))}\` | ${bytes(v.memMax)} | ${bytes(v.rx)} | ${bytes(v.write)} |`,
      );
    }
    if (rows.some((s) => s.together)) {
      lines.push("", "∥ Ran at the same time as other steps. Its figures are for the whole runner, so they include theirs.");
    }
    const hidden = steps.length - rows.length;
    if (hidden > 0) lines.push("", `${hidden} steps were too short to measure.`);
  } else {
    const v = summarize(points);
    if (v) lines.push(`CPU ${percent(v.cpuMean)} on average, ${percent(v.cpuMax)} at most. Memory ${bytes(v.memMax)} at most.`);
  }
  if (data.note) lines.push("", `> ${data.note}`);
  return lines.join("\n") + "\n";
}
