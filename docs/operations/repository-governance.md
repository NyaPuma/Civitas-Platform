# Repository governance

This document describes how the Civitas repository is maintained: the merge
workflow, the required checks, the intended `main` branch protection, test
commands and dependency-update policy.

## Development and merge workflow

- Work on a topic branch, never directly on `main` (for example
  `chore/ci-reliability-and-repository-governance`).
- Open a pull request against `main` and fill in the pull request template.
- Both required checks (`quality` and `e2e`) must pass before merging.
- **Squash and merge** is the normal merge strategy. Rebase and merge is
  acceptable for a clean linear series. Merge commits are not used.
- Do not force-push `main`, do not delete it, and do not bypass required
  checks.

## Required CI checks

The workflow is `.github/workflows/ci.yml` and runs on every pull request and
on pushes to `main`.

| Check | What it does |
|---|---|
| `quality` | Installs dependencies, starts PostgreSQL/PostGIS, Redis and SeaweedFS, migrates and seeds, then runs typecheck, lint, unit/integration tests and the production build. |
| `e2e` | Runs after `quality`. Starts the full infrastructure, builds the web app, starts every service, waits for health, then runs the Playwright suite. |

The two jobs have separate names so branch protection can require them
individually. Both must be green on the pull request and on the resulting
`main` push.

## `main` branch protection

Branch protection is a GitHub repository setting, not a file in this
repository. The intended policy for `main` is:

- Require a pull request before merging (no direct pushes).
- Require the `quality` and `e2e` status checks.
- Require the branch to be up to date before merging.
- Require all conversations to be resolved.
- Require linear history.
- Prohibit force pushes.
- Prohibit branch deletion.
- Include administrators in the restrictions (no bypass).
- Do **not** enable the `Lock branch` setting.

Because administrators are included in the restrictions and the project has a
single maintainer, the approving-review count must be 0 (or an independent
reviewer must exist); otherwise the maintainer cannot merge. Code-owner review
is not required.

As observed on 2026-12-18, `main` has partial protection: a pull request with
one approving review is required, and force pushes and deletions are blocked.
Status checks, linear history, conversation resolution and administrator
enforcement are **not** configured yet. These remaining settings must be
applied by a repository administrator in **Settings → Branches** (or with the
GitHub API); having this document in the repository does not protect the
branch by itself.

## Test commands

| Command | Scope |
|---|---|
| `npm test` | Every workspace's unit and integration tests (Vitest). Requires infrastructure and `.env` for integration tests. |
| `npm run test:integration` | Integration tests only, per workspace. |
| `npm run check` | `typecheck` + `lint` + `test`. |
| `npm run e2e -w @civitas/web` | Playwright browser tests. Requires infrastructure, seed data and the application stack. |
| `npm run typecheck` | TypeScript across all workspaces. |
| `npm run lint` | ESLint at the repository root. |
| `npm run build` | Production build of every workspace. |

Vitest owns unit and component tests. Playwright owns browser tests under
`apps/web/e2e/`; `apps/web/vitest.config.ts` intentionally excludes that
directory.

## Container images

Local Compose and CI use the same images and commands.

| Component | Image |
|---|---|
| PostgreSQL + PostGIS | `postgis/postgis:18-3.6` |
| Redis | `redis:8.12-alpine` |
| NATS JetStream | `nats:2.11.17-alpine` |
| Object storage (S3) | `chrislusf/seaweedfs:4.58` |
| Node.js (Dockerfiles) | `node:24-alpine` |
| CI runtime | Node.js 24 on `ubuntu-latest` |

`package.json` requires Node.js `>=24`. Tags are explicit; floating `latest`
tags are not used. GitHub Actions are pinned to immutable commit SHAs with the
release in a comment.

## Dependency updates

Dependabot (`.github/dependabot.yml`) checks weekly for:

- npm dependencies at the repository root (the workspace lockfile).
- Docker images in `compose.yaml`, `apps/web/Dockerfile` and
  `infra/docker/service.Dockerfile`.
- GitHub Actions used by the workflows.

Dependabot pull requests go through the same required checks as any other
change. Image and action updates must keep the workflow green before merging.

## Security reports

Vulnerabilities are reported privately through GitHub private vulnerability
reporting, as described in `SECURITY.md`. Never open a public issue for a
security problem.
