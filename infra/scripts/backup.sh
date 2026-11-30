#!/usr/bin/env bash
# Backup diario do Valoria na VPS: banco completo (pg_dump -Fc, inclui auth), arquivos do storage e
# copia dos segredos, num unico .tar.gz (modo 600). Guarda 14 dias.
# Os segredos vao junto porque sem JWT_SECRET/VAULT_ENC_KEY um banco restaurado nao serve.
set -euo pipefail
umask 077
export PATH="/usr/local/bin:/usr/bin:/bin"
ENVF="${ENVF:-$HOME/segredos/valoria-supabase.env}"
DESTINO="${DESTINO:-$HOME/valoria/backups}"
PREFIXO="${PREFIXO:-valoriafinancas}"
mkdir -p "$DESTINO"; chmod 700 "$DESTINO"
T="$(mktemp -d "$DESTINO/.tmp.XXXXXX")"
trap 'rm -rf "$T"' EXIT

container() { # container <servico>: exatamente um da pilha
  local id
  id="$(docker ps --filter "label=com.docker.compose.service=$1" --format '{{.ID}} {{.Label "com.docker.compose.project"}}' |
    awk -v p="$PREFIXO" 'index($2, p) == 1 {print $1}')"
  [ "$(printf '%s\n' "$id" | grep -c .)" = 1 ] || { echo "esperava um container '$1' de '$PREFIXO*'" >&2; return 1; }
  printf '%s' "$id"
}

db="$(container db)"
docker exec "$db" pg_dump -U supabase_admin -d postgres -Fc --no-owner >"$T/banco.dump"
# confere que o dump e legivel e tem as tabelas do app
docker exec -i "$db" pg_restore -l <"$T/banco.dump" >"$T/lista.txt"
grep -q 'TABLE public financial_profiles' "$T/lista.txt"
docker exec "$(container storage)" tar -C /var/lib/storage -czf - . >"$T/arquivos.tar.gz"
cp "$ENVF" "$T/segredos.env"

saida="$DESTINO/valoria-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -C "$T" -czf "$saida.parcial" .
mv "$saida.parcial" "$saida"
# so apaga os antigos depois de um backup novo completo
find "$DESTINO" -maxdepth 1 -name 'valoria-*.tar.gz' -mtime +13 -delete

KUMA="$HOME/segredos/valoria-kuma.url"
if [ -s "$KUMA" ]; then curl -fsS --max-time 20 -o /dev/null -K <(printf 'url = "%s"\n' "$(cat "$KUMA")") || echo "aviso: monitor nao respondeu"; fi
echo "$(date '+%F %T') backup ok: $saida ($(du -h "$saida" | cut -f1))"
