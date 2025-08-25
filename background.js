// Sound Schedule — background service worker (MV3)

// Storage keys:
// - "schedules": Schedule[] (see type below)
// - "openTabs": { [scheduleId: string]: number }  // last opened tabId per schedule

/**
 * @typedef {Object} Schedule
 * @property {string} id
 * @property {string} url
 * @property {string} openHHMM            // "HH:MM" 24h
 * @property {string|undefined} closeHHMM // "HH:MM" 24h (optional)
 * @property {boolean} enabled
 * @property {string|undefined} label
 */

const OPEN_PREFIX = "open:";
const CLOSE_PREFIX = "close:";

// --- Helpers

function parseHHMM(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm || "");
  if (!m) throw new Error(`Invalid HH:MM time: ${hhmm}`);
  return { h: Number(m[1]), m: Number(m[2]) };
}

// Next occurrence of HH:MM (today or tomorrow) in local time -> epoch ms
function nextWhen(hhmm) {
  const { h, m } = parseHHMM(hhmm);
  const now = new Date();
  const t = new Date();
  t.setHours(h, m, 0, 0);
  if (t.getTime() <= now.getTime()) {
    // passed already today; schedule for tomorrow
    t.setDate(t.getDate() + 1);
  }
  return t.getTime();
}

async function getSchedules() {
  const { schedules } = await browser.storage.local.get({ schedules: [] });
  return Array.isArray(schedules) ? schedules : [];
}

async function setSchedules(schedules) {
  await browser.storage.local.set({ schedules });
}

async function getOpenTabsMap() {
  const { openTabs } = await browser.storage.local.get({ openTabs: {} });
  return openTabs || {};
}

async function setOpenTabsMap(map) {
  await browser.storage.local.set({ openTabs: map });
}

async function clearAllAlarms() {
  await browser.alarms.clearAll();
}

async function scheduleOpen(id, hhmm) {
  const when = nextWhen(hhmm);
  await browser.alarms.create(OPEN_PREFIX + id, { when });
}

async function scheduleClose(id, hhmm) {
  const when = nextWhen(hhmm);
  await browser.alarms.create(CLOSE_PREFIX + id, { when });
}

async function scheduleAll() {
  await clearAllAlarms();
  const schedules = await getSchedules();
  for (const s of schedules) {
    if (!s.enabled) continue;
    if (s.openHHMM) await scheduleOpen(s.id, s.openHHMM);
    if (s.closeHHMM) await scheduleClose(s.id, s.closeHHMM);
  }
}

async function initDefaults() {
  const { schedules, openTabs } = await browser.storage.local.get({
    schedules: undefined,
    openTabs: undefined
  });
  if (!Array.isArray(schedules)) {
    await browser.storage.local.set({ schedules: [] });
  }
  if (!openTabs || typeof openTabs !== "object") {
    await browser.storage.local.set({ openTabs: {} });
  }
}

// --- Alarm handling

browser.alarms.onAlarm.addListener(async (alarm) => {
  try {
    const name = alarm.name || "";
    const isOpen = name.startsWith(OPEN_PREFIX);
    const isClose = name.startsWith(CLOSE_PREFIX);
    if (!isOpen && !isClose) return;

    const id = name.split(":")[1];
    const schedules = await getSchedules();
    const entry = schedules.find((s) => s.id === id && s.enabled);
    if (!entry) {
      // No longer valid; skip and don't reschedule
      return;
    }

    if (isOpen) {
      // Create the tab (unfortunately, must be active for proper browser auto-play functionality)
      const tab = await browser.tabs.create({ url: entry.url, active: true });
      const map = await getOpenTabsMap();
      map[id] = tab.id;
      await setOpenTabsMap(map);

      // Schedule next day's open
      await scheduleOpen(id, entry.openHHMM);
    } else if (isClose && entry.closeHHMM) {
      const map = await getOpenTabsMap();
      const tabId = map[id];
      if (typeof tabId === "number") {
        try {
          await browser.tabs.remove(tabId);
        } catch (e) {
          // Tab may already be closed or not accessible; ignore.
        }
        // Clear mapping once we've attempted to close it
        delete map[id];
        await setOpenTabsMap(map);
      }
      // Schedule next day's close
      await scheduleClose(id, entry.closeHHMM);
    }
  } catch (err) {
    // Swallow errors to avoid killing the service worker
    console.error("Alarm handler error:", err);
  }
});

// Clean mapping if user manually closes tabs
browser.tabs.onRemoved.addListener(async (closedTabId) => {
  const map = await getOpenTabsMap();
  let changed = false;
  for (const [sid, tid] of Object.entries(map)) {
    if (tid === closedTabId) {
      delete map[sid];
      changed = true;
    }
  }
  if (changed) await setOpenTabsMap(map);
});

// Reschedule on install/startup
browser.runtime.onInstalled.addListener(async () => {
  await initDefaults();
  await scheduleAll();
});
browser.runtime.onStartup.addListener(async () => {
  await initDefaults();
  await scheduleAll();
});

// React to storage changes from the popup (robust even if worker was asleep)
browser.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === "local" && changes.schedules) {
    await scheduleAll();
  }
});

// Optional: explicit reschedule message (popup sends after save for immediacy)
browser.runtime.onMessage.addListener(async (msg) => {
  if (msg && msg.type === "reschedule") {
    await scheduleAll();
    return true;
  }
});
