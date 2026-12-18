import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@actions/core";

// Measuring must never break the job, so every failure ends as a warning.
try {
  if (!existsSync("/proc/stat")) {
    core.warning("senritsu only supports Linux runners. Nothing is recorded.");
  } else {
    const seconds = Number(core.getInput("interval-seconds")) || 1;
    const file = join(process.env.RUNNER_TEMP, `senritsu-${process.pid}.jsonl`);
    const sampler = fileURLToPath(new URL("./sampler.js", import.meta.url));
    const child = spawn(
      process.execPath,
      [sampler, file, String(Math.max(0.2, seconds) * 1000), process.env.GITHUB_WORKSPACE ?? "/"],
      { detached: true, stdio: "ignore" },
    );
    child.unref();
    core.saveState("file", file);
    core.saveState("pid", String(child.pid));
    core.info(`Recording to ${file}`);
  }
} catch (error) {
  core.warning(`senritsu could not start: ${error.message}`);
}
