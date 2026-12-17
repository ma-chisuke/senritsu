import { bytes, duration, escapeHtml, percent } from "./format.js";
import { limitLabel, limitOf } from "./limit.js";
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

export function renderSummary(data, reportUrl) {
  const { job, points, steps, cores, memTotal } = data;
  const lines = [`### ${cell(job)}`, ""];
  const facts = [duration(data.end - data.start), `${cores} cores`, `${bytes(memTotal)} memory`];
  if (reportUrl) facts.unshift(`**[Open the timeline](${reportUrl})**`);
  lines.push(facts.join(" · "), "");

  const rows = steps
    .map((s) => ({ ...s, points: pointsIn(points, s.start, s.end) }))
    .filter((s) => s.points.length > 0);
  if (rows.length > 0) {
    lines.push(
      "| Step | Time | Limited by | CPU avg / max | CPU over time | Memory max | Downloaded | Disk written |",
      "|---|--:|---|--:|---|--:|--:|--:|",
    );
    for (const s of rows) {
      const v = summarize(s.points);
      lines.push(
        `| ${s.failed ? "❌ " : ""}${cell(s.name)} | ${duration(s.end - s.start)} | ${limitLabel(limitOf(s.points, cores))} | ${percent(v.cpuMean)} / ${percent(v.cpuMax)} | \`${sparkline(s.points.map((p) => p.cpu))}\` | ${bytes(v.memMax)} | ${bytes(v.rx)} | ${bytes(v.write)} |`,
      );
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
