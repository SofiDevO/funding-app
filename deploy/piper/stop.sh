#!/usr/bin/env bash
# Stops and removes the Piper TTS container. The built image (with the voice
# model) stays in Docker, so the next start.sh is fast.
set -euo pipefail

cd "$(dirname "$0")"

docker compose down
echo "Piper apagado."
