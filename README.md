# senritsu

[日本語](README.ja.md)

senritsu shows which step of a GitHub Actions job uses the runner's CPU, memory, network and disk.
Every step and every resource share one time axis, so you can see at a glance whether a slow step is waiting for the CPU, the network or the disk.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png">
  <img alt="A report: the steps of a Go build run along the top, with CPU, memory, network, disk, disk space and wait time charts below them on the same time axis. CPU stays near 100% during the build, and tasks wait for the CPU." src="docs/report-light.png">
</picture>

**[Open a sample report](https://ma-chisuke.github.io/senritsu/)** to try it: point at the charts, select a step, or drag to zoom in. It is from a job that installs, builds and tests a Node project. Its numbers are also there as [JSON](https://ma-chisuke.github.io/senritsu/sample.json).

## Usage

Add one step at the start of the job:

```yaml
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: ma-chisuke/senritsu@v1.0.0
      # your usual steps
```

In a private repository, the job also needs permission to read its own step times:

```yaml
    permissions:
      contents: read
      actions: read
```

Without it, the report still has the charts, but they are not divided into steps.

What stays the same within version 1:

- The inputs keep their names and meanings.
- The JSON keeps its format, `senritsu/2`. Fields can be added, but none is removed or changes its meaning.
- A tag is never moved, so `@v1.0.0` always runs the same code. There is no `@v1` tag: write the full version.

How steps are judged can still be tuned, for example a threshold, and the look of the report can change. The release notes say what changed.

## What you get

When the job ends, senritsu adds three things to the run:

- **A table in the job summary** with the time, CPU, memory, network and disk use of each step, and what limited it. Above it is the most of the disk that was in use and the free space at that time, with a warning when the free space fell below 5% of the disk or 1 GB.
- **An HTML report**, linked from the summary. It opens in the browser without unzipping. Point at the charts to read the values, and select a step or drag across the charts to zoom in. The top of the CPU chart is all of the runner's cores, and the top of the memory chart is all of its memory, so their height is the share in use.

- **The numbers as JSON**, for scripts and AI agents. It holds the totals and the "Limited by" value of each step, and every sample. Units are in the field names, such as `cpuPercent` or `diskWrittenBytes`, and the file explains the less obvious fields in `definitions`.

The **Limited by** column names what held a step back for at least half of its time:

| Value | Meaning |
|---|---|
| CPU | All cores were busy, or all but one. Test runners such as Jest and Vitest leave one core free. |
| One core | About one core was busy, so more cores would probably not help. |
| Some cores | More than one core was busy, but not all of them, so more cores would probably not help. |
| Disk | Tasks were waiting for the disk. |
| Memory | Memory was almost used up, or tasks were waiting for it to be freed. |
| Network? | The network was busy and nothing else was. This is a guess, because Linux does not measure waiting for the network. |
| Runner idle | The step slept or waited for something outside the runner, such as a slow server. |
| Mixed | No single cause covered half of the time. |
| – | The step was too short to tell (under about 3 seconds). |

The report and the JSON are artifacts of the run. They can be fetched with the GitHub CLI, for example:

```sh
gh api repos/OWNER/REPO/actions/runs/RUN_ID/artifacts --jq '.artifacts[] | select(.name | endswith(".json")) | .id'
gh api repos/OWNER/REPO/actions/artifacts/ARTIFACT_ID/zip > senritsu.json   # not zipped, despite the path
```

The report is an artifact of your own repository. senritsu sends nothing to any other service.

## Inputs

| Name | Default | Description |
|---|---|---|
| `interval-seconds` | `1` | Seconds between samples |
| `retention-days` | repository setting | Days to keep the HTML report |
| `token` | `github.token` | Token used to read the step times |

## Limits

- Only Linux runners are supported. On other runners, senritsu prints a warning and records nothing.
- GitHub reports step times in whole seconds, so the line between two steps can be off by up to about a second. Steps shorter than a second are usually not measured, and their use is counted in a neighboring step.
- Wait times are read for the runner's top cgroup, such as `/system.slice`. It holds the containers that Docker starts, but not the kernel's own threads, which write files out to disk long after a step wrote them. In a job that runs in a container (`container:`), they are read for that container. Where no such cgroup can be read, the wait times are for the whole machine, and such late writes can make an idle step look limited by the disk.
- A runner with one core free counts as "CPU" only when it has 4 or more cores. On a 2-core runner, a tool that leaves one core free keeps about one core busy. That cannot be told from a step that can only use one core, so such a step can be judged "One core".
- Memory is that of the whole runner. A memory limit on a container that a step starts, such as `docker run --memory`, is not seen, and a step that runs out of memory inside such a container can look like "Runner idle".
- The disk space is that of the disk that holds the workspace. Most of what is in use is what the runner image came with, such as tools and SDKs: 40 to 60 GB on GitHub's runners. That is why the report shows the share in use, not the amount.
- Steps that run at the same time, as background steps or in a parallel group, get rows of their own on the timeline. Their resource use cannot be told apart, so the figures of such a step are for the whole runner. The table marks them, and the JSON lists them in `ranWithSteps`.
- If the runner itself dies, for example when it runs out of memory, there is no report.

A problem in senritsu never fails your job: it ends as a warning.

While your steps run, senritsu only reads `/proc` once a second, at the lowest CPU priority. In the demo jobs this took about 1 ms of CPU time per second and about 50 MB of memory. Everything else happens after your last step and adds a few seconds to the job. The JSON gives what the recording used under `overhead`.

## Development

```sh
npm ci
npm test
npm run build   # writes dist/, which is committed
```

## License

[MIT](LICENSE). The bundled packages are listed in [dist/THIRD_PARTY_LICENSES.txt](dist/THIRD_PARTY_LICENSES.txt).
