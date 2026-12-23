# road-to-english

A web app for daily English practice, built for Vietnamese speakers.

- Lesson library: 40 lessons from A1 to B2. Shadow each sentence along with its video, with optional Vietnamese translation and a pronunciation check.
- Dictation and fill-in-the-blank quizzes, plus guided shadowing.
- Learn mode (Shadow Gate): in guided shadowing, each word you say is scored clear, close or missed, and the next sentence unlocks at 70 points, with three skips per lesson and keyboard shortcuts.
- Video lessons caption the clip that played, with its Vietnamese translation.
- A recording is drawn as a waveform and scored by its sound: your pace against the lesson's target, and long pauses mid-sentence.
- A "How it works" page at `#/about`.
- Import your own text as a lesson.
- Installable as an app (web app manifest and service worker, production builds only). Once installed or visited, it opens offline, with the library lessons you have already opened.
- Save words and sentences as cards and review them with spaced repetition.
- Everything is stored on your device. Sign in to sync with an account, or export a backup file.

The project is pre-launch. Data may be reset at any time.

## Stack

- `api/`: Go with [Laravel for Go](https://laravel.com/go/docs), Postgres.
- `web/`: Vite, React 19, StyleX and Astryx. Device storage uses IndexedDB.

## Run with one command

With Docker only, start the database, API and web app together:

```sh
docker compose up --build
```

Open http://localhost:5173 (the API is on port 8080). This runs a production build served by nginx (`web/nginx.conf`: hashed assets cached for a year, the app shell revalidated on every load, gzip and security headers), without live reload; stop it with `docker compose down`, and add `-v` to wipe its data.

## Run locally for development

Requirements: Go 1.27 or newer, Node with pnpm, and Docker.

1. Start the dev database (Postgres on port 5435, disposable data):

   ```sh
   docker compose -f api/compose.yaml up -d --wait
   ```

2. Migrate the database and start the api. It reads `DATABASE_URL`, `CORS_ORIGIN`, `SERVER_HOST`, `SERVER_PORT` and `APP_ENV` from the environment, and from `api/.env` if that file exists. The dev values are in `api/.env.example`:

   ```sh
   set -a; . api/.env.example; set +a
   go -C api run . migrate
   go -C api run .
   ```

3. Start the web app. It reads `VITE_API_URL` (see `web/.env.example`):

   ```sh
   cp web/.env.example web/.env
   pnpm -C web install
   pnpm -C web dev
   ```

   Open http://localhost:5173.

The schema is made of the migrations in `api/database/migrations`; run `go -C api run . migrate` after a schema change. A database created before these migrations existed has to be recreated once: `docker compose -f api/compose.yaml down -v` for the dev database (`docker compose down -v` for the one-command stack), and a stop and start for the test database.

## Checks

GitHub Actions runs these on every pull request and on `main` (`.github/workflows/ci.yml`), except the macOS-only `visual.spec.ts`. That one runs on a macOS runner (`.github/workflows/visual.yml`) and compares screenshots with the baselines in `web/e2e/visual.spec.ts-snapshots`. Comparing and regenerating screenshots are read-only: they never write to the repository. Only a separate publisher job can write new baselines, and only on an explicit `update-visuals` label from a same-repo pull request or a manual run on a branch.

The Go integration tests and Playwright use a separate, disposable PostgreSQL server; neither uses the development `DATABASE_URL`. Each Go database test gets its own schema.

On a fresh machine, install the e2e browser first with `pnpm -C web exec playwright install chromium`.

```sh
docker compose -f api/compose.yaml up -d --wait test-db
export RTE_TEST_DATABASE_URL='postgres://rte_test:rte_test_password@127.0.0.1:5436/rte_test?sslmode=disable'

gofmt -l api
go -C api vet ./...
go -C api build ./...
go -C api test ./...

pnpm -C web lint
pnpm -C web typecheck
pnpm -C web test
pnpm -C web build
pnpm -C web e2e
```

The e2e suite uses Playwright. It starts its own api on port 8787 and web server on port 5183, and uses the test database on port 5436. The offline test serves a production build and reloads a previously opened lesson with the browser offline.

Stop just the test database with `docker compose -f api/compose.yaml stop test-db`.

## Third-party data

The stress marks use the CMU Pronouncing Dictionary (CMUdict), licensed BSD-2-Clause. `NOTICE` has the attribution.
