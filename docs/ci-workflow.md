# Automated CI workflow

## Purpose

DevFlow uses GitHub Actions to automatically validate changes before maintainers merge them. The workflow is defined in `.github/workflows/ci.yml`.

## Trigger conditions

The workflow runs for:

- Pushes to branches matching `feature/issue-*`. This allows contributors to validate the workflow on a feature branch in their fork.
- Pull requests whose target branch is `main`.

The workflow is intentionally scoped to these events and branch patterns.

## CI architecture

```mermaid
flowchart TD
    A[Feature branch push] --> C[GitHub Actions]
    B[Pull request to main] --> C
    C --> D[Checkout source]
    D --> E[Set up Node.js 20]
    E --> F[Restore npm cache]
    F --> G[Install npm workspaces]
    G --> H[Backend syntax check]
    H --> I[Prisma schema validation]
    I --> J[Backend API tests]
    J --> K[Build React client]
    K --> L{Checks successful?}
    L -->|Yes| M[Green CI result]
    L -->|No| N[Failed run and logs]
```

## Workflow steps

1. **Checkout:** fetches the source revision being validated using `actions/checkout@v7`.
2. **Node setup:** configures Node.js 20 using `actions/setup-node@v7`.
3. **npm cache:** restores npm's package-download cache from `~/.npm` using `actions/cache@v5`.
4. **Dependency installation:** runs `npm install --no-audit --no-fund` at the repository root. npm installs the root workspace and the `client` and `server` workspaces.
5. **Backend syntax check:** runs `npm run check -w server`. The current server script invokes `node --check src/server.js`.
6. **Prisma schema validation:** runs `npm run db:validate -w server` with a placeholder PostgreSQL URL. Prisma checks schema syntax and consistency; this step does not connect to or migrate a database.
7. **Backend tests:** runs `npm run test -w server`, which uses Node's built-in test runner.
8. **Frontend build:** runs `npm run build -w client`, which invokes the Vite production build.

Any non-zero command exit code fails the job. Developers can inspect the failed step's logs in the Actions run.

## Backend smoke tests

`server/test/app.test.js` covers five HTTP behaviors:

- `GET /` returns HTTP 200 and the expected welcome message.
- `GET /api/health` returns HTTP 200, a healthy status, a parseable timestamp, and numeric uptime.
- An unknown route returns HTTP 404 and a structured error message.
- An unsupported `POST` method on the health route returns HTTP 404 and includes the method/path.
- Malformed JSON input returns HTTP 400 with a structured error response.

The test imports the Express app and starts it on port `0`, allowing the operating system to select an available port. The test server is closed after the suite. These tests do not require a live database.

## Dependency caching and lockfile

The workflow caches only npm's download cache (`~/.npm`), not `node_modules` or generated build output. The cache key includes the operating system, Node.js major version, and hashes of the root, client, and server package manifests. A restore prefix allows npm to reuse compatible downloaded packages after manifest changes.

At the time this workflow was added, the repository did not have a committed root npm lockfile, so the workflow uses `npm install`. If maintainers add and commit a root `package-lock.json`, consider switching to `npm ci` and keying the cache against the lockfile.

## Run checks locally

Run these commands from the repository root:

```bash
npm install --no-audit --no-fund
npm run check -w server
npm run db:validate -w server
npm run test -w server
npm run build -w client
```

The Prisma validation command needs a `DATABASE_URL` value for schema validation. For local validation without a running database, set a placeholder PostgreSQL URL:

```bash
# Windows CMD
set DATABASE_URL=postgresql://ci:ci@localhost:5432/devflow?schema=public
npm run db:validate -w server
```

Prisma validation does not run migrations and does not require a live database connection.

## Security and reliability

- The workflow grants only `contents: read` permission.
- No application secrets are required for these checks.
- The job has a 15-minute timeout.
- Concurrency cancels an older run for the same pull request or ref when a newer commit is pushed.
- Tests use an ephemeral HTTP port.
- Prisma validation uses a non-secret placeholder URL and does not connect to the database.

## Validation status

The original hosted workflow run #10 passed the pipeline with the original three API smoke tests. After adding two negative-path API tests, the expanded five-test suite and full pipeline passed in hosted run #15 on commit `63b824ec3e3b9c8ab7e0f7aea57d8c38005d813e`. This run passed dependency installation, backend syntax, Prisma schema validation, all five API tests, and the React production build. [View run #15](https://github.com/A408/DevFlow-Collaborative-Project-Management-Platform/actions/runs/48483537355). The workflow uses `actions/checkout@v7`, `actions/setup-node@v7`, and `actions/cache@v5`; the project runtime remains Node.js 20.

The feature-branch `push` trigger has been verified by the hosted run. The `pull_request` trigger targeting `main` is configured but cannot be exercised for this introducing PR until the workflow is present on the upstream base branch; subsequent PRs can verify it after merge.

The current API suite contains five API tests. The repository does not currently define an ESLint script/configuration or a comprehensive integration/end-to-end suite, so this workflow does not claim to provide those checks.

## Related report

See [CI Implementation Report](ci-implementation-report.md) for the problem statement, architecture diagram, test coverage, design decisions, scope, and completion checklist.
