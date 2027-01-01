#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_ROOT="/srv/storage/RPJOAO/backups"
EXPECTED_SHA=""
MODE="dry-run"
OFFSITE_BACKUP_VERIFIED=0
BACKUP_SET=""
BACKUP_RELEASE=""
ROLLBACK=0

usage() {
  cat <<'EOF'
Uso:
  scripts/deploy-server.sh --expected-sha <SHA> [--dry-run]
  scripts/deploy-server.sh --expected-sha <SHA> --backup-only
  scripts/deploy-server.sh --expected-sha <SHA> --apply --backup-set <UTCSTAMP> --offsite-backup-verified
  scripts/deploy-server.sh --expected-sha <SHA> --apply --rollback --backup-release <TAG> --backup-set <UTCSTAMP> --offsite-backup-verified

O modo padrão apenas valida pré-condições. --backup-only cria um conjunto
atômico com banco, uploads e dados de regras. --apply exige uma cópia externa
verificada pelo operador e cria outro backup local antes de atualizar a API.
EOF
}

fail() {
  printf 'Erro: %s\n' "$1" >&2
  exit 1
}

while (($#)); do
  case "$1" in
    --expected-sha)
      (($# >= 2)) || fail "faltou o valor de --expected-sha"
      EXPECTED_SHA="$2"
      shift 2
      ;;
    --backup-set)
      (($# >= 2)) || fail "faltou o UTCSTAMP de --backup-set"
      BACKUP_SET="$2"
      shift 2
      ;;
    --backup-release)
      (($# >= 2)) || fail "faltou a tag de --backup-release"
      BACKUP_RELEASE="$2"
      shift 2
      ;;
    --apply)
      MODE="apply"
      shift
      ;;
    --backup-only)
      MODE="backup"
      shift
      ;;
    --rollback)
      ROLLBACK=1
      shift
      ;;
    --offsite-backup-verified)
      OFFSITE_BACKUP_VERIFIED=1
      shift
      ;;
    --dry-run)
      MODE="dry-run"
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      fail "argumento desconhecido: $1 (use --help)"
      ;;
  esac
done

[[ "$EXPECTED_SHA" =~ ^[0-9a-fA-F]{40}$ ]] || fail "informe --expected-sha com o SHA completo de 40 caracteres"
(( ROLLBACK == 0 || MODE == "apply" )) || fail "--rollback só pode ser usado com --apply"
HEAD_SHA="$(git -C "$ROOT" rev-parse HEAD)"
[[ "$HEAD_SHA" == "$EXPECTED_SHA" ]] || fail "HEAD não corresponde ao SHA aprovado informado"

RELEASE_TAG="$(git -C "$ROOT" describe --tags --exact-match "$HEAD_SHA" 2>/dev/null || true)"
[[ "$RELEASE_TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "HEAD precisa apontar para uma release SemVer tagueada"
if (( ROLLBACK == 1 )); then
  [[ "$BACKUP_RELEASE" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "rollback exige --backup-release com a tag do conjunto externo"
else
  [[ -z "$BACKUP_RELEASE" || "$BACKUP_RELEASE" == "$RELEASE_TAG" ]] || fail "--backup-release só pode diferir da tag alvo durante rollback"
  BACKUP_RELEASE="$RELEASE_TAG"
fi

DIRTY_RUNTIME="$(git -C "$ROOT" status --porcelain --untracked-files=all -- Dockerfile compose.yaml api web)"
[[ -z "$DIRTY_RUNTIME" ]] || fail "há alterações não publicadas em Dockerfile, compose.yaml, api/ ou web/"

[[ -f "$ROOT/.env" ]] || fail "arquivo .env ausente"
ENV_MODE="$(stat -c '%a' "$ROOT/.env")"
ENV_MODE_BITS=$((8#$ENV_MODE))
(( (ENV_MODE_BITS & 077) == 0 )) || fail ".env precisa ser legível somente pelo proprietário (por exemplo, modo 600)"
if grep -Eq '^[[:space:]]*(export[[:space:]]+)?TS_AUTHKEY[[:space:]]*[:=]' "$ROOT/.env"; then
  fail "TS_AUTHKEY deve ficar somente em /srv/storage/RPJOAO/secrets/funnel.env, nunca no .env da aplicação"
fi
FUNNEL_SECRET_DIR="/srv/storage/RPJOAO/secrets"
FUNNEL_ENV_FILE="$FUNNEL_SECRET_DIR/funnel.env"
if [[ -e "$FUNNEL_ENV_FILE" ]]; then
  [[ -f "$FUNNEL_ENV_FILE" && ! -L "$FUNNEL_ENV_FILE" ]] || fail "funnel.env precisa ser um arquivo regular, não um link simbólico"
  FUNNEL_DIR_MODE="$(stat -c '%a' "$FUNNEL_SECRET_DIR")"
  FUNNEL_DIR_MODE_BITS=$((8#$FUNNEL_DIR_MODE))
  (( (FUNNEL_DIR_MODE_BITS & 077) == 0 )) || fail "o diretório de segredos do Funnel precisa ser restrito ao proprietário (por exemplo, modo 700)"
  FUNNEL_ENV_MODE="$(stat -c '%a' "$FUNNEL_ENV_FILE")"
  FUNNEL_ENV_MODE_BITS=$((8#$FUNNEL_ENV_MODE))
  (( (FUNNEL_ENV_MODE_BITS & 077) == 0 )) || fail "funnel.env precisa ser legível somente pelo proprietário (por exemplo, modo 600)"
fi

findmnt --mountpoint /srv/storage >/dev/null 2>&1 || fail "/srv/storage não está montado"
STORAGE_SOURCE="$(findmnt -n -o SOURCE --mountpoint /srv/storage)"
STORAGE_FS="$(findmnt -n -o FSTYPE --mountpoint /srv/storage)"
STORAGE_UUID="$(sudo -n blkid -s UUID -o value "$STORAGE_SOURCE")"
STORAGE_PARENT="$(lsblk -no PKNAME "$STORAGE_SOURCE" | tr -d '\r')"
[[ "$STORAGE_PARENT" =~ ^[[:alnum:]_-]+$ ]] || fail "não foi possível identificar o disco pai de /srv/storage"
STORAGE_MODEL="$(lsblk -dn -o MODEL "/dev/$STORAGE_PARENT" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
EXPECTED_STORAGE_MODEL="ST1000LM048-2E71"
EXPECTED_STORAGE_UUID="c36d5da7-6a1d-45e3-96fc-dbf3fdf02cc2"
[[ "$STORAGE_FS" == "ext4" ]] || fail "/srv/storage precisa estar no ext4 existente"
[[ "$STORAGE_MODEL" == "$EXPECTED_STORAGE_MODEL" ]] || fail "o modelo do disco em /srv/storage não corresponde ao HDD esperado"
[[ "$STORAGE_UUID" == "$EXPECTED_STORAGE_UUID" ]] || fail "o UUID de /srv/storage não corresponde ao HDD esperado"
[[ -d "$BACKUP_ROOT" && -w "$BACKUP_ROOT" ]] || fail "diretório de backup ausente ou sem permissão de escrita"

COMPOSE=(sudo -n docker compose --project-directory "$ROOT" -f "$ROOT/compose.yaml")
API_CONTAINER="rpjoao-api-1"
DB_CONTAINER="rpjoao-db-1"
EXPECTED_UPLOADS_DIR="/srv/storage/RPJOAO/uploads"
EXPECTED_RULE_DATA_DIR="/srv/storage/RPJOAO/data"

if ! CONFIG_MOUNTS="$(
  "${COMPOSE[@]}" config --format json 2>/dev/null | python3 -c '
import json
import sys
config = json.load(sys.stdin)
volumes = config.get("services", {}).get("api", {}).get("volumes", [])
for target in ("/app/uploads", "/app/data"):
    matches = [item for item in volumes if item.get("target") == target]
    if len(matches) != 1 or matches[0].get("type") != "bind":
        raise SystemExit(2)
    source = matches[0].get("source")
    if not source:
        raise SystemExit(3)
    print(f"{target}\t{source}")
'
)"; then
  fail "não foi possível validar os mounts efetivos do Docker Compose sem exibir .env"
fi

if ! "${COMPOSE[@]}" --profile public config --format json 2>/dev/null | python3 -c '
import json
import sys

config = json.load(sys.stdin)
services = config.get("services", {})
networks = config.get("networks", {})
api = services.get("api", {})
db = services.get("db", {})
funnel = services.get("rpjoao-funnel", {})
relay = services.get("rpjoao-funnel-relay", {})
edge = networks.get("edge", {})

def reject():
    raise SystemExit(10)

def network_names(service):
    value = service.get("networks", {})
    return set(value) if isinstance(value, dict) else set(value or [])

def environment_names(service):
    value = service.get("environment", {})
    if isinstance(value, dict):
        return set(value)
    if isinstance(value, list):
        return {item.split("=", 1)[0].split(":", 1)[0] for item in value if isinstance(item, str)}
    return set()

for service_name, service in services.items():
    if service_name != "rpjoao-funnel" and "TS_AUTHKEY" in environment_names(service):
        reject()

ipam = edge.get("ipam", {}).get("config", [])
expected_subnet = any(item.get("subnet") == "172.24.0.0/29" for item in ipam if isinstance(item, dict))
api_edge = api.get("networks", {}).get("edge", {})
funnel_edge = funnel.get("networks", {}).get("edge", {})
funnel_environment = funnel.get("environment", {})
funnel_volumes = funnel.get("volumes", [])
relay_command = relay.get("command", [])

if edge.get("driver") != "bridge" or not expected_subnet:
    reject()
if network_names(api) != {"default", "edge"}:
    reject()
if api_edge.get("ipv4_address") != "172.24.0.2":
    reject()
if network_names(db) != {"default"}:
    reject()
if funnel.get("image") != "tailscale/tailscale:v1.106.4":
    reject()
if funnel_environment.get("TS_USERSPACE") != "true" or funnel_environment.get("TS_STATE_DIR") != "/var/lib/tailscale" or funnel_environment.get("TS_HOSTNAME") != "rpjoao-public":
    reject()
if not any(item.get("type") == "bind" and item.get("source") == "/srv/storage/RPJOAO/tailscale" and item.get("target") == "/var/lib/tailscale" for item in funnel_volumes if isinstance(item, dict)):
    reject()
if funnel.get("profiles") != ["public"] or network_names(funnel) != {"edge"}:
    reject()
if funnel_edge.get("ipv4_address") != "172.24.0.3" or funnel.get("ports"):
    reject()
if funnel.get("network_mode"):
    reject()
if relay.get("image") != "alpine/socat:1.8.1.3":
    reject()
if relay.get("profiles") != ["public"] or relay.get("network_mode") != "service:rpjoao-funnel":
    reject()
if relay.get("ports") or network_names(relay):
    reject()
if "TCP-LISTEN:18080,bind=127.0.0.1,reuseaddr,fork" not in relay_command or "TCP:172.24.0.2:3000" not in relay_command:
    reject()
' >/dev/null; then
  fail "configuração de borda inválida: API precisa de default+edge estática, DB só de default, e Tailscale/relay precisam ficar opt-in sem portas publicadas"
fi

if ! "${COMPOSE[@]}" --profile public config --no-env-resolution --format json 2>/dev/null | python3 -c '
import json
import sys

config = json.load(sys.stdin)
services = config.get("services", {})
funnel = services.get("rpjoao-funnel", {})
secret_path = "/srv/storage/RPJOAO/secrets/funnel.env"

def environment_names(service):
    value = service.get("environment", {})
    if isinstance(value, dict):
        return set(value)
    if isinstance(value, list):
        return {item.split("=", 1)[0].split(":", 1)[0] for item in value if isinstance(item, str)}
    return set()

for service in services.values():
    if "TS_AUTHKEY" in environment_names(service):
        raise SystemExit(10)

def env_entries(service):
    return service.get("env_file", []) or []

def env_paths(service):
    paths = []
    for entry in env_entries(service):
        if isinstance(entry, str):
            paths.append(entry)
        elif isinstance(entry, dict):
            paths.append(entry.get("path"))
    return paths

entries = env_entries(funnel)
if len(entries) != 1 or not isinstance(entries[0], dict):
    raise SystemExit(10)
if entries[0].get("path") != secret_path or entries[0].get("required") is not False:
    raise SystemExit(10)
if any(secret_path in env_paths(service) for name, service in services.items() if name != "rpjoao-funnel"):
    raise SystemExit(10)
' >/dev/null; then
  fail "funnel.env precisa ser opcional e exclusivo de rpjoao-funnel; TS_AUTHKEY só pode vir desse env_file, não de environment"
fi

if ! RUNTIME_MOUNTS="$(
  sudo -n docker inspect --format '{{json .Mounts}}' "$API_CONTAINER" 2>/dev/null | python3 -c '
import json
import sys
mounts = json.load(sys.stdin)
for target in ("/app/uploads", "/app/data"):
    matches = [item for item in mounts if item.get("Destination") == target]
    if len(matches) != 1 or matches[0].get("Type") != "bind":
        raise SystemExit(2)
    source = matches[0].get("Source")
    if not source:
        raise SystemExit(3)
    print(f"{target}\t{source}")
'
)"; then
  fail "não foi possível validar os mounts reais do container RPJOAO"
fi

config_mount_source() {
  awk -F '\t' -v target="$1" '$1 == target {print $2}' <<<"$CONFIG_MOUNTS"
}
runtime_mount_source() {
  awk -F '\t' -v target="$1" '$1 == target {print $2}' <<<"$RUNTIME_MOUNTS"
}

CONFIG_UPLOADS="$(config_mount_source /app/uploads)"
CONFIG_RULE_DATA="$(config_mount_source /app/data)"
RUNTIME_UPLOADS="$(runtime_mount_source /app/uploads)"
RUNTIME_RULE_DATA="$(runtime_mount_source /app/data)"
[[ -n "$CONFIG_UPLOADS" && -n "$CONFIG_RULE_DATA" && -n "$RUNTIME_UPLOADS" && -n "$RUNTIME_RULE_DATA" ]] || fail "faltou um mount persistente obrigatório"

CONFIG_UPLOADS="$(sudo -n realpath -e "$CONFIG_UPLOADS")"
CONFIG_RULE_DATA="$(sudo -n realpath -e "$CONFIG_RULE_DATA")"
RUNTIME_UPLOADS="$(sudo -n realpath -e "$RUNTIME_UPLOADS")"
RUNTIME_RULE_DATA="$(sudo -n realpath -e "$RUNTIME_RULE_DATA")"
[[ "$CONFIG_UPLOADS" == "$EXPECTED_UPLOADS_DIR" && "$RUNTIME_UPLOADS" == "$EXPECTED_UPLOADS_DIR" ]] || fail "mount de /app/uploads diverge do volume persistente esperado"
[[ "$CONFIG_RULE_DATA" == "$EXPECTED_RULE_DATA_DIR" && "$RUNTIME_RULE_DATA" == "$EXPECTED_RULE_DATA_DIR" ]] || fail "mount de /app/data diverge do catálogo persistente esperado"
[[ -d "$EXPECTED_UPLOADS_DIR" && -d "$EXPECTED_RULE_DATA_DIR" ]] || fail "volume persistente de uploads ou dados de regras não existe"

if ! "${COMPOSE[@]}" config --quiet >/dev/null 2>&1; then
  fail "docker compose config falhou; verifique a configuração local sem imprimir .env"
fi

DB_HEALTH="$(sudo -n docker inspect --format '{{.State.Health.Status}}' "$DB_CONTAINER" 2>/dev/null || true)"
[[ "$DB_HEALTH" == "healthy" ]] || fail "o container PostgreSQL precisa estar healthy antes do deploy"

if [[ "$MODE" != "apply" || "$ROLLBACK" == "0" ]]; then
  if ! curl --fail --silent --show-error --max-time 5 http://127.0.0.1:28766/api/health >/dev/null; then
    fail "a instância atual não está saudável; use --rollback apenas para voltar uma release"
  fi
fi

FREE_BYTES="$(df -PB1 /srv/storage | awk 'NR == 2 {print $4}')"
UPLOADS_BYTES="$(sudo -n du -sb "$EXPECTED_UPLOADS_DIR" | awk '{print $1}')"
RULE_DATA_BYTES="$(sudo -n du -sb "$EXPECTED_RULE_DATA_DIR" | awk '{print $1}')"
DB_BYTES="$(sudo -n docker exec "$DB_CONTAINER" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT pg_database_size(current_database())"' | tr -d '\r')"
[[ "$FREE_BYTES" =~ ^[0-9]+$ && "$UPLOADS_BYTES" =~ ^[0-9]+$ && "$RULE_DATA_BYTES" =~ ^[0-9]+$ && "$DB_BYTES" =~ ^[0-9]+$ ]] || fail "não foi possível confirmar o espaço de backup"
REQUIRED_BYTES=$((UPLOADS_BYTES + RULE_DATA_BYTES + DB_BYTES + 134217728))
(( FREE_BYTES >= REQUIRED_BYTES )) || fail "espaço insuficiente em /srv/storage para o backup local"

make_backup() {
  local stamp="$1"
  local set_name="${RELEASE_TAG}-${stamp}"
  local final_dir="$BACKUP_ROOT/$set_name"
  local build_dir="$BACKUP_ROOT/.$set_name.building"
  local database_tmp="$build_dir/database.sql.gz.tmp"
  local uploads_tmp="$build_dir/uploads.tar.gz.tmp"
  local rules_tmp="$build_dir/rules-data.tar.gz.tmp"

  [[ ! -e "$final_dir" ]] || fail "o conjunto de backup já existe; nada foi sobrescrito"
  [[ ! -e "$build_dir" ]] || fail "um conjunto temporário com esse nome já existe; inspecione-o antes de tentar de novo"
  mkdir -m 700 -- "$build_dir" || fail "não foi possível reservar atomicamente o nome do conjunto de backup"

  if ! (set -o noclobber; "${COMPOSE[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip -1 > "$database_tmp"); then
    fail "falhou a criação exclusiva do dump PostgreSQL"
  fi
  gzip -t "$database_tmp"
  [[ -s "$database_tmp" ]] || fail "o dump do banco ficou vazio"
  mv -Tn -- "$database_tmp" "$build_dir/database.sql.gz"
  [[ ! -e "$database_tmp" ]] || fail "o dump temporário não foi promovido"

  if ! (set -o noclobber; sudo -n tar --numeric-owner --acls --xattrs -C "$EXPECTED_UPLOADS_DIR" -cf - . | gzip -1 > "$uploads_tmp"); then
    fail "falhou a criação exclusiva do backup de uploads"
  fi
  gzip -t "$uploads_tmp"
  [[ -s "$uploads_tmp" ]] || fail "o backup de uploads ficou vazio"
  mv -Tn -- "$uploads_tmp" "$build_dir/uploads.tar.gz"
  [[ ! -e "$uploads_tmp" ]] || fail "o backup temporário de uploads não foi promovido"

  if ! (set -o noclobber; sudo -n tar --numeric-owner --acls --xattrs -C "$EXPECTED_RULE_DATA_DIR" -cf - . | gzip -1 > "$rules_tmp"); then
    fail "falhou a criação exclusiva do backup dos dados de regras"
  fi
  gzip -t "$rules_tmp"
  [[ -s "$rules_tmp" ]] || fail "o backup dos dados de regras ficou vazio"
  mv -Tn -- "$rules_tmp" "$build_dir/rules-data.tar.gz"
  [[ ! -e "$rules_tmp" ]] || fail "o backup temporário dos dados de regras não foi promovido"

  (
    cd "$build_dir"
    if [[ -e manifest.txt || -e SHA256SUMS ]]; then
      exit 1
    fi
    {
      printf 'target_release=%s\n' "$RELEASE_TAG"
      printf 'target_commit=%s\n' "$HEAD_SHA"
      printf 'created_utc=%s\n' "$stamp"
      printf 'database=database.sql.gz\n'
      printf 'uploads=uploads.tar.gz\n'
      printf 'rules_data=rules-data.tar.gz\n'
    } > manifest.txt
    sha256sum database.sql.gz uploads.tar.gz rules-data.tar.gz manifest.txt > SHA256SUMS
  ) || fail "falhou a criação do manifesto ou dos checksums"
  chmod 600 "$build_dir/database.sql.gz" "$build_dir/uploads.tar.gz" "$build_dir/rules-data.tar.gz" "$build_dir/manifest.txt" "$build_dir/SHA256SUMS"

  [[ ! -e "$final_dir" ]] || fail "o destino final apareceu durante o backup; nada foi sobrescrito"
  mv -Tn -- "$build_dir" "$final_dir"
  [[ -d "$final_dir" && ! -e "$build_dir" ]] || fail "a renomeação atômica do conjunto de backup não foi concluída"
  printf 'Cópia local completa: %s\n' "$final_dir"
}

if [[ "$MODE" == "dry-run" ]]; then
  printf 'Prévia sem alterações aprovada. Release %s, commit %s.\n' "$RELEASE_TAG" "$HEAD_SHA"
  printf 'API, PostgreSQL, mounts Compose/runtime e HDD ext4 esperado foram verificados.\n'
  printf 'Espaço para banco, uploads e dados de regras confirmado. Nenhum arquivo ou serviço foi alterado.\n'
  exit 0
fi

if [[ "$MODE" == "backup" ]]; then
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  make_backup "$STAMP"
  printf 'Copie a pasta inteira para um destino fora do servidor e valide SHA256SUMS antes de autorizar --apply.\n'
  exit 0
fi

(( OFFSITE_BACKUP_VERIFIED == 1 )) || fail "confirme a cópia externa verificada com --offsite-backup-verified"
[[ "$BACKUP_SET" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || fail "informe --backup-set com o timestamp UTC retornado por --backup-only"

PRE_BACKUP_DIR="$BACKUP_ROOT/${BACKUP_RELEASE}-${BACKUP_SET}"
[[ -d "$PRE_BACKUP_DIR" ]] || fail "o diretório local do conjunto externo informado não existe"
[[ -s "$PRE_BACKUP_DIR/database.sql.gz" && -s "$PRE_BACKUP_DIR/uploads.tar.gz" && -s "$PRE_BACKUP_DIR/rules-data.tar.gz" && -s "$PRE_BACKUP_DIR/manifest.txt" && -s "$PRE_BACKUP_DIR/SHA256SUMS" ]] || fail "o conjunto de backup está incompleto"
if ! (cd "$PRE_BACKUP_DIR" && sha256sum -c SHA256SUMS >/dev/null); then
  fail "os checksums do conjunto de backup não conferem"
fi
PRE_RELEASE="$(sed -n 's/^target_release=//p' "$PRE_BACKUP_DIR/manifest.txt")"
PRE_COMMIT="$(sed -n 's/^target_commit=//p' "$PRE_BACKUP_DIR/manifest.txt")"
[[ "$PRE_RELEASE" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && "$PRE_COMMIT" =~ ^[0-9a-fA-F]{40}$ ]] || fail "manifesto de backup inválido"
PRE_TAG="$(git -C "$ROOT" describe --tags --exact-match "$PRE_COMMIT" 2>/dev/null || true)"
[[ "$PRE_TAG" == "$PRE_RELEASE" && "$PRE_RELEASE" == "$BACKUP_RELEASE" ]] || fail "o backup não corresponde a uma release tagueada conhecida"
if (( ROLLBACK == 0 )); then
  [[ "$PRE_RELEASE" == "$RELEASE_TAG" && "$PRE_COMMIT" == "$HEAD_SHA" ]] || fail "o backup externo não corresponde ao commit aprovado"
fi

if (( ROLLBACK == 1 )); then
  printf 'Voltando para %s (%s) com o conjunto externo verificado %s.\n' "$RELEASE_TAG" "$HEAD_SHA" "$BACKUP_SET"
else
  printf 'Aplicando %s (%s); conjunto externo %s confirmado pelo operador.\n' "$RELEASE_TAG" "$HEAD_SHA" "$BACKUP_SET"
fi
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
make_backup "$STAMP"

"${COMPOSE[@]}" up -d --build --no-deps api

healthy=0
for _ in $(seq 1 45); do
  if curl --fail --silent --max-time 5 http://127.0.0.1:28766/api/health >/dev/null; then
    healthy=1
    break
  fi
  sleep 2
done

if (( healthy == 0 )); then
  printf 'A release não passou no health check. Banco e arquivos persistentes foram preservados; use docs/deploy-server.md para rollback de código.\n' >&2
  exit 1
fi

printf 'Deploy concluído. %s está saudável em 127.0.0.1:28766.\n' "$RELEASE_TAG"
printf 'A rota Tailscale e qualquer rota pública não foram alteradas por este script.\n'
