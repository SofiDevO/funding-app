#!/usr/bin/env bash
# Starts the local Piper TTS service (builds the image on first run).
# Run it before testing alerts or going live; stop it afterwards with stop.sh.
set -euo pipefail

cd "$(dirname "$0")"
BIND_IP="${BIND_IP:-192.168.100.50}"
export BIND_IP

docker compose up -d --build

echo "Esperando a Piper en http://${BIND_IP}:5001/health ..."
for _ in $(seq 1 30); do
  if curl -fsS "http://${BIND_IP}:5001/health" >/dev/null 2>&1; then
    echo "Piper listo en http://${BIND_IP}:5001/tts"
    exit 0
  fi
  sleep 2
done

echo "Piper no respondió a tiempo. Revisa los logs: docker logs piper-tts" >&2
exit 1
