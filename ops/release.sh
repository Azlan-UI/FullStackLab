#!/usr/bin/env bash
# Promotes one immutable image. IMAGE must be a digest (or an image ID in a local rehearsal).
set -euo pipefail
: "${IMAGE:?provide an immutable image reference}"
: "${RELEASE_DIR:?private path on release host}"
project=${PROJECT:-parallax}
edge=http://127.0.0.1:${EDGE_PORT:-8080}
mkdir -p "$RELEASE_DIR"
[ -f "$RELEASE_DIR/.env" ] && cp "$RELEASE_DIR/.env" .env
previous=$(cat "$RELEASE_DIR/active" 2>/dev/null || true)
note() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "$RELEASE_DIR/record"; }
launch() {
  export IMAGE="$1"
  docker compose -p "$project" up -d --no-build --wait --wait-timeout "${WAIT:-150}" db cache || return 1
  docker compose -p "$project" run --rm migrate || return 1
  docker compose -p "$project" up -d --no-build --wait --wait-timeout "${WAIT:-150}" || return 1
  curl -fsS --retry 5 --retry-connrefused "$edge/health" || return 1
  BASE_URL="$edge" node --env-file=.env scripts/rehearsal.cjs || return 1
}
case "$IMAGE" in *@sha256:*) docker pull "$IMAGE" ;; esac
wanted="$IMAGE"
if launch "$wanted"; then
  printf '%s\n' "$wanted" > "$RELEASE_DIR/active"
  note "released $wanted"
else
  note "failed $wanted"
  if [ -n "$previous" ]; then launch "$previous" && note "rolled back to $previous"; fi
  exit 1
fi
