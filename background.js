// ── Background Service Worker ──
// Handles alarms and wakes snoozed tabs on time.

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith("snooze-")) return;

  const id = alarm.name.replace("snooze-", "");
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
  const tab = snoozedTabs.find((t) => t.id === id);

  if (tab && isSafeUrl(tab.url)) {
    chrome.tabs.create({ url: tab.url, active: false });
    const updated = snoozedTabs.filter((t) => t.id !== id);
    await chrome.storage.local.set({ snoozedTabs: updated });
    updateBadge(updated.length);
  }
});

// On startup, reconcile any tabs that should have woken while Chrome was closed
chrome.runtime.onStartup.addListener(reconcile);
chrome.runtime.onInstalled.addListener(reconcile);

async function reconcile() {
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
  const now = Date.now();
  const overdue = snoozedTabs.filter((t) => t.wakeAt <= now);
  const remaining = snoozedTabs.filter((t) => t.wakeAt > now);

  for (const tab of overdue) {
    if (isSafeUrl(tab.url)) chrome.tabs.create({ url: tab.url, active: false });
  }

  if (overdue.length > 0) {
    await chrome.storage.local.set({ snoozedTabs: remaining });
  }

  // Re-register alarms for remaining tabs (alarms don't survive updates)
  for (const tab of remaining) {
    chrome.alarms.create(`snooze-${tab.id}`, { when: tab.wakeAt });
  }

  updateBadge(remaining.length);
}

function updateBadge(count) {
  chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#6C5CE7" });
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "updateBadge") {
    updateBadge(msg.count);
  }
  if (msg.type === "snoozeTab") {
    snoozeTab(msg.tab, msg.wakeAt, msg.label).then(sendResponse);
    return true; // async
  }
});

function isSafeUrl(url) {
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

async function snoozeTab(tabInfo, wakeAt, label) {
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
  const entry = {
    id: crypto.randomUUID(),
    url: tabInfo.url,
    title: tabInfo.title,
    favicon: tabInfo.favIconUrl || "",
    snoozedAt: Date.now(),
    wakeAt,
    label,
  };
  snoozedTabs.push(entry);
  await chrome.storage.local.set({ snoozedTabs });
  chrome.alarms.create(`snooze-${entry.id}`, { when: wakeAt });
  updateBadge(snoozedTabs.length);

  // Close the original tab
  if (tabInfo.id) {
    chrome.tabs.remove(tabInfo.id);
  }
  return entry;
}
