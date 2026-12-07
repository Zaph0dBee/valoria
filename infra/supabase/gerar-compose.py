"""Gera infra/supabase/docker-compose.yml a partir da configuracao oficial do Supabase.

Uso: python3 gerar-compose.py <pasta docker/ oficial> > docker-compose.yml
Fonte fixada: github.com/supabase/supabase, commit fa9594b21317f6042c389014d7e797224ba734a9
Molde: o mesmo do Legacy Essence, sem Edge Functions (o Valoria nao usa).
"""
import sys

import yaml

oficial = yaml.safe_load(open(f"{sys.argv[1]}/docker-compose.yml", encoding="utf-8"))
servicos = oficial["services"]

# Fora do desenho: imagens, pooler (publicaria a porta do banco) e funcoes (sem uso)
for fora in ("imgproxy", "supavisor", "functions"):
    del servicos[fora]

for s in servicos.values():
    s.pop("container_name", None)  # o Dokploy nomeia; nomes fixos colidem entre pilhas
    s.pop("ports", None)  # nada publicado no host: o Traefik alcanca pela rede interna

storage = servicos["storage"]
del storage["depends_on"]["imgproxy"]
storage["environment"]["ENABLE_IMAGE_TRANSFORMATION"] = "false"
del storage["environment"]["IMGPROXY_URL"]
# dados em volumes nomeados: o Dokploy reclona o repositorio a cada deploy
storage["volumes"] = ["storage-data:/var/lib/storage"]

db = servicos["db"]
db["volumes"] = [
    v.replace("./volumes/db/data:/var/lib/postgresql/data:Z", "db-data:/var/lib/postgresql/data")
    for v in db["volumes"]
]

servicos["studio"]["volumes"] = ["snippets:/app/snippets"]
servicos["studio"]["environment"].pop("EDGE_FUNCTIONS_MANAGEMENT_FOLDER", None)
servicos["studio"]["environment"]["SITE_URL"] = "${SITE_URL}"

# E-mail de "esqueci minha senha" em portugues; o modelo e servido pelo app
servicos["auth"]["environment"]["GOTRUE_MAILER_SUBJECTS_RECOVERY"] = "Valoria: crie uma senha nova"
servicos["auth"]["environment"]["GOTRUE_MAILER_TEMPLATES_RECOVERY"] = "${SITE_URL}/emails/recuperar-senha"

# Realtime descobre o tenant pelo primeiro rotulo do nome do host
servicos["realtime"]["networks"] = {"default": {"aliases": ["realtime-dev.supabase-realtime"]}}

# So o gateway entra na rede do Traefik
gw = servicos["api-gw"]
gw["networks"]["dokploy-network"] = {}
rotas = {
    "traefik.enable": "${TRAEFIK_ENABLE:-true}",
    "traefik.docker.network": "dokploy-network",
    "traefik.http.services.valoria-api.loadbalancer.server.port": "8000",
}
for nome, entrada in (("web", "web"), ("websecure", "websecure")):
    r = f"traefik.http.routers.valoria-api-{nome}"
    rotas[f"{r}.rule"] = "Host(`${API_DOMAIN}`)"
    rotas[f"{r}.entrypoints"] = entrada
    rotas[f"{r}.service"] = "valoria-api"
rotas["traefik.http.routers.valoria-api-web.middlewares"] = "redirect-to-https@file"
rotas["traefik.http.routers.valoria-api-websecure.tls.certresolver"] = "letsencrypt"
gw["labels"] = rotas

saida = {
    "services": servicos,
    "networks": {"dokploy-network": {"external": True}},
    "volumes": {"db-data": None, "db-config": None, "storage-data": None, "snippets": None},
}
print("# GERADO por gerar-compose.py. Nao editar a mao.")
print(yaml.safe_dump(saida, sort_keys=False, width=1000, allow_unicode=True), end="")
