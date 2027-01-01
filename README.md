# road-to-english

A web app for daily English practice, built for Vietnamese speakers.

- Lesson library: 48 lessons from A1 to B2, eight of them dialogues whose two speakers get different voices when the device has several. Listen to each sentence in your browser's voice and shadow it, with optional Vietnamese translation and a pronunciation check.
- A learning path in each lesson, with steps you can open in any order: listen to the whole lesson without the text and answer one question about it, dictation, fill in the blank, shadow, recall each sentence from its Vietnamese, then speak freely about your own life. Free-speaking takes are not scored and stay in the page's memory. Your own lessons have no Vietnamese, question or prompt, so they skip recall and free speaking.
- Practised and mastered are counted apart: a lesson is practised once you have tried every sentence, and a sentence is mastered when you recall it again on a later day. Sentences you miss in dictation or fill in the blank go to review.
- Learn mode (Shadow Gate): in guided shadowing, each word you say is scored clear, close or missed, and the next sentence unlocks at 70 points and never with a negative word missing or added ("can" for "can't"), with three skips per lesson and keyboard shortcuts.
- A recording is drawn as a waveform and scored by its sound: your pace against the lesson's target, and long pauses mid-sentence.
- A "How it works" page at `#/about`.
- Import your own text as a lesson, or paste a YouTube link and its transcript to shadow along with the video, captioned with the clip that played. The library lessons have no video.
- Installable as an app (web app manifest and service worker, production builds only). Once installed or visited, it opens offline, with the library lessons you have already opened.
- Save words and sentences as cards and review them with spaced repetition. Once a library card is learned, review shows the Vietnamese and asks you for the English.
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

### Back up and restore the server

Write the whole database to a file:

```sh
docker compose exec -T db pg_dump -U rte -d rte > backup.sql
```

Restore it, which replaces everything in the database:

```sh
tail -n 10 backup.sql | grep -x -e '-- PostgreSQL database dump complete' &&
docker compose up -d --wait db &&
docker compose cp backup.sql db:/tmp/backup.sql &&
docker compose stop api &&
docker compose exec -T db psql -U rte -d rte -v ON_ERROR_STOP=1 --single-transaction -c 'DROP SCHEMA public CASCADE' -c 'CREATE SCHEMA public' -f /tmp/backup.sql -c 'DELETE FROM public.sync_epochs' &&
docker compose exec -T db rm /tmp/backup.sql &&
docker compose up -d
```

The first line stops if the file was cut short, which psql would restore without an error; psql reads a copy inside the container for the same reason, as a broken pipe looks like the end of the file. If the restore itself fails, the database stays as it was; `docker compose up -d` starts the api again.

Keep the `DELETE`, and keep the api stopped until it has run. It gives every account a new sync epoch, which tells each device that the server lost data: the device then sends all its cards again. Without it, devices delete the cards saved after the backup. The last `up` also applies the migrations the backup predates.

Sign-ins go back to the backup too: a learner who signed in after it has to sign in again before their device syncs, and a sign-out made after it is undone. An account created after the backup is gone, and its devices can't sync to a new one, so those learners keep their data only on the device and in backup files.

## Run locally for development

Requirements: Go 1.27 or newer, Node 24 or newer with pnpm, and Docker.

1. Start the dev database (Postgres on port 5435, disposable data):

   ```sh
   docker compose -f api/compose.yaml up -d --wait
   ```

2. Migrate the database and start the api. It reads `DATABASE_URL`, `CORS_ORIGIN`, `SERVER_HOST`, `SERVER_PORT`, `APP_ENV`, `TRUSTED_PROXIES` and `SESSION_SECURE_COOKIE` from the environment, and from `api/.env` if that file exists. The dev values are in `api/.env.example`:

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

The schema is made of the migrations in `api/database/migrations`; run `go -C api run . migrate` after a schema change.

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
