import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DefaultArtifactClient } from "@actions/artifact";
import * as core from "@actions/core";
import { toJson } from "./export.js";
import { bytes } from "./format.js";
import { renderReport } from "./report.js";
import { readLog, toPoints } from "./stats.js";
import { loadJob, toSteps } from "./steps.js";
import { lowDisk, renderSummary } from "./summary.js";

const env = process.env;
const lowest = (values) => {
  const known = values.filter((v) => v !== null && v !== undefined);
  return known.length > 0 ? Math.min(...known) : null;
};

async function stopSampler(pid) {
  try {
    process.kill(pid, "SIGTERM");
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 50));
      process.kill(pid, 0); // Throws once the process is gone.
    }
  } catch {
    // Already stopped.
  }
}

async function upload(content, job, extension) {
  // The file name becomes the artifact name, so it has to be unique in the run.
  const safe = job.replace(/[^\p{L}\p{N}.-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  const file = join(env.RUNNER_TEMP, `senritsu-${safe}-${env.GITHUB_RUN_ATTEMPT}.${extension}`);
  writeFileSync(file, content);
  const retentionDays = Number(core.getInput("retention-days")) || undefined;
  const { id } = await new DefaultArtifactClient().uploadArtifact(
    "senritsu",
    [file],
    dirname(file),
    { skipArchive: true, retentionDays },
  );
  return `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}/artifacts/${id}`;
}

async function run() {
  const file = core.getState("file");
  if (!file) return;
  const now = Date.now();
  await stopSampler(Number(core.getState("pid")));
  const { samples, self, meta } = readLog(readFileSync(file, "utf8"));
  const points = toPoints(samples);
  if (points.length === 0) {
    core.warning("senritsu recorded no samples.");
    return;
  }

  let job;
  let note = "";
  try {
    job = await loadJob(core.getInput("token"), core.getInput("job-id"));
  } catch (error) {
    note =
      error.status === 403 || error.status === 404
        ? "Steps are missing because the token cannot read this run. Add `actions: read` to the job's `permissions`."
        : `Steps are missing: ${error.message}`;
    core.warning(note);
  }
  const steps = toSteps(job?.steps ?? [], now);
  const last = samples.at(-1);
  const data = {
    job: job?.name ?? env.GITHUB_JOB,
    workflow: env.GITHUB_WORKFLOW,
    repository: env.GITHUB_REPOSITORY,
    runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
    start: Math.min(samples[0].t, ...steps.map((s) => s.start)),
    end: last.t,
    cores: last.cores,
    memTotal: last.memTotal,
    diskSize: last.diskSize,
    diskFreeMin: lowest(samples.map((s) => s.diskFree)),
    pressure: meta.pressure ?? "system",
    overhead: self
      ? {
          samplerCpuSeconds: Math.round(self.cpuMs) / 1000,
          samplerMaxMemoryBytes: self.maxRssBytes ?? self.rssBytes,
          samplerNice: meta.nice ?? null,
          samples: samples.length,
        }
      : null,
    points,
    steps,
    note,
  };

  // The numbers go first, so that the report can link to them.
  let jsonUrl = "";
  try {
    jsonUrl = await upload(JSON.stringify(toJson(data)), data.job, "json");
    core.info(`Data: ${jsonUrl}`);
  } catch (error) {
    core.warning(`The data could not be uploaded: ${error.message}`);
  }
  let url = "";
  try {
    url = await upload(renderReport({ ...data, jsonUrl }), data.job, "html");
    core.info(`Timeline: ${url}`);
  } catch (error) {
    core.warning(`The timeline could not be uploaded: ${error.message}`);
  }
  if (lowDisk(data)) core.warning(`The disk ran low on space: ${bytes(data.diskFreeMin)} was free at the lowest.`);
  appendFileSync(env.GITHUB_STEP_SUMMARY, renderSummary(data, url, jsonUrl));
  if (self) {
    core.info(
      `Recording used ${Math.round(self.cpuMs)} ms of CPU time and ${Math.round((self.maxRssBytes ?? self.rssBytes) / 1e6)} MB of memory at most.`,
    );
  }
}

try {
  await run();
} catch (error) {
  core.warning(`senritsu failed: ${error.message}`);
}
