// Draws the timeline as an SVG string. Used by the post step (so the report works without
// JavaScript) and by the browser (to zoom and to fit the window).
import { bytes, duration, escapeHtml, percent } from "./format.js";
import { lanes } from "./overlap.js";

export const LEFT = 68;
export const RIGHT = 16;
const STRIP_TOP = 4;
const STRIP_HEIGHT = 28;
const PANEL_HEIGHT = 96;
const PANEL_GAP = 40; // Holds the title and the legend of each panel.
const AXIS_HEIGHT = 28;

const rate = (v) => `${bytes(v)}/s`;

// The share of time in which at least one task was held up. Not every kernel reports it.
const WAITS = {
  title: "Waiting for",
  series: [
    { key: "waitCpu", label: "CPU" },
    { key: "waitIo", label: "Disk" },
    { key: "waitMemory", label: "Memory" },
  ],
  max: 100,
  format: percent,
  note: "Share of time in which any task was waiting",
};
const hasWaits = (data) =>
  data.points.every((p) => WAITS.series.every((s) => Number.isFinite(p[s.key])));

export function panels(data) {
  return [
    {
      title: "CPU",
      series: [{ key: "cpu", label: "CPU" }],
      max: 100,
      format: percent,
      reference: data.cores > 1 ? { value: 100 / data.cores } : null,
      note: data.cores > 1 ? `Dashed line: 1 core = ${percent(100 / data.cores)}` : "",
    },
    {
      title: "Memory",
      series: [{ key: "mem", label: "Memory" }],
      max: data.memTotal,
      format: bytes,
      note: "Top: all of the runner's memory",
    },
    {
      title: "Network",
      series: [
        { key: "rx", label: "Download" },
        { key: "tx", label: "Upload" },
      ],
      format: rate,
    },
    {
      title: "Disk",
      series: [
        { key: "read", label: "Read" },
        { key: "write", label: "Write" },
      ],
      format: rate,
    },
    ...(data.points.every((p) => Number.isFinite(p.diskUse))
      ? [
          {
            title: "Disk space used",
            series: [{ key: "diskUse", label: "Disk space used" }],
            max: 100,
            format: percent,
            note: `Free at the lowest: ${bytes(data.diskFreeMin)}`,
          },
        ]
      : []),
    ...(hasWaits(data) ? [WAITS] : []),
  ];
}

function niceMax(v) {
  const base = 10 ** Math.floor(Math.log10(Math.max(v, 1e6)));
  return [1, 2, 4, 6, 8, 10].map((m) => m * base).find((m) => m >= v) ?? 10 * base;
}

function timeStep(span, width) {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].map((s) => s * 1000);
  return steps.find((s) => (s / span) * width >= 72) ?? steps.at(-1);
}

const clock = (ms) => {
  const s = Math.round(ms / 1000);
  const two = (n) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return `${h > 0 ? `${h}:` : ""}${h > 0 ? two(Math.floor((s % 3600) / 60)) : Math.floor(s / 60)}:${two(s % 60)}`;
};

// A long job has more samples than pixels. Keep the highest value so that short peaks stay visible.
function thin(points, keys, limit) {
  if (points.length <= limit) return points;
  const size = Math.ceil(points.length / limit);
  const out = [];
  for (let i = 0; i < points.length; i += size) {
    const part = points.slice(i, i + size);
    const merged = { t: part[Math.floor(part.length / 2)].t, dt: part[0].dt };
    for (const k of keys) merged[k] = Math.max(...part.map((p) => p[k]));
    out.push(merged);
  }
  return out;
}

// A loop, because spreading a long job's samples into Math.max overflows the stack.
function peak(points, keys) {
  let top = 0;
  for (const p of points) for (const k of keys) top = Math.max(top, p[k]);
  return top;
}

const textWidth = (s) =>
  [...s].reduce((w, c) => w + (c.codePointAt(0) > 0x2e80 ? 12 : 6.6), 0);

// The full name, then "setup-go@v6" for "Run actions/setup-go@v6", then a cut name, then the number
// that the table uses.
function fitLabel(step, index, room) {
  const mark = step.failed ? "✕ " : "";
  const short = step.name.replace(/^((?:Post )?)Run [\w.-]+\//, "$1");
  const whole = [step.name, short].find((t) => textWidth(mark + t) <= room);
  if (whole) return mark + whole;
  const letters = [...short];
  while (letters.length > 5) {
    letters.pop();
    const cut = `${mark}${letters.join("").trimEnd()}…`;
    if (textWidth(cut) <= room) return cut;
  }
  return textWidth(String(index + 1)) <= room ? String(index + 1) : "";
}

export function layout(data, width, from = data.start, to = data.end) {
  const plot = width - LEFT - RIGHT;
  const span = Math.max(1, to - from);
  const top = STRIP_TOP + lanes(data.steps).count * STRIP_HEIGHT;
  return {
    plot,
    x: (t) => LEFT + ((t - from) / span) * plot,
    time: (x) => from + ((x - LEFT) / plot) * span,
    top,
    bottom: top + panels(data).length * (PANEL_GAP + PANEL_HEIGHT),
  };
}

export function renderChart(data, { width, from = data.start, to = data.end }) {
  const { plot, x, top, bottom } = layout(data, width, from, to);
  const span = to - from;
  const clampX = (t) => Math.min(LEFT + plot, Math.max(LEFT, x(t)));
  const out = [];
  const f = (n) => n.toFixed(1);

  // Steps: one block each. Steps that run at the same time get rows of their own. Every other step
  // of the first row has its column shaded down through every panel.
  const { lane } = lanes(data.steps);
  let firstRow = 0;
  const shaded = lane.map((n) => n === 0 && firstRow++ % 2 === 1);
  data.steps.forEach((s, i) => {
    if (s.end <= from || s.start >= to) return;
    const a = clampX(s.start);
    const w = Math.max(1, clampX(s.end) - a);
    const y = STRIP_TOP + lane[i] * STRIP_HEIGHT;
    if (shaded[i]) {
      out.push(`<rect class="band" x="${f(a)}" y="${top}" width="${f(w)}" height="${bottom - top}"/>`);
    }
    const block = w > 4 ? w - 2 : w;
    const label = fitLabel(s, i, block - 12);
    out.push(
      `<g class="step${s.failed ? " failed" : ""}" data-step="${i}"><title>${escapeHtml(s.name)} (${escapeHtml(duration(s.end - s.start))})</title>` +
        `<rect x="${f(a)}" y="${y}" width="${f(block)}" height="${STRIP_HEIGHT - 4}" rx="${block > 8 ? 4 : 0}"/>` +
        (label
          ? `<text x="${f(a + block / 2)}" y="${y + 16}" text-anchor="middle">${escapeHtml(label)}</text>`
          : "") +
        `</g>`,
    );
  });

  const visible = data.points.filter((p) => p.t > from && p.t - p.dt < to);
  panels(data).forEach((panel, i) => {
    const y0 = top + i * (PANEL_GAP + PANEL_HEIGHT) + PANEL_GAP;
    const keys = panel.series.map((s) => s.key);
    const max = panel.max ?? niceMax(peak(data.points, keys));
    const y = (v) => y0 + PANEL_HEIGHT - (Math.min(v, max) / max) * PANEL_HEIGHT;

    out.push(`<text class="title" x="${LEFT}" y="${y0 - 12}">${panel.title}</text>`);
    if (panel.series.length > 1) {
      let lx = LEFT + textWidth(panel.title) + 24;
      panel.series.forEach((s, n) => {
        out.push(
          `<line class="s${n + 1}" x1="${lx}" x2="${lx + 14}" y1="${y0 - 16}" y2="${y0 - 16}"/>` +
            `<text x="${lx + 20}" y="${y0 - 12}">${s.label}</text>`,
        );
        lx += 20 + textWidth(s.label) + 20;
      });
    }
    for (const v of [0, max / 2, max]) {
      out.push(
        `<line class="grid" x1="${LEFT}" x2="${LEFT + plot}" y1="${f(y(v))}" y2="${f(y(v))}"/>` +
          `<text class="tick" x="${LEFT - 8}" y="${f(y(v) + 4)}" text-anchor="end">${v === 0 ? "0" : panel.format(v)}</text>`,
      );
    }
    if (panel.reference) {
      const ry = f(y(panel.reference.value));
      out.push(`<line class="reference" x1="${LEFT}" x2="${LEFT + plot}" y1="${ry}" y2="${ry}"/>`);
    }
    if (panel.note) {
      out.push(`<text x="${LEFT + plot}" y="${y0 - 12}" text-anchor="end">${panel.note}</text>`);
    }
    const points = thin(visible, keys, Math.max(50, Math.floor(plot / 2)));
    if (points.length === 0) return;
    const px = (p) => f(clampX(p.t - p.dt / 2));
    [...panel.series.entries()].reverse().forEach(([n, s]) => {
      const line = points.map((p) => `${px(p)},${f(y(p[s.key]))}`).join(" L");
      const base = y0 + PANEL_HEIGHT;
      out.push(
        `<path class="area a${n + 1}" d="M${px(points[0])},${base} L${line} L${px(points.at(-1))},${base} Z"/>` +
          `<path class="line s${n + 1}" d="M${line}"/>`,
      );
    });
  });

  const step = timeStep(span, plot);
  for (let t = Math.ceil((from - data.start) / step) * step; t <= to - data.start; t += step) {
    out.push(
      `<text class="tick" x="${f(x(data.start + t))}" y="${bottom + 20}" text-anchor="middle">${clock(t)}</text>`,
    );
  }
  const height = bottom + AXIS_HEIGHT;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="CPU, memory, network, disk and wait times over time, divided by step. The table below sums up each step.">${out.join("")}<line class="cross" y1="${top}" y2="${bottom}" hidden=""/></svg>`;
}
