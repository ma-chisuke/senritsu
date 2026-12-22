# AGENTS.md

senritsu is a GitHub Action. While a job runs, a background process reads `/proc` once a second. After the job's last step, the post step turns those samples into a job summary, an HTML report and a JSON file. What users see and do is in README.md. This file is for agents working on the code.

## Commands

- `npm ci` installs the dependencies.
- `npm test` runs the unit tests in `test/`. Run it before every commit.
- `npm run build` bundles `src/` into `dist/`. Run it after any change in `src/`, and commit `dist/` in the same commit. CI fails when `dist/` does not match the source.
- `overrides` in `package.json` replaces the `glob` that `archiver-utils` asks for, version 10, with a version that has no known vulnerabilities. `@actions/artifact` brings `archiver-utils` in, and its latest version still asks for `glob` 10. Nothing calls that `glob` when a report is uploaded, but it is bundled into `dist/post.js`. Remove the override once `npm ls glob` shows a fixed version without it.

## Rules that follow from what the action is for

- **Never take resources from the user's job.** While the steps run, only `src/sampler.js` runs. Keep it to reading files and appending one line per sample. Put new work in the post step (`src/post.js`), which runs after the last step.
- After any change to `src/sampler.js` or `src/main.js`, compare the sampler's cost with a demo run of `main`. The cost is in the post step's log line "Recording used … ms of CPU time and … MB of memory at most", and in `overhead` in the JSON. Today it is about 1 ms of CPU time per sample and about 51 MB, at nice 19.
- **Never fail the user's job.** Every error in `src/main.js` and `src/post.js` ends as `core.warning`.
- **Keep the numbers machine-readable.** When the report or the summary gains a figure, add it to `src/export.js` too, with its unit in the field name.
- **Keep the promises of version 1.** The READMEs promise that, within version 1, the inputs keep their names and meanings and the JSON keeps the format `senritsu/2`. So add fields and inputs, but do not remove or rename one or change what it means. Such a change needs a new `FORMAT` and version 2, and the owner decides on it. Tuning how steps are judged and changing the report's look are allowed, in a release that raises the middle number.
- Send data only to GitHub's own API and artifacts, never to another service.

## Security

- Step and job names come from the workflow and can hold text from a pull request. Escape them with `escapeHtml` in HTML, `cell` in the summary's Markdown, and `textContent` in `src/client.js`. A test in `test/report.test.js` covers this. Keep it passing.
- The report must work without JavaScript. The post step draws the SVG with `src/chart.js`, and `src/client.js` only adds zooming and tooltips.

## Checking on a real runner

Unit tests cannot check `/proc`, cgroups or wait times. Do this for any change to measuring or judging:

1. Push the branch and run `gh workflow run demo.yml --ref <branch>`. The demo checks the action out, so it runs the branch's code.
2. List the artifacts with `gh api repos/ma-chisuke/senritsu/actions/runs/<run>/artifacts`, and fetch each with `gh api repos/ma-chisuke/senritsu/actions/artifacts/<id>/zip > <name>`. The files are not zipped, despite the path.
3. Check `limitedBy` in the JSON of each job:
   - `known-load`, on an x64 and an ARM runner:
     - `idle`: "Idle for 8s" and "Hold 4 GB for 8s". Holding memory is not waiting for memory.
     - `oneCore`: "One core for 10s".
     - `someCores`: "Two cores for 10s".
     - `cpu`: "All cores for 10s".
     - `disk`: "Write 3 GB" and "Write 4 GB in a container".
     - `network`: "Download about 1 GB".
   - `in-container`, a job in a container: `waitScope` is `/`, and "Idle while the kernel writes it out" is `idle`. The others are as in `known-load`.
   - `out-of-memory`: `memory` for "Leave 300 MB of memory free for 10s". Do not make it use more memory than the runner has: that froze the runner for good in one run.
   - `parallel-steps`: `cpu` for "All cores for 8s". In the report, the steps that ran together are on rows of their own, and the table marks them.
   - The jobs that build and test real projects. Their other steps, such as "Install packages", mix causes and change from run to run.
     - `node-project`: `cpu` for "Test". Vitest leaves one core free, so about 3.2 of 4 cores are busy.
     - `rust-project`: `cpu` for "Build" and "Test".
     - `docker-build`: `cpu` for "Build the image".
     - `postgres-service`: `cpu` for "Read only for 20s". "Read and write for 20s" is `cpu` or `someCores`, depending on how fast the runner's disk is.

The thresholds in `src/limit.js` come from these runs. Change them only together with demo results.

## Documentation

- README.md and README.ja.md say the same things. Change both. The same goes for SECURITY.md and SECURITY.ja.md.
- `docs/report-light.png` and `docs/report-dark.png` show a report from a real demo run, never made-up data. Redraw them when the report's look changes.
- The READMEs link to a sample report at https://ma-chisuke.github.io/senritsu/. A demo run on `main` publishes it from its `node-project` job, so it is never made-up data either. The run before a release renews it.
- Text that users read is in short, plain sentences. This covers the READMEs, the summary, the report and warnings.

## Dependency updates

- `.github/dependabot.yml` makes Dependabot propose updates once a month. It waits 7 days after a release before it proposes it. The actions in the workflows come in one pull request. npm's minor and patch updates come in another, and each npm major update in one of its own.
- An npm update can change `dist/`, and then CI fails on its pull request. Check out the branch, run `npm ci`, `npm test` and `npm run build`, and push the new `dist/` to the branch.
- Only the demo runs the updated actions in `demo.yml` and the updated `dist/` on real runners, so run it on the branch before the pull request is merged. Check that every job succeeded. For an npm update, also compare the sampler's cost with the last demo run of `main`.
- After an update of `@actions/artifact`, check whether the `glob` override in `package.json` can go, as the Commands section says.

## Pull requests and releases

- Change `main` only through pull requests. Write commit messages with an imperative subject line and a body that says why.
- To release `vX.Y.Z`:
  1. Open a pull request that runs `npm version X.Y.Z --no-git-tag-version` and changes `@v…` in both READMEs.
  2. After it is merged, run the demo on `main`.
  3. Run `gh release create vX.Y.Z --target <merge commit>` with the release notes. This creates the tag at once, so the `@vX.Y.Z` in the READMEs works.
  4. Check that the Marketplace page shows the release: `curl -s https://github.com/marketplace/actions/senritsu-runner-timeline | grep -o 'senritsu@v[0-9.]*' | sort -u` prints `senritsu@vX.Y.Z`. The page shows the repository's latest release, with its README and its `uses:` line, without anyone listing it.
- A release made with `gh` is missing only from the list of versions on the Marketplace page, and `?version=vX.Y.Z` leads to the page of the latest release instead. Nothing has to be done about this. If the owner wants the list complete, only they can add the release, in the browser: open the release's edit page and click "Update release" with "Publish this Action to the GitHub Marketplace" ticked. `gh` and the REST API cannot do it.
- Never move or reuse a tag. There is no `v1` tag that follows the latest release: users write the full version.
- GitHub enforces two rulesets. `main` takes changes only from pull requests whose `test` check passed, and cannot be deleted or force-pushed. Tags like `v1.0.0` cannot be moved or deleted.
- The `name` in `action.yml` is the action's name on the Marketplace. The Marketplace refuses a name that matches a GitHub user, and a user named `senritsu` exists. So the name is "Senritsu Runner Timeline", while the repository and `uses:` stay `senritsu`.

`tmp/` is local scratch space that git ignores. Do not depend on its contents.
