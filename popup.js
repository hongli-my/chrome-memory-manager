// popup.js - Chrome 内存管家 Popup
var $=function(s){return document.querySelector(s)};
var fmt=function(kb){if(!kb||kb<=0)return'0M';if(kb>=1048576)return(kb/1048576).toFixed(1)+'G';return(kb/1024).toFixed(0)+'M'};
var mc=function(kb,t){if(!t)return'lo';var r=kb/t;return r>.25?'hi':r>.1?'mi':'lo'};
var TC={browser:{i:'🌐',l:'主进程',c:0},renderer:{i:'📄',l:'渲染',c:1},gpu:{i:'🎮',l:'GPU',c:2},extension:{i:'🧩',l:'扩展',c:3},utility:{i:'🔧',l:'工具',c:4},network:{i:'📡',l:'网络',c:5},other:{i:'⚙️',l:'其他',c:6}};

function send(msg){
  return new Promise(function(ok){
    var t=setTimeout(function(){ok({error:'T'})},5000);
    try{chrome.runtime.sendMessage(msg,function(r){clearTimeout(t);ok(r||{error:'E'})})}
    catch(e){clearTimeout(t);ok({error:e.message})}
  });
}

var curTab='all';

document.querySelectorAll('.t').forEach(function(b){
  b.addEventListener('click',function(){
    curTab=b.dataset.t;
    document.querySelectorAll('.t').forEach(function(x){x.classList.toggle('on',x.dataset.t===curTab)});
    renderList();
  });
});

function renderList(){
  var d=window._data;
  if(!d||!d.nativeAvailable)return;
  var ps=d.processes||[],tkb=d.chromeMemoryKB||1,tabs=d.tabList||[];
  var ls=$('#ls'),h='';

  if(curTab==='tabs'){
    var rds=ps.filter(function(p){return p.type==='renderer'}).sort(function(a,b){return b.rssKB-a.rssKB});
    tabs.forEach(function(tab,i){
      var mem=0;
      if(tab.discarded)mem=0;
      else if(i<rds.length)mem=rds[i].rssKB;
      else if(rds.length)mem=rds[rds.length-1].rssKB;
      tab._mem=mem;
    });
    tabs.sort(function(a,b){return(b._mem||0)-(a._mem||0)});
    tabs.forEach(function(tab){
      var cls='it'+(tab.discarded?' off':'');
      var mt=tab.discarded?'休眠':(tab._mem?fmt(tab._mem):'--');
      var mcls=tab.discarded?'':mc(tab._mem,tkb);
      var title=(tab.title||'未命名').replace(/</g,'&lt;');
      var url='';try{url=new URL(tab.url).hostname.replace('www.','')}catch(e){}
      var badge=tab.active?'<span style="font-size:8px;background:#e8f2ff;color:#1677ff;padding:0 3px;border-radius:2px;margin-left:4px">当前</span>':'';
      var btn=tab.active||tab.discarded?'':'<button class="db" data-d="'+tab.id+'">释放</button>';
      h+='<div class="'+cls+'"><div class="ic c1">📄</div><div class="nf"><div class="nm">'+title+badge+'</div><div class="dt">'+url+'</div></div><div class="mb '+mcls+'">'+mt+'</div>'+btn+'</div>';
    });
  }else{
    var list=ps;
    if(curTab==='gpu')list=ps.filter(function(p){return p.type==='gpu'});
    else if(curTab==='other')list=ps.filter(function(p){return p.type!=='browser'&&p.type!=='renderer'&&p.type!=='gpu'});
    list.forEach(function(p){
      var t=p.type||'other',cfg=TC[t]||TC.other;
      h+='<div class="it"><div class="ic c'+cfg.c+'">'+cfg.i+'</div><div class="nf"><div class="nm">'+cfg.l+'</div><div class="dt">PID '+p.pid+'</div></div><div class="mb '+mc(p.rssKB,tkb)+'">'+fmt(p.rssKB)+'</div></div>';
    });
  }
  ls.innerHTML=h||'<div style="text-align:center;padding:24px;color:#ccc">暂无</div>';
  ls.querySelectorAll('[data-d]').forEach(function(b){
    b.addEventListener('click',function(){
      var id=parseInt(b.dataset.d);b.textContent='...';b.disabled=true;
      send({action:'discardTab',tabId:id}).then(function(r){
        if(r&&r.success)chrome.runtime.sendMessage({action:'getAllData'},function(d){window._data=d;renderAll()});
        else{b.textContent='释放';b.disabled=false}
      });
    });
  });
}

function renderAll(){
  var d=window._data;
  if(!d||d.error){$('#ls').innerHTML='<div style="text-align:center;padding:24px;color:#ccc">⚠️ 加载失败</div>';return}
  if(!d.nativeAvailable){$('#ls').innerHTML='<div style="padding:12px;font-size:11px;color:#888">需安装 Native Host<br>cd ~/chrome-memory-manager/native_host && ./install.sh</div>';return}
  var ps=d.processes||[],ckb=d.chromeMemoryKB||0,sys=d.system||{},tabs=d.tabList||[];
  var smb=sys.totalMB||1,cmb=ckb/1024,pct=cmb/smb*100;
  $('#cm').textContent=fmt(ckb);
  $('#bf').style.width=Math.min(pct,100)+'%';
  $('#bf').style.background=pct>50?'#e8384f':pct>30?'#ed6a0c':'#1677ff';
  $('#su').textContent=sys.usedMB?(sys.usedMB/1024).toFixed(1)+'G':'--';
  $('#st').textContent=smb?(smb/1024).toFixed(1)+'G':'--';
  var n={a:ps.length,t:tabs.length,g:0,o:0};
  ps.forEach(function(p){if(p.type==='gpu')n.g++;else if(p.type!=='browser'&&p.type!=='renderer')n.o++});
  $('#nA').textContent=n.a;$('#nT').textContent=n.t;$('#nG').textContent=n.g;$('#nO').textContent=n.o;
  var now=new Date();
  $('#ut').textContent=('0'+now.getHours()).slice(-2)+':'+('0'+now.getMinutes()).slice(-2)+':'+('0'+now.getSeconds()).slice(-2);
  renderList();
}

// 操作
$('#rBtn').addEventListener('click',function(){
  var b=$('#rBtn');b.disabled=true;b.textContent='释放中...';
  send({action:'discardAllInactive'}).then(function(r){
    if(r&&r.success){b.textContent='✓ 已释放'+r.discarded+'个';setTimeout(function(){b.textContent='⚡ 一键释放';b.disabled=false;chrome.runtime.sendMessage({action:'getAllData'},function(d){window._data=d;renderAll()})},800)}
    else{b.textContent='⚡ 一键释放';b.disabled=false}
  });
});
$('#cBtn').addEventListener('click',function(){
  var b=$('#cBtn');b.disabled=true;b.textContent='清理中...';
  send({action:'clearCache'}).then(function(r){
    b.textContent=r&&r.success?'✓ 已清理':'清理失败';
    setTimeout(function(){b.textContent='🗑 清理缓存';b.disabled=false},800);
  });
});

// 初始化：先用缓存数据渲染，再异步刷新
chrome.runtime.sendMessage({action:'getAllData'},function(d){
  window._data=d;renderAll();
  // 延迟 100ms 再拉一次最新数据（等待后台 refreshData 完成）
  setTimeout(function(){
    chrome.runtime.sendMessage({action:'getAllData'},function(d2){
      if(d2&&!d2.error){window._data=d2;renderAll()}
    });
  },800);
});
