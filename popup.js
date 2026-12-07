const ext = globalThis.browser || globalThis.chrome;

const DEFAULT_SETTINGS = {
  enabled: true,
  lightThemeId: "ms.vss-web.vsts-theme",
  darkThemeId: "ms.vss-web.vsts-theme-dark",
};

const THEME_LABELS = {
  "ms.vss-web.vsts-theme": "Light",
  "ms.vss-web.vsts-theme-dark": "Dark",
  "ms.vss-web.vsts-theme-hc-light": "HC Light",
  "ms.vss-web.vsts-theme-hc-dark": "HC Dark",
};

const osBadge = document.getElementById("osBadge");
const enabledToggle = document.getElementById("enabledToggle");
const lightThemeSelect = document.getElementById("lightTheme");
const darkThemeSelect = document.getElementById("darkTheme");
const statusText = document.getElementById("statusText");
const syncBtn = document.getElementById("syncBtn");

const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

function updateOsBadge() {
  osBadge.textContent = mediaQuery.matches ? "System: Dark" : "System: Light";
}

function labelForTheme(id) {
  return THEME_LABELS[id] || id || "Unknown";
}

async function getActiveTab() {
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function refreshTabStatus() {
  const tab = await getActiveTab();
  if (!tab || !tab.id) {
    statusText.textContent = "No active tab";
    syncBtn.disabled = true;
    return;
  }

  try {
    const res = await ext.tabs.sendMessage(tab.id, { type: "GET_STATUS" });
    if (res && res.isAdoPage) {
      statusText.textContent = `ADO: ${labelForTheme(res.currentThemeId)}`;
      syncBtn.disabled = false;
    } else {
      statusText.textContent = "Open an Azure DevOps tab";
      syncBtn.disabled = true;
    }
  } catch {
    statusText.textContent = "Open an Azure DevOps tab";
    syncBtn.disabled = true;
  }
}

async function loadSettings() {
  try {
    if (ext.storage.sync) {
      return await ext.storage.sync.get(DEFAULT_SETTINGS);
    }
  } catch {
    // Fall back to local storage (e.g. Safari without iCloud sync)
  }
  try {
    return await ext.storage.local.get(DEFAULT_SETTINGS);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

async function saveSetting(partial) {
  try {
    if (ext.storage.sync) {
      await ext.storage.sync.set(partial);
      return;
    }
  } catch {
    // Fall back to local storage
  }
  await ext.storage.local.set(partial);
}

async function init() {
  updateOsBadge();
  mediaQuery.addEventListener("change", updateOsBadge);

  const stored = await loadSettings();
  enabledToggle.checked = Boolean(stored.enabled);
  lightThemeSelect.value = stored.lightThemeId;
  darkThemeSelect.value = stored.darkThemeId;

  enabledToggle.addEventListener("change", () => {
    saveSetting({ enabled: enabledToggle.checked });
  });

  lightThemeSelect.addEventListener("change", () => {
    saveSetting({ lightThemeId: lightThemeSelect.value });
  });

  darkThemeSelect.addEventListener("change", () => {
    saveSetting({ darkThemeId: darkThemeSelect.value });
  });

  syncBtn.addEventListener("click", async () => {
    const tab = await getActiveTab();
    if (!tab || !tab.id) return;
    syncBtn.disabled = true;
    statusText.textContent = "Syncing...";
    try {
      const res = await ext.tabs.sendMessage(tab.id, { type: "SYNC_NOW" });
      if (res && res.currentThemeId) {
        statusText.textContent = `ADO: ${labelForTheme(res.currentThemeId)}`;
      } else {
        statusText.textContent = "Synced";
      }
    } catch {
      statusText.textContent = "Reload ADO tab and try again";
    } finally {
      syncBtn.disabled = false;
    }
  });

  await refreshTabStatus();
}

init();
