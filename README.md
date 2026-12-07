# Azure DevOps Auto Theme

A standalone Manifest V3 browser extension that automatically switches Azure DevOps between Light and Dark themes whenever your operating system appearance changes.

## How it works

- **No extra authentication needed:** Runs inside your signed-in `dev.azure.com` / `*.visualstudio.com` tabs and uses your existing browser session (`credentials: "include"`).
- **Saves to your ADO profile:** Updates `WebPlatform/Theme` via Azure DevOps's own `/_apis/Settings/Entries/globalme` endpoint (deduplicated across multiple open tabs).
- **Instant live switching:** Caches each theme's full `:root` CSS variables in `chrome.storage.local` so once both themes have been seen once, open tabs switch instantly without reloading or losing unsaved edits.
- **Configurable popup:** Click the toolbar icon to pause auto-sync, pick Light/Dark (or High Contrast) theme pairs, or trigger a manual sync.

## Installation

### Chrome / Edge / Arc / Brave (Chromium)

1. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Arc: `arc://extensions`
   - Brave: `brave://extensions`
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this repository folder.
4. Open or refresh any Azure DevOps tab.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `manifest.json` from this folder.

### Safari (macOS)

Requires macOS with Xcode installed.

1. Generate the Safari Web Extension Xcode project:
   ```bash
   ./scripts/build-safari.sh --open
   ```
2. In Xcode, press **Run (⌘R)** to build and launch the wrapper app (if running unsigned, enable **Safari → Settings → Developer → Allow unsigned extensions**).
3. Open **Safari → Settings → Extensions**, enable **Azure DevOps Auto Theme**, and grant access to `dev.azure.com` and `visualstudio.com`.
4. Open or refresh any Azure DevOps tab.

## Testing

1. Open an Azure DevOps page (`https://dev.azure.com/...`).
2. Toggle macOS Appearance between Light and Dark in **System Settings → Appearance**.
3. The first switch to an uncached theme may reload once on page load (or apply palette live on an open tab); after both themes have been loaded once, all subsequent switches happen live and instantly.
