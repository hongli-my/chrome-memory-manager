// panel.js - Chrome 内存管家 Side Panel
var $=function(s){return document.querySelector(s)};
var fmt=function(kb){if(!kb||kb<=0)return'0M';if(kb>=1048576)return(kb/1048576).toFixed(1)+'G';return(kb/1024).toFixed(0)+'M'};
var mc=function(kb,t){if(!t)return'lo';var r=kb/t;return r>.25?'hi':r>.1?'mi':'lo'};
var TC={browser:{i:'🌐',l:'主进程',c:0},renderer:{i:'📄',l:'渲染',c:1},gpu:{i:'🎮',l:'GPU',c:2},extension:{i:'🧩',l:'扩展',c:3},utility:{i:'🔧',l:'工具',c:4},network:{i:'📡',l:'网络',c:5},other:{i:'⚙️',l:'其他',c:6}};

function send(msg){
  return new Promise(function(ok){
    var t=setTimeout(function(){ok({error:'timeout'})},5000);
    try{
      chrome.runtime.sendMessage(msg,function(r){
        clearTimeout(t);
        if(chrome.runtime.lastError){ok({error:chrome.runtime.lastError.message});return}
        ok(r||{error:'empty'});
      });
    }catch(e){clearTimeout(t);ok({error:e.message})}
  });
}

function toast(s){
  var o=document.querySelector('.toast');if(o)o.remove();
  var d=document.createElement('div');d.className='toast';d.textContent=s;
  document.body.appendChild(d);setTimeout(function(){d.remove()},2200);
}

var curTab='all',lastD=null;

// Tab 切换
document.querySelectorAll('.t').forEach(function(b){
  b.addEventListener('click',function(){
    curTab=b.dataset.t;
    document.querySelectorAll('.t').forEach(function(x){x.classList.toggle('active',x.dataset.t===curTab)});
    renderList();
  });
});

// ★ 事件委托：释放按钮点击 — 绑定一次，不怕 innerHTML 替换丢失
document.getElementById('ls').addEventListener('click',function(e){
  var b=e.target.closest('[data-d]');
  if(!b||b.disabled)return;
  var id=parseInt(b.dataset.d);
  b.textContent='...';b.disabled=true;
  send({action:'discardTab',tabId:id}).then(function(r){
    if(r&&r.success){toast('已释放');setTimeout(render,600)}
    else{toast(r&&r.error||'失败');b.textContent='释放';b.disabled=false}
  });
});

function renderList(){
  if(!lastD||!lastD.nativeAvailable)return;
  var ps=lastD.processes||[],tkb=lastD.chromeMemoryKB||1,tabs=lastD.tabList||[];
  var ls=$('#ls'),h='';

  if(curTab==='tabs'){
    var rds=ps.filter(function(p){return p.type==='renderer'}).sort(function(a,b){return b.rssKB-a.rssKB});
    tabs.forEach(function(tab,i){
      var mem=0;
      if(tab.discarded){mem=0}
      else if(i<rds.length){mem=rds[i].rssKB}
      else if(rds.length){mem=rds[rds.length-1].rssKB}
      tab._mem=mem;
    });
    tabs.sort(function(a,b){return(b._mem||0)-(a._mem||0)});
    tabs.forEach(function(tab){
      var cls='it'+(tab.discarded?' off':'');
      var memTxt=tab.discarded?'休眠':(tab._mem?fmt(tab._mem):'--');
      var memCls=tab.discarded?'':mc(tab._mem,tkb);
      var title=(tab.title||'未命名').replace(/</g,'&lt;').replace(/"/g,'&quot;');
      var url='';try{url=new URL(tab.url).hostname.replace('www.','')}catch(e){}
      var badge=tab.active?'<span style="font-size:9px;background:#e8f2ff;color:#1677ff;padding:0 4px;border-radius:2px">当前</span>':'';
      var btn=tab.active||tab.discarded?'':'<button class="db" data-d="'+tab.id+'">释放</button>';
      h+='<div class="'+cls+'"><div class="ic c1">📄</div><div class="nf"><div class="nm">'+title+badge+'</div><div class="dt">'+url+'</div></div><div class="mb '+memCls+'">'+memTxt+'</div>'+btn+'</div>';
    });
  }else{
    var list=ps;
    if(curTab==='gpu')list=ps.filter(function(p){return p.type==='gpu'});
    else if(curTab==='other')list=ps.filter(function(p){return p.type!=='browser'&&p.type!=='renderer'&&p.type!=='gpu'});
    list.forEach(function(p){
      var t=p.type||'other',cfg=TC[t]||TC.other;
      var memCls=mc(p.rssKB,tkb);
      h+='<div class="it"><div class="ic c'+cfg.c+'">'+cfg.i+'</div><div class="nf"><div class="nm">'+cfg.l+'</div><div class="dt">PID '+p.pid+'</div></div><div class="mb '+memCls+'">'+fmt(p.rssKB)+'</div></div>';
    });
  }
  ls.innerHTML=h||'<div style="text-align:center;padding:32px;color:#ccc">暂无</div>';
  // 不再逐按钮绑定，事件委托已处理
}

function render(){
  send({action:'getAllData'}).then(function(d){
    if(!d||d.error){$('#ls').innerHTML='<div style="text-align:center;padding:32px;color:#ccc">⚠️ '+(d&&d.error||'加载失败')+'</div>';return}
    lastD=d;
    renderFromData(d);
    if(d._cached){
      setTimeout(function(){
        send({action:'getAllData'}).then(function(d2){
          if(d2&&!d2.error){lastD=d2;renderFromData(d2)}
        });
      },800);
    }
  });
}

function renderFromData(d){
  var ps=d.processes||[],ckb=d.chromeMemoryKB||0,sys=d.system||{},tabs=d.tabList||[];
  var smb=sys.totalMB||0,cmb=ckb/1024,pct=smb>0?cmb/smb*100:0;
  $('#cm').textContent=fmt(ckb);
  $('#bf').style.width=Math.min(pct,100)+'%';
  $('#bf').style.background=pct>50?'#e8384f':pct>30?'#ed6a0c':'#1677ff';
  $('#su').textContent=sys.usedMB?(sys.usedMB/1024).toFixed(1)+'G':'--';
  $('#st').textContent=smb?(smb/1024).toFixed(1)+'G':'--';
  var n={a:ps.length,t:tabs.length,g:0,o:0};
  ps.forEach(function(p){if(p.type==='gpu')n.g++;else if(p.type!=='browser'&&p.type!=='renderer')n.o++});
  $('#nA').textContent=n.a;$('#nT').textContent=n.t;$('#nG').textContent=n.g;$('#nO').textContent=n.o;
  if(d.nativeAvailable&&ps.length>0){renderList();$('.ft').children[1].textContent='RSS · 与 Lemon 一致'}
  else{$('#ls').innerHTML='<div class="hint"><b>⚠️ 需安装 Native Host</b><br>cd ~/chrome-memory-manager/native_host<br>./install.sh</div>';$('.ft').children[1].textContent='未安装'}
  var now=new Date();
  $('#ut').textContent=('0'+now.getHours()).slice(-2)+':'+('0'+now.getMinutes()).slice(-2)+':'+('0'+now.getSeconds()).slice(-2);
}

// 操作按钮
$('#rBtn').addEventListener('click',function(){
  var b=$('#rBtn');b.disabled=true;b.textContent='释放中...';
  send({action:'discardAllInactive'}).then(function(r){
    toast(r&&r.success?'已释放 '+(r.discarded||0)+' 个':'失败');
    setTimeout(render,800);b.disabled=false;b.textContent='⚡ 一键释放';
  });
});
$('#cBtn').addEventListener('click',function(){
  var b=$('#cBtn');b.disabled=true;b.textContent='清理中...';
  send({action:'clearCache'}).then(function(r){
    toast(r&&r.success?'已清理':'失败');
    setTimeout(render,800);b.disabled=false;b.textContent='🗑 清理缓存';
  });
});
$('#fBtn').addEventListener('click',function(){
  var b=$('#fBtn');b.classList.add('spin');render();setTimeout(function(){b.classList.remove('spin')},600);
});

// 自动刷新 10 秒
var timer=null;
document.addEventListener('DOMContentLoaded',function(){render();timer=setInterval(render,10000)});
window.addEventListener('unload',function(){if(timer)clearInterval(timer)});
