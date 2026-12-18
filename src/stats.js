// Turns cumulative samples into rates and totals per step.

export function readLog(text) {
  const samples = [];
  let self = null;
  let meta = {};
  for (const line of text.split("\n")) {
    if (!line) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue; // The last line can be cut off when the sampler is killed.
    }
    if (row.self) self = row.self;
    else if (row.meta) meta = row.meta;
    else samples.push(row);
  }
  return { samples, self, meta };
}

const round = (v, digits = 1) => Number(v.toFixed(digits));

/** One point per interval. `t` is the end of the interval and `dt` its length, both in ms. */
export function toPoints(samples) {
  const points = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const dt = b.t - a.t;
    if (dt <= 0) continue;
    const perSecond = (key) => Math.max(0, Math.round(((b[key] - a[key]) * 1000) / dt));
    const ticks = b.cpuTotal - a.cpuTotal;
    const waiting = (key) =>
      a.psi[key] === null || b.psi[key] === null
        ? null
        : round(Math.min(100, (b.psi[key] - a.psi[key]) / dt / 10));
    points.push({
      t: b.t,
      dt,
      cpu: ticks > 0 ? round((100 * (b.cpuBusy - a.cpuBusy)) / ticks) : 0,
      mem: b.memUsed,
      rx: perSecond("rx"),
      tx: perSecond("tx"),
      read: perSecond("read"),
      write: perSecond("write"),
      waitCpu: waiting("cpu"),
      waitMemory: waiting("memory"),
      waitIo: waiting("io"),
      diskUsed: b.diskFree === null ? null : b.diskSize - b.diskFree,
      // Most of it is what the runner image came with, so the share is what tells how close it is to full.
      diskUse: b.diskFree === null || !(b.diskSize > 0) ? null : round((100 * (b.diskSize - b.diskFree)) / b.diskSize),
    });
  }
  return points;
}

/** A point belongs to the step that was running in the middle of its interval. */
export function pointsIn(points, start, end) {
  return points.filter((p) => {
    const middle = p.t - p.dt / 2;
    return middle >= start && middle < end;
  });
}

export function summarize(points) {
  if (points.length === 0) return null;
  const time = points.reduce((sum, p) => sum + p.dt, 0);
  const mean = (key) => points.reduce((sum, p) => sum + p[key] * p.dt, 0) / time;
  const max = (key) => points.reduce((m, p) => Math.max(m, p[key]), 0);
  const total = (key) => points.reduce((sum, p) => sum + (p[key] * p.dt) / 1000, 0);
  return {
    cpuMean: mean("cpu"),
    cpuMax: max("cpu"),
    memMax: max("mem"),
    rx: total("rx"),
    tx: total("tx"),
    read: total("read"),
    write: total("write"),
  };
}

/** The smallest known value. A loop, because spreading a long job's samples into Math.min overflows the stack. */
export function lowest(values) {
  let low = null;
  for (const v of values) if (v !== null && v !== undefined && (low === null || v < low)) low = v;
  return low;
}
