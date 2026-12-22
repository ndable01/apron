#!/usr/bin/env bash
# Deploys the supplier <-> centre exchange (relay/rooms.mjs) as its own Cloud Run service: no API key inside,
# and the photo relay is not touched. Exactly one instance, because rooms live in its memory.
# Usage: relay/deploy-rooms.sh [project] [region]
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="${1:-kluch-513609}"
REGION="${2:-europe-west4}"
SERVICE="apron-rooms"
GCLOUD="${GCLOUD:-$(command -v gcloud || echo "$HOME/apron-tools/google-cloud-sdk/bin/gcloud")}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/relay"
cp relay/rooms.mjs "$WORK/relay/"
cat > "$WORK/Dockerfile" <<'DOCKER'
FROM node:22-slim
WORKDIR /app
COPY relay/ relay/
ENV NODE_ENV=production
USER node
CMD ["node", "relay/rooms.mjs"]
DOCKER
"$GCLOUD" run deploy "$SERVICE" --source "$WORK" --project "$PROJECT" --region "$REGION" --allow-unauthenticated \
  --set-env-vars "^;^TRUST_PROXY=1;ALLOWED_ORIGINS=https://ndable01.github.io,http://localhost:8000" \
  --min-instances 0 --max-instances 1 --memory 512Mi --cpu 1 --concurrency 200 --timeout 30 --quiet
"$GCLOUD" run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(status.url)'
