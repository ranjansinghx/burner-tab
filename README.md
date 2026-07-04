# Burner Tab

A Firefox extension that opens a tab in a brand-new, isolated container
(a "contextual identity" — the same mechanism behind Firefox's Multi-Account
Containers). Close the tab (and any tabs it spawned in the same container)
and its cookies, localStorage, IndexedDB, cache, and service workers are
wiped and the container itself is deleted — automatically, no cleanup step
needed.

Good for one-off logins, testing a site as a fresh visitor, or anything you
don't want mixing with your normal cookies/session.

## How it works

- Clicking **New Burner Tab** creates a new, uniquely-named container
  (`Burner-xxxx`) and opens a tab inside it.
- If that page opens more tabs in the same container (e.g. `target="_blank"`
  links), they're tracked too — the burner isn't considered "closed" until
  every tab belonging to its container is gone.
- The moment the last tab closes, the extension wipes only that container's
  data (`browsingData.remove` scoped to its `cookieStoreId` — nothing else on
  your system is touched) and deletes the container.
- The popup lists all currently active burners with a **Destroy now** button
  per burner, for closing one early without hunting down its tab.
- If Firefox restarts (crash, update) with orphaned burner containers left
  over, the extension sweeps and cleans them up on startup.

## Install in Firefox (temporary, for development/testing)

1. Unzip this folder
2. Go to `about:debugging#/runtime/this-firefox`
3. Click **Load Temporary Add-on…**
4. Select `manifest.json` inside the unzipped folder
5. Click the toolbar icon → **New Burner Tab**

## Notes

- This uses Firefox's contextual identities feature, which is Firefox-only
  (no Chrome/Chromium equivalent).
- The container's presence is visible in Firefox's own container UI (colored
  tab border, container indicator) — this isn't a hidden or covert tool, it's
  a convenience layer for cleanup around a feature Firefox already exposes.
- Wiping is scoped by `cookieStoreId`, so it never touches cookies or storage
  belonging to your regular tabs or other containers.
