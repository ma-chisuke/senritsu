// Names what held a step back. Each interval gets one cause, and a step gets the cause that covers
// at least half of its time, so a short phase at either end does not change the answer.
// The thresholds were checked against the known loads and the real projects in
// .github/workflows/demo.yml.

const MIN_MS = 2500; // Step times can be off by a second, so shorter steps are left open.
const CPU_FULL = 85; // % of all cores
// Test runners such as Jest and Vitest start one worker fewer than there are cores, so a runner
// with one core free is as busy as they make it. The 0.15 allows for dips.
const CPU_FREE_CORES = 1.15;
const CPU_FREE_FROM = 4; // cores. With fewer, one free core is too large a share to call the CPU full.
const MEMORY_WAIT = 20; // % of the time
const MEMORY_LEFT = 5; // % of the memory still available
const DISK_WAIT = 40; // % of the time
const NETWORK_BUSY = 10e6; // bytes/s

/** Disk and memory waits are measured by the kernel. Network waits are not, hence the "?". */
export const LIMITS = {
  memory: { label: "Memory", help: "memory was almost used up, or tasks were waiting for it to be freed" },
  cpu: { label: "CPU", help: "all cores were busy, or all but one" },
  disk: { label: "Disk", help: "tasks were waiting for the disk" },
  network: { label: "Network?", help: "the network was busy and nothing else was; this is a guess, because waiting for the network cannot be measured" },
  oneCore: { label: "One core", help: "about one core was busy, so more cores would probably not help" },
  someCores: { label: "Some cores", help: "more than one core was busy but not all of them, so more cores would probably not help" },
  idle: { label: "Runner idle", help: "the step slept or waited for something outside the runner" },
  mixed: { label: "Mixed", help: "no single cause covered half of the time" },
};

// When memory runs out, swapping makes the kernel's memory waits come and go, so a nearly full
// memory counts as well.
function causeOf(p, { cores, memTotal }) {
  const busyCores = (p.cpu / 100) * cores;
  if (p.waitMemory >= MEMORY_WAIT || p.mem > memTotal * (1 - MEMORY_LEFT / 100)) return "memory";
  if (p.cpu >= CPU_FULL || (cores >= CPU_FREE_FROM && busyCores >= cores - CPU_FREE_CORES)) return "cpu";
  if (p.waitIo >= DISK_WAIT) return "disk";
  if (p.rx + p.tx >= NETWORK_BUSY) return "network";
  if (busyCores >= 0.8 && busyCores <= 1.3) return "oneCore";
  if (busyCores > 1.3) return "someCores";
  // Without wait times from the kernel, a quiet CPU could also mean a busy disk.
  if (busyCores < 0.5 && p.waitIo !== null) return "idle";
  return "mixed";
}

/** A key of LIMITS, or null when the step is too short to tell. `runner` holds cores and memTotal. */
export function limitOf(points, runner) {
  const time = points.reduce((sum, p) => sum + p.dt, 0);
  if (time < MIN_MS) return null;
  const covered = {};
  for (const p of points) {
    const cause = causeOf(p, runner);
    covered[cause] = (covered[cause] ?? 0) + p.dt;
  }
  const [cause, ms] = Object.entries(covered).sort((a, b) => b[1] - a[1])[0];
  return ms >= time / 2 ? cause : "mixed";
}

export const limitLabel = (limit) => (limit ? LIMITS[limit].label : "–");
