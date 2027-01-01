# Parallax: The Fourth Shadow

A rehearsal console for a shadow sculpture. Two to four magnetic cubes move through an 18 cell tower. Three audiences must see exact silhouettes at each cue, while a light sensitive salt wall keeps one beat of memory and must never show the seal. One cube may stall once. The console finds a plan that survives every permitted stall, records what really happened, and proves it afterwards.

- **Live site:** https://full-stack-lab-seven.vercel.app
- **Repository:** https://github.com/Azlan-UI/FullStackLab

| Desk | Sign in | Access phrase on the live demo | May do |
| --- | --- | --- | --- |
| Choreography | `director` | `director-local` | save scores, create and open shows, queue, submit, accept concessions |
| Playback | `operator` | `operator-local` | record what the cubes really did |
| Publication | `critic` | `critic-local` | verify and publish |

These phrases are for the public demo only. Compose generates private ones.

## Features

- **Stage:** both tower levels, four projections, beat timeline, step, replay, planned against realised pose, salt wall evidence, and a private preview of any target and outcome.
- **Score editor:** validation that names every bad field, placements for each cue, feasibility, proof of impossibility, and the smallest concession beside the submitted script.
- **Policy:** every outcome of the preferred move expanded to the curtain call, every possible instruction with the reason it is refused, a fixed sequence, a director who chases the next cue, and a second lighting model.
- **Journal:** every decision, a recalculated critic's report, export and print.
- **Caretaker studio** and **lighting laboratory** as separate pages.

Addresses can be shared. `/show/premiere/stage?at=5` opens version 5 and stays there.

## Stack

React 19, Redux Toolkit and React Router, built by Vite. NestJS 11 with TypeORM on PostgreSQL 17, Redis 7 for versioned reads, worker threads for the calculation. Docker Compose with NGINX, Prometheus and Grafana. The live demo runs the same build on Vercel with Neon PostgreSQL and no Redis, where every read reports `X-Cache: bypass`.

## Run it with Docker (two replicas)

```bash
npm ci
```
```bash
node scripts/setup.cjs
```
```bash
docker build -t parallax:local . && docker compose -p parallax up -d --no-build --wait
```

Console: http://127.0.0.1:8080. Prometheus: http://127.0.0.1:9090. Grafana: http://127.0.0.1:3100 (user `admin`). The generated phrases are in `.env`. `SCORE=tide` in `.env` makes The Ferryman the default score for a second environment.

```bash
BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/rehearsal.cjs
```

## Run it without Docker

Needs Node 22 and PostgreSQL. Put `DATABASE_URL`, `JWT_SECRET` (32 characters or more), `DIRECTOR_PASSWORD`, `OPERATOR_PASSWORD` and `CRITIC_PASSWORD` in `.env`. `REDIS_URL` is optional.

```bash
npm ci && npm run build && node --env-file=.env dist/migrate.js && node --env-file=.env dist/main.js
```

## Commands

| Command | Purpose |
| --- | --- |
| `npm test` | 33 engine tests and 21 API tests on real PostgreSQL and Redis |
| `npm run test:browser` | 5 browser journeys |
| `npm run train`, `npm run evaluate` | repeat the lighting experiment, compare offline and deployed predictions |
| `npm run field -- data/premiere.json <show>` | play a command file through the three desks |
| `npm run replay -- <journal.json> [version]` | rebuild a show from an exported journal and name the first divergence |
| `BASE_URL=<site> node scripts/challenge.cjs [seed]` | unseen scores, stalls and bad commands, checked independently |
| `npm run verify -- <score> <model> <certificate>` | check a certificate with the separate verifier |
| `node scripts/certify.cjs` | write and check the certificates in `evidence/certificates` |
| `npm run load -- healthy 2026` or `interrupted 2026` | seeded load |
| `node scripts/recovery-drill.cjs` | cache, outage, interruption and backup drill |
| `node scripts/database-drill.cjs <scratch url>` | upgrade, locking and query plan drill |

## API

All routes except `/health` and `/login` need a session, as an `HttpOnly` cookie or a bearer token. Errors share one shape: `{statusCode, error, message, request}`. 400 is a malformed request, 401 no valid session, 403 the wrong desk, 409 a refusal by the rules, the version or the key, and 503 a busy or absent database.

| Route | Purpose |
| --- | --- |
| `POST /login`, `POST /api/logout`, `GET /api/session` | session |
| `GET /api/score?show=`, `GET /api/scores`, `POST /api/scores` | read and save scores |
| `POST /api/scores/validate`, `/analyse`, `/concession`, `/certificate` | private analysis, stores nothing |
| `POST /api/concessions/accept` | new score revision and a linked show |
| `GET /api/shows`, `POST /api/shows` | list and create |
| `GET /api/show/:id?at=` | live state, or any recorded version |
| `GET /api/show/:id/plan`, `/analysis`, `/branch` | preferred policy, all instructions, one branch |
| `POST /api/show/:id/check`, `POST /api/preview` | private preview |
| `POST /api/show/:id` | the command: `open`, `queue`, `record`, `submit`, `publish` |
| `GET /api/show/:id/events`, `/journal`, `/certificate`, `/report` | evidence |
| `GET /api/models`, `POST /api/models`, `GET /api/evaluation`, `POST /api/visibility` | lighting |

A command carries its own `key` and the `version` the sender saw. Repeating a key returns the original answer. The same key with other content is refused.

The Postman collection `ops/Parallax.postman_collection.json` runs top to bottom with 45 checks.

## Schema

| Table | Holds |
| --- | --- |
| `score`, `model` | immutable bodies named by the hash of their content, `score.parent_id` links a revision |
| `show` | current state, `score_id`, `model_id`, `parent_show`. Frozen once published |
| `decision` | one row per accepted command: actor, key, command, snapshot, original response, request. Unique on `(show, version)` and `(show, key)`. A trigger refuses UPDATE and DELETE |
| `revoked_session` | signed out sessions, so every replica refuses them |

## Documents

[Operations guide](docs/operations.md), [decisions](docs/decisions), [baseline defects](docs/baseline-fixes.md), [Matinee dispute](docs/matinee-dispute.md), [critic's report](docs/critics-report.md), [incident report](docs/incident-report.md), [release record](docs/release-record.md), [definition of done](docs/definition-of-done.md), [work and AI record](docs/work-record.md), [evidence](evidence).

## Known limits

- Vercel runs one service, not two replicas. Redis, NGINX, Prometheus and Grafana run only under Compose.
- `npm audit` reports three moderate findings in `glob` and `minimatch` under TypeORM 0.3. The fix is a breaking TypeORM 1 upgrade. They concern file patterns, which this service never takes from a user.
