import { LEFT, RIGHT, layout, panels, renderChart } from "./chart.js";
import { duration } from "./format.js";

const data = JSON.parse(document.getElementById("data").textContent);
const chart = document.getElementById("chart");
const tip = document.getElementById("tip");
const reset = document.getElementById("reset");
const range = document.getElementById("range");
let view = { from: data.start, to: data.end };
let drag = null;

const width = () => Math.max(560, Math.round(chart.clientWidth));
const geometry = () => layout(data, width(), view.from, view.to);

function draw() {
  chart.innerHTML = renderChart(data, { width: width(), ...view });
  const whole = view.from === data.start && view.to === data.end;
  reset.disabled = whole;
  range.textContent = whole
    ? "Select a step, or drag across the chart, to zoom in."
    : `Showing ${duration(view.to - view.from)} of ${duration(data.end - data.start)}.`;
  hide();
}

function zoom(from, to) {
  const least = 3000;
  const middle = (from + to) / 2;
  if (to - from < least) [from, to] = [middle - least / 2, middle + least / 2];
  view = { from: Math.max(data.start, from), to: Math.min(data.end, to) };
  draw();
}

function zoomToStep(i) {
  const s = data.steps[i];
  const margin = (s.end - s.start) * 0.03;
  zoom(s.start - margin, s.end + margin);
}

function hide() {
  tip.hidden = true;
  chart.querySelector(".cross")?.setAttribute("hidden", "");
}

function svgX(event) {
  const box = chart.querySelector("svg").getBoundingClientRect();
  return ((event.clientX - box.left) / box.width) * width();
}

// Names come from the workflow, so they are only ever added as text.
function add(parent, tag, text, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  parent.append(el);
  return el;
}

function show(event) {
  const g = geometry();
  const sx = svgX(event);
  if (sx < LEFT || sx > width() - RIGHT) return hide();
  const t = g.time(sx);
  let p = data.points[0];
  for (const q of data.points) {
    if (Math.abs(q.t - q.dt / 2 - t) < Math.abs(p.t - p.dt / 2 - t)) p = q;
  }
  const at = p.t - p.dt / 2;
  const cross = chart.querySelector(".cross");
  cross.removeAttribute("hidden");
  cross.setAttribute("x1", g.x(at));
  cross.setAttribute("x2", g.x(at));

  tip.replaceChildren();
  const steps = data.steps.filter((s) => at >= s.start && at < s.end);
  if (steps.length === 0) add(tip, "strong", "Between steps");
  for (const s of steps) add(tip, "strong", s.name);
  add(tip, "div", `${duration(at - data.start)} from the start`, "muted");
  for (const panel of panels(data)) {
    panel.series.forEach((s, n) => {
      const row = add(tip, "div", "", "row");
      add(row, "i", "", `key k${n + 1}`);
      add(row, "b", panel.format(p[s.key]));
      add(row, "span", panel.series.length > 1 ? `${panel.title} ${s.label === "CPU" ? s.label : s.label.toLowerCase()}` : panel.title);
    });
  }
  tip.hidden = false;
  const left = event.clientX + 16 + tip.offsetWidth > innerWidth ? event.clientX - tip.offsetWidth - 16 : event.clientX + 16;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, Math.min(event.clientY + 16, innerHeight - tip.offsetHeight - 8))}px`;
}

chart.addEventListener("pointerdown", (e) => {
  if (e.button === 0) drag = { x: svgX(e), step: e.target.closest("[data-step]")?.dataset.step };
});
chart.addEventListener("pointermove", (e) => {
  show(e);
  if (!drag || Math.abs(svgX(e) - drag.x) < 6) return;
  const g = geometry();
  let box = chart.querySelector(".selection");
  if (!box) {
    box = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    box.setAttribute("class", "selection");
    box.setAttribute("y", g.top);
    box.setAttribute("height", g.bottom - g.top);
    chart.querySelector("svg").append(box);
  }
  const clamp = (x) => Math.max(LEFT, Math.min(width() - RIGHT, x));
  const [a, b] = [clamp(drag.x), clamp(svgX(e))].sort((m, n) => m - n);
  box.setAttribute("x", a);
  box.setAttribute("width", b - a);
});
addEventListener("pointerup", (e) => {
  if (!drag) return;
  const { x, step } = drag;
  drag = null;
  const end = svgX(e);
  if (Math.abs(end - x) >= 6) {
    const g = geometry();
    const clamp = (v) => Math.max(LEFT, Math.min(width() - RIGHT, v));
    const [a, b] = [clamp(x), clamp(end)].sort((m, n) => m - n);
    zoom(g.time(a), g.time(b));
  } else if (step !== undefined) zoomToStep(Number(step));
});
chart.addEventListener("pointerleave", hide);
reset.addEventListener("click", () => zoom(data.start, data.end));
for (const button of document.querySelectorAll("button[data-step]")) {
  button.addEventListener("click", () => {
    zoomToStep(Number(button.dataset.step));
    chart.scrollIntoView({ block: "nearest" });
  });
}
addEventListener("resize", draw);
document.documentElement.classList.add("js");
draw();
