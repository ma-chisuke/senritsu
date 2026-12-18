/* global CLIENT_JS */
import { renderChart } from "./chart.js";
import { bytes, duration, escapeHtml, percent } from "./format.js";
import { LIMITS, limitLabel, limitOf } from "./limit.js";
import { alongside } from "./overlap.js";
import { pointsIn, summarize } from "./stats.js";
import { diskFact, lowDisk } from "./summary.js";

const CSS = `
:root{color-scheme:light;--page:#f7f7f7;--surface:#fff;--ink:#191919;--ink2:#666;--grid:#e6e6e6;--band:#19191909;--block:#e3e3e3;--block-hover:#d2d2d2;--s1:#257de0;--s2:#f47230;--s3:#00b894;--critical:#dc3c3d}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--page:#111;--surface:#191919;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;--band:#ffffff0a;--block:#383838;--block-hover:#4a4a4a;--s1:#338ced;--s2:#e76624;--s3:#00a888}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:14px/1.5 system-ui,sans-serif}
main{max-width:1400px;margin:0 auto;padding:24px}
h1{font-size:20px;line-height:1.3;margin:0;overflow-wrap:anywhere}
.muted{color:var(--ink2)}
a{color:inherit}
.note{border-left:3px solid var(--ink2);padding-left:12px}
.bar{display:flex;gap:12px;align-items:center;margin:20px 0 8px;min-height:32px}
html:not(.js) .bar{display:none}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
button:focus-visible{outline:2px solid var(--s1);outline-offset:2px}
#reset{border:1px solid var(--grid);background:var(--surface);border-radius:6px;padding:4px 12px}
#reset:disabled{opacity:.5;cursor:default}
.card{background:var(--surface);border:1px solid var(--grid);border-radius:8px;padding:16px;overflow-x:auto}
#chart{touch-action:pan-y;user-select:none;-webkit-user-select:none}
html.js #chart{cursor:crosshair}
svg{display:block;width:100%;min-width:560px;height:auto}
svg text{font:12px system-ui,sans-serif;fill:var(--ink2);pointer-events:none}
svg .title{font-weight:600;fill:var(--ink)}
svg .tick{font-variant-numeric:tabular-nums}
.grid{stroke:var(--grid)}
.reference{stroke:var(--ink2);stroke-width:1.5;stroke-dasharray:6 4}
.band{fill:var(--band)}
.step rect{fill:var(--block)}
.step text{fill:var(--ink)}
.step:hover rect{fill:var(--block-hover)}
.step.failed rect{stroke:var(--critical);stroke-width:1.5}
html.js .step{cursor:pointer}
.line{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
line.s1,line.s2,line.s3{stroke-width:2}
.s1{stroke:var(--s1)}.s2{stroke:var(--s2)}.s3{stroke:var(--s3)}
.area{opacity:.1}.a1{fill:var(--s1)}.a2{fill:var(--s2)}.a3{fill:var(--s3)}
.cross[hidden]{display:none}
.cross{stroke:var(--ink2);pointer-events:none}
.selection{fill:var(--s1);opacity:.15;pointer-events:none}
#tip{position:fixed;z-index:1;pointer-events:none;background:var(--surface);border:1px solid var(--grid);border-radius:8px;padding:8px 12px;max-width:320px;box-shadow:0 4px 16px #0003;font-size:13px}
#tip strong{display:block;overflow-wrap:anywhere}
#tip .row{display:flex;align-items:center;gap:8px}
#tip b{font-weight:600;min-width:72px;font-variant-numeric:tabular-nums}
#tip span{color:var(--ink2)}
.key{width:12px;height:2px;background:var(--s1)}.k2{background:var(--s2)}.k3{background:var(--s3)}
.help{margin:16px 0 0;padding:0 12px;list-style:none;font-size:13px}
.with{display:block;font-size:12px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th{font-weight:600;color:var(--ink2);text-align:right;white-space:nowrap}
td{text-align:right;white-space:nowrap}
th,td{padding:8px 12px;border-bottom:1px solid var(--grid)}
tr:last-child td{border-bottom:0}
th:nth-child(2),td:nth-child(2){text-align:left;white-space:normal;min-width:200px;overflow-wrap:anywhere}
th:nth-child(4),td:nth-child(4){text-align:left}
html.js td button{text-align:left;text-decoration:underline;text-decoration-color:var(--ink2);text-underline-offset:3px}
html:not(.js) td button{pointer-events:none}
`;

function table(data) {
  const found = new Set();
  const along = alongside(data.steps);
  const rows = data.steps.map((s, i) => {
    const points = pointsIn(data.points, s.start, s.end);
    const v = summarize(points);
    const limit = limitOf(points, data);
    if (limit) found.add(limit);
    const cells = v
      ? [percent(v.cpuMean), percent(v.cpuMax), bytes(v.memMax), bytes(v.rx), bytes(v.tx), bytes(v.read), bytes(v.write)]
      : Array(7).fill("–");
    return `<tr><td class="muted">${i + 1}</td><td><button type="button" data-step="${i}">${s.failed ? "✕ Failed: " : ""}${escapeHtml(s.name)}</button>${along[i].length > 0 ? `<span class="with muted">with ${along[i].map((j) => j + 1).join(", ")}</span>` : ""}</td><td>${escapeHtml(duration(s.end - s.start))}</td><td>${limitLabel(limit)}</td>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  });
  const help = Object.keys(LIMITS)
    .filter((key) => found.has(key))
    .map((key) => `<li><strong>${LIMITS[key].label}</strong>: ${LIMITS[key].help}</li>`);
  if (along.some((a) => a.length > 0)) {
    help.push("<li><strong>with</strong>: the step ran at the same time as the steps listed, and its figures are for the whole runner, so they include theirs</li>");
  }
  return `<table><thead><tr><th>#</th><th>Step</th><th>Time</th><th>Limited by</th><th>CPU avg</th><th>CPU max</th><th>Memory max</th><th>Downloaded</th><th>Uploaded</th><th>Disk read</th><th>Disk written</th></tr></thead><tbody>${rows.join("")}</tbody></table>${help.length > 0 ? `<ul class="help muted">${help.join("")}</ul>` : ""}`;
}

export function renderReport(data) {
  const { jsonUrl, overhead, ...chartData } = data;
  const json = JSON.stringify(chartData).replace(/</g, "\\u003c");
  const title = `${data.job} · ${data.workflow}`;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
<main>
<h1>${escapeHtml(data.job)}</h1>
<div class="muted"><a href="${escapeHtml(data.runUrl)}">${escapeHtml(data.repository)} · ${escapeHtml(data.workflow)}</a> · ${duration(data.end - data.start)} · ${data.cores} cores · ${bytes(data.memTotal)} memory${diskFact(data) ? ` · ${diskFact(data)}` : ""}${data.jsonUrl ? ` · <a href="${escapeHtml(data.jsonUrl)}">Data (JSON)</a>` : ""}</div>
${lowDisk(data) ? `<p class="note">The disk ran low on space.</p>` : ""}
${data.note ? `<p class="note">${escapeHtml(data.note)}</p>` : ""}
<div class="bar"><button type="button" id="reset" disabled>Show all</button><span id="range" class="muted"></span></div>
<div class="card"><div id="chart">${renderChart(data, { width: 1280 })}</div></div>
${data.steps.length > 0 ? `<div class="card" style="margin-top:16px">${table(data)}</div>` : ""}
<div id="tip" hidden></div>
</main>
<script type="application/json" id="data">${json}</script>
<script>${CLIENT_JS.replace(/<\/script/gi, "<\\/script")}</script>
</html>
`;
}
