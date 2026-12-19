#!/bin/sh
# FlowDesk API container entrypoint:
#   1. ensure a JWT secret exists (ephemeral random one if none was provided)
#   2. apply migrations (idempotent; retried while the database comes up)
#   3. seed demo data according to SEED_MODE
#   4. exec the API so it receives SIGTERM directly (graceful shutdown)
set -eu

log() { echo "[entrypoint] $*"; }

# --- 1. JWT secret ---------------------------------------------------------
if [ -z "${JWT_SECRET:-}" ]; then
  JWT_SECRET="$(node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64'))")"
  export JWT_SECRET
  log "JWT_SECRET not set: generated an ephemeral random secret."
  log "Sessions will not survive a container restart. Set JWT_SECRET to persist them."
fi

# --- 2. Migrations ---------------------------------------------------------
attempt=1
max_attempts="${MIGRATE_MAX_ATTEMPTS:-10}"
until ./node_modules/.bin/prisma migrate deploy; do
  if [ "$attempt" -ge "$max_attempts" ]; then
    log "Migrations failed after ${attempt} attempts; exiting."
    exit 1
  fi
  log "Migration attempt ${attempt} failed; retrying in 3s..."
  attempt=$((attempt + 1))
  sleep 3
done

# --- 3. Seed ---------------------------------------------------------------
# SEED_MODE:
#   if-empty (default) seed only when the database has no users, so restarts
#                      keep data created during a demo
#   always             re-seed on every start (resets demo data to a known state)
#   never              skip seeding
SEED_MODE="${SEED_MODE:-if-empty}"
case "$SEED_MODE" in
  always)
    log "SEED_MODE=always: seeding demo data..."
    node dist/seed.js
    ;;
  if-empty)
    user_count="$(node -e "
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      p.user.count()
        .then((n) => { process.stdout.write(String(n)); return p.\$disconnect(); })
        .catch((e) => { console.error(e.message); process.exit(1); });
    ")"
    if [ "$user_count" = "0" ]; then
      log "Empty database: seeding demo data..."
      node dist/seed.js
    else
      log "Database already has ${user_count} users: skipping seed (SEED_MODE=if-empty)."
    fi
    ;;
  never)
    log "SEED_MODE=never: skipping seed."
    ;;
  *)
    log "Unknown SEED_MODE '${SEED_MODE}' (expected if-empty|always|never)."
    exit 1
    ;;
esac

# --- 4. Start --------------------------------------------------------------
log "Starting FlowDesk API..."
exec node dist/main.js
