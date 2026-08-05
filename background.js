// background.js - Chrome 内存管家 v3.2 (Memory Monitor + OneTab)
import { ENDPOINT, LISTING_URL } from './config.js';

// ===================== 0. 保活 / Badge =====================
const NATIVE_HOST = 'com.chrome.memory.manager';
let badgeTimer = null;

async function waitUntil(promise) {
  const keepAlive = setInterval(chrome.runtime.getPlatformInfo, 25000);
  try {
    return await promise; // 必须 return，否则 sendResponse 收到的是 undefined
  } finally {
    clearInterval(keepAlive);
  }
}

function badge(text, color) {
  chrome.action.setBadgeText({ text: String(text) });
  if (color) chrome.action.setBadgeBackgroundColor({ color });
}

// ===================== 1. 原生 Native Host =====================
function sendNative(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST, msg, (r) => {
        if (chrome.runtime.lastError) resolve({ error: chrome.runtime.lastError.message });
        else resolve(r || { error: 'Empty' });
      });
    } catch (e) { resolve({ error: e.message }); }
  });
}

// ===================== 2. 内存 Badge =====================
async function updateBadge() {
  const d = await sendNative({ action: 'getAll' });
  if (!d || d.error || !d.chrome) {
    badge('?', '#999');
    return;
  }
  const mb = (d.chrome.totalRSS_KB || 0) / 1024;
  const text = mb >= 1024 ? (mb / 1024).toFixed(1) + 'G' : Math.round(mb) + 'M';
  const totalMB = (d.system && d.system.totalMB) || 1;
  const pct = mb / totalMB;
  badge(text, pct > 0.5 ? '#e8384f' : pct > 0.3 ? '#ed6a0c' : '#00b578');
  chrome.action.setTitle({ title: 'Chrome: ' + text + ' / 系统: ' + (totalMB / 1024).toFixed(0) + 'G' });
}

let cachedData = null;

async function refreshData() {
  const [nativeData, tabs] = await Promise.all([
    sendNative({ action: 'getAll' }),
    new Promise((resolve) => chrome.tabs.query({}, resolve)),
  ]);
  cachedData = {
    nativeAvailable: !!(nativeData && !nativeData.error && nativeData.chrome),
    processes: (nativeData && nativeData.chrome) ? nativeData.chrome.processes : [],
    chromeMemoryKB: (nativeData && nativeData.chrome) ? nativeData.chrome.totalRSS_KB : 0,
    system: (nativeData && nativeData.system && !nativeData.system.error) ? nativeData.system : {},
    tabList: tabs.map((t) => ({
      id: t.id, title: t.title || '未命名', url: t.url || '',
      favIconUrl: t.favIconUrl || '', discarded: t.discarded, active: t.active,
    })),
  };
  return cachedData;
}

function startBadge() {
  if (badgeTimer) clearInterval(badgeTimer);
  updateBadge();
  badgeTimer = setInterval(updateBadge, 10000);
}

chrome.runtime.onStartup.addListener(startBadge);
chrome.runtime.onInstalled.addListener(startBadge);

// ===================== 3. 动作1：释放内存 =====================
async function releaseMemory() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const candidates = tabs.filter((t) =>
    !t.active && !t.pinned && !t.audible && !t.discarded &&
    t.status === 'complete' && /^https?:/.test(t.url)
  );
  const results = await Promise.allSettled(candidates.map((t) => chrome.tabs.discard(t.id)));
  const discarded = results.filter((r) => r.status === 'fulfilled' && r.value).length;
  setTimeout(updateBadge, 500);
  return { discarded, total: candidates.length };
}

// ===================== 4. 动作2：清理缓存 =====================
async function clearCache() {
  await chrome.browsingData.removeCache({});
  return { ok: true };
}

// ===================== 5. 动作3：收标签（OneTab）=====================
async function collectTabs(opts = {}) {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const httpTabs = tabs.filter((t) => /^https?:/.test(t.url));
  const payload = {
    tabs: httpTabs.map((t) => ({ url: t.url, title: t.title, favIconUrl: t.favIconUrl })),
    title: opts.title,
    close: opts.close !== false,
    source: 'chrome-memory-manager',
  };
  try {
    const resp = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) throw new Error('server ' + resp.status);
  } catch (e) {
    const data = await chrome.storage.local.get({ pendingCollects: [] });
    data.pendingCollects.push(payload);
    await chrome.storage.local.set({ pendingCollects: data.pendingCollects });
    return { ok: false, error: String(e), queued: true };
  }
  if (payload.close) {
    await chrome.tabs.remove(httpTabs.map((t) => t.id));
  }
  await chrome.tabs.create({ url: LISTING_URL });
  return { ok: true, count: payload.tabs.length };
}

// ===================== 6. 失败重试队列 =====================
async function flushPendingCollects() {
  const data = await chrome.storage.local.get({ pendingCollects: [] });
  const queue = data.pendingCollects;
  if (!queue.length) return;
  const remaining = [];
  for (const payload of queue) {
    try {
      const resp = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) throw new Error('server ' + resp.status);
    } catch (e) { remaining.push(payload); }
  }
  await chrome.storage.local.set({ pendingCollects: remaining });
}

chrome.alarms.create('flush-pending', { periodInMinutes: 5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'flush-pending') waitUntil(flushPendingCollects());
});
waitUntil(flushPendingCollects());

// ===================== 7. 消息分发 =====================
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.action) return;
  let p;

  // --- 内存监控类（面板 / popup 用）---
  if (msg.action === 'getAllData') {
    if (cachedData) {
      const snap = Object.assign({}, cachedData, { _cached: true });
      sendResponse(snap);
      refreshData();
    } else {
      refreshData().then((d) => sendResponse(d)).catch((e) => sendResponse({ error: e.message }));
    }
    return true;
  }
  if (msg.action === 'discardTab') {
    chrome.tabs.discard(msg.tabId, () => {
      sendResponse(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : { success: true });
      updateBadge();
    });
    return true;
  }

  // --- OneTab / 全局动作 ---
  if (msg.action === 'releaseMemory') p = releaseMemory();
  else if (msg.action === 'clearCache') p = clearCache();
  else if (msg.action === 'collectTabs') p = collectTabs(msg.opts || {});
  else return;

  waitUntil(p).then(
    (r) => sendResponse(r),
    (e) => sendResponse({ ok: false, error: String(e) })
  );
  return true;
});

// ===================== 8. 快捷键 =====================
chrome.commands.onCommand.addListener((command) => {
  if (command === 'release-memory') waitUntil(releaseMemory());
  else if (command === 'clear-cache') waitUntil(clearCache());
  else if (command === 'collect-tabs') waitUntil(collectTabs());
});
