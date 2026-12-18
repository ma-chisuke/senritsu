import { appendFileSync, readFileSync, statfsSync } from "node:fs";
import { getPriority, setPriority } from "node:os";
import { parseSample } from "./proc.js";

const [file, intervalMs, workspace] = [process.argv[2], Number(process.argv[3]), process.argv[4] || "/"];

const read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

// Wait times for the whole machine include the kernel's own threads, such as the one that writes
// cached files out to disk long after a step wrote them. The top cgroup that the runner is in, such
// as /system.slice, leaves them out but keeps the containers that Docker starts there. In a job
// container, the container's own cgroup shows as "/".
const top = read("/proc/self/cgroup").match(/^0::(\/[^/\n]*)/m)?.[1];
const dir = (cgroup) => `/sys/fs/cgroup${cgroup === "/" ? "" : cgroup}`;
const pressure = top && read(`${dir(top)}/io.pressure`) ? top : null;
const pressureFile = (key) => (pressure ? `${dir(pressure)}/${key}.pressure` : `/proc/pressure/${key}`);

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
    psiCpu: read(pressureFile("cpu")),
    psiMemory: read(pressureFile("memory")),
    psiIo: read(pressureFile("io")),
    space: space(),
  };
  appendFileSync(file, JSON.stringify(parseSample(raw, Date.now())) + "\n");
}

process.on("SIGTERM", () => {
  sample();
  const { user, system } = process.cpuUsage();
  const self = { cpuMs: (user + system) / 1000, maxRssBytes: process.resourceUsage().maxRSS * 1024 };
  appendFileSync(file, JSON.stringify({ self }) + "\n");
  process.exit(0);
});

// The job always comes first: when every core is busy, sampling waits for a free moment. The rates stay
// right because each one is divided by the time that really passed.
try {
  setPriority(19);
} catch {
  // Not allowed here. Sampling still works.
}

appendFileSync(file, JSON.stringify({ meta: { pressure: pressure ?? "system", nice: getPriority() } }) + "\n");
sample();
setInterval(sample, intervalMs);
