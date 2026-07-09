#!/usr/bin/env sh
set -eu

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)"
DEFAULT_ENV_FILE="$ROOT_DIR/apps/e2e/.env.e2e"
FALLBACK_ENV_FILE="$ROOT_DIR/apps/e2e/.env.e2e.example"
ENV_FILE="${E2E_ENV_FILE:-$DEFAULT_ENV_FILE}"

if [ ! -f "$ENV_FILE" ]; then
  ENV_FILE="$FALLBACK_ENV_FILE"
fi

set -a
. "$ENV_FILE"
set +a

cd "$ROOT_DIR"

case "${1:-prepare}" in
  prepare)
    pnpm --filter @volunteerfleet/server db:ensure
    pnpm --filter @volunteerfleet/server db:reset:e2e
    pnpm --filter @volunteerfleet/server db:migrate
    pnpm --filter @volunteerfleet/server db:seed
    pnpm --filter @volunteerfleet/server s3:ensure-bucket
    ;;
  test)
    pnpm --filter @volunteerfleet/e2e test
    ;;
  *)
    echo "Usage: $0 [prepare|test]" >&2
    exit 2
    ;;
esac
