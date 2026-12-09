#!/usr/bin/env bash
# stripe:listen - reenvia los webhooks de Stripe al servidor local (localhost:4321).
#
# Uso:
#   pnpm stripe:listen
#   STRIPE_WEBHOOK_PORT=4324 pnpm stripe:listen  # si Astro eligio otro puerto
#
# Requisitos:
#   - Stripe CLI instalado.
#   - .dev.vars con STRIPE_SECRET_KEY (modo test).
#
# Linux / macOS: este script (bash) funciona tal cual.
#
# Windows:
#   El comando original usa grep, cut y sustitucion de shell POSIX, que no
#   existen en cmd.exe ni en PowerShell. Opciones:
#     1. Ejecutar desde WSL o Git Bash (recomendado).
#     2. En PowerShell, leer la key del archivo y pasarla a mano:
#          $key = (Select-String -Path .dev.vars -Pattern '^STRIPE_SECRET_KEY=').Line -replace '^STRIPE_SECRET_KEY=', ''
#          stripe listen --api-key $key --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed --forward-to localhost:4321/api/webhooks/stripe
#
# Eventos: solo los que maneja src/api/routes/webhooks.ts. Las versiones nuevas
# del CLI exigen --events, --all-snapshot o --all-thin (sin uno de ellos falla
# con "must specify events to forward").

set -euo pipefail

# .dev.vars may store the value quoted (`STRIPE_SECRET_KEY="sk_test_..."`).
# Strip quotes and whitespace: the Stripe CLI rejects a key with literal quotes
# ("the CLI only supports using a secret or restricted key").
API_KEY=$(grep -m1 '^STRIPE_SECRET_KEY=' .dev.vars | cut -d= -f2- | tr -d "\"'[:space:]")
FORWARD_PORT="${STRIPE_WEBHOOK_PORT:-4321}"

stripe listen \
  --api-key "$API_KEY" \
  --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed \
  --forward-to "localhost:${FORWARD_PORT}/api/webhooks/stripe"
