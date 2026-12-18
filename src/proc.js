// Reads the text of /proc files. Counters stay cumulative here; stats.js turns them into rates.

const WHOLE_DISK = /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+)$/;
const VIRTUAL_NETWORK = /^(lo|docker\d*|br-.*|veth.*|virbr.*)$/;
const SECTOR_BYTES = 512;

export function parseSample(raw, t) {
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
        { cpu: parsePressure(files.cpu), memory: parsePressure(files.memory), io: parsePressure(files.io) },
      ]),
    ),
  };
}

// The free space is what an unprivileged process can still use, as `df` counts it.
function parseSpace(s) {
  if (!s) return { diskFree: null, diskSize: null };
  const free = s.bavail * s.bsize;
  return { diskFree: free, diskSize: (s.blocks - s.bfree) * s.bsize + free };
}

function parseStat(text) {
  const lines = text.split("\n");
  const [user, nice, system, idle, iowait, irq, softirq, steal] = lines[0]
    .trim()
    .split(/\s+/)
    .slice(1)
    .map(Number);
  const idleAll = idle + iowait;
  return {
    cores: lines.filter((l) => /^cpu\d/.test(l)).length,
    cpuBusy: user + nice + system + irq + softirq + steal,
    cpuTotal: user + nice + system + irq + softirq + steal + idleAll,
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
  let read = 0;
  let write = 0;
  for (const line of text.split("\n")) {
    const f = line.trim().split(/\s+/);
    if (!WHOLE_DISK.test(f[2] ?? "")) continue;
    read += Number(f[5]) * SECTOR_BYTES;
    write += Number(f[9]) * SECTOR_BYTES;
  }
  return { read, write };
}

// Microseconds in which at least one task was waiting. null when the kernel does not report it.
function parsePressure(text) {
  const total = text?.match(/^some .*total=(\d+)/m)?.[1];
  return total === undefined ? null : Number(total);
}
