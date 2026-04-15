// ── Snooze Duration Definitions ──
function getSnoozeOptions() {
  const now = new Date();

  function addHours(h) { return new Date(now.getTime() + h * 3600_000); }
  function addDays(d) { return new Date(now.getTime() + d * 86400_000); }

  function nextMonday() {
    const d = new Date(now);
    const day = d.getDay(); // 0=Sun
    const daysUntil = day === 0 ? 1 : day === 1 ? 7 : 8 - day;
    d.setDate(d.getDate() + daysUntil);
    d.setHours(9, 0, 0, 0);
    return d;
  }

  function addMonths(m) {
    const d = new Date(now);
    d.setMonth(d.getMonth() + m);
    d.setHours(9, 0, 0, 0);
    return d;
  }

  return [
    { icon: "⏰", label: "1 Hour",    sub: fmt(addHours(1)),     wake: addHours(1).getTime() },
    { icon: "🕐", label: "3 Hours",   sub: fmt(addHours(3)),     wake: addHours(3).getTime() },
    { icon: "🌅", label: "1 Day",     sub: fmt(addDays(1)),      wake: addDays(1).getTime() },
    { icon: "📅", label: "1 Week",    sub: fmt(addDays(7)),      wake: addDays(7).getTime() },
    { icon: "💼", label: "Next Mon",  sub: fmtDate(nextMonday()),wake: nextMonday().getTime() },
    { icon: "📆", label: "2 Weeks",   sub: fmtDate(addDays(14)), wake: addDays(14).getTime() },
    { icon: "🗓️", label: "3 Weeks",   sub: fmtDate(addDays(21)), wake: addDays(21).getTime() },
    { icon: "📦", label: "1 Month",   sub: fmtDate(addMonths(1)),wake: addMonths(1).getTime() },
    { icon: "🗃️", label: "3 Months",  sub: fmtDate(addMonths(3)),wake: addMonths(3).getTime() },
    { icon: "📚", label: "6 Months",  sub: fmtDate(addMonths(6)),wake: addMonths(6).getTime() },
  ];
}

function fmt(d) {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function fmtDate(d) {
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
function fmtFull(ts) {
  const d = new Date(ts);
  const now = new Date();
  const diffMs = ts - now.getTime();
  const diffDays = Math.ceil(diffMs / 86400_000);

  if (diffDays <= 0) return "any moment";
  if (diffDays === 1) return "tomorrow " + fmt(d);
  if (diffDays < 7)
    return d.toLocaleDateString([], { weekday: "short" }) + " " + fmt(d);
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}
function timeAgo(ts) {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ── DOM refs ──
const grid = document.getElementById("snooze-grid");
const tabTitle = document.getElementById("current-tab-title");
const badgeEl = document.getElementById("badge");
const views = {
  snooze: document.getElementById("view-snooze"),
  list: document.getElementById("view-list"),
  backup: document.getElementById("view-backup"),
};

let currentTab = null;

// ── Init ──
async function init() {
  // Get current tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;
  tabTitle.textContent = tab.title || tab.url;

  // Render snooze buttons
  renderSnoozeGrid();

  // Update badge
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
  updateLocalBadge(snoozedTabs.length);

  // Navigation
  document.getElementById("btn-list").addEventListener("click", () => showView("list"));
  document.getElementById("btn-backup").addEventListener("click", () => showView("backup"));
  document.querySelectorAll("[data-back]").forEach((b) =>
    b.addEventListener("click", () => showView("snooze"))
  );

  // Backup buttons
  document.getElementById("btn-export").addEventListener("click", exportBackup);
  document.getElementById("btn-import").addEventListener("click", () =>
    document.getElementById("file-import").click()
  );
  document.getElementById("file-import").addEventListener("change", importBackup);
}

function renderSnoozeGrid() {
  grid.innerHTML = "";
  for (const opt of getSnoozeOptions()) {
    const btn = document.createElement("button");
    btn.className = "snooze-btn";
    btn.innerHTML = `
      <span class="icon">${opt.icon}</span>
      <span class="details">
        <span class="label">${opt.label}</span>
        <span class="sublabel">${opt.sub}</span>
      </span>`;
    btn.addEventListener("click", () => snoozeCurrentTab(opt.wake, opt.label));
    grid.appendChild(btn);
  }
}

async function snoozeCurrentTab(wakeAt, label) {
  if (!currentTab || !currentTab.url || !isSafeUrl(currentTab.url)) {
    toast("Can't snooze this tab");
    return;
  }

  await chrome.runtime.sendMessage({
    type: "snoozeTab",
    tab: {
      id: currentTab.id,
      url: currentTab.url,
      title: currentTab.title,
      favIconUrl: currentTab.favIconUrl,
    },
    wakeAt,
    label,
  });

  toast(`Snoozed for ${label.toLowerCase()}`);
  setTimeout(() => window.close(), 600);
}

// ── Views ──
function showView(name) {
  for (const [k, el] of Object.entries(views)) {
    el.classList.toggle("active", k === name);
  }
  if (name === "list") renderSleepingList();
}

async function renderSleepingList() {
  const list = document.getElementById("sleeping-list");
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");

  if (snoozedTabs.length === 0) {
    list.innerHTML = `<div class="empty-state"><div class="emoji">🌙</div>No sleeping tabs</div>`;
    return;
  }

  // Sort by wake time
  snoozedTabs.sort((a, b) => a.wakeAt - b.wakeAt);

  list.innerHTML = snoozedTabs
    .map(
      (t) => `
    <div class="sleep-item" data-id="${t.id}">
      <img class="sleep-favicon" src="${t.favicon || "icons/icon16.png"}" onerror="this.src='icons/icon16.png'">
      <div class="sleep-info">
        <div class="sleep-title" title="${escHtml(t.title)}">${escHtml(t.title)}</div>
        <div class="sleep-meta">Wakes ${fmtFull(t.wakeAt)} · snoozed ${timeAgo(t.snoozedAt)}</div>
      </div>
      <div class="sleep-actions">
        <button class="wake-btn" title="Wake now">☀️</button>
        <button class="delete-btn" title="Delete">🗑️</button>
      </div>
    </div>`
    )
    .join("");

  list.querySelectorAll(".wake-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.target.closest(".sleep-item").dataset.id;
      await wakeTab(id);
    });
  });
  list.querySelectorAll(".delete-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.target.closest(".sleep-item").dataset.id;
      await deleteTab(id);
    });
  });
}

async function wakeTab(id) {
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
  const tab = snoozedTabs.find((t) => t.id === id);
  if (tab) {
    chrome.tabs.create({ url: tab.url, active: true });
    const updated = snoozedTabs.filter((t) => t.id !== id);
    await chrome.storage.local.set({ snoozedTabs: updated });
    chrome.alarms.clear(`snooze-${id}`);
    chrome.runtime.sendMessage({ type: "updateBadge", count: updated.length });
    updateLocalBadge(updated.length);
    renderSleepingList();
    toast("Tab woken up!");
  }
}

async function deleteTab(id) {
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
  const updated = snoozedTabs.filter((t) => t.id !== id);
  await chrome.storage.local.set({ snoozedTabs: updated });
  chrome.alarms.clear(`snooze-${id}`);
  chrome.runtime.sendMessage({ type: "updateBadge", count: updated.length });
  updateLocalBadge(updated.length);
  renderSleepingList();
  toast("Tab deleted");
}

// ── Backup ──
async function exportBackup() {
  const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
  const data = {
    version: 1,
    exportedAt: new Date().toISOString(),
    tabs: snoozedTabs,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `tab-snooze-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast(`Exported ${snoozedTabs.length} tabs`);
}

async function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const importedTabs = data.tabs || [];

    if (!Array.isArray(importedTabs)) throw new Error("Invalid format");

    const { snoozedTabs = [] } = await chrome.storage.local.get("snoozedTabs");
    const existingUrls = new Set(snoozedTabs.map((t) => t.url + "|" + t.wakeAt));

    let added = 0;
    for (const tab of importedTabs) {
      if (!tab.url || !isSafeUrl(tab.url)) continue; // skip unsafe URLs
      const key = tab.url + "|" + tab.wakeAt;
      if (!existingUrls.has(key)) {
        // Ensure a valid ID
        tab.id = tab.id || crypto.randomUUID();
        snoozedTabs.push(tab);
        existingUrls.add(key);

        // Re-register alarm if still in the future
        if (tab.wakeAt > Date.now()) {
          chrome.alarms.create(`snooze-${tab.id}`, { when: tab.wakeAt });
        }
        added++;
      }
    }

    await chrome.storage.local.set({ snoozedTabs });
    chrome.runtime.sendMessage({ type: "updateBadge", count: snoozedTabs.length });
    updateLocalBadge(snoozedTabs.length);
    toast(`Imported ${added} new tabs`);
  } catch (err) {
    toast("Invalid backup file");
  }
  e.target.value = "";
}

// ── Helpers ──
function updateLocalBadge(count) {
  badgeEl.textContent = count;
  badgeEl.classList.toggle("hidden", count === 0);
}

function escHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function isSafeUrl(url) {
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

function toast(msg) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2000);
}

// ── Go ──
init();
