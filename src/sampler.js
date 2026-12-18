import { appendFileSync, readFileSync, statfsSync } from "node:fs";
import { dirname } from "node:path";
import { parseSample } from "./proc.js";

const [file, intervalMs, workspace] = [process.argv[2], Number(process.argv[3]), process.argv[4] || "/"];

const read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

// Wait times are kept for the whole machine and for the cgroup that the steps run in. The kernel's own
// threads, which write cached files out to disk, are only in the first.
const cgroup = read("/proc/self/cgroup").match(/^0::(\/.*)$/m)?.[1];
const scopes = { system: "/proc/pressure" };
if (cgroup && cgroup !== "/" && read(`/sys/fs/cgroup${cgroup}/io.pressure`)) {
  scopes.job = `/sys/fs/cgroup${cgroup}`;
  if (dirname(cgroup) !== "/") scopes.parent = `/sys/fs/cgroup${dirname(cgroup)}`;
}
const pressureFile = (scope, key) => (scope === "system" ? `/proc/pressure/${key}` : `${scopes[scope]}/${key}.pressure`);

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
        Object.fromEntries(["cpu", "memory", "io"].map((key) => [key, read(pressureFile(scope, key))])),
      ]),
    ),
    space: space(),
  };
  appendFileSync(file, JSON.stringify(parseSample(raw, Date.now())) + "\n");
}

process.on("SIGTERM", () => {
  sample();
  const { user, system } = process.cpuUsage();
  const self = { cpuMs: (user + system) / 1000, rssBytes: process.memoryUsage.rss() };
  appendFileSync(file, JSON.stringify({ self }) + "\n");
  process.exit(0);
});

appendFileSync(file, JSON.stringify({ meta: { cgroup: cgroup ?? null, scopes: Object.keys(scopes) } }) + "\n");
sample();
setInterval(sample, intervalMs);
