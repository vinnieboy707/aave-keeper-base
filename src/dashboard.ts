/**
 * The dashboard's pages, as pure strings.
 *
 * Kept out of the server so the HTML can be tested: no external script, style,
 * font or image URL; no camera, microphone or geolocation API; no write action.
 * Everything is inline and served from the same origin, which is what makes the
 * strict `Content-Security-Policy` in `scripts/serve.ts` possible.
 *
 * The browser JavaScript avoids template literals so this file's own template
 * strings stay readable, and it escapes every value that came from a log line —
 * a borrower address or a pair symbol is data, never markup.
 */

const STYLE = `
:root{color-scheme:dark;--bg:#070b12;--panel:#0f1723;--panel2:#131f2e;--line:#1e2c3d;--ink:#e6edf6;--muted:#8ba0b8;--accent:#4ade80;--accent2:#38bdf8;--warn:#fbbf24;--bad:#f87171;--radius:10px}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 500px at 20% -10%,#10233a 0%,var(--bg) 55%);color:var(--ink);font:14px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;min-height:100vh}
a{color:var(--accent2)}
.skip{position:absolute;left:-999px;top:0;background:var(--panel);color:var(--ink);padding:8px 12px;z-index:10;border-radius:0 0 var(--radius) 0}
.skip:focus{left:0}
.wrap{max-width:1180px;margin:0 auto;padding:22px 20px 48px}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:22px}
.brand{display:flex;align-items:center;gap:12px}
.mark{width:34px;height:34px;border-radius:9px;background:linear-gradient(145deg,#1c3a5e,#0d1a2a);border:1px solid #27415c;display:grid;place-items:center;color:var(--accent2);flex:0 0 auto}
.brand h1{font-size:15px;margin:0;letter-spacing:.02em;font-weight:600}
.brand p{margin:0;color:var(--muted);font-size:11.5px;letter-spacing:.09em;text-transform:uppercase}
.top-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;gap:7px;padding:5px 11px;border-radius:999px;border:1px solid var(--line);background:var(--panel);font-size:12px;color:var(--muted)}
.dot{width:7px;height:7px;border-radius:50%;background:var(--muted)}
.pill.run .dot{background:var(--accent);box-shadow:0 0 0 4px rgba(74,222,128,.12)}
.pill.done .dot{background:var(--accent2)}
.pill.pause .dot{background:var(--warn)}
button{font:inherit;cursor:pointer;background:var(--panel2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:7px 11px;transition:border-color .15s,background .15s}
button:hover{border-color:#365170}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--accent2);outline-offset:2px}
.hero{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:14px;margin-bottom:14px}
@media(max-width:800px){.hero{grid-template-columns:1fr}}
.panel{background:linear-gradient(180deg,var(--panel),#0d1521);border:1px solid var(--line);border-radius:var(--radius);padding:16px}
.label{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:0 0 6px}
.count{font-size:44px;line-height:1;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.count small{font-size:16px;color:var(--muted);font-weight:500;margin-left:6px}
.track{height:7px;background:#0a1220;border:1px solid var(--line);border-radius:999px;overflow:hidden;margin:14px 0 8px}
.bar{height:100%;width:0;background:linear-gradient(90deg,var(--accent2),var(--accent));transition:width .6s ease}
.split{display:flex;justify-content:space-between;color:var(--muted);font-size:12px;gap:10px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:14px}
.fact{background:#0b1420;border:1px solid var(--line);border-radius:8px;padding:9px 11px;min-width:0}
.fact .k{font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.fact .v{font-size:15px;margin-top:2px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:10px;margin:14px 0}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:12px 14px}
.kpi .n{font-size:25px;font-weight:640;font-variant-numeric:tabular-nums;line-height:1.2}
.kpi .s{color:var(--muted);font-size:11.5px}
.ok{color:var(--accent)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:14px}
@media(max-width:900px){.grid2{grid-template-columns:1fr}}
h2{font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:0 0 12px;font-weight:600}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #17222f;font-size:12.5px}
th{color:var(--muted);font-weight:500;font-size:11px;letter-spacing:.07em;text-transform:uppercase}
td.num,th.num{text-align:right}
tbody tr:hover{background:#111c2a}
.verdict{display:grid;grid-template-columns:100px 1fr 46px;gap:10px;align-items:center;margin:9px 0;font-size:12.5px}
.vbar{height:8px;border-radius:999px;background:#0a1220;border:1px solid var(--line);overflow:hidden}
.vbar i{display:block;height:100%;width:0;background:var(--accent2)}
.vbar i.early{background:linear-gradient(90deg,#22c55e,#4ade80)}
.vbar i.small{background:linear-gradient(90deg,#0ea5e9,#38bdf8)}
.toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chip{padding:5px 10px;border-radius:999px;border:1px solid var(--line);background:#0c1522;color:var(--muted);font-size:12px}
.chip[aria-pressed="true"]{color:var(--ink);border-color:#3b5a7c;background:#142235}
input[type=search]{background:#0b1420;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:7px 10px;min-width:190px;flex:1}
.scroll{max-height:330px;overflow:auto;border:1px solid var(--line);border-radius:8px}
.scroll table{border-collapse:separate;border-spacing:0}
.scroll thead th{position:sticky;top:0;background:#0e1825;z-index:1}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px}
.muted{color:var(--muted)}
.tag{font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;padding:2px 7px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.tag.liq{color:#fca5a5;border-color:#5b2a2a}
.tag.sweep{color:#7dd3fc;border-color:#22455c}
.tag.obs{color:#fcd34d;border-color:#5a4a1f}
.tag.clock{color:#a5b4fc;border-color:#33406b}
canvas{width:100%;height:170px;display:block}
.legend{display:flex;gap:14px;color:var(--muted);font-size:11.5px;margin-top:6px;flex-wrap:wrap}
.sw{display:inline-block;width:14px;height:2px;vertical-align:middle;margin-right:5px}
footer{margin-top:22px;color:var(--muted);font-size:11.5px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.empty{padding:26px;text-align:center;color:var(--muted)}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

const SCRIPT = `
(function(){
  'use strict';
  var chips = Array.prototype.slice.call(document.querySelectorAll('[data-kind]'));
  var activeKind = 'all';
  var rows = [];
  var sweeps = [];
  var auto = true;
  var last = 0;

  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function fmtLeft(ms){if(!isFinite(ms)||ms<0)ms=0;var h=Math.floor(ms/3600000),m=Math.floor(ms%3600000/60000);return h+'h '+String(m).padStart(2,'0')+'m'}
  function fmtAgo(ms){if(ms<1000)return 'just now';if(ms<60000)return Math.round(ms/1000)+'s ago';return Math.round(ms/60000)+'m ago'}
  function byId(id){return document.getElementById(id)}
  function setText(id,text,cls){var el=byId(id);if(!el)return;el.textContent=text;if(cls!==undefined)el.className=cls}
  function announce(msg){var el=byId('live');if(el)el.textContent=msg}

  function paintChips(){
    chips.forEach(function(c){c.setAttribute('aria-pressed',String(c.getAttribute('data-kind')===activeKind))});
  }

  function filtered(){
    var q=byId('search').value.trim().toLowerCase();
    return rows.filter(function(r){
      if(activeKind!=='all'&&r.kind!==activeKind)return false;
      if(q==='')return true;
      return JSON.stringify(r).toLowerCase().indexOf(q)>=0;
    });
  }

  function detail(r){
    if(r.kind==='liq'){
      var lead=r.headStartMs==null?'':' · lead '+r.headStartMs+' ms';
      return 'block '+esc(r.block)+' · '+esc(r.verdict)+' · $'+esc(r.debtUsd==null?'?':r.debtUsd)+(r.small?' · small':'')+lead;
    }
    if(r.kind==='sweep')return 'block '+esc(r.block)+' · '+esc(r.unhealthy)+' liquidatable · '+esc(r.ms)+' ms · age '+esc(r.ageMs==null?'?':r.ageMs)+' ms';
    if(r.kind==='obs')return 'block '+esc(r.block)+' · '+esc(r.pair)+' · hf '+esc(r.healthFactor)+' · $'+esc(r.debtUsd);
    if(r.kind==='clock')return 'skew '+esc(r.skewMs)+' ms · '+esc(r.host);
    if(r.kind==='resume')return 'resumed · '+esc(r.gapMinutes)+' min gap · '+esc(r.sweepsBefore)+' sweeps before';
    return 'block '+esc(r.block==null?'—':r.block);
  }

  function renderTable(){
    var list=filtered().slice().reverse().slice(0,250);
    var body=byId('journal');
    if(list.length===0){body.innerHTML='<tr><td colspan="4" class="empty">No matching journal lines.</td></tr>';return}
    body.innerHTML=list.map(function(r){
      return '<tr><td class="mono">'+esc(String(r.t||'').slice(11,23))+'</td>'+
        '<td><span class="tag '+esc(r.kind)+'">'+esc(r.kind)+'</span></td>'+
        '<td class="mono">'+esc(r.block==null?'—':r.block)+'</td>'+
        '<td>'+detail(r)+'</td></tr>';
    }).join('');
  }

  function renderSweeps(){
    var c=byId('chart');
    if(!c)return;
    var dpr=window.devicePixelRatio||1;
    var w=c.clientWidth||600,h=c.clientHeight||170;
    c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);
    var g=c.getContext('2d');
    g.setTransform(dpr,0,0,dpr,0,0);
    g.clearRect(0,0,w,h);
    var pad={l:34,r:8,t:8,b:18};
    var data=sweeps.slice(-120);
    if(data.length<2){
      g.fillStyle='#8ba0b8';g.font='12px ui-sans-serif,system-ui';g.fillText('Waiting for sweep data…',pad.l,30);return;
    }
    var ms=data.map(function(s){return Number(s.ms)||0});
    var age=data.map(function(s){return Number(s.ageMs)||0});
    var max=Math.max.apply(null,ms.concat(age).concat([1]));
    var x=function(i){return pad.l+(w-pad.l-pad.r)*(i/(data.length-1))};
    var y=function(v){return h-pad.b-(h-pad.t-pad.b)*(v/max)};
    g.strokeStyle='#17222f';g.lineWidth=1;g.font='10px ui-monospace,monospace';g.fillStyle='#8ba0b8';
    for(var k=0;k<=2;k++){
      var yy=pad.t+(h-pad.t-pad.b)*k/2;
      g.beginPath();g.moveTo(pad.l,yy);g.lineTo(w-pad.r,yy);g.stroke();
      g.fillText(String(Math.round(max*(1-k/2))),4,yy+3);
    }
    function line(vals,color,width){
      g.beginPath();g.strokeStyle=color;g.lineWidth=width;
      vals.forEach(function(v,i){i===0?g.moveTo(x(i),y(v)):g.lineTo(x(i),y(v))});
      g.stroke();
    }
    line(age,'#3f5871',1.2);
    line(ms,'#38bdf8',1.8);
    g.fillStyle='#8ba0b8';g.font='10px ui-sans-serif,system-ui';
    g.fillText('last '+data.length+' sweeps',pad.l,h-4);
  }

  function renderAll(){
    var s=state;
    paintChips();renderTable();renderSweeps();
    setText('updated',s&&s.serverTime?'updated '+fmtAgo(Date.now()-Date.parse(s.serverTime)):'');
    announce('Updated. '+filtered().length+' journal lines shown.');
  }

  var state=null;

  function renderStatus(s){
    state=s;
    var pill=byId('status');
    if(!s.checkpoint){
      pill.className='pill pause';byId('statusText').textContent='no checkpoint';
      byId('count').textContent='—';byId('prog').style.width='0%';
      setText('chunk','not started');return;
    }
    var running=s.chunkPid!==null;
    pill.className='pill '+(s.finished?'done':running?'run':'pause');
    byId('statusText').textContent=s.finished?'window complete':running?'measuring':'paused';
    byId('count').innerHTML=fmtLeft(s.remainingMs)+'<small>left</small>';
    var total=Date.parse(s.endsAt)-Date.parse(s.startedAt);
    var pct=total>0?Math.min(100,Math.max(0,100*(1-s.remainingMs/total))):0;
    byId('prog').style.width=pct.toFixed(1)+'%';
    byId('start').textContent=s.startedAt.replace('T',' ').slice(0,16)+'Z';
    byId('end').textContent=s.endsAt.replace('T',' ').slice(0,16)+'Z';
    byId('chunk').textContent=s.chunkPid===null?'not running':'pid '+s.chunkPid;
    byId('host').textContent=s.rpcHost||'—';
    var skew=byId('skew');
    skew.textContent=s.clockSkewMs==null?'not sampled':s.clockSkewMs+' ms';
    skew.className='v '+(s.clockSkewMs==null?'muted':Math.abs(s.clockSkewMs)>2500?'bad':'ok');
    byId('sweeps').textContent=s.counters.sweeps;
    byId('events').textContent=s.counters.events;
    byId('small').textContent=s.counters.smallEvents;
    byId('earlySmall').textContent=s.counters.byVerdictSmall.early;
    byId('stale').textContent=s.counters.staleObservations;
    var lead=s.leadMs;
    byId('lead').textContent=lead?lead.median+' ms':'—';
    byId('leadN').textContent=lead?lead.n+' samples · min '+lead.min+' · max '+lead.max:'no dated events yet';
    var ids=['early','same-block','missed','not-watched'];
    var totalSmall=s.counters.smallEvents||1;
    var totalAll=s.counters.events||1;
    byId('verdicts').innerHTML=ids.map(function(id){
      var all=s.counters.byVerdict[id]||0,small=s.counters.byVerdictSmall[id]||0;
      return '<tr><td>'+esc(id)+'</td><td class="num">'+all+'</td><td class="num">'+small+'</td>'+
        '<td><div class="vbar" title="'+esc(small+' of '+s.counters.smallEvents+' small')+'"><i class="small" style="width:'+(100*small/totalSmall).toFixed(1)+'%"></i></div></td>'+
        '<td class="num muted">'+(s.counters.events?Math.round(100*all/totalAll):0)+'%</td></tr>';
    }).join('');
  }

  function get(url){
    return fetch(url,{cache:'no-store',credentials:'same-origin'}).then(function(r){
      if(r.status===401){location.href='/login';throw new Error('signed out')}
      if(!r.ok)throw new Error('HTTP '+r.status);
      return r.json();
    });
  }

  function refresh(){
    return Promise.all([get('/api/status'),get('/api/journal?limit=300')]).then(function(res){
      rows=res[1];
      sweeps=rows.filter(function(r){return r.kind==='sweep'});
      renderStatus(res[0]);
      renderAll();
      setText('updated','updated just now');
    }).catch(function(err){
      // strict: a failed refresh is announced in the live region; the next poll retries it.
      announce('Refresh failed: '+err.message);
      setText('updated','refresh failed — retrying', 'muted bad');
    });
  }

  chips.forEach(function(c){c.addEventListener('click',function(){activeKind=c.getAttribute('data-kind');renderAll()})});
  byId('search').addEventListener('input',renderAll);
  byId('refresh').addEventListener('click',refresh);
  byId('auto').addEventListener('click',function(e){
    auto=!auto;e.currentTarget.setAttribute('aria-pressed',String(auto));
    e.currentTarget.textContent=auto?'Auto-refresh on':'Auto-refresh off';
  });
  document.addEventListener('keydown',function(e){
    if(e.target.tagName==='INPUT')return;
    if(e.key==='r'){refresh()}
    if(e.key==='/'){e.preventDefault();byId('search').focus()}
  });
  window.addEventListener('resize',renderSweeps);

  refresh();
  setInterval(function(){if(auto)refresh()},5000);
})();
`;

const HEAD = (title: string, extra = ''): string => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title><style>${STYLE}</style>${extra}</head>`;

export function loginPage(message: string): string {
  return `${HEAD('Keeper dashboard — sign in')}
<body><main class="wrap" style="max-width:420px;padding-top:12vh">
<div class="brand" style="margin-bottom:18px">
<span class="mark" aria-hidden="true">◈</span>
<div><h1>Keeper dashboard</h1><p>Aave V3 · Base</p></div></div>
<section class="panel">
<h2>Device sign-in</h2>
${message === '' ? '' : `<p class="bad" role="alert">${escapeHtml(message)}</p>`}
<form method="post" action="/login" autocomplete="off">
<label class="label" for="token">Device token</label>
<input id="token" type="password" name="token" required autofocus style="width:100%;background:#0b1420;border:1px solid var(--line);color:var(--ink);padding:10px;border-radius:8px;font:inherit">
<div style="margin-top:12px"><button type="submit" style="width:100%;background:#1d4ed8;border-color:#1d4ed8">Unlock dashboard</button></div>
</form>
<p class="muted" style="font-size:12px;margin-bottom:0">Read-only. This page cannot access your camera, microphone, location or files, and holds no write route.</p>
</section>
</main></body></html>`;
}

export function dashboardPage(): string {
  return `${HEAD('Keeper dashboard')}
<body><a class="skip" href="#main">Skip to content</a>
<div class="wrap">
<header class="top">
<div class="brand">
<span class="mark" aria-hidden="true">◈</span>
<div><h1>Head-start measurement</h1><p>Aave V3 liquidation keeper · Base</p></div>
</div>
<div class="top-right">
<span class="pill" id="status"><span class="dot" aria-hidden="true"></span><span id="statusText">connecting</span></span>
<span class="muted" id="updated" aria-live="polite">—</span>
<button id="auto" aria-pressed="true">Auto-refresh on</button>
<button id="refresh">Refresh</button>
</div>
</header>
<main id="main">
<section class="hero">
<div class="panel">
<p class="label">Window remaining</p>
<div class="count" id="count">—</div>
<div class="track" role="progressbar" aria-label="Window elapsed" aria-valuemin="0" aria-valuemax="100" id="progTrack"><div class="bar" id="prog"></div></div>
<div class="split"><span id="start">—</span><span id="end">—</span></div>
<div class="facts">
<div class="fact"><div class="k">chunk</div><div class="v" id="chunk">—</div></div>
<div class="fact"><div class="k">endpoint</div><div class="v" id="host">—</div></div>
<div class="fact"><div class="k">clock skew</div><div class="v" id="skew">—</div></div>
</div>
</div>
<div class="panel">
<h2>Small-liquidations verdict</h2>
<p class="muted" style="margin:0 0 10px;font-size:12px">The kill criterion: <span class="ok">early</span> on small events. Everything else means the four-block poll is not winning.</p>
<table><thead><tr><th>verdict</th><th class="num">all</th><th class="num">small</th><th>share of small</th><th class="num">of all</th></tr></thead><tbody id="verdicts"><tr><td colspan="5" class="empty">loading…</td></tr></tbody></table>
</div>
</section>
<section class="kpis" aria-label="Measurement counters">
<div class="kpi"><div class="n" id="sweeps">—</div><div class="s">sweeps</div></div>
<div class="kpi"><div class="n" id="events">—</div><div class="s">liquidations seen</div></div>
<div class="kpi"><div class="n" id="small">—</div><div class="s">small events</div></div>
<div class="kpi"><div class="n ok" id="earlySmall">—</div><div class="s">early · small</div></div>
<div class="kpi"><div class="n" id="stale">—</div><div class="s">stale observations</div></div>
<div class="kpi"><div class="n" id="lead">—</div><div class="s" id="leadN">median head start</div></div>
</section>
<section class="grid2">
<div class="panel">
<h2>Sweep timing</h2>
<canvas id="chart" role="img" aria-label="Sweep duration and block age over the last sweeps"></canvas>
<div class="legend"><span><i class="sw" style="background:#38bdf8"></i>sweep duration</span><span><i class="sw" style="background:#3f5871"></i>block age at finish</span></div>
<p class="muted" style="font-size:11.5px;margin:8px 0 0">A block age in seconds means the endpoint is lagging; those observations are counted stale, not graded.</p>
</div>
<div class="panel">
<h2>Journal</h2>
<div class="toolbar">
<div class="chips" role="group" aria-label="Filter by kind">
<button class="chip" data-kind="all" aria-pressed="true">All</button>
<button class="chip" data-kind="liq" aria-pressed="false">Liquidations</button>
<button class="chip" data-kind="sweep" aria-pressed="false">Sweeps</button>
<button class="chip" data-kind="obs" aria-pressed="false">Observations</button>
<button class="chip" data-kind="clock" aria-pressed="false">Clock</button>
</div>
<input id="search" type="search" placeholder="Search address, verdict, block…" aria-label="Search journal">
</div>
<div class="scroll"><table><thead><tr><th>time</th><th>kind</th><th>block</th><th>detail</th></tr></thead><tbody id="journal"><tr><td colspan="4" class="empty">loading…</td></tr></tbody></table></div>
<p class="muted" style="font-size:11.5px;margin:8px 0 0">Shortcuts: <span class="mono">r</span> refresh · <span class="mono">/</span> search</p>
</div>
</section>
<p id="live" class="muted" aria-live="polite" style="position:absolute;left:-9999px"></p>
</main>
<footer>
<span>Read-only · no signing, no sends, no chain writes</span>
<form method="post" action="/logout"><button type="submit">Sign out</button></form>
</footer>
</div>
<script>${SCRIPT}</script>
</body></html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
