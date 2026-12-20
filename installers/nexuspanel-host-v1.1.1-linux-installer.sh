#!/usr/bin/env bash
set -euo pipefail

export NEXUSPANEL_EDITION=host
export NEXUSPANEL_REF="${NEXUSPANEL_REF:-v1.1.1}"
installer="$(cd -- "$(dirname -- "$0")" && pwd)/nexuspanel-normal-v1.1.1-linux-installer.sh"
if [ -f "$installer" ] && [ -z "${NEXUSPANEL_INSTALLER_SOURCE_URL:-}" ]; then
    exec bash "$installer" "$@"
fi

SOURCE_URL="${NEXUSPANEL_INSTALLER_SOURCE_URL:-https://raw.githubusercontent.com/Sarvesh12341234/Nexus-panel/v1.1.1/installers/nexuspanel-normal-v1.1.1-linux-installer.sh}"
TEMP_INSTALLER="$(mktemp)"
trap 'rm -f "$TEMP_INSTALLER"' EXIT
curl -fsSL "$SOURCE_URL" -o "$TEMP_INSTALLER"
bash "$TEMP_INSTALLER" "$@"
