// background.js - Chrome 内存管家 v3.1 (Badge + Side Panel)
var NATIVE_HOST = 'com.chrome.memory.manager';
var badgeTimer = null;

// 点击图标 → 打开侧边栏
chrome.action.onClicked.addListener(function(tab) {
  chrome.sidePanel.open({ tabId: tab.id });
});

function sendNative(msg) {
  return new Promise(function(ok) {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST, msg, function(r) {
        if (chrome.runtime.lastError) ok({ error: chrome.runtime.lastError.message });
        else ok(r || { error: 'Empty' });
      });
    } catch (e) { ok({ error: e.message }); }
  });
}

// Badge 更新
function updateBadge() {
  sendNative({ action: 'getAll' }).then(function(d) {
    if (!d || d.error || !d.chrome) {
      chrome.action.setBadgeText({ text: '?' });
      chrome.action.setBadgeBackgroundColor({ color: '#999' });
      return;
    }
    var mb = (d.chrome.totalRSS_KB || 0) / 1024;
    var text;
    if (mb >= 1024) text = (mb / 1024).toFixed(1) + 'G';
    else text = Math.round(mb) + 'M';
    chrome.action.setBadgeText({ text: text });
    // 颜色按占比
    var totalMB = (d.system && d.system.totalMB) || 1;
    var pct = mb / totalMB;
    chrome.action.setBadgeBackgroundColor({
      color: pct > 0.5 ? '#e8384f' : pct > 0.3 ? '#ed6a0c' : '#00b578'
    });
    // 设置 title 显示详情
    chrome.action.setTitle({ title: 'Chrome: ' + text + ' / 系统: ' + ((totalMB / 1024).toFixed(0)) + 'G' });
  });
}

// 缓存数据给 popup 用
var cachedData = null;

function refreshData() {
  return Promise.all([
    sendNative({ action: 'getAll' }),
    new Promise(function(ok) {
      chrome.tabs.query({}, function(tabs) {
        ok(tabs || []);
      });
    })
  ]).then(function(results) {
    var nativeData = results[0];
    var tabs = results[1];
    cachedData = {
      nativeAvailable: !!(nativeData && !nativeData.error && nativeData.chrome),
      processes: nativeData && nativeData.chrome ? nativeData.chrome.processes : [],
      chromeMemoryKB: nativeData && nativeData.chrome ? nativeData.chrome.totalRSS_KB : 0,
      system: (nativeData && nativeData.system && !nativeData.system.error) ? nativeData.system : {},
      tabList: tabs.map(function(t) {
        return { id: t.id, title: t.title || '未命名', url: t.url || '', favIconUrl: t.favIconUrl || '', discarded: t.discarded, active: t.active };
      })
    };
    return cachedData;
  });
}

// 启动时更新 badge，每 10 秒
chrome.runtime.onStartup.addListener(startBadge);
chrome.runtime.onInstalled.addListener(startBadge);

function startBadge() {
  if (badgeTimer) clearInterval(badgeTimer);
  updateBadge();
  badgeTimer = setInterval(updateBadge, 10000);
}

// 消息处理
chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse) {
  if (msg.action === 'getAllData') {
    // 先返回缓存数据，让侧边栏秒开；然后异步刷新
    if (cachedData) {
      var snap = Object.assign({}, cachedData, { _cached: true });
      sendResponse(snap);
      // 后台刷新，下次打开或 badge 更新时拿到最新数据
      refreshData();
    } else {
      refreshData().then(function(d) { sendResponse(d); }).catch(function(e) { sendResponse({ error: e.message }); });
    }
    return true;
  }
  if (msg.action === 'discardTab') {
    chrome.tabs.discard(msg.tabId, function() {
      sendResponse(chrome.runtime.lastError ? { success: false, error: chrome.runtime.lastError.message } : { success: true });
      updateBadge();
    });
    return true;
  }
  if (msg.action === 'discardAllInactive') {
    chrome.tabs.query({ active: false }, function(tabs) {
      var n = 0;
      tabs.forEach(function(t) { if (!t.discarded) { try { chrome.tabs.discard(t.id); n++; } catch(e) {} } });
      sendResponse({ success: true, discarded: n });
      setTimeout(updateBadge, 500);
    });
    return true;
  }
  if (msg.action === 'clearCache') {
    chrome.browsingData.removeCache({ since: 0 }, function() { sendResponse({ success: true }); });
    return true;
  }
});
