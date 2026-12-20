# Security policy

[日本語](SECURITY.ja.md)

## Supported versions

Fixes go into a new release of senritsu and into `main`.
Older releases get no fixes. A tag is never moved, so a fix reaches a workflow only when the version in its `uses:` line is changed to the new release.

| Version | Supported |
|---|---|
| Latest release | Yes |
| Older releases | No |

## Report a vulnerability

Report a vulnerability privately through GitHub, never in a public issue, pull request or discussion:

1. Open the **Security** tab of this repository.
2. Select **Report a vulnerability**.
3. Describe the problem: what an attacker can do, the workflow involved, and the steps to reproduce it.

GitHub keeps the report visible only to you and to the maintainers.
One person maintains senritsu in their spare time. The maintainer aims to answer in the report within two weeks, agrees on a fix and a date for disclosure with you, and credits you in the published advisory unless you ask otherwise.
GitHub explains the steps in [Privately reporting a security vulnerability](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability).

## Scope

This policy covers what this repository contains: the code of senritsu, the bundled code in `dist/` that runners execute, and the workflows.

senritsu reads the runner's `/proc` and cgroup files, and it reads the names and times of the job's steps from GitHub with the job's token.
It writes a job summary and uploads a report and a JSON file as artifacts of the run. They hold the names of the repository, the workflow, the job and its steps, and the figures of the runner.
Whoever can read the run can read them. That is how the action works, not a vulnerability.

These are vulnerabilities:

- A step name or a job name that makes the report run a script, or that adds markup to the report or the summary. Such names can hold text from a pull request.
- A way to make senritsu send data anywhere but to GitHub, or to show the job's token.
- A way to make senritsu run code that the workflow did not ask for, or fail the job.

A vulnerability in a dependency belongs to its maintainers. If senritsu uses the affected version, report it here as well, so that senritsu can move to a fixed one.
