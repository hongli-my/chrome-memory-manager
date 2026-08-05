// popup.js - Chrome 内存管家 Popup
const $ = (s) => document.querySelector(s);
const fmt = (kb) => { if (!kb || kb <= 0) return '0M'; if (kb >= 1048576) return (kb / 1048576).toFixed(1) + 'G'; return (kb / 1024).toFixed(0) + 'M'; };
const mc = (kb, t) => { if (!t) return 'lo'; const r = kb / t; return r > .25 ? 'hi' : r > .1 ? 'mi' : 'lo'; };
const TC = {
  browser:   { i: '🌐', l: '主进程', c: 0 },
  renderer:  { i: '📄', l: '渲染', c: 1 },
  gpu:       { i: '🎮', l: 'GPU', c: 2 },
  extension: { i: '🧩', l: '扩展', c: 3 },
  utility:   { i: '🔧', l: '工具', c: 4 },
  network:   { i: '📡', l: '网络', c: 5 },
  other:     { i: '⚙️', l: '其他', c: 6 },
};

function send(msg) {
  return new Promise((ok) => {
    const t = setTimeout(() => ok({ error: '超时' }), 30000);
    try {
      chrome.runtime.sendMessage(msg, (r) => { clearTimeout(t); ok(r || { error: '无响应' }); });
    } catch (e) { clearTimeout(t); ok({ error: e.message }); }
  });
}

let curTab = 'all';

document.querySelectorAll('.t').forEach((b) => {
  b.addEventListener('click', () => {
    curTab = b.dataset.t;
    document.querySelectorAll('.t').forEach((x) => x.classList.toggle('on', x.dataset.t === curTab));
    renderList();
  });
});

function renderList() {
  const d = window._data;
  if (!d || !d.nativeAvailable) return;
  const ps = d.processes || [], tkb = d.chromeMemoryKB || 1, tabs = d.tabList || [];
  const ls = $('#ls');
  let h = '';

  if (curTab === 'tabs') {
    const rds = ps.filter((p) => p.type === 'renderer').sort((a, b) => b.rssKB - a.rssKB);
    tabs.forEach((tab, i) => {
      let mem = 0;
      if (tab.discarded) mem = 0;
      else if (i < rds.length) mem = rds[i].rssKB;
      else if (rds.length) mem = rds[rds.length - 1].rssKB;
      tab._mem = mem;
    });
    tabs.sort((a, b) => (b._mem || 0) - (a._mem || 0));
    tabs.forEach((tab) => {
      const cls = 'it' + (tab.discarded ? ' off' : '');
      const mt = tab.discarded ? '休眠' : (tab._mem ? fmt(tab._mem) : '--');
      const mcls = tab.discarded ? '' : mc(tab._mem, tkb);
      const title = (tab.title || '未命名').replace(/</g, '&lt;');
      let url = ''; try { url = new URL(tab.url).hostname.replace('www.', ''); } catch (e) {}
      const badge = tab.active ? '<span class="cur-badge">当前</span>' : '';
      const btn = tab.active || tab.discarded ? '' : '<button class="db" data-d="' + tab.id + '">释放</button>';
      h += '<div class="' + cls + '"><div class="ic c1">📄</div><div class="nf"><div class="nm">' + title + badge + '</div><div class="dt">' + url + '</div></div><div class="mb ' + mcls + '">' + mt + '</div>' + btn + '</div>';
    });
  } else {
    let list = ps;
    if (curTab === 'gpu') list = ps.filter((p) => p.type === 'gpu');
    else if (curTab === 'other') list = ps.filter((p) => p.type !== 'browser' && p.type !== 'renderer' && p.type !== 'gpu');
    list.forEach((p) => {
      const t = p.type || 'other', cfg = TC[t] || TC.other;
      h += '<div class="it"><div class="ic c' + cfg.c + '">' + cfg.i + '</div><div class="nf"><div class="nm">' + cfg.l + '</div><div class="dt">PID ' + p.pid + '</div></div><div class="mb ' + mc(p.rssKB, tkb) + '">' + fmt(p.rssKB) + '</div></div>';
    });
  }
  ls.innerHTML = h || '<div class="empty">暂无</div>';

  // 事件委托：释放按钮
  ls.querySelectorAll('[data-d]').forEach((b) => {
    b.addEventListener('click', function () {
      const id = parseInt(this.dataset.d); this.textContent = '...'; this.disabled = true;
      send({ action: 'discardTab', tabId: id }).then((r) => {
        if (r && r.success) chrome.runtime.sendMessage({ action: 'getAllData' }, (d) => { window._data = d; renderAll(); });
        else { this.textContent = '释放'; this.disabled = false; }
      });
    });
  });
}

function renderAll() {
  const d = window._data;
  if (!d || d.error) { $('#ls').innerHTML = '<div class="empty">⚠️ 加载失败</div>'; return; }
  if (!d.nativeAvailable) { $('#ls').innerHTML = '<div class="hint">需安装 Native Host<br>cd ~/chrome-memory-manager/native_host && ./install.sh</div>'; return; }
  const ps = d.processes || [], ckb = d.chromeMemoryKB || 0, sys = d.system || {}, tabs = d.tabList || [];
  const smb = sys.totalMB || 1, cmb = ckb / 1024, pct = cmb / smb * 100;
  $('#cm').textContent = fmt(ckb);
  $('#bf').style.width = Math.min(pct, 100) + '%';
  $('#bf').style.background = pct > 50 ? '#e8384f' : pct > 30 ? '#ed6a0c' : '#1677ff';
  $('#su').textContent = sys.usedMB ? (sys.usedMB / 1024).toFixed(1) + 'G' : '--';
  $('#st').textContent = smb ? (smb / 1024).toFixed(1) + 'G' : '--';
  const n = { a: ps.length, t: tabs.length, g: 0, o: 0 };
  ps.forEach((p) => { if (p.type === 'gpu') n.g++; else if (p.type !== 'browser' && p.type !== 'renderer') n.o++; });
  $('#nA').textContent = n.a; $('#nT').textContent = n.t; $('#nG').textContent = n.g; $('#nO').textContent = n.o;
  const now = new Date();
  $('#ut').textContent = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2) + ':' + ('0' + now.getSeconds()).slice(-2);
  renderList();
}

// ---- 操作按钮 ----

// 一键释放
$('#rBtn').addEventListener('click', function () {
  const b = this; b.disabled = true; b.textContent = '释放中...';
  send({ action: 'releaseMemory' }).then((r) => {
    if (r && typeof r.discarded === 'number') {
      b.textContent = '✓ 已释放 ' + r.discarded + ' 个';
      setTimeout(() => { b.textContent = '⚡ 一键释放'; b.disabled = false; chrome.runtime.sendMessage({ action: 'getAllData' }, (d) => { window._data = d; renderAll(); }); }, 800);
    } else {
      b.textContent = '⚡ 一键释放'; b.disabled = false;
    }
  });
});

// 清理缓存
$('#cBtn').addEventListener('click', function () {
  const b = this; b.disabled = true; b.textContent = '清理中...';
  send({ action: 'clearCache' }).then((r) => {
    b.textContent = r && r.ok ? '✓ 已清理' : '清理失败';
    setTimeout(() => { b.textContent = '🗑 清理缓存'; b.disabled = false; }, 800);
  });
});

// 收标签
$('#tBtn').addEventListener('click', async function () {
  const b = this;
  const close = $('#opt-close').checked;
  b.disabled = true; b.textContent = '收集中...';
  const r = await send({ action: 'collectTabs', opts: { close } });
  if (r && r.ok) {
    b.textContent = '✓ 已收 ' + r.count + ' 个';
  } else if (r && r.queued) {
    b.textContent = '本地服务未通，已入队';
  } else {
    b.textContent = '失败：' + (r && r.error ? r.error : '未知');
  }
  setTimeout(() => { b.textContent = '📦 收标签'; b.disabled = false; }, 2000);
});

// 收完关闭偏好持久化（右键菜单触发时 popup 未开，需从 storage 读）
$('#opt-close').addEventListener('change', function () {
  chrome.storage.local.set({ collectCloseTab: this.checked });
});

// ---- 初始化 ----
chrome.storage.local.get({ collectCloseTab: true }, (pref) => {
  $('#opt-close').checked = pref.collectCloseTab;
});
chrome.runtime.sendMessage({ action: 'getAllData' }, (d) => {
  window._data = d; renderAll();
  setTimeout(() => {
    chrome.runtime.sendMessage({ action: 'getAllData' }, (d2) => {
      if (d2 && !d2.error) { window._data = d2; renderAll(); }
    });
  }, 800);
});
