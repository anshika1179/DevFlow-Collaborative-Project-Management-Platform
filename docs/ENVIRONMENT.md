# Server Environment Configuration

DevFlow validates all server environment variables at startup in [`server/src/config/env.js`](../server/src/config/env.js) using [`validateEnv`](../server/src/config/env.schema.js). If a required variable is missing or an invalid/weak value is provided, the server **fails fast** before binding a port or connecting to PostgreSQL, and **never prints secret values** in error output.

## Quick Local Setup

1. Copy [`server/.env.example`](../server/.env.example) to `server/.env`:
   ```bash
   cp server/.env.example server/.env
   ```
2. Start the local PostgreSQL container defined in [`docker-compose.yml`](../docker-compose.yml):
   ```bash
   docker compose up -d
   ```
3. Generate a strong `JWT_SECRET` (recommended locally, mandatory in production):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Replace `JWT_SECRET` in `server/.env` with the generated value. Never commit `server/.env` (it is ignored by [`.gitignore`](../.gitignore)).

---

## Server Environment Variables

| Variable | Required | Format / Constraints | Safe Local Default | Production Requirement | Used In |
| --- | --- | --- | --- | --- | --- |
| `NODE_ENV` | Optional | `'development'`, `'test'`, or `'production'` | `'development'` | Must be `'production'` | [`env.schema.js`](../server/src/config/env.schema.js), [`app.js`](../server/src/app.js), [`database.js`](../server/src/config/database.js), [`error-handler.js`](../server/src/middleware/error-handler.js) |
| `PORT` | Optional | Integer between `1` and `65535` | `5000` | Set explicitly by host/platform or `5000` | [`server.js`](../server/src/server.js) |
| `CLIENT_URL` | Required in production; optional locally | Valid `http://` or `https://` URL | `'http://localhost:5173'` | **Required**; must point to the deployed frontend URL (HTTPS recommended) and **must not** use `localhost`, `127.0.0.1`, `::1`, or `0.0.0.0` | [`app.js`](../server/src/app.js) (CORS origin) |
| `DATABASE_URL` | **Required** | Valid `postgresql://` or `postgres://` connection URL including host and database name | `postgresql://devflow:devflow_local_password@localhost:5432/devflow?schema=public` | Must point to a managed/secured PostgreSQL instance with unique credentials (TLS such as `?sslmode=require` recommended) and **must not** use `devflow_local_password` | [`schema.prisma`](../server/prisma/schema.prisma), [`database.js`](../server/src/config/database.js) |
| `JWT_SECRET` | **Required** | At least 32 characters, no leading/trailing whitespace, high entropy (>= 8 unique characters), no predictable words (`changeme`, `password`, `qwerty`, etc.) | Placeholder in `server/.env.example` (replace before production) | Must be a unique, cryptographically random secret (>= 32 chars) and **must not** use the `replace_this_...` placeholder | [`env.schema.js`](../server/src/config/env.schema.js) |
| `JWT_EXPIRES_IN` | Optional | Positive duration (`15m`, `1h`, `1d`, `7d`) or positive integer seconds (`3600`) | `'1d'` | Use a short-lived token lifetime appropriate for your session policy (e.g. `15m`–`1d`) | [`env.schema.js`](../server/src/config/env.schema.js) |

---

## Fail-Fast Validation & Secret Protection

- **Startup ordering**: [`server/src/server.js`](../server/src/server.js) imports `./config/env.js` first so `.env` loading (`dotenv/config`) and schema validation execute before Express middleware or Prisma initialize.
- **No secret leakage**: Validation failures list only the variable name and the violated rule:
  ```text
  Error: Invalid environment configuration:
  - DATABASE_URL: must be a valid PostgreSQL connection URL (postgresql://...)
  - JWT_SECRET: must contain at least 32 characters
  ```
  Raw values for `JWT_SECRET`, `DATABASE_URL`, or `process.env` are never included in thrown errors or logs.
- **Error responses in production**: When `NODE_ENV=production`, [`errorHandler`](../server/src/middleware/error-handler.js) hides stack traces and returns `'Internal server error'` for `5xx` responses, and [`prisma`](../server/src/config/database.js) restricts query logging to `['error']`.

## Production Checklist

Before deploying with `NODE_ENV=production`:

- [ ] `NODE_ENV=production` is set.
- [ ] `CLIENT_URL` is explicitly set to the deployed frontend origin (not `localhost` or a loopback IP).
- [ ] `DATABASE_URL` uses dedicated production credentials (not `devflow_local_password`) and TLS where supported.
- [ ] `JWT_SECRET` is freshly generated with at least 32 random characters (not the `server/.env.example` placeholder).
- [ ] `PORT` and `JWT_EXPIRES_IN` are configured for your deployment environment.
- [ ] `.env` files are stored in the deployment platform's secret manager and never committed to git.
