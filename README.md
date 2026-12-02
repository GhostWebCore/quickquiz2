# Quick Quiz

Quick Quiz is an online assessment platform starter. Express renders the EJS pages in `src/views/pages/`; styles and browser interactions stay in `public/css/` and `public/js/`. MySQL stores accounts and sessions. There is no public sign-up; an administrator provisions accounts from the server.

## Project structure

```text
src/
  app.js                 Express, Helmet, routes, and shared middleware
  server.js              Startup and graceful shutdown
  config/                Environment validation
  controllers/           Home, sign-in, password change, assessment, and role handlers
  auth/                  Password hashing and strength rules
  database/              MySQL pool and startup migrations
  middleware/            Authentication, request ID, rate limits, errors
  routes/                Route registration
  session/               MySQL session store
  views/pages/           Landing, sign-in, password change, and role pages
  utils/                 Structured logger
public/
  css/                   Main and responsive stylesheets
  images/                Quick Quiz logo and favicon
  js/                    Navigation, password strength, and idle tracking
database/migrations/      User and assessment SQL migrations applied at startup
deploy/                   Nginx and systemd examples
```

## Run locally

Requirements: Node.js 22 or newer.

```sh
npm ci
copy .env.example .env       # Windows Command Prompt
npm run dev
```

Set the database connection and a unique session secret in `.env` first. The configured MySQL user needs permission to create the configured database and tables. The app creates the database if needed and applies pending SQL migrations at startup. Open http://localhost:3000. Sign In and Get Started open `/login`; successful logins route by role to `/student_page`, `/parent_page`, `/faculty_page`, or `/admin/dashboard`. Administrator sign-in is available at `/admin/login`.

Provision administrator accounts separately from student, parent, and faculty accounts with `npm run admin:create` from the trusted server terminal. The command prints a randomly generated temporary password once; the administrator must change it at first sign-in. Use `npm run user:create` for student, parent, and faculty accounts. There is no self-service sign-up. Passwords are stored as `scrypt` hashes. New sessions expire after 15 minutes without activity, and all sessions are cleared on application shutdown.

To add the ten development sample accounts, run `npm run seed:users`. It creates only accounts that do not already exist, prints each generated temporary password once, and is disabled when `NODE_ENV=production`.

Faculty can create, search, update, and delete assessments from `/faculty_page`. Assessment cards load ten records at a time; the View action is intentionally disabled for now.

Assessment start time and duration are optional. A scheduled assessment changes from pending to published at its assessment date and start time. If a duration is set, it closes when that duration ends; without a scheduled start, the duration begins when faculty publishes it manually. `assessment_time_end` is recorded when the assessment closes.

## Configuration

The app reads `NODE_ENV`, `PORT`, `APP_BASE_URL`, `TRUST_PROXY`, `LOG_LEVEL`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`, and `SESSION_SECRET` from `.env` or the process environment. Production requires an HTTPS `APP_BASE_URL` and a strong, unique `SESSION_SECRET` with at least 32 characters. Set `TRUST_PROXY` only to the numeric number of trusted proxy hops; use `1` only behind the included single Nginx proxy. Enable `DB_SSL=true` when the MySQL server requires TLS.

## Deployment

The recommended Linux setup uses Nginx for TLS termination and systemd for the Node process. Create a non-login service user, deploy the app under `/srv/quick-quiz`, install production dependencies with `npm ci --omit=dev`, and configure the included `quick-quiz.service` and `quick-quiz.conf` examples for your hostname. Store production environment settings in a root-owned protected file outside the web root. Allow inbound HTTPS and HTTP only for certificate issuance/redirects; the Node process should only be reachable from the local reverse proxy. Renew certificates with Certbot and verify renewal periodically.

The included deployment files are examples and must be adjusted for the chosen account, paths, hostname, and certificate. Logs are structured JSON on stdout and can be read with `journalctl -u quick-quiz`. Keep host updates current, and retain a previous release for rollback.

## Security notes

Helmet configures CSP, clickjacking protection, referrer policy, and production-only HSTS. Request bodies are capped, requests are rate limited, request IDs are logged, and user-facing errors hide production internals. In-memory rate limits suit one process; use a shared store if deploying multiple instances. These controls do not replace upstream denial-of-service protection.
