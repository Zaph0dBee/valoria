#!/usr/bin/env bash
# Cria ~/segredos/valoria-supabase.env (uma unica vez; nunca sobrescreve).
# Uso: gerar-segredos.sh <pasta docker/ oficial> [dominio-api] [dominio-app]
set -euo pipefail
umask 077
OFICIAL="$1"
API="${2:-api-valoria.srv.arvanolix.tech}"
APP="${3:-app-valoria.srv.arvanolix.tech}"
DEST="$HOME/segredos/valoria-supabase.env"
[ ! -e "$DEST" ] || { echo "ja existe: $DEST (nada alterado)"; exit 0; }

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
cp "$OFICIAL/.env.example" "$T/.env"
(cd "$T" && sh "$OFICIAL/utils/generate-keys.sh" --update-env >/dev/null)

definir() { # definir CHAVE valor
  grep -q "^$1=" "$T/.env" || echo "$1=" >>"$T/.env"
  sed -i "s|^$1=.*|$1=$2|" "$T/.env"
}
definir API_DOMAIN "$API"
definir SUPABASE_PUBLIC_URL "https://$API"
definir API_EXTERNAL_URL "https://$API/auth/v1"
definir SITE_URL "https://$APP"
definir DASHBOARD_USERNAME valoria
definir DASHBOARD_PASSWORD "Va$(openssl rand -hex 16)"
# Cadastro aberto (o app tem cadastro proprio). Confirmacao por e-mail fica desligada ate haver SMTP.
definir DISABLE_SIGNUP false
definir ENABLE_EMAIL_SIGNUP true
definir ENABLE_EMAIL_AUTOCONFIRM true
definir ENABLE_PHONE_SIGNUP false
definir ENABLE_PHONE_AUTOCONFIRM false
definir ENABLE_ANONYMOUS_USERS false
definir STUDIO_DEFAULT_PROJECT "Valoria Financas - Prod"
definir STUDIO_DEFAULT_ORGANIZATION arvanolix
definir TRAEFIK_ENABLE true
for vazia in SUPABASE_PUBLISHABLE_KEY SUPABASE_SECRET_KEY JWT_KEYS JWT_JWKS ANON_KEY_ASYMMETRIC \
  SERVICE_ROLE_KEY_ASYMMETRIC OPENAI_API_KEY; do
  definir "$vazia" ""
done

grep -vE '^[[:space:]]*(#|$)|^(COMPOSE_FILE|MINIO_|LOGFLARE_|GOOGLE_|PROXY_DOMAIN|CERTBOT_|KONG_|DOCKER_SOCKET|API_GW_)' "$T/.env" >"$DEST"
chmod 600 "$DEST"
echo "criado: $DEST ($(wc -l <"$DEST") variaveis)"
