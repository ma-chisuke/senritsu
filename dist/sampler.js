import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);

// src/sampler.js
import { appendFileSync, readFileSync, statfsSync } from "node:fs";
import { dirname } from "node:path";

// src/proc.js
var WHOLE_DISK = /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+)$/;
var VIRTUAL_NETWORK = /^(lo|docker\d*|br-.*|veth.*|virbr.*)$/;
var SECTOR_BYTES = 512;
function parseSample(raw, t) {
  return {
    t,
    ...parseStat(raw.stat),
    ...parseMeminfo(raw.meminfo),
    ...parseNet(raw.net),
    ...parseDisk(raw.disk),
    ...parseSpace(raw.space),
    psi: Object.fromEntries(
      Object.entries(raw.pressure ?? {}).map(([scope, files]) => [
        scope,
        { cpu: parsePressure(files.cpu), memory: parsePressure(files.memory), io: parsePressure(files.io) }
      ])
    )
  };
}
function parseSpace(s) {
  if (!s) return { diskFree: null, diskSize: null };
  const free = s.bavail * s.bsize;
  return { diskFree: free, diskSize: (s.blocks - s.bfree) * s.bsize + free };
}
function parseStat(text) {
  const lines = text.split("\n");
  const [user, nice, system, idle, iowait, irq, softirq, steal] = lines[0].trim().split(/\s+/).slice(1).map(Number);
  const idleAll = idle + iowait;
  return {
    cores: lines.filter((l) => /^cpu\d/.test(l)).length,
    cpuBusy: user + nice + system + irq + softirq + steal,
    cpuTotal: user + nice + system + irq + softirq + steal + idleAll
  };
}
function parseMeminfo(text) {
  const kib = (key) => Number(text.match(new RegExp(`^${key}:\\s+(\\d+)`, "m"))?.[1] ?? 0);
  const total = kib("MemTotal") * 1024;
  return { memTotal: total, memUsed: total - kib("MemAvailable") * 1024 };
}
function parseNet(text) {
  let rx = 0;
  let tx = 0;
  for (const line of text.split("\n").slice(2)) {
    const [name, rest] = line.split(":");
    if (!rest || VIRTUAL_NETWORK.test(name.trim())) continue;
    const f = rest.trim().split(/\s+/).map(Number);
    rx += f[0];
    tx += f[8];
  }
  return { rx, tx };
}
function parseDisk(text) {
  let read2 = 0;
  let write = 0;
  for (const line of text.split("\n")) {
    const f = line.trim().split(/\s+/);
    if (!WHOLE_DISK.test(f[2] ?? "")) continue;
    read2 += Number(f[5]) * SECTOR_BYTES;
    write += Number(f[9]) * SECTOR_BYTES;
  }
  return { read: read2, write };
}
function parsePressure(text) {
  const total = text?.match(/^some .*total=(\d+)/m)?.[1];
  return total === void 0 ? null : Number(total);
}

// src/sampler.js
var [file, intervalMs, workspace] = [process.argv[2], Number(process.argv[3]), process.argv[4] || "/"];
var read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};
var cgroup = read("/proc/self/cgroup").match(/^0::(\/.*)$/m)?.[1];
var scopes = { system: "/proc/pressure" };
if (cgroup && cgroup !== "/" && read(`/sys/fs/cgroup${cgroup}/io.pressure`)) {
  scopes.job = `/sys/fs/cgroup${cgroup}`;
  if (dirname(cgroup) !== "/") scopes.parent = `/sys/fs/cgroup${dirname(cgroup)}`;
}
var pressureFile = (scope, key) => scope === "system" ? `/proc/pressure/${key}` : `${scopes[scope]}/${key}.pressure`;
function space() {
  try {
    return statfsSync(workspace);
  } catch {
    return null;
  }
}
function sample() {
  const raw = {
    stat: read("/proc/stat"),
    meminfo: read("/proc/meminfo"),
    net: read("/proc/net/dev"),
    disk: read("/proc/diskstats"),
    pressure: Object.fromEntries(
      Object.keys(scopes).map((scope) => [
        scope,
        Object.fromEntries(["cpu", "memory", "io"].map((key) => [key, read(pressureFile(scope, key))]))
      ])
    ),
    space: space()
  };
  appendFileSync(file, JSON.stringify(parseSample(raw, Date.now())) + "\n");
}
process.on("SIGTERM", () => {
  sample();
  const { user, system } = process.cpuUsage();
  const self = { cpuMs: (user + system) / 1e3, rssBytes: process.memoryUsage.rss() };
  appendFileSync(file, JSON.stringify({ self }) + "\n");
  process.exit(0);
});
appendFileSync(file, JSON.stringify({ meta: { cgroup: cgroup ?? null, scopes: Object.keys(scopes) } }) + "\n");
sample();
setInterval(sample, intervalMs);
