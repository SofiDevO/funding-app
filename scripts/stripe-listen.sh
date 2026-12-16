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
# OJO: `stripe listen` genera un webhook signing secret NUEVO en cada
# sesion y lo imprime al arrancar ("Your webhook signing secret is
# whsec_..."). El Worker verifica la firma contra STRIPE_WEBHOOK_SECRET
# de .dev.vars, asi que si ese valor no es el de ESTA sesion el webhook
# responde 401 y los pedidos quedan en pending (thank-you -> 404).
# Por eso este script captura el secreto de la salida y lo escribe en
# .dev.vars al arrancar. Si astro dev ya estaba corriendo, reinicialo
# despues de lanzar stripe:listen para que cargue el secreto nuevo.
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
DEV_VARS=".dev.vars"
API_KEY=$(grep -m1 '^STRIPE_SECRET_KEY=' "$DEV_VARS" | cut -d= -f2- | tr -d "\"'[:space:]")
FORWARD_PORT="${STRIPE_WEBHOOK_PORT:-4321}"

# Forward the CLI output untouched, but capture the ephemeral signing
# secret from its startup line and sync it into .dev.vars (only the
# first match matters; the body of events never contains a whsec_).
stripe listen \
  --api-key "$API_KEY" \
  --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed \
  --forward-to "localhost:${FORWARD_PORT}/api/webhooks/stripe" 2>&1 \
  | while IFS= read -r line; do
      printf '%s\n' "$line"
      if [[ "$line" =~ (whsec_[A-Za-z0-9]+) ]]; then
        SECRET="${BASH_REMATCH[1]}"
        if grep -q '^STRIPE_WEBHOOK_SECRET=' "$DEV_VARS"; then
          sed -i "s|^STRIPE_WEBHOOK_SECRET=.*|STRIPE_WEBHOOK_SECRET=${SECRET}|" "$DEV_VARS"
        else
          printf '\nSTRIPE_WEBHOOK_SECRET=%s\n' "$SECRET" >>"$DEV_VARS"
        fi
        echo "[stripe:listen] .dev.vars actualizado: STRIPE_WEBHOOK_SECRET=${SECRET}"
        echo "[stripe:listen] Si astro dev ya estaba corriendo, reinicialo ahora (antes de pagar) para que cargue este secreto."
      fi
    done
