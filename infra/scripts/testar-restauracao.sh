#!/usr/bin/env bash
# Restaura o ultimo backup num Postgres temporario e mostra contagens. Nao toca na pilha de verdade.
# Erros de extensoes/roles do Supabase (inexistentes no Postgres puro) sao esperados e ignorados.
set -euo pipefail
umask 077
DESTINO="${DESTINO:-$HOME/valoria/backups}"
ULTIMO="$(ls -1t "$DESTINO"/valoria-*.tar.gz | head -1)"
T="$(mktemp -d)"; N="valoria-teste-restauracao-$$"
trap 'docker rm -f "$N" >/dev/null 2>&1 || true; rm -rf "$T"' EXIT
tar -C "$T" -xzf "$ULTIMO"
docker run -d --name "$N" -e POSTGRES_PASSWORD=teste postgres:17-alpine >/dev/null
until docker exec "$N" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done; sleep 2
docker exec "$N" psql -U postgres -c 'create role supabase_admin; create role authenticated; create role anon; create role service_role; create role authenticator; create role supabase_auth_admin; create role supabase_storage_admin; create role dashboard_user; create role pgbouncer; create schema extensions; create extension "uuid-ossp" schema extensions; create extension pgcrypto schema extensions;' >/dev/null
docker exec -i "$N" pg_restore -U postgres -d postgres --no-owner --no-privileges <"$T/banco.dump" 2>"$T/erros.txt" || true
echo "backup: $ULTIMO"
for t in auth.users public.profiles public.financial_profiles public.categories public.transactions; do
  echo "$t: $(docker exec "$N" psql -U postgres -At -c "select count(*) from $t")"
done
echo "erros ignorados do pg_restore: $(grep -c . "$T/erros.txt" || true)"
