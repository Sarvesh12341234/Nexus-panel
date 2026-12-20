#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="${NEXUSPANEL_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
APP_DIR="$(cd -- "$APP_DIR" && pwd -P)"
BACKUP_DIR="${NEXUSPANEL_UPDATE_BACKUP_DIR:-$APP_DIR/update/backups}"
SERVICE="${NEXUSPANEL_SERVICE_NAME:-nexuspanel}"
REMOTE="${NEXUSPANEL_REMOTE:-origin}"
BRANCH="${NEXUSPANEL_BRANCH:-}"
REPO_URL="${1:-${NEXUSPANEL_REPO_URL:-}}"
EDITION="${NEXUSPANEL_EDITION:-}"
if [ -z "$EDITION" ] && [ -f "$APP_DIR/data/edition" ]; then
  EDITION="$(tr -cd '[:alnum:]-' < "$APP_DIR/data/edition")"
fi
EDITION="${EDITION:-normal}"
INSTALLED_VERSION="$(node -p 'require(process.argv[1]).version' "$APP_DIR/package.json")"
UPDATE_TAG="${NEXUSPANEL_UPDATE_TAG:-v$INSTALLED_VERSION}"
if [[ ! "$UPDATE_TAG" =~ ^((normal|host)-)?v[0-9]+\.[0-9]+(\.[0-9]+)?$ ]]; then
  echo "[NexusPanel] Invalid release tag: $UPDATE_TAG" >&2
  exit 1
fi
case "$UPDATE_TAG" in
  *-v*) EXPECTED_VERSION="${UPDATE_TAG##*-v}" ;;
  v*) EXPECTED_VERSION="${UPDATE_TAG#v}" ;;
  *) EXPECTED_VERSION="$UPDATE_TAG" ;;
esac

cd "$APP_DIR"
exec 9> .nexuspanel-update.lock
flock -n 9 || { echo '[NexusPanel] An update is already running.' >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd -P)"
PREVIOUS_COMMIT=""
TARGET_COMMIT=""
UPDATE_SWITCHED=0
TEMP_DIR=""
STAMP="$(date +%Y%m%d-%H%M%S)"
SNAPSHOT=""
NEW_ARCHIVE_PATHS=()

install_dependencies() {
  if [ -f package-lock.json ]; then
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  else
    npm install --omit=dev --ignore-scripts --no-audit --no-fund
  fi
}

snapshot_code() {
  SNAPSHOT="$(mktemp "$BACKUP_DIR/code-$STAMP-XXXXXXXX.tar.gz")"
  local exclusions=(--exclude='./servers' --exclude='./data' --exclude='./backups' --exclude='./backupfolder' --exclude='./software' --exclude='./node_modules' --exclude='./.git' --exclude='./.env' --exclude='./update/backups' --exclude='./.nexuspanel-update.lock')
  case "$SNAPSHOT" in "$APP_DIR/"*) exclusions+=(--exclude="./${SNAPSHOT#"$APP_DIR/"}") ;; esac
  case "$BACKUP_DIR" in "$APP_DIR/"*) exclusions+=(--exclude="./${BACKUP_DIR#"$APP_DIR/"}") ;; esac
  if ! tar "${exclusions[@]}" -czf "$SNAPSHOT" .; then
    rm -f -- "$SNAPSHOT"
    return 1
  fi
  echo "[NexusPanel][50%] Code snapshot saved: $SNAPSHOT"
}

rollback_update() {
  local code=$?
  trap - ERR
  if [ "$UPDATE_SWITCHED" = "1" ] && [ -n "$PREVIOUS_COMMIT" ] && [ -d .git ]; then
    echo "[NexusPanel] Update failed. Restoring previous commit ${PREVIOUS_COMMIT:0:12}..." >&2
    git reset --hard "$PREVIOUS_COMMIT" || true
    install_dependencies || echo '[NexusPanel] Dependency rollback failed.' >&2
    if command -v systemctl >/dev/null 2>&1; then
      systemctl restart "$SERVICE" || true
    fi
  elif [ "$UPDATE_SWITCHED" = "1" ] && [ -f "$SNAPSHOT" ]; then
    echo "[NexusPanel] Update failed. Restoring the previous code snapshot..." >&2
    for entry in "${NEW_ARCHIVE_PATHS[@]}"; do
      if [ -d "$APP_DIR/$entry" ] && [ ! -L "$APP_DIR/$entry" ]; then
        rmdir -- "$APP_DIR/$entry" 2>/dev/null || true
      else
        rm -f -- "$APP_DIR/$entry" || true
      fi
    done
    tar --unlink-first -xzf "$SNAPSHOT" -C "$APP_DIR" || echo "[NexusPanel] Code snapshot restore failed: $SNAPSHOT" >&2
    install_dependencies || echo '[NexusPanel] Dependency rollback failed.' >&2
    if command -v systemctl >/dev/null 2>&1; then
      systemctl restart "$SERVICE" || true
    fi
  fi
  exit "$code"
}

trap rollback_update ERR
trap 'if [ -n "$TEMP_DIR" ]; then rm -rf -- "$TEMP_DIR"; fi' EXIT

protect_path() {
  case "$1" in
    servers|data|backups|backupfolder|software|node_modules|.git|.env|.nexuspanel-update.lock) return 0 ;;
    *) return 1 ;;
  esac
}

echo "[NexusPanel][5%] Safe updater starting in $APP_DIR"
echo "[NexusPanel] Edition: $EDITION ($UPDATE_TAG)"
echo "[NexusPanel] Preserved paths: servers/, data/, backups/, backupfolder/, software/, node_modules/, .env"

export GIT_LFS_SKIP_SMUDGE=1

if command -v git >/dev/null 2>&1 && [ -d .git ]; then
  PREVIOUS_COMMIT="$(git rev-parse HEAD)"
  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo '[NexusPanel] Local tracked changes detected. Commit or stash them before updating.' >&2
    exit 1
  fi
  echo "[NexusPanel] Git repo detected. Pulling latest code..."
  if [ -n "$REPO_URL" ]; then
    if git remote get-url "$REMOTE" >/dev/null 2>&1; then
      git remote set-url "$REMOTE" "$REPO_URL"
    else
      git remote add "$REMOTE" "$REPO_URL"
    fi
  fi
  git fetch "$REMOTE" --prune --tags
  echo "[NexusPanel][45%] Release tags refreshed."
  if git rev-parse --verify "refs/tags/$UPDATE_TAG^{commit}" >/dev/null 2>&1; then
    TARGET_COMMIT="$(git rev-parse --verify "refs/tags/$UPDATE_TAG^{commit}")"
    BRANCH="${BRANCH:-main}"
    if git rev-parse "$REMOTE/$BRANCH" >/dev/null 2>&1; then
      BRANCH_COMMIT="$(git rev-parse "$REMOTE/$BRANCH")"
      BRANCH_VERSION="$(git show "$BRANCH_COMMIT:package.json" 2>/dev/null | node -e "let value='';process.stdin.on('data',c=>value+=c).on('end',()=>{try{process.stdout.write(JSON.parse(value).version||'')}catch{}})")"
      if [ "$BRANCH_VERSION" = "$EXPECTED_VERSION" ] && git merge-base --is-ancestor "$TARGET_COMMIT" "$BRANCH_COMMIT"; then
        TARGET_COMMIT="$BRANCH_COMMIT"
        echo "[NexusPanel] A newer verified $EXPECTED_VERSION patch exists on $REMOTE/$BRANCH; selecting it."
      fi
    fi
  else
    BRANCH="${BRANCH:-main}"
    TARGET_COMMIT="$(git rev-parse "$REMOTE/$BRANCH")"
  fi
  TARGET_VERSION="$(git show "$TARGET_COMMIT:package.json" | node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).version')"
  if [ "$TARGET_VERSION" != "$EXPECTED_VERSION" ]; then
    echo "[NexusPanel] Requested $UPDATE_TAG but the available code reports $TARGET_VERSION." >&2
    exit 1
  fi
  snapshot_code
  git checkout --detach "$TARGET_COMMIT"
  UPDATE_SWITCHED=1
  if git lfs version >/dev/null 2>&1; then
    git lfs pull --include='models/nexuspanel-needle2-repair.cact' || echo '[NexusPanel] Needle model download failed; deterministic repair remains available.' >&2
  fi
  echo "[NexusPanel][65%] Panel code verified at ${TARGET_COMMIT:0:12} ($TARGET_VERSION)."
else
  SOURCE_REPO="${REPO_URL:-https://github.com/Sarvesh12341234/Nexus-panel.git}"
  TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/nexuspanel-update.XXXXXX")"
  mkdir "$TEMP_DIR/source"
  echo "[NexusPanel] No Git metadata found; downloading $UPDATE_TAG and preserving existing user files."
  git clone --quiet --depth 1 --branch "$UPDATE_TAG" "$SOURCE_REPO" "$TEMP_DIR/repository"
  SOURCE_VERSION="$(node -p 'require(process.argv[1]).version' "$TEMP_DIR/repository/package.json")"
  if [ "$SOURCE_VERSION" != "$EXPECTED_VERSION" ]; then
    echo "[NexusPanel] Downloaded release version $SOURCE_VERSION; expected $EXPECTED_VERSION." >&2
    exit 1
  fi
  if git lfs version >/dev/null 2>&1; then
    git -C "$TEMP_DIR/repository" lfs pull --include='models/nexuspanel-needle2-repair.cact' || echo '[NexusPanel] Needle model download failed; deterministic repair remains available.' >&2
  fi
  git -C "$TEMP_DIR/repository" archive --format=tar HEAD | tar -xf - -C "$TEMP_DIR/source"
  if [ -f "$TEMP_DIR/repository/models/nexuspanel-needle2-repair.cact" ]; then
    mkdir -p "$TEMP_DIR/source/models"
    if head -c 80 "$TEMP_DIR/repository/models/nexuspanel-needle2-repair.cact" | grep -q '^version https://git-lfs.github.com/spec/v1'; then
      rm -f "$TEMP_DIR/source/models/nexuspanel-needle2-repair.cact"
      echo '[NexusPanel] Needle model is an unresolved Git LFS pointer; preserving any existing model.' >&2
    else
      cp -a "$TEMP_DIR/repository/models/nexuspanel-needle2-repair.cact" "$TEMP_DIR/source/models/"
    fi
  fi
  rm -rf -- "$TEMP_DIR/source/update/backups"
  while IFS= read -r -d '' source_path; do
    entry="${source_path#"$TEMP_DIR/source/"}"
    if protect_path "${entry%%/*}"; then continue; fi
    if [ ! -e "$APP_DIR/$entry" ] && [ ! -L "$APP_DIR/$entry" ]; then
      NEW_ARCHIVE_PATHS+=("$entry")
    fi
  done < <(find "$TEMP_DIR/source" -mindepth 1 -depth -print0)
  snapshot_code
  UPDATE_SWITCHED=1
  shopt -s dotglob nullglob
  for source_path in "$TEMP_DIR/source"/*; do
    entry="${source_path##*/}"
    if protect_path "$entry"; then
      continue
    fi
    cp -a --remove-destination -- "$source_path" "$APP_DIR/"
  done
  shopt -u dotglob nullglob
  echo "[NexusPanel][65%] Panel code verified at release $UPDATE_TAG ($SOURCE_VERSION)."
fi

if [ -f package.json ]; then
  install_dependencies
  npm run build:asf || echo "[NexusPanel] Native ASF build unavailable; server starts remain disabled until isolation is available."
  npm run build:host-agent || echo "[NexusPanel] Native host agent build unavailable; restart the service installer after installing a C compiler."
fi
echo "[NexusPanel][85%] Dependencies verified."

mkdir -p "$APP_DIR/data"
printf '%s\n' "$EDITION" > "$APP_DIR/data/edition"

if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files --no-legend "$SERVICE.service" | awk -v service="$SERVICE.service" '$1 == service { found=1 } END { exit !found }'; then
  if [ "${NEXUSPANEL_WEB_UPDATE:-0}" = "1" ]; then
    systemctl restart "$SERVICE" --no-block
    echo "[NexusPanel] Service restart queued."
  else
    systemctl restart "$SERVICE"
    systemctl status "$SERVICE" --no-pager || true
  fi
else
  echo "[NexusPanel] Service not installed; start with: npm start"
fi

UPDATE_SWITCHED=0
echo "[NexusPanel][100%] Update complete. Existing user data and configuration were preserved."
