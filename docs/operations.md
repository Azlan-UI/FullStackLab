# Operations guide

## What runs

NGINX is the only public door to the console. It shares requests between `east` and `west`. Both use one PostgreSQL and one Redis, which publish no port. `migrate` runs once before the replicas start. Replicas never migrate.

`/metrics` answers only inside the network. The edge returns 404 for it.

## Health

| Check | Healthy |
| --- | --- |
| `curl -i http://127.0.0.1:8080/health` several times | 200, and `X-Node` shows `east` and `west` |
| `docker compose -p parallax ps` | both replicas healthy |
| Grafana, board Parallax | both lines at 1 in Service health |

`/health` needs PostgreSQL, because no decision can be taken without it. It does not need Redis.

Logs are one JSON object a line with time, request, node, release, actor, show, action, version and outcome. Follow one request across replicas with its `X-Request-Id`:

```bash
docker compose -p parallax logs east west | grep <request id>
```

## Alerts

| Alert | Rule and window | Evidence | First response | Recovered when |
| --- | --- | --- | --- | --- |
| RedundancyLost | fewer than 2 replicas up for 20 s | `up` by replica, `docker compose ps`, last logs | `docker compose -p parallax up -d --no-build --wait east west`, then read why it stopped. Leave the healthy replica alone | both up for a minute and both names appear in `X-Node` |
| PerformerExperienceDegraded | p95 above 500 ms, or 5xx above 1 %, for 1 min | latency, failures, cache ratio, `pg_stat_activity` | check `/health`. 503 means PostgreSQL, otherwise Redis or the calculation workers | p95 below 500 ms and failures below 1 % for five minutes |

To trigger the first one: `docker compose -p parallax stop west`.

## When something is down

| Failure | What users see | What to do |
| --- | --- | --- |
| Redis | the same answers, slower, `X-Cache: bypass` | restart it. Nothing was lost, it holds only derived answers |
| PostgreSQL | 503 `DATABASE_UNAVAILABLE`, which says it does not mean the show is unopened. An unopened show is a 200 with phase Dark and version 0 | restore PostgreSQL. Never let anyone start a replacement show |
| One replica | nothing. NGINX uses the other | see the alert |
| A held row | 503 `BUSY` after three seconds. Other shows continue | retry with the same key |

## Resuming an interrupted performance

Suppose every process stops after the director queued a target and before the operator recorded it.

1. The `decision` table already holds the pending version, so nothing is rebuilt from memory or Redis.
2. Only the **operator** can go on. The pending phase accepts `record` and nothing else, because only the operator saw whether a cube stalled.
3. If the director repeats the queue request with the same key, the original answer comes back with `X-Replayed: true` and no row is added. With a new key it gets 409, because the version has moved on.
4. The score, the model identity and the ordered commands are enough to rebuild the show. Pose, energy, loss, phase, wall and plan are all derived. Snapshots are kept to expose a difference, not as the source.

`evidence/recovery-drill.txt` section 3 shows this on the running stack.

## Backup, restore and replay

```bash
docker compose -p parallax exec -T db pg_dump -U stage -d stage -Fc > parallax.dump
```

`scripts/recovery-drill.cjs` restores such a dump into a separate PostgreSQL container, exports each journal from it, replays it with the verifier's rules, and compares it with the live journal.

## Release

`ops/release.sh` takes an immutable image, starts the database and cache, runs the migration, starts the replicas, then plays a whole show through the edge. Only then does it write the image to `$RELEASE_DIR/active`. On any failure it launches the previous image. Migrations only add, so the previous image still runs on the new schema.

```bash
IMAGE=ghcr.io/azlan-ui/fullstacklab@sha256:<digest> RELEASE_DIR=/srv/parallax bash ops/release.sh
```

`RELEASE_DIR/.env` holds the private settings of that host and is never committed.

## Two environments

| Environment | Score | How |
| --- | --- | --- |
| premiere | The Twins (orbit) | `SCORE=orbit`, project `parallax`, port 8080 |
| encore | The Ferryman (tide) | `SCORE=tide EDGE_PORT=8081 PROMETHEUS_PORT=9091 GRAFANA_PORT=3101 docker compose -p parallax-encore up -d --no-build --wait` |
