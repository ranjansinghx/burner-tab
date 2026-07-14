// background.js
//
// Each "burner" is a Firefox contextual identity (container) created fresh
// on demand. A tab opens inside it. If the page opens further tabs in the
// same container (e.g. target=_blank links), those are tracked too. Once the
// LAST tab belonging to a burner's container closes, its cookies, localStorage,
// IndexedDB, cache, and service workers are wiped (scoped to that cookieStoreId
// only — nothing else is touched) and the container itself is deleted.

const NAME_PREFIX = "Burner-";

const burners = new Map();   // cookieStoreId -> { name, createdAt }
const tabToStore = new Map(); // tabId -> cookieStoreId

function randomSuffix() {
  return Math.random().toString(16).slice(2, 6);
}

async function createBurner(url) {
  const identity = await browser.contextualIdentities.create({
    name: NAME_PREFIX + randomSuffix(),
    color: "orange",
    icon: "circle",
  });
  const tab = await browser.tabs.create({
    cookieStoreId: identity.cookieStoreId,
    url: url && url.trim() ? url.trim() : "about:blank",
  });
  burners.set(identity.cookieStoreId, { name: identity.name, createdAt: Date.now() });
  tabToStore.set(tab.id, identity.cookieStoreId);
  updateBadge();
  return { identity, tab };
}

async function wipeAndRemove(cookieStoreId) {
  try {
    await browser.browsingData.remove(
      { cookieStoreId },
      {
        cookies: true,
        localStorage: true,
        indexedDB: true,
        cache: true,
        serviceWorkers: true,
      }
    );
  } catch (e) {
    /* individual data-type scoping can vary by version; best effort */
  }
  try {
    await browser.contextualIdentities.remove(cookieStoreId);
  } catch (e) {
    /* already gone or feature disabled; nothing more to do */
  }
  burners.delete(cookieStoreId);
  updateBadge();
}

// Manual destroy from the popup: force-close any remaining tabs in the
// container first; the resulting onRemoved events converge on wipeAndRemove
// once the tab count reaches zero.
async function destroyNow(cookieStoreId) {
  const tabs = await browser.tabs.query({ cookieStoreId });
  if (tabs.length) {
    await browser.tabs.remove(tabs.map((t) => t.id));
  } else {
    await wipeAndRemove(cookieStoreId);
  }
}

function updateBadge() {
  const n = burners.size;
  browser.action.setBadgeText({ text: n > 0 ? String(n) : "" });
  browser.action.setBadgeBackgroundColor({ color: "#D98E3F" });
}

// Track any tab opened inside a tracked burner container, even ones the page
// itself spawns (new-tab links), so the "last tab closed" check is accurate.
browser.tabs.onCreated.addListener((tab) => {
  if (tab.cookieStoreId && burners.has(tab.cookieStoreId)) {
    tabToStore.set(tab.id, tab.cookieStoreId);
  }
});

browser.tabs.onRemoved.addListener(async (tabId) => {
  const cookieStoreId = tabToStore.get(tabId);
  tabToStore.delete(tabId);
  if (!cookieStoreId || !burners.has(cookieStoreId)) return;

  const remaining = await browser.tabs.query({ cookieStoreId });
  if (remaining.length === 0) {
    await wipeAndRemove(cookieStoreId);
  }
});

// Crash/restart recovery: on startup, sweep any leftover "Burner-*" containers.
// If Firefox restored their tabs, re-track them normally. If not (the common
// case — a clean shutdown already closed them, or the container was orphaned
// by a crash), wipe and remove them immediately rather than leaving dead
// containers with lingering data sitting around.
async function sweepOrphans() {
  let identities;
  try {
    identities = await browser.contextualIdentities.query({});
  } catch (e) {
    return; // feature disabled
  }
  for (const identity of identities) {
    if (!identity.name.startsWith(NAME_PREFIX)) continue;
    const tabs = await browser.tabs.query({ cookieStoreId: identity.cookieStoreId });
    if (tabs.length > 0) {
      burners.set(identity.cookieStoreId, { name: identity.name, createdAt: Date.now() });
      tabs.forEach((t) => tabToStore.set(t.id, identity.cookieStoreId));
    } else {
      await wipeAndRemove(identity.cookieStoreId);
    }
  }
  updateBadge();
}

browser.runtime.onStartup.addListener(sweepOrphans);
browser.runtime.onInstalled.addListener(sweepOrphans);

// --- Messaging with popup -------------------------------------------------
//
// SECURITY: only this extension's own popup may drive these actions.
// Firefox delivers runtime.onMessage events for messages sent by OTHER
// installed extensions too (via runtime.sendMessage(extensionId, msg)), so
// without an explicit sender check, any other extension a user has
// installed could invoke destroy-burner / new-burner against this one.
function isTrustedSender(sender) {
  return !!sender && sender.id === browser.runtime.id;
}

// Only allow opening tabs to ordinary web addresses. Firefox already blocks
// privileged schemes (about:config, chrome:, etc.) for extension-initiated
// tabs.create calls, but we enforce an explicit allowlist here too rather
// than relying solely on that.
function isSafeUrl(url) {
  if (!url || !url.trim()) return true; // falls back to about:blank
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch (e) {
    return false;
  }
}

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !isTrustedSender(sender)) return;

  if (message.type === "new-burner") {
    if (message.url && !isSafeUrl(message.url)) {
      sendResponse({ ok: false, error: "Unsupported URL" });
      return true;
    }
    (async () => {
      try {
        const { tab } = await createBurner(message.url);
        sendResponse({ ok: true, tabId: tab.id });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }

  if (message.type === "list-burners") {
    sendResponse(
      Array.from(burners.entries()).map(([cookieStoreId, meta]) => ({
        cookieStoreId,
        name: meta.name,
        createdAt: meta.createdAt,
      }))
    );
    return true;
  }

  if (message.type === "destroy-burner") {
    // Critical guard: only ever act on a cookieStoreId this extension itself
    // created and is tracking. Without this check, an arbitrary/spoofed
    // cookieStoreId (e.g. "firefox-default") would close the user's normal
    // tabs and wipe their everyday cookies/storage/cache — not just burner
    // data, contradicting what this extension promises to do.
    if (typeof message.cookieStoreId !== "string" || !burners.has(message.cookieStoreId)) {
      sendResponse({ ok: false, error: "Unknown burner" });
      return true;
    }
    (async () => {
      await destroyNow(message.cookieStoreId);
      sendResponse({ ok: true });
    })();
    return true;
  }
});
