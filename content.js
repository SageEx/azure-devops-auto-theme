(() => {
  "use strict";

  const ext = globalThis.browser || globalThis.chrome;

  const DEFAULT_SETTINGS = {
    enabled: true,
    lightThemeId: "ms.vss-web.vsts-theme",
    darkThemeId: "ms.vss-web.vsts-theme-dark",
  };

  const CACHE_KEY = "themeVarCache";
  const LAST_PATCH_KEY = "lastPatch";
  const RELOAD_GUARD_KEY = "adoAutoDark:reloadedFor";
  const PATCH_DEDUPE_MS = 4000;

  const API_HEADERS = {
    Accept: "application/json",
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
    "X-TFS-FedAuthRedirect": "Suppress",
  };

  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  let settings = { ...DEFAULT_SETTINGS };
  let currentThemeId = null;
  let hostPath = null;
  let syncInProgress = false;

  // --- ADO page detection & metadata ---

  function parsePageContext() {
    const providersEl = document.getElementById("dataProviders");
    if (!providersEl) {
      return null;
    }

    try {
      const parsed = JSON.parse(providersEl.textContent || "{}");
      const data = parsed.data || {};
      const pageData = data["ms.vss-web.page-data"] || {};
      const themeData = data["ms.vss-web.theme-data"] || {};

      let resolvedHostPath = pageData.hostPath;
      if (!resolvedHostPath) {
        if (location.hostname === "dev.azure.com") {
          const org = location.pathname.split("/").filter(Boolean)[0];
          resolvedHostPath = org ? `/${org}/` : "/";
        } else {
          resolvedHostPath = "/";
        }
      }
      if (!resolvedHostPath.endsWith("/")) {
        resolvedHostPath += "/";
      }

      const detectedThemeId =
        themeData.requestedThemeId || detectThemeFromDom() || null;

      return {
        hostPath: resolvedHostPath,
        themeId: detectedThemeId,
      };
    } catch {
      return null;
    }
  }

  function detectThemeFromDom() {
    const body = document.body;
    if (!body) return null;

    const attr = body.getAttribute("data-theme");
    if (attr && attr.startsWith("ms.vss-web.")) {
      return attr;
    }

    for (const cls of body.classList) {
      if (cls.startsWith("ms-vss-web-vsts-theme")) {
        return cls.replace(/^ms-vss-web-/, "ms.vss-web.");
      }
    }

    return null;
  }

  // --- CSS variable extraction & caching ---

  function findRootThemeStyle() {
    const styles = document.querySelectorAll("style");
    for (const style of styles) {
      if (/^\s*:root\s*\{[\s\S]*--palette-/.test(style.textContent || "")) {
        return style;
      }
    }
    return null;
  }

  function extractCssVars(styleEl) {
    const vars = {};
    const text = styleEl.textContent || "";
    const regex = /--([\w-]+)\s*:\s*([^;}]+)/g;
    let match;
    while ((match = regex.exec(text)) !== null) {
      vars[match[1]] = match[2].trim();
    }
    return vars;
  }

  function buildRootStyleText(vars) {
    const entries = Object.entries(vars)
      .map(([name, value]) => `--${name}:${value};`)
      .join("");
    return `:root{${entries}}`;
  }

  async function getCachedThemeVars(themeId) {
    try {
      const stored = await ext.storage.local.get(CACHE_KEY);
      const cache = stored[CACHE_KEY] || {};
      return cache[themeId] || null;
    } catch {
      return null;
    }
  }

  async function cacheThemeVars(themeId, vars) {
    if (!themeId || !vars || Object.keys(vars).length < 20) return;
    try {
      const stored = await ext.storage.local.get(CACHE_KEY);
      const cache = stored[CACHE_KEY] || {};
      cache[themeId] = vars;
      await ext.storage.local.set({ [CACHE_KEY]: cache });
    } catch {
      // Ignore storage quota or context-invalidated errors
    }
  }

  async function captureCurrentPageThemeVars() {
    if (!currentThemeId) return;
    const styleEl = findRootThemeStyle();
    if (!styleEl) return;
    const vars = extractCssVars(styleEl);
    await cacheThemeVars(currentThemeId, vars);
  }

  // --- ADO REST API helpers (uses existing browser session cookies) ---

  async function saveThemeToServer(themeId) {
    if (!hostPath) return;

    // Deduplicate PATCH requests across multiple open ADO tabs
    try {
      const stored = await ext.storage.local.get(LAST_PATCH_KEY);
      const last = stored[LAST_PATCH_KEY];
      if (
        last &&
        last.hostPath === hostPath &&
        last.themeId === themeId &&
        Date.now() - last.at < PATCH_DEDUPE_MS
      ) {
        return;
      }
      await ext.storage.local.set({
        [LAST_PATCH_KEY]: { hostPath, themeId, at: Date.now() },
      });
    } catch {
      // Proceed with PATCH even if storage check fails
    }

    const url = `${location.origin}${hostPath}_apis/Settings/Entries/globalme?api-version=7.1-preview.1`;
    const res = await fetch(url, {
      method: "PATCH",
      credentials: "include",
      headers: API_HEADERS,
      body: JSON.stringify({ "WebPlatform/Theme": themeId }),
    });

    if (!res.ok) {
      throw new Error(`Failed to save ADO theme (HTTP ${res.status})`);
    }
  }

  async function fetchThemePaletteFromServer() {
    if (!hostPath) return null;
    const url = `${location.origin}${hostPath}_apis/Contribution/HierarchyQuery?api-version=5.0-preview.1`;
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: API_HEADERS,
      body: JSON.stringify({
        contributionIds: ["ms.vss-web.theme-data"],
        dataProviderContext: { properties: {} },
      }),
    });

    if (!res.ok) return null;

    const json = await res.json();
    const themes = (json.dataProviderSharedData || {})._themes || {};
    const id = ((json.dataProviders || {})["ms.vss-web.theme-data"] || {})
      .requestedThemeId;
    const themeObj = themes[id];
    return themeObj && themeObj.data ? themeObj.data : null;
  }

  // --- Live DOM theme application ---

  function themeIdToClass(themeId) {
    return themeId.replace(/\./g, "-");
  }

  function applyThemeToDom(themeId, vars) {
    if (vars && Object.keys(vars).length > 0) {
      const styleEl = findRootThemeStyle();
      if (styleEl) {
        styleEl.textContent = buildRootStyleText(vars);
      } else {
        const newStyle = document.createElement("style");
        newStyle.textContent = buildRootStyleText(vars);
        document.head.appendChild(newStyle);
      }
    }

    const body = document.body;
    if (body) {
      for (const cls of [...body.classList]) {
        if (cls.startsWith("ms-vss-web-vsts-theme")) {
          body.classList.remove(cls);
        }
      }
      body.classList.add(themeIdToClass(themeId));

      if (body.hasAttribute("data-theme")) {
        body.setAttribute("data-theme", themeId);
      }
    }

    const isDark = themeId.includes("dark");
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";

    currentThemeId = themeId;

    try {
      window.dispatchEvent(
        new CustomEvent("themeChanged", { detail: { themeId } })
      );
    } catch {
      // Ignore
    }
  }

  // --- Main sync logic ---

  function getDesiredThemeId() {
    return mediaQuery.matches ? settings.darkThemeId : settings.lightThemeId;
  }

  async function syncTheme({ isInitialLoad = false, force = false } = {}) {
    if (!settings.enabled && !force) return { status: "disabled" };
    if (!hostPath) return { status: "not-ado" };
    if (syncInProgress) return { status: "busy" };

    const desiredThemeId = getDesiredThemeId();
    if (!force && currentThemeId === desiredThemeId) {
      sessionStorage.removeItem(RELOAD_GUARD_KEY);
      return { status: "in-sync", themeId: currentThemeId };
    }

    syncInProgress = true;
    try {
      await saveThemeToServer(desiredThemeId);

      const cachedVars = await getCachedThemeVars(desiredThemeId);
      if (cachedVars) {
        applyThemeToDom(desiredThemeId, cachedVars);
        sessionStorage.removeItem(RELOAD_GUARD_KEY);
        return { status: "applied-live", themeId: desiredThemeId };
      }

      // First time switching to this theme (not yet cached in storage):
      // On initial page load, do one guarded reload so ADO renders the full
      // native theme (including all component variables) and caches it forever.
      if (isInitialLoad) {
        const lastReloaded = sessionStorage.getItem(RELOAD_GUARD_KEY);
        if (lastReloaded !== desiredThemeId) {
          sessionStorage.setItem(RELOAD_GUARD_KEY, desiredThemeId);
          location.reload();
          return { status: "reloading", themeId: desiredThemeId };
        }
      }

      // For live OS theme changes while a tab is already open (avoid losing
      // unsaved comments/forms), fetch palette from server and merge onto
      // existing root variables.
      const palette = await fetchThemePaletteFromServer();
      if (palette) {
        const styleEl = findRootThemeStyle();
        const existingVars = styleEl ? extractCssVars(styleEl) : {};
        applyThemeToDom(desiredThemeId, { ...existingVars, ...palette });
        return { status: "applied-palette", themeId: desiredThemeId };
      }

      applyThemeToDom(desiredThemeId, null);
      return { status: "applied-partial", themeId: desiredThemeId };
    } catch (err) {
      console.warn("[Azure DevOps Auto Theme]", err);
      return { status: "error", message: String(err) };
    } finally {
      syncInProgress = false;
    }
  }

  async function loadSettings() {
    try {
      if (ext.storage.sync) {
        const stored = await ext.storage.sync.get(DEFAULT_SETTINGS);
        settings = { ...DEFAULT_SETTINGS, ...stored };
        return;
      }
    } catch {
      // Fall back to local storage (e.g. Safari without iCloud sync)
    }
    try {
      const stored = await ext.storage.local.get(DEFAULT_SETTINGS);
      settings = { ...DEFAULT_SETTINGS, ...stored };
    } catch {
      settings = { ...DEFAULT_SETTINGS };
    }
  }

  // --- Bootstrap ---

  async function init() {
    const ctx = parsePageContext();
    if (!ctx) return;

    hostPath = ctx.hostPath;
    currentThemeId = ctx.themeId;

    await loadSettings();
    await captureCurrentPageThemeVars();

    // Sync on initial page load
    await syncTheme({ isInitialLoad: true });

    // React to live OS dark/light mode changes
    mediaQuery.addEventListener("change", () => {
      syncTheme({ isInitialLoad: false });
    });

    // React to settings changes from the extension popup
    ext.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "sync" && areaName !== "local") return;
      let changed = false;
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (changes[key]) {
          settings[key] = changes[key].newValue;
          changed = true;
        }
      }
      if (changed && settings.enabled) {
        syncTheme({ isInitialLoad: false });
      }
    });

    // Respond to popup status queries and "Sync Now" clicks
    ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== "object") return false;

      if (msg.type === "GET_STATUS") {
        sendResponse({
          isAdoPage: true,
          systemDark: mediaQuery.matches,
          currentThemeId,
          desiredThemeId: getDesiredThemeId(),
          enabled: settings.enabled,
        });
        return false;
      }

      if (msg.type === "SYNC_NOW") {
        syncTheme({ isInitialLoad: false, force: true }).then((result) => {
          sendResponse({
            ...result,
            systemDark: mediaQuery.matches,
            currentThemeId,
          });
        });
        return true; // keep channel open for async response
      }

      return false;
    });
  }

  init();
})();
