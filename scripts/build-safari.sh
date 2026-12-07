#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/safari"
APP_NAME="Azure DevOps Auto Theme"
BUNDLE_ID="com.sageex.azure-devops-auto-theme"

if ! command -v xcrun >/dev/null 2>&1 || ! xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  echo "Error: Xcode and safari-web-extension-converter are required to build the Safari extension." >&2
  exit 1
fi

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

cp "${ROOT_DIR}/manifest.json" \
   "${ROOT_DIR}/content.js" \
   "${ROOT_DIR}/popup.html" \
   "${ROOT_DIR}/popup.css" \
   "${ROOT_DIR}/popup.js" \
   "${STAGE_DIR}/"
cp -R "${ROOT_DIR}/icons" "${STAGE_DIR}/icons"

OPEN_FLAG="--no-open"
if [[ "${1:-}" == "--open" ]]; then
  OPEN_FLAG=""
fi

xcrun safari-web-extension-converter "${STAGE_DIR}" \
  --project-location "${OUT_DIR}" \
  --app-name "${APP_NAME}" \
  --bundle-identifier "${BUNDLE_ID}" \
  --macos-only \
  --swift \
  --copy-resources \
  --no-prompt \
  --force \
  ${OPEN_FLAG}

echo ""
echo "Safari Xcode project generated at: ${OUT_DIR}/${APP_NAME}"
echo "Next steps:"
echo "  1. Open \"${OUT_DIR}/${APP_NAME}/${APP_NAME}.xcodeproj\" in Xcode and press Run (Cmd+R)."
echo "  2. In Safari, go to Settings -> Extensions and enable \"${APP_NAME}\"."
echo "  3. Grant permission for dev.azure.com and visualstudio.com."
