// PURPOSE: The dashboard pages, as pure strings (m342 banking front end).
/**
 * The dashboard pages, as pure strings (m342 banking front end).
 *
 * Kept out of the server so the HTML can be tested: no external script, style,
 * font or image URL; no camera, microphone, geolocation, clipboard or file API;
 * no write route. Everything is inline and served from the same origin, which
 * is what makes the strict Content-Security-Policy in scripts/serve.ts possible.
 *
 * The UI is a read-only banking-style console over real repository records:
 * profit ledger, policy limits, vault accounts, swap allowlist and the
 * head-start journal. Missing data shows an honest empty state, never a guessed
 * number. The browser JavaScript avoids template literals so this file's own
 * template strings stay readable, and every value from a log or record is
 * escaped before it reaches the DOM.
 */

const STYLE = `
:root{color-scheme:light;--bg:#F3F0E7;--surface:#FFFDF7;--surface2:#EAE5D8;--ink:#13251D;--muted:#5F6F66;--line:#D8D1C1;--brand:#0E3A2C;--brand2:#195743;--on-brand:#F7F2E4;--accent:#B98A3E;--good:#1D7557;--bad:#AE4437;--warn:#946014;--shadow:0 18px 50px rgba(19,37,29,.10);--radius:22px}
[data-theme="dark"]{color-scheme:dark;--bg:#0A1511;--surface:#11221B;--surface2:#182F25;--ink:#F3EFE2;--muted:#9CAFA5;--line:#254136;--brand:#0E2A21;--brand2:#1C4B3B;--on-brand:#F4EFE1;--accent:#D8B56D;--good:#6BC9A1;--bad:#F08A79;--warn:#E4B65F;--shadow:0 18px 50px rgba(0,0,0,.38)}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.55 "Avenir Next","Segoe UI",system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;min-height:100vh}
[hidden]{display:none!important}
a{color:inherit}
button,input{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.skip{position:absolute;left:-999px;top:0;background:var(--brand);color:var(--on-brand);padding:9px 14px;z-index:100;border-radius:0 0 10px 0}
.skip:focus{left:0}
.shell{display:grid;grid-template-columns:238px minmax(0,1fr);min-height:100vh}
.side{background:var(--brand);color:var(--on-brand);padding:26px 18px 22px;display:flex;flex-direction:column;gap:26px;position:sticky;top:0;height:100vh;border-right:1px solid rgba(255,255,255,.06)}
.brand{display:flex;align-items:center;gap:12px;padding:0 6px}
.mark{width:40px;height:40px;border-radius:13px;background:linear-gradient(150deg,#D9B877,#9B6F2A);color:#12241D;display:grid;place-items:center;font:700 20px/1 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;box-shadow:inset 0 1px 0 rgba(255,255,255,.4)}
.brand strong{display:block;font:600 17px/1.2 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;letter-spacing:.2px}
.brand small{display:block;color:rgba(247,242,228,.62);font-size:11px;letter-spacing:.06em;margin-top:2px}
.tabs{display:flex;flex-direction:column;gap:4px}
.tab{display:flex;align-items:center;gap:11px;padding:10px 12px;border-radius:12px;text-decoration:none;color:rgba(247,242,228,.72);font-weight:500;border:0;background:transparent;text-align:left}
.tab .ico{width:20px;text-align:center;font-size:15px;opacity:.85}
.tab:hover{background:rgba(255,255,255,.07);color:var(--on-brand)}
.tab[aria-current="page"]{background:rgba(255,255,255,.12);color:var(--on-brand);font-weight:600}
.side-foot{margin-top:auto;font-size:11.5px;color:rgba(247,242,228,.56);padding:0 6px}
.side-foot p{margin:0 0 10px}
.side-foot form{margin:0}
.side-foot button{background:transparent;border:1px solid rgba(247,242,228,.22);color:var(--on-brand);padding:7px 12px;border-radius:10px;font-size:12px}
.side-foot button:hover{background:rgba(255,255,255,.08)}
main{min-width:0;padding:24px 34px 60px;max-width:1180px;width:100%;margin:0 auto}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:22px;flex-wrap:wrap}
.mobile-brand{display:none;align-items:center;gap:10px}
.hello{font:600 26px/1.15 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;margin:0}
.hello-sub{margin:5px 0 0;color:var(--muted);font-size:12.5px}
.top-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;gap:7px;padding:6px 11px;border-radius:999px;background:var(--surface2);border:1px solid var(--line);font-size:12px;color:var(--muted);font-weight:500}
.pill .dot{width:7px;height:7px;border-radius:50%;background:var(--muted)}
.pill.run .dot{background:var(--good)} .pill.run{color:var(--good)} .pill.done .dot{background:var(--accent)} .pill.bad .dot{background:var(--bad)} .pill.bad{color:var(--bad)}
.btn{border:1px solid var(--line);background:var(--surface);padding:8px 13px;border-radius:12px;font-weight:500;font-size:12.5px}
.btn:hover{background:var(--surface2)}
.btn.primary{background:var(--brand);border-color:var(--brand);color:var(--on-brand)}
.btn.primary:hover{background:var(--brand2)}
.btn:disabled{opacity:.55;cursor:default}
.icon-btn{width:36px;height:36px;border-radius:12px;border:1px solid var(--line);background:var(--surface);display:grid;place-items:center;font-size:16px}
.icon-btn:hover{background:var(--surface2)}
.avatar-btn{display:flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--surface);padding:5px 11px 5px 5px;border-radius:999px;font-size:12.5px;font-weight:600}
.avatar{width:27px;height:27px;border-radius:50%;background:var(--brand2);color:var(--on-brand);display:grid;place-items:center;font-size:10.5px;letter-spacing:.03em}
.banner{background:color-mix(in srgb,var(--bad) 12%,var(--surface));border:1px solid color-mix(in srgb,var(--bad) 36%,var(--line));color:var(--bad);padding:10px 14px;border-radius:13px;margin-bottom:16px;font-size:12.5px;display:flex;justify-content:space-between;gap:12px;align-items:center}
.view{display:block}
.view-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin:4px 0 16px}
.view-head h1{font:600 25px/1.2 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;margin:0}
.view-head p{margin:4px 0 0;color:var(--muted);font-size:12.5px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:0 1px 0 rgba(255,255,255,.4) inset;padding:20px}
.card h2{font-size:13px;font-weight:600;margin:0 0 12px;letter-spacing:.01em}
.card h3{font-size:12px;font-weight:600;margin:0 0 4px;color:var(--muted)}
.hero-grid{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:16px;margin-bottom:16px}
.balance{position:relative;overflow:hidden;background:linear-gradient(140deg,var(--brand) 0%,#164D3A 62%,#1B5A44 100%);color:var(--on-brand);border-color:transparent;min-height:230px;display:flex;flex-direction:column;justify-content:space-between;box-shadow:var(--shadow)}
.balance::before{content:"";position:absolute;inset:-40% -10% auto auto;width:360px;height:360px;border-radius:50%;border:1px solid rgba(255,255,255,.13);box-shadow:0 0 0 24px rgba(255,255,255,.035),0 0 0 52px rgba(255,255,255,.025);pointer-events:none}
.balance::after{content:"";position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,transparent,var(--accent),transparent);opacity:.7}
.balance .kicker{font-size:11.5px;color:rgba(247,242,228,.66);letter-spacing:.04em;margin:0}
.balance .amount{font:600 46px/1.05 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;letter-spacing:-.5px;margin:9px 0 7px;font-variant-numeric:tabular-nums}
.balance .amount.neg{color:#FFD8CF}
.balance .note{margin:0;color:rgba(247,242,228,.76);font-size:12px;max-width:44ch}
.balance .stats{display:flex;gap:22px;margin-top:18px;flex-wrap:wrap}
.balance .stat span{display:block;font-size:10.5px;color:rgba(247,242,228,.6);letter-spacing:.03em}
.balance .stat strong{display:block;font-size:15px;font-weight:600;margin-top:2px;font-variant-numeric:tabular-nums}
.balance .corner{position:absolute;top:20px;right:22px;font:600 12px/1 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;letter-spacing:.08em;color:rgba(247,242,228,.55)}
.quick{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
.quick a,.quick button{display:flex;align-items:center;gap:10px;padding:12px 13px;border-radius:16px;background:var(--surface);border:1px solid var(--line);text-decoration:none;font-size:12.5px;font-weight:500;text-align:left}
.quick a:hover,.quick button:hover{background:var(--surface2)}
.quick .qico{width:30px;height:30px;border-radius:10px;background:var(--surface2);display:grid;place-items:center;color:var(--brand2);font-size:14px}
[data-theme="dark"] .quick .qico{color:var(--accent)}
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-bottom:16px}
.row-between{display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.big-num{font:600 25px/1.1 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-variant-numeric:tabular-nums;margin:4px 0 2px}
.muted{color:var(--muted)}
.small{font-size:11.5px}
.mono{font-family:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace;font-size:11.5px;letter-spacing:-.01em}
.meter{height:7px;border-radius:999px;background:var(--surface2);overflow:hidden;margin:11px 0 7px}
.meter i{display:block;height:100%;background:var(--good);border-radius:999px;width:0%}
.meter i.warn{background:var(--accent)} .meter i.bad{background:var(--bad)}
.kv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:7px 16px;margin:0;font-size:12.5px}
.kv dt{color:var(--muted)}
.kv dd{margin:0;text-align:right;word-break:break-word}
.addr{font-family:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace;font-size:11px;letter-spacing:-.02em}
.link{color:var(--brand2);font-weight:600;text-decoration:none;font-size:12.5px}
[data-theme="dark"] .link{color:var(--accent)}
.link:hover{text-decoration:underline}
.list{list-style:none;margin:0;padding:0}
.list li + li{border-top:1px solid var(--line)}
.tx{width:100%;display:flex;align-items:center;gap:12px;background:transparent;border:0;padding:11px 2px;text-align:left;border-radius:8px}
.tx:hover{background:var(--surface2)}
.tx-ico{width:34px;height:34px;border-radius:11px;background:var(--surface2);display:grid;place-items:center;color:var(--brand2);font-size:13px;flex:none}
[data-theme="dark"] .tx-ico{color:var(--accent)}
.tx-main{min-width:0;flex:1}
.tx-title{display:block;font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tx-sub{display:block;color:var(--muted);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}
.tx-right{text-align:right;flex:none}
.tx-amt{display:block;font-weight:600;font-size:12.5px;font-variant-numeric:tabular-nums}
.tx-time{display:block;color:var(--muted);font-size:10.5px;margin-top:1px}
.amt.good{color:var(--good)} .amt.bad{color:var(--bad)}
.empty{padding:24px 12px;text-align:center;color:var(--muted);font-size:12.5px;list-style:none}
.toolbar{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chip{border:1px solid var(--line);background:var(--surface);padding:6px 11px;border-radius:999px;font-size:11.5px;color:var(--muted)}
.chip[aria-pressed="true"]{background:var(--brand);border-color:var(--brand);color:var(--on-brand);font-weight:600}
.search{flex:1;min-width:190px;max-width:340px;border:1px solid var(--line);background:var(--bg);border-radius:12px;padding:9px 12px;font-size:12.5px}
.stack{display:flex;flex-direction:column;gap:16px}
.two-col{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.three-col{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.limit-card{border:1px solid var(--line);border-radius:16px;padding:15px 16px;background:var(--bg)}
.limit-card .val{font:600 22px/1.15 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-variant-numeric:tabular-nums;margin:3px 0 4px}
.limit-card p{margin:0;color:var(--muted);font-size:11.5px}
.stat-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.stat-box{border:1px solid var(--line);border-radius:15px;padding:13px 14px;background:var(--bg)}
.stat-box span{display:block;color:var(--muted);font-size:10.5px}
.stat-box strong{display:block;font-size:17px;font-weight:600;margin-top:3px;font-variant-numeric:tabular-nums}
.rule{font-size:12.5px;color:var(--muted);margin:0}
.rule strong{color:var(--ink);font-weight:600}
.pending li{padding:7px 0;font-size:12px;color:var(--muted);border-top:1px solid var(--line)}
.sheet{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:20px}
.scrim{position:absolute;inset:0;background:rgba(7,16,12,.55);border:0;width:100%;height:100%;padding:0}
.sheet-card{position:relative;z-index:1;width:min(560px,100%);max-height:min(82vh,720px);overflow:auto;background:var(--surface);border:1px solid var(--line);border-radius:22px;padding:22px;box-shadow:var(--shadow)}
.sheet-card.notice{width:min(470px,100%)}
.sheet-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:14px}
.sheet-head h2{font:600 21px/1.2 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;margin:0}
.sheet-head p{margin:4px 0 0;color:var(--muted);font-size:12px}
.close-btn{border:1px solid var(--line);background:var(--bg);width:32px;height:32px;border-radius:10px;flex:none}
.detail-list{display:grid;grid-template-columns:minmax(110px,auto) minmax(0,1fr);gap:8px 16px;font-size:12px;margin:0}
.detail-list dt{color:var(--muted)}
.detail-list dd{margin:0;word-break:break-word;font-family:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace;font-size:11px;text-align:right}
.notice-list{margin:12px 0 16px;padding-left:18px;color:var(--muted);font-size:12.5px}
.notice-list li{margin:5px 0}
.sheet-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:16px;flex-wrap:wrap}
.sr{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
footer.page-foot{margin-top:22px;color:var(--muted);font-size:11.5px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
@media(max-width:980px){.hero-grid,.grid2{grid-template-columns:1fr}.three-col{grid-template-columns:1fr 1fr}}
@media(max-width:860px){
  .shell{grid-template-columns:1fr}
  .side{position:fixed;inset:auto 0 0 0;height:auto;z-index:40;padding:7px 8px calc(7px + env(safe-area-inset-bottom));border-right:0;border-top:1px solid rgba(255,255,255,.09)}
  .side>.brand,.side-foot{display:none}
  .tabs{flex-direction:row;justify-content:space-around;gap:2px}
  .tab{flex:1;flex-direction:column;gap:3px;align-items:center;padding:7px 4px;font-size:10.5px;text-align:center;border-radius:11px}
  .tab .ico{font-size:15px}
  main{padding:16px 16px 92px}
  .mobile-brand{display:flex}
  .mobile-brand strong{font:600 16px/1 "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif}
  .topbar{margin-bottom:16px;align-items:center;flex-wrap:nowrap;gap:8px}
  .mobile-brand{flex:none}
  .top-actions{margin-left:auto;flex-wrap:nowrap;gap:6px}
  #updated{display:none}
  .avatar-btn{padding:4px;gap:0}
  .avatar-btn>span:last-child{display:none}
  .hello{font-size:23px}
  .balance .amount{font-size:38px}
  .quick{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
  .quick a,.quick button{flex-direction:column;align-items:flex-start;gap:7px;padding:10px 9px;font-size:11px}
  .card{padding:16px;border-radius:18px}
  .top-actions .btn{padding:7px 9px}
}
@media(max-width:600px){.quick{grid-template-columns:repeat(2,minmax(0,1fr))}.stat-strip{grid-template-columns:1fr 1fr}.two-col{grid-template-columns:1fr}.three-col{grid-template-columns:1fr}.toolbar{align-items:stretch}.search{max-width:100%}.sheet{place-items:end;padding:0}.sheet-card{border-radius:22px 22px 0 0;max-height:86vh;width:100%}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
/* Terminal console skin: sharp panels, monospace data and a dark default. */
:root,[data-theme="dark"]{color-scheme:dark;--bg:#07100d;--surface:#0b1713;--surface2:#10241c;--ink:#e2ede6;--muted:#7b9889;--line:#1d3a2e;--line2:#2a5544;--brand:#07110d;--brand2:#8cf0b6;--on-brand:#dff8e9;--accent:#c9ff5a;--accent-ink:#07100d;--good:#67e3a5;--bad:#ff7d72;--warn:#f1bd62;--shadow:0 0 0 rgba(0,0,0,0);--hard:rgba(0,0,0,.32);--radius:4px;--side-bg:#07110d;--side-ink:#dff8e9;--side-mut:#7f9d8d;--side-line:#1d3a2e;--side-active:#10241c;--side-accent:#c9ff5a;--mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace}
[data-theme="light"]{color-scheme:light;--bg:#e9ede2;--surface:#f7f9f2;--surface2:#e2e8db;--ink:#10231a;--muted:#546b5f;--line:#b8c6b8;--line2:#8ea595;--brand:#173d2f;--brand2:#1f6a4d;--on-brand:#f2f7ed;--accent:#1f6a4d;--accent-ink:#f3f8ef;--good:#176e4f;--bad:#b84338;--warn:#8b5b10;--shadow:0 0 0 rgba(0,0,0,0);--hard:rgba(24,50,38,.14);--radius:4px;--side-bg:#0d2a20;--side-ink:#e4f2e8;--side-mut:#8ba99a;--side-line:#21493a;--side-active:#14382b;--side-accent:#c9ff5a}
*{box-sizing:border-box}
html{background:var(--bg)}
body{background-color:var(--bg);background-image:linear-gradient(rgba(150,210,180,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(150,210,180,.035) 1px,transparent 1px);background-size:30px 30px;color:var(--ink);font:13px/1.5 var(--mono);-webkit-font-smoothing:antialiased;min-height:100vh}
::selection{background:var(--accent);color:var(--accent-ink)}
.shell{grid-template-columns:224px minmax(0,1fr)}
.side{background:var(--side-bg);color:var(--side-ink);border-right:1px solid var(--side-line);padding:20px 14px 18px;gap:22px}
.brand{padding:0 4px;gap:10px}
.mark{width:36px;height:36px;border-radius:5px;background:var(--accent);color:var(--accent-ink);font:800 18px/1 var(--mono);box-shadow:0 0 20px rgba(201,255,90,.16)}
.side .mark{background:var(--side-accent);color:#07100d}
.brand strong{font:700 14px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.16em}
.brand small{color:var(--side-mut);font:10px/1.4 var(--mono);text-transform:uppercase;letter-spacing:.08em;margin-top:3px}
.tabs{gap:3px}
.tab{border-radius:3px;border:1px solid transparent;border-left:2px solid transparent;padding:9px 10px;gap:9px;color:var(--side-mut);font:500 11px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.09em}
.tab .ico{width:18px;font-size:12px;opacity:.9;color:var(--side-mut)}
.tab:hover{background:rgba(255,255,255,.04);color:var(--side-ink);border-color:var(--side-line)}
.tab[aria-current="page"]{background:var(--side-active);border:1px solid var(--side-line);border-left:2px solid var(--side-accent);color:var(--side-ink);font-weight:700}
.tab[aria-current="page"] .ico{color:var(--side-accent)}
.side-foot{border-top:1px solid var(--side-line);padding:14px 4px 0;color:var(--side-mut);font:10px/1.55 var(--mono);letter-spacing:.02em}
.side-foot p{margin:0 0 10px}
.side-foot .term-status{display:flex;align-items:center;gap:7px;color:var(--side-accent);text-transform:uppercase;letter-spacing:.1em;font-weight:700}
.term-status .dot{width:7px;height:7px;background:var(--side-accent);border-radius:50%;box-shadow:0 0 9px var(--side-accent)}
.side-foot button{border-radius:3px;border:1px solid var(--side-line);padding:6px 10px;font:10px/1 var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--side-ink)}
.side-foot button:hover{background:rgba(255,255,255,.06)}
main{max-width:1380px;padding:20px 28px 56px}
.topbar{background:var(--surface);border:1px solid var(--line);border-radius:4px;padding:8px 10px;margin-bottom:8px;gap:10px}
.mobile-brand strong{font:700 14px/1 var(--mono);text-transform:uppercase;letter-spacing:.12em}
.topbar-title{color:var(--muted);font:700 10px/1 var(--mono);text-transform:uppercase;letter-spacing:.15em}
.hello,.view-head h1,.sheet-head h2{font-family:var(--mono)}
.hello{font-size:24px;font-weight:700;letter-spacing:-.5px}
.view-head{margin:8px 0 14px}
.view-head h1{font-size:20px;font-weight:700;text-transform:uppercase;letter-spacing:.06em}
.view-head h1::before{content:"// ";color:var(--accent)}
.view-head p,.hello-sub{color:var(--muted);font-size:11.5px;letter-spacing:.01em}
.term-kicker{margin:0 0 5px;color:var(--accent);font:700 10px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.13em}
.termline{display:flex;align-items:center;gap:8px;background:#08120e;border:1px solid var(--line);border-radius:3px;color:#8fa99a;margin-bottom:14px;padding:8px 11px;font:11px/1.3 var(--mono);white-space:nowrap;overflow:hidden}
.termline .prompt{color:var(--accent);font-weight:700}
.termline-right{margin-left:auto;color:var(--warn);text-transform:uppercase;letter-spacing:.1em;font-size:10px}
.top-actions{gap:6px}
.muted{color:var(--muted)}
.small{font-size:11px}
.pill{border-radius:3px;background:var(--surface2);border:1px solid var(--line);padding:5px 9px;font:600 10px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.07em}
.pill.clear{border-radius:3px}
.btn{border-radius:3px;border:1px solid var(--line2);background:var(--surface2);padding:7px 11px;font:600 10.5px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.06em}
.btn:hover{background:var(--surface);border-color:var(--accent);color:var(--accent)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.btn.primary:hover{filter:brightness(1.08);color:var(--accent-ink)}
.icon-btn{width:34px;height:34px;border-radius:3px;border:1px solid var(--line2);background:var(--surface2);font-size:14px}
.icon-btn:hover{background:var(--surface);border-color:var(--accent);color:var(--accent)}
.avatar-btn{border-radius:3px;border:1px solid var(--line2);background:var(--surface2);padding:4px 9px 4px 4px;font:600 10.5px/1 var(--mono);text-transform:uppercase;letter-spacing:.05em}
.avatar-btn:hover{border-color:var(--accent)}
.avatar{width:26px;height:26px;border-radius:3px;background:var(--accent);color:var(--accent-ink);font:700 10px/1 var(--mono)}
.banner{border-radius:3px;margin-bottom:14px;font:11.5px/1.4 var(--mono)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:4px;box-shadow:4px 4px 0 var(--hard);padding:18px}
.card h2{color:var(--muted);font:700 10.5px/1.4 var(--mono);text-transform:uppercase;letter-spacing:.12em;margin-bottom:13px}
.card h2::before{content:"// ";color:var(--accent)}
.card h3{color:var(--muted);font:600 10px/1.4 var(--mono);text-transform:uppercase;letter-spacing:.08em}
.hero-grid{gap:14px;margin-bottom:14px}
.balance{background:linear-gradient(158deg,#0b2018 0%,#07100d 68%);border:1px solid var(--line2);border-radius:4px;min-height:216px;box-shadow:6px 6px 0 rgba(0,0,0,.28);color:#dff8e9}
.balance::before{inset:0;width:auto;height:auto;border:0;border-radius:0;box-shadow:none;background:repeating-linear-gradient(0deg,rgba(255,255,255,.022) 0 1px,transparent 1px 4px)}
.balance::after{height:2px;background:linear-gradient(90deg,var(--accent),transparent);opacity:.85}
.balance .corner{top:16px;right:16px;color:#7f9d8d;font:700 10px/1 var(--mono);letter-spacing:.14em}
.balance .kicker{color:#8fa99a;font:600 10px/1.3 var(--mono);text-transform:uppercase;letter-spacing:.12em}
.balance .amount{font:700 48px/1.02 var(--mono);letter-spacing:-2.5px;color:#d8ff7c;text-shadow:0 0 22px rgba(201,255,90,.22);margin:10px 0 8px}
.balance .amount::after{content:"_";margin-left:3px;font-weight:400;color:var(--accent);animation:blink 1.1s steps(1) infinite}
.balance .amount.neg{color:#ff9b91;text-shadow:0 0 20px rgba(255,125,114,.2)}
@keyframes blink{50%{opacity:0}}
.balance .note{color:#9db6a7;font-size:11px}
.balance .stats{gap:26px;margin-top:18px;border-top:1px solid rgba(201,255,90,.18);padding-top:12px}
.balance .stat span{color:#789486;font:9.5px/1.3 var(--mono);text-transform:uppercase;letter-spacing:.09em}
.balance .stat strong{font:700 14px/1.3 var(--mono);color:#e8f6ed}
.quick{gap:10px;margin-bottom:14px}
.quick a,.quick button{border-radius:4px;border:1px solid var(--line);background:var(--surface);box-shadow:3px 3px 0 var(--hard);padding:10px 11px;color:var(--ink);font:600 10px/1.25 var(--mono);text-transform:uppercase;letter-spacing:.07em}
.quick a:hover,.quick button:hover{background:var(--surface2);border-color:var(--accent);color:var(--accent)}
.quick .qico{width:28px;height:28px;border-radius:3px;border:1px solid var(--line2);background:var(--surface2);color:var(--accent);font-size:13px}
.grid2{gap:14px;margin-bottom:14px}
.row-between{gap:10px}
.big-num{font:700 25px/1.1 var(--mono);letter-spacing:-1px;margin:4px 0 3px}
.mono,.addr,.detail-list dd{font-family:var(--mono)}
.addr{font-size:10.5px;letter-spacing:-.02em}
.link{color:var(--accent);font:600 10px/1.3 var(--mono);text-transform:uppercase;letter-spacing:.07em}
.link:hover{text-decoration:none;filter:brightness(1.15)}
.kv{gap:7px 14px;font-size:11.5px}
.kv dt{color:var(--muted);text-transform:uppercase;font-size:10px;letter-spacing:.05em}
.kv dd{font-family:var(--mono)}
.meter{height:9px;border-radius:0;background:var(--surface2);border:1px solid var(--line);margin:11px 0 7px}
.meter i{border-radius:0;background:var(--accent)}
.meter i.warn{background:var(--warn)}
.meter i.bad{background:var(--bad)}
.two-col,.three-col,.stat-strip{gap:10px}
.stat-strip{margin-bottom:0}
.stat-box{border-radius:3px;border:1px solid var(--line);background:var(--surface2);padding:11px 12px;box-shadow:inset 2px 0 0 var(--line2)}
.stat-box span{color:var(--muted);font:600 9.5px/1.3 var(--mono);text-transform:uppercase;letter-spacing:.07em}
.stat-box strong{font:700 16px/1.3 var(--mono);margin-top:4px}
.limit-card{border-radius:3px;border:1px solid var(--line);background:var(--surface2);padding:14px 14px 13px;box-shadow:inset 2px 0 0 var(--line2)}
.limit-card .val{font-family:var(--mono);font-weight:700;letter-spacing:-.7px}
.limit-card p{color:var(--muted);font-size:10.5px;line-height:1.45}
.rule{font-size:11px;line-height:1.55;color:var(--muted)}
.rule strong{color:var(--ink)}
.list li + li{border-top:1px solid var(--line)}
.tx{border-radius:3px;gap:11px;padding:9px 5px}
.tx:hover{background:var(--surface2)}
.tx-ico{width:30px;height:30px;border-radius:3px;border:1px solid var(--line2);background:var(--surface2);color:var(--accent);font-size:12px}
.tx-title{font-size:11.5px;font-weight:600;letter-spacing:.01em}
.tx-sub{color:var(--muted);font-size:10.5px}
.tx-amt{font:700 11.5px/1.3 var(--mono)}
.tx-time{color:var(--muted);font:9.5px/1.3 var(--mono);text-transform:uppercase;letter-spacing:.03em}
.empty{padding:24px 10px;text-align:center;color:var(--muted);font-size:11px}
.empty::before{content:"> ";color:var(--accent)}
.toolbar{gap:10px;margin-bottom:10px}
.chips{gap:5px}
.chip{border-radius:3px;border:1px solid var(--line);background:var(--surface2);padding:5px 9px;font:600 10px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.05em}
.chip:hover{border-color:var(--accent);color:var(--accent)}
.chip[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.search{border-radius:3px;border:1px solid var(--line2);background:#08120e;color:#e2ede6;padding:8px 10px;font:11px/1.3 var(--mono)}
.search::placeholder{color:#6f8b7d}
.pending li{font-size:11px;color:var(--muted);border-top:1px solid var(--line)}
.sheet .scrim{background:rgba(2,8,5,.8)}
.sheet-card{border-radius:4px;border:1px solid var(--line2);background:var(--surface);box-shadow:8px 8px 0 rgba(0,0,0,.38);padding:20px}
.sheet-head h2{font-size:19px;text-transform:uppercase;letter-spacing:.04em}
.sheet-head p{font-size:11px}
.close-btn{border-radius:3px;border:1px solid var(--line2);background:var(--surface2);width:30px;height:30px}
.close-btn:hover{border-color:var(--accent);color:var(--accent)}
.detail-list{font-size:11px;gap:7px 14px}
.detail-list dt{color:var(--muted);text-transform:uppercase;font-size:9.5px;letter-spacing:.05em}
.notice-list{font-size:11.5px;line-height:1.55}
.page-foot{margin-top:22px;padding-top:12px;border-top:1px dashed var(--line);font:10px/1.5 var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
/* Login terminal */
.login-wrap{max-width:440px;margin:0 auto;padding:11vh 18px 40px}
.login-brand{display:flex;align-items:center;gap:11px;margin-bottom:18px}
.login-brand strong{display:block;font:700 15px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.15em}
.login-brand small{display:block;color:var(--muted);font:10px/1.4 var(--mono);text-transform:uppercase;letter-spacing:.07em;margin-top:3px}
.login-card{padding:24px!important;background:var(--surface);border:1px solid var(--line2);border-radius:4px;box-shadow:6px 6px 0 var(--hard)}
.login-prompt{color:var(--accent);font:11px/1.4 var(--mono);margin:0 0 9px;letter-spacing:.04em}
.login-title{font:700 25px/1.15 var(--mono);margin:0 0 7px;letter-spacing:-.6px}
.login-sub{color:var(--muted);margin:0 0 18px;font-size:11.5px;line-height:1.55}
.login-error{background:rgba(184,67,56,.12);border:1px solid var(--bad);color:var(--bad);padding:8px 10px;border-radius:3px;font-size:11px;margin:0 0 14px}
.login-label{display:block;color:var(--muted);font:600 10px/1.3 var(--mono);text-transform:uppercase;letter-spacing:.09em;margin-bottom:6px}
.login-input{width:100%;background:#08120e;border:1px solid var(--line2);color:#e2ede6;padding:10px 11px;border-radius:3px;font:12px/1.4 var(--mono)}
.login-input:focus{outline:2px solid var(--accent);outline-offset:1px}
.login-submit{margin-top:13px}
.login-submit .btn{width:100%;padding:10px 14px}
.login-note{color:var(--muted);font-size:10.5px;line-height:1.55;margin:14px 0 0}
.login-foot{color:var(--muted);font:10px/1.5 var(--mono);text-align:center;margin-top:15px;letter-spacing:.04em}
@media(max-width:980px){.hero-grid,.grid2{grid-template-columns:1fr}.three-col{grid-template-columns:1fr 1fr}}
@media(max-width:860px){
  .shell{grid-template-columns:1fr}
  .side{position:fixed;inset:auto 0 0 0;width:100%;height:auto;z-index:40;padding:6px 7px calc(6px + env(safe-area-inset-bottom));border-right:0;border-top:1px solid var(--side-line);background:var(--side-bg)}
  .side>.brand,.side-foot{display:none}
  .tabs{flex-direction:row;justify-content:space-around;gap:2px}
  .tab{flex:1;flex-direction:column;gap:3px;align-items:center;justify-content:center;padding:7px 3px;font-size:9px;text-align:center;border-radius:3px;border-left-width:1px}
  .tab[aria-current="page"]{border-left-width:1px}
  .tab .ico{font-size:14px}
  main{padding:14px 14px 88px}
  .mobile-brand{display:flex}
  .topbar-title{display:none}
  .topbar{margin-bottom:8px;padding:7px 8px;gap:7px}
  .top-actions{gap:5px}
  #updated{display:none}
  .avatar-btn{padding:4px;gap:0}
  .avatar-btn>span:last-child{display:none}
  .view-head h1{font-size:18px}
  .hello{font-size:21px}
  .balance .amount{font-size:36px;letter-spacing:-1.6px}
  .quick{grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
  .quick a,.quick button{flex-direction:column;align-items:flex-start;gap:7px;padding:9px 8px;font-size:9px}
  .card{padding:14px;border-radius:4px;box-shadow:3px 3px 0 var(--hard)}
  .termline{font-size:10px;padding:7px 9px}
  .termline-right{display:none}
}
@media(max-width:600px){.quick{grid-template-columns:repeat(2,minmax(0,1fr))}.stat-strip{grid-template-columns:1fr 1fr}.two-col{grid-template-columns:1fr}.three-col{grid-template-columns:1fr}.toolbar{align-items:stretch}.search{max-width:100%}.sheet{place-items:end;padding:0}.sheet-card{border-radius:4px 4px 0 0;max-height:86vh;width:100%}.balance .amount{font-size:34px}}
`;

const SCRIPT = `
(function(){
  'use strict';
  var VIEWS = ['home','activity','vault','limits'];
  var state = { overview:null, status:null, journal:[], auto:true };
  var activeView = 'home';
  var activeKind = 'all';
  var query = '';
  var merged = [];
  var visibleRows = [];
  var recentRows = [];
  var lastFocus = null;

  function byId(id){return document.getElementById(id)}
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function announce(msg){var el=byId('live');if(el)el.textContent=msg}
  function setText(id,text,cls){var el=byId(id);if(!el)return;el.textContent=text;if(cls!==undefined)el.className=cls}
  function fmtUsd(n){if(typeof n!=='number'||!isFinite(n))return '—';var neg=n<0;var s=Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});return (neg?'-$':'$')+s}
  function fmtNum(n){if(typeof n!=='number'||!isFinite(n))return '—';return n.toLocaleString('en-US')}
  function fmtPct(n){if(typeof n!=='number'||!isFinite(n))return '—';return n.toFixed(1)+'%'}
  function shortAddr(a){var s=String(a||'');if(s.length<14)return s||'—';return s.slice(0,8)+'…'+s.slice(-6)}
  function fmtDebt(v){var n=Number(v);return v!=null&&isFinite(n)?fmtUsd(n):String(v==null?'—':v)}
  function ptToMs(pt){var m=/^(\\d{4})-(\\d{2})-(\\d{2}) (\\d{2}):(\\d{2}) (AM|PM) (PST|PDT)$/.exec(String(pt||''));if(!m)return 0;var h=Number(m[4])%12;if(m[6]==='PM')h+=12;var off=m[7]==='PDT'?7:8;return Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]),h+off,Number(m[5]))}
  function msOf(v){if(v==null)return 0;var s=String(v);if(/^\\d{4}-\\d{2}-\\d{2}T/.test(s)){var t=Date.parse(s);return isFinite(t)?t:0}return ptToMs(s)}
  var ptFmt=null;
  try{ptFmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}catch(err){ptFmt=null}
  function fmtTime(v){var ms=msOf(v);if(!ms)return '—';if(!ptFmt)return new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC';return ptFmt.format(new Date(ms))+' PT'}

  function openSheet(id,trigger){
    var el=byId(id);if(!el)return;
    lastFocus=trigger||document.activeElement;
    el.hidden=false;
    var btn=el.querySelector('.close-btn');if(btn)btn.focus();
    announce('Details opened.');
  }
  function closeSheet(id){
    var el=byId(id);if(!el||el.hidden)return;
    el.hidden=true;
    if(lastFocus&&typeof lastFocus.focus==='function')lastFocus.focus();
    announce('Details closed.');
  }
  function closeAllSheets(){
    ['detailSheet','accountSheet'].forEach(closeSheet);
  }

  function showView(name){
    if(VIEWS.indexOf(name)<0)name='home';
    if(location.hash!=='#'+name){try{history.replaceState(null,'','#'+name)}catch(err){location.hash=name}}
    activeView=name;
    VIEWS.forEach(function(v){
      var panel=byId('view-'+v);
      if(panel)panel.hidden=v!==name;
      var tab=document.querySelector('[data-view="'+v+'"]');
      if(tab){if(v===name)tab.setAttribute('aria-current','page');else tab.removeAttribute('aria-current')}
    });
    document.title='Keeper · '+name.charAt(0).toUpperCase()+name.slice(1);
    var main=byId('main');if(main&&typeof main.scrollTo==='function')main.scrollTo(0,0);
  }

  function statusLabel(s){
    if(!s||!s.checkpoint)return {text:'No live run',cls:'pill'};
    if(s.finished)return {text:'Window complete',cls:'pill done'};
    if(s.chunkPid!==null)return {text:'Measuring',cls:'pill run'};
    return {text:'Paused',cls:'pill bad'};
  }

  function renderStatus(s){
    var lab=statusLabel(s);
    var run=byId('runState');if(run){run.textContent=lab.text;run.className=lab.cls}
    var pill=byId('status');if(pill){pill.className=lab.cls;var st=byId('statusText');if(st)st.textContent=lab.text}
    if(!s||!s.checkpoint){
      setText('windowLeft','—');setText('sweeps','—');setText('events','—');setText('medianLead','—');
      setText('measureNote','No measurement checkpoint yet. Start the head-start run to see live counts here.');
      return;
    }
    var leftMs=Math.max(0,Number(s.remainingMs)||0);
    var h=Math.floor(leftMs/3600000),m=Math.floor(leftMs%3600000/60000);
    setText('windowLeft',h+'h '+String(m).padStart(2,'0')+'m');
    setText('sweeps',fmtNum(s.counters.sweeps));
    setText('events',fmtNum(s.counters.events)+(s.counters.smallEvents?' ('+fmtNum(s.counters.smallEvents)+' small)':''));
    setText('medianLead',s.leadMs?fmtNum(s.leadMs.median)+' ms':'—');
    setText('measureNote',s.leadMs?('Median head start over '+fmtNum(s.leadMs.n)+' dated events; clock skew '+(s.clockSkewMs==null?'not sampled':s.clockSkewMs+' ms')+'.'):'No dated events yet; clock skew '+(s.clockSkewMs==null?'not sampled':s.clockSkewMs+' ms')+'.');
  }

  function renderProfit(p){
    var bal=byId('balance');
    if(bal)bal.textContent=fmtUsd(p.netUsd);
    var note='No settled trades yet. Profit appears here after a confirmed trade.';
    if(p.attempts>0){
      note=p.attempts+' attempt'+(p.attempts===1?'':'s')+' since consolidation · '+(p.wins+' won · '+p.losses+' lost');
      if(!p.breakEven)note+=' · need '+fmtUsd(p.breakEvenUsd)+' to reach break-even';
    }
    setText('balanceNote',note);
    setText('winRate',p.winRatePct==null?'—':fmtPct(p.winRatePct));
    setText('attemptStat',fmtNum(p.attempts));
    setText('lossStat',fmtNum(p.losses));
    if(bal)bal.className='amount'+(p.netUsd<0?' neg':'');
  }

  function renderLimits(o){
    var p=o.policy,st=o.state;
    var repayLeft=Math.max(0,p.maxDailyRepayUsd-st.repaidUsdToday);
    var gasLeft=Math.max(0,p.maxDailyGasUsd-st.gasUsdToday);
    setText('repayLeft',fmtUsd(repayLeft));
    setText('repayUsed',fmtUsd(st.repaidUsdToday)+' used of '+fmtUsd(p.maxDailyRepayUsd));
    setText('repayNote',st.present?('Policy state day '+(st.day||'—')+(st.halted?' · halted':'')+'.'):'No policy-state file yet; zero recorded today.');
    var repayBar=byId('repayBar');
    if(repayBar){
      var pct=p.maxDailyRepayUsd>0?Math.min(100,Math.max(0,100*st.repaidUsdToday/p.maxDailyRepayUsd)):0;
      repayBar.style.width=pct.toFixed(1)+'%';
      repayBar.className=pct>=90?'bad':pct>=65?'warn':'';
      var meter=repayBar.parentNode;if(meter&&meter.setAttribute){meter.setAttribute('aria-valuenow',String(Math.round(pct)))}
    }
    setText('gasLeft',fmtUsd(gasLeft));
    setText('gasUsed',fmtUsd(st.gasUsdToday)+' used of '+fmtUsd(p.maxDailyGasUsd));
    setText('bundleThreshold',fmtUsd(p.bundleAboveNetUsd));
    setText('lMaxDebt',fmtUsd(p.maxDebtToCoverUsd));
    setText('lDailyRepay',fmtUsd(p.maxDailyRepayUsd));
    setText('lDailyGas',fmtUsd(p.maxDailyGasUsd));
    setText('lGasUsd',fmtUsd(p.maxGasUsd));
    setText('lGasPrice',String(p.maxGasPriceGwei)+' gwei');
    setText('lPriorityFee',String(p.maxPriorityFeeGwei)+' gwei');
    setText('lFlashFee',String(p.maxFlashFeeBps)+' bps');
    setText('lSliceWeth',fmtNum(p.maxSliceWethUnits)+' WETH');
    setText('lSliceWeeth',fmtNum(p.maxSliceWeethUnits)+' weETH');
    setText('lSliceDefault',fmtNum(p.maxSliceDefaultUnits)+' units');
    setText('lBundle',fmtUsd(p.bundleAboveNetUsd));
    setText('lMinBonus',String(p.minBonusBps)+' bps');
    setText('lSlippage',String(p.maxSlippageBps)+' bps');
    setText('lProfitFloor',fmtUsd(p.minProfitOverGasUsd));
    setText('lRepayLeftText',fmtUsd(repayLeft)+' left today');
  }

  function renderAccounts(o){
    var a=o.accounts,d=o.deployment,al=o.allowlist;
    setText('contractShort',shortAddr(d.contract));
    setText('chainName',d.chainId===1?'Ethereum':'Chain '+d.chainId);
    setText('ownerShort',shortAddr(a.owner));
    setText('operatorShort',shortAddr(a.operator));
    setText('vaultReadAt',fmtTime(d.readAt));
    setText('vContract',d.contract);
    setText('vChain',d.chainId===1?'Ethereum mainnet (chain 1)':'Chain '+d.chainId);
    setText('vReadBlock',fmtNum(d.readBlock));
    setText('vReadAt',fmtTime(d.readAt)+' ('+d.readAtPt+')');
    setText('vOwner',a.owner);
    setText('vOperator',a.operator);
    setText('vFloor',a.floorEth+' ETH');
    setText('aOwner',a.owner);
    setText('aOperator',a.operator);
    if(al){
      setText('vRoutesAllowed',fmtNum(al.allowed)+' of '+fmtNum(al.total)+' routes enabled');
      setText('vRoutesPending',fmtNum(al.pending)+' awaiting owner signature');
      var list=byId('vRoutesPendingList');
      if(list){
        list.innerHTML=al.pending===0?'<li class="muted">No route is waiting for the owner.</li>':al.pendingLabels.map(function(label){return '<li>'+esc(label)+'</li>'}).join('');
      }
    }else{
      setText('vRoutesAllowed','—');setText('vRoutesPending','No swap-path spec found');
    }
    setText('vLedgerSource',o.profit.source==='none'?'No ledger file yet':o.profit.source==='profit-track'?'state/profit-track.jsonl':'state/attempts.jsonl');
    setText('vLedgerNet',fmtUsd(o.profit.netUsd));
    setText('vLedgerAttempts',fmtNum(o.profit.attempts));
    setText('vLedgerWins',fmtNum(o.profit.wins));
    setText('vLedgerLosses',fmtNum(o.profit.losses));
    setText('vLedgerBreakEven',o.profit.attempts===0?'No attempts yet':o.profit.breakEven?'Above zero':'Need '+fmtUsd(o.profit.breakEvenUsd));
    var rows=byId('vProfitList');
    if(rows){
      var recent=o.profit.recent.slice(0,6);
      rows.innerHTML=recent.length===0?'<li class="empty">No settled trades recorded.</li>':recent.map(function(r){
        return '<li><button class="tx" type="button" data-profit="'+esc(r.id)+'"><span class="tx-ico">'+(r.outcome==='WIN'?'▲':'▼')+'</span><span class="tx-main"><span class="tx-title">'+esc(r.route)+'</span><span class="tx-sub">'+esc(r.size)+' · '+esc(r.outcome)+'</span></span><span class="tx-right"><span class="tx-amt amt '+(r.actualNetUsd>0?'good':'bad')+'">'+fmtUsd(r.actualNetUsd)+'</span><span class="tx-time">'+esc(r.ptTime)+'</span></span></button></li>';
      }).join('');
    }
  }

  function renderWatch(o){
    var w=o.watchlist;
    if(!w){
      setText('watchAccounts','—');setText('watchAlerts','—');setText('watchFailed','—');setText('watchBlock','—');setText('watchRead','No watch snapshot yet.');
      return;
    }
    setText('watchAccounts',fmtNum(w.read)+' of '+fmtNum(w.accounts));
    setText('watchAlerts',fmtNum(w.alerts));
    setText('watchFailed',fmtNum(w.failed));
    setText('watchBlock',w.block);
    setText('watchRead','Last snapshot '+fmtTime(w.readAt));
  }

  function catOf(r){
    if(r.kind==='liq'||r.kind==='sweep'||r.kind==='obs'||r.kind==='clock')return r.kind;
    return 'other';
  }
  function rowView(r){
    var time=r.t||r.ts||r.clock||'';
    if(r.source==='trade'){
      var win=r.profit.outcome==='WIN';
      return {cat:'trade',title:'Trade closed · '+(win?'gain':'loss'),sub:r.profit.route+' · '+r.profit.size,time:r.profit.ptTime,amount:fmtUsd(r.profit.actualNetUsd),amountCls:win?'good':'bad',raw:r.profit};
    }
    if(r.kind==='liq'){
      var lead=r.headStartMs==null?'':' · lead '+r.headStartMs+' ms';
      return {cat:'liq',title:'Liquidation signal · '+String(r.verdict||'graded'),sub:'Block '+String(r.block==null?'—':r.block)+(r.small?' · small':'')+lead,time:time,amount:r.debtUsd==null?'':fmtDebt(r.debtUsd),amountCls:'',raw:r};
    }
    if(r.kind==='sweep'){
      return {cat:'sweep',title:'Market sweep',sub:String(r.unhealthy==null?'—':r.unhealthy)+' liquidatable · '+String(r.ms==null?'—':r.ms)+' ms · age '+String(r.ageMs==null?'—':r.ageMs)+' ms',time:time,amount:'',amountCls:'',raw:r};
    }
    if(r.kind==='obs'){
      return {cat:'obs',title:'Watch · '+String(r.pair||'pair'),sub:'Block '+String(r.block==null?'—':r.block)+' · HF '+String(r.healthFactor==null?'—':r.healthFactor)+' · '+fmtDebt(r.debtUsd),time:time,amount:'',amountCls:'',raw:r};
    }
    if(r.kind==='clock'){
      return {cat:'clock',title:'Clock check',sub:'Skew '+String(r.skewMs==null?'—':r.skewMs)+' ms · '+String(r.host||'unknown host'),time:time,amount:'',amountCls:'',raw:r};
    }
    if(r.kind==='resume'){
      return {cat:'other',title:'Scan resumed',sub:String(r.gapMinutes==null?'—':r.gapMinutes)+' min gap · '+String(r.sweepsBefore==null?'—':r.sweepsBefore)+' sweeps before',time:time,amount:'',amountCls:'',raw:r};
    }
    return {cat:'other',title:String(r.kind||'Journal entry'),sub:'Block '+String(r.block==null?'—':r.block),time:time,amount:'',amountCls:'',raw:r};
  }
  function iconFor(cat){return {liq:'◆',sweep:'≋',obs:'◉',clock:'◷',trade:'⇅',other:'•'}[cat]||'•'}

  function buildMerged(){
    var rows=(state.journal||[]).map(function(r){return {source:'journal',raw:r,ts:msOf(r.t||r.ts||r.clock||'')}});
    var p=state.overview&&state.overview.profit;
    if(p&&p.recent)p.recent.forEach(function(r){rows.push({source:'trade',profit:r,ts:ptToMs(r.ptTime)})});
    rows.forEach(function(item){
      if(item.source==='trade'){item.view=rowView(item)}
      else{item.raw.source='journal';item.view=rowView(item.raw)}
    });
    rows.sort(function(a,b){return b.ts-a.ts});
    merged=rows;
  }
  function itemHtml(item,idx,attr){
    var v=item.view;
    return '<li><button class="tx" type="button" '+attr+'="'+idx+'">'+
      '<span class="tx-ico" aria-hidden="true">'+esc(iconFor(v.cat))+'</span>'+
      '<span class="tx-main"><span class="tx-title">'+esc(v.title)+'</span><span class="tx-sub">'+esc(v.sub)+'</span></span>'+
      '<span class="tx-right">'+(v.amount?'<span class="tx-amt amt '+esc(v.amountCls)+'">'+esc(v.amount)+'</span>':'')+'<span class="tx-time">'+esc(fmtTime(v.time))+'</span></span>'+
      '</button></li>';
  }

  function renderActivity(){
    var chips=document.querySelectorAll('[data-kind]');
    chips.forEach(function(chip){
      var kind=chip.getAttribute('data-kind');
      chip.setAttribute('aria-pressed',String(kind===activeKind));
      if(chip.classList.contains('chip')&&kind!=='all'&&kind!=='liq'&&kind!=='sweep'&&kind!=='obs'&&kind!=='clock'&&kind!=='trade'&&kind!=='other')chip.setAttribute('aria-pressed','false');
    });
    var q=query.trim().toLowerCase();
    visibleRows=merged.filter(function(item){
      var v=item.view;
      if(activeKind!=='all'&&v.cat!==activeKind&&!(activeKind==='other'&&v.cat==='other'))return false;
      if(q==='')return true;
      return JSON.stringify(v.raw).toLowerCase().indexOf(q)>=0||v.title.toLowerCase().indexOf(q)>=0||v.sub.toLowerCase().indexOf(q)>=0;
    });
    var list=byId('journal');
    if(list){
      list.innerHTML=visibleRows.length===0?'<li class="empty">No activity matches this view yet. Sweeps, signals and trades appear here as they happen.</li>':visibleRows.slice(0,300).map(function(item,idx){return itemHtml(item,idx,'data-activity')}).join('');
    }
    setText('count',visibleRows.length+' item'+(visibleRows.length===1?'':'s')+' shown');
    var recent=byId('recentList');
    recentRows=merged.slice(0,5);
    if(recent){
      recent.innerHTML=recentRows.length===0?'<li class="empty">No activity yet. Sweeps, signals and trades appear here.</li>':recentRows.map(function(item,idx){return itemHtml(item,idx,'data-recent')}).join('');
    }
  }

  function renderAll(){
    var o=state.overview;
    if(o){
      renderProfit(o.profit);
      renderLimits(o);
      renderAccounts(o);
      renderWatch(o);
    }
    renderStatus(state.status);
    buildMerged();
    renderActivity();
  }

  function detailHtml(raw){
    var keys=Object.keys(raw||{});
    if(keys.length===0)return '<p class="rule">No extra fields.</p>';
    return '<dl class="detail-list">'+keys.map(function(k){
      var val=raw[k];
      var text=typeof val==='object'&&val!==null?JSON.stringify(val):String(val);
      return '<dt>'+esc(k)+'</dt><dd>'+esc(text)+'</dd>';
    }).join('')+'</dl>';
  }
  function openDetail(item,trigger){
    var v=item.view;
    setText('detailTitle',v.title);
    setText('detailSub',fmtTime(v.time)+(v.amount?' · '+v.amount:''));
    var body=byId('detailBody');
    if(body)body.innerHTML=detailHtml(v.raw);
    openSheet('detailSheet',trigger);
  }

  function renderThemeLabel(){
    var btn=byId('theme');
    if(!btn)return;
    var dark=document.documentElement.getAttribute('data-theme')==='dark';
    btn.textContent=dark?'☀':'☾';
    btn.setAttribute('aria-label',dark?'Switch to light theme':'Switch to dark theme');
    btn.setAttribute('title',dark?'Switch to light theme':'Switch to dark theme');
  }

  function showBanner(text){
    var b=byId('banner');if(!b)return;
    if(!text){b.hidden=true;b.textContent='';return}
    b.hidden=false;b.innerHTML='<span>'+esc(text)+'</span><button type="button" class="btn" id="bannerRetry">Retry</button>';
    var retry=byId('bannerRetry');if(retry)retry.addEventListener('click',refresh);
  }

  function get(url){
    return fetch(url,{cache:'no-store',credentials:'same-origin'}).then(function(r){
      if(r.status===401){location.href='/login';throw new Error('signed out')}
      if(!r.ok)return r.text().then(function(t){var msg='';try{var j=JSON.parse(t);if(j&&j.error)msg=': '+j.error}catch(err){msg=''}throw new Error('HTTP '+r.status+msg)});
      return r.json();
    });
  }

  function setBusy(busy){
    var main=byId('main');if(main){if(busy)main.setAttribute('aria-busy','true');else main.removeAttribute('aria-busy')}
    var btn=byId('refresh');if(btn)btn.disabled=busy;
  }

  function refresh(){
    setBusy(true);
    showBanner('');
    return Promise.all([get('/api/overview'),get('/api/status'),get('/api/journal?limit=500')]).then(function(res){
      state.overview=res[0];state.status=res[1];state.journal=res[2];
      renderAll();
      setText('updated','Updated just now');
      announce('Dashboard updated. '+visibleRows.length+' activity items available.');
    }).catch(function(err){
      var msg=err&&err.message?err.message:'unknown error';
      showBanner('Could not refresh: '+msg);
      setText('updated','Refresh failed');
      announce('Refresh failed: '+msg);
    }).then(function(){setBusy(false)});
  }

  function wire(){
    document.querySelectorAll('.tab').forEach(function(tab){
      tab.addEventListener('click',function(){showView(tab.getAttribute('data-view'))});
    });
    document.querySelectorAll('[data-go]').forEach(function(btn){
      btn.addEventListener('click',function(){showView(btn.getAttribute('data-go'))});
    });
    var refreshBtn=byId('refresh');if(refreshBtn)refreshBtn.addEventListener('click',refresh);
    var qa=byId('qaRefresh');if(qa)qa.addEventListener('click',refresh);
    var theme=byId('theme');
    if(theme)theme.addEventListener('click',function(){
      var dark=document.documentElement.getAttribute('data-theme')==='dark';
      var next=dark?'light':'dark';
      document.documentElement.setAttribute('data-theme',next);
      try{localStorage.setItem('keeper-theme',next)}catch(err){announce('Theme applied for this screen only.')}
      renderThemeLabel();
      announce('Theme changed to '+next+'.');
    });
    var accountOpen=byId('accountOpen');if(accountOpen)accountOpen.addEventListener('click',function(){openSheet('accountSheet',accountOpen)});
    document.querySelectorAll('[data-close]').forEach(function(btn){
      btn.addEventListener('click',function(){closeSheet(btn.getAttribute('data-close'))});
    });
    document.querySelectorAll('.close-btn').forEach(function(btn){
      btn.addEventListener('click',function(){var sheet=btn.closest('.sheet');if(sheet)closeSheet(sheet.id)});
    });
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape'){closeAllSheets();return}
      if(e.target&&e.target.tagName==='INPUT')return;
      if(e.key==='r'&&!e.ctrlKey&&!e.metaKey){refresh()}
      if(e.key==='/'){e.preventDefault();if(activeView!=='activity')showView('activity');var s=byId('search');if(s)s.focus()}
    });
    var search=byId('search');
    if(search)search.addEventListener('input',function(){query=search.value||'';renderActivity()});
    document.querySelectorAll('.chip').forEach(function(chip){
      chip.addEventListener('click',function(){activeKind=chip.getAttribute('data-kind')||'all';renderActivity()});
    });
    var journal=byId('journal');
    if(journal)journal.addEventListener('click',function(e){
      var btn=e.target.closest?e.target.closest('[data-activity]'):null;
      if(!btn)return;
      var idx=Number(btn.getAttribute('data-activity'));
      if(visibleRows[idx])openDetail(visibleRows[idx],btn);
    });
    var recent=byId('recentList');
    if(recent)recent.addEventListener('click',function(e){
      var btn=e.target.closest?e.target.closest('[data-recent]'):null;
      if(!btn)return;
      var idx=Number(btn.getAttribute('data-recent'));
      if(recentRows[idx])openDetail(recentRows[idx],btn);
    });
    var profitList=byId('vProfitList');
    if(profitList)profitList.addEventListener('click',function(e){
      var btn=e.target.closest?e.target.closest('[data-profit]'):null;
      if(!btn||!state.overview)return;
      var id=btn.getAttribute('data-profit');
      var row=state.overview.profit.recent.filter(function(r){return r.id===id})[0];
      if(!row)return;
      setText('detailTitle','Trade · '+row.outcome);
      setText('detailSub',row.route+' · '+row.ptTime);
      var body=byId('detailBody');if(body)body.innerHTML=detailHtml(row);
      openSheet('detailSheet',btn);
    });
    var autoBtn=byId('auto');
    if(autoBtn)autoBtn.addEventListener('click',function(){
      state.auto=!state.auto;
      autoBtn.setAttribute('aria-pressed',String(state.auto));
      autoBtn.textContent=state.auto?'Live updates on':'Live updates off';
      announce(state.auto?'Live updates on.':'Live updates off.');
    });
    window.addEventListener('hashchange',function(){showView((location.hash||'#home').slice(1))});
  }

  function applySavedTheme(){
    var saved=null;
    try{saved=localStorage.getItem('keeper-theme')}catch(err){saved=null}
    if(saved!=='light'&&saved!=='dark')saved='dark';
    document.documentElement.setAttribute('data-theme',saved);
    renderThemeLabel();
  }

  applySavedTheme();
  wire();
  showView((location.hash||'#home').slice(1));
  refresh();
  setInterval(function(){
    if(!state.auto)return;
    if(document.hidden)return;
    if(!byId('detailSheet').hidden||!byId('accountSheet').hidden)return;
    refresh();
  },5000);
})();
`;

const HEAD = (title: string, extra = ''): string => `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title><style>${STYLE}</style>${extra}</head>`;

export function loginPage(message: string): string {
  return `${HEAD('Keeper · Sign in')}
<body><main class="login-wrap">
<div class="login-brand">
<span class="mark" aria-hidden="true">K</span>
<div><strong>Keeper</strong><small>Risk terminal // read-only</small></div>
</div>
<section class="card login-card">
<p class="login-prompt">keeper@vault:~$ auth --device</p>
<h1 class="login-title">Welcome back</h1>
<p class="login-sub">Sign in to see your vault snapshot, limits and activity.</p>
${message === '' ? '' : `<p class="login-error" role="alert">${escapeHtml(message)}</p>`}
<form method="post" action="/login" autocomplete="off">
<label class="login-label" for="token">Device token</label>
<input class="login-input" id="token" type="password" name="token" required autofocus>
<div class="login-submit"><button class="btn primary" type="submit">Open dashboard</button></div>
</form>
<p class="login-note">Read-only. This page cannot access your camera, microphone, location or files, and holds no write route.</p>
</section>
<p class="login-foot">A device token is required for every session.</p>
</main></body></html>`;
}

export function dashboardPage(): string {
  return `${HEAD('Keeper · Home')}
<body><a class="skip" href="#main">Skip to content</a>
<div class="shell">
<aside class="side">
<div class="brand"><span class="mark" aria-hidden="true">K</span><div><strong>Keeper</strong><small>Risk terminal</small></div></div>
<nav class="tabs" aria-label="Primary">
<a class="tab" href="#home" data-view="home" aria-current="page"><span class="ico" aria-hidden="true">◈</span><span>Home</span></a>
<a class="tab" href="#activity" data-view="activity"><span class="ico" aria-hidden="true">≋</span><span>Activity</span></a>
<a class="tab" href="#vault" data-view="vault"><span class="ico" aria-hidden="true">▤</span><span>Vault</span></a>
<a class="tab" href="#limits" data-view="limits"><span class="ico" aria-hidden="true">◎</span><span>Limits</span></a>
</nav>
<div class="side-foot">
<p class="term-status"><span class="dot" aria-hidden="true"></span>Read-only session</p>
<p>Local records only. No keys, no signing, no sends, no chain writes.</p>
<form method="post" action="/logout"><button type="submit">Sign out</button></form>
</div>
</aside>
<main id="main">
<header class="topbar">
<div class="mobile-brand"><span class="mark" style="width:32px;height:32px;font-size:16px" aria-hidden="true">K</span><strong>Keeper</strong></div>
<span class="topbar-title" aria-hidden="true">Keeper // Ops</span>
<div class="top-actions">
<span class="pill" id="status"><span class="dot" aria-hidden="true"></span><span id="statusText">Connecting</span></span>
<span class="muted small" id="updated" aria-live="polite">Loading</span>
<button class="icon-btn" id="theme" type="button" aria-label="Switch to dark theme">☾</button>
<button class="btn" id="refresh" type="button">Refresh</button>
<button class="avatar-btn" id="accountOpen" type="button" aria-label="Open account and security"><span class="avatar" aria-hidden="true">RO</span><span>Account</span></button>
</div>
</header>
<div class="termline" aria-hidden="true"><span class="prompt">keeper@vault:~$</span><span>watch --scope=mainnet --mode=read-only</span><span class="termline-right">No write route</span></div>
<div class="banner" id="banner" role="alert" hidden></div>

<section class="view" id="view-home" data-panel="home">
<div class="view-head"><div><p class="term-kicker">Keeper // home</p><h1 class="hello" id="greeting">Vault monitor</h1><p class="hello-sub">Your vault at a glance. Read-only · values in USD.</p></div></div>
<div class="hero-grid">
<div class="card balance">
<div class="corner">P&amp;L // NET</div>
<div>
<p class="kicker">Profit since consolidation</p>
<div class="amount" id="balance">—</div>
<p class="note" id="balanceNote">Loading your vault snapshot…</p>
</div>
<div class="stats">
<div class="stat"><span>Win rate</span><strong id="winRate">—</strong></div>
<div class="stat"><span>Attempts</span><strong id="attemptStat">—</strong></div>
<div class="stat"><span>Losses</span><strong id="lossStat">—</strong></div>
</div>
</div>
<div class="card">
<div class="row-between"><h2>Daily spend room</h2><span class="small muted">Policy limits</span></div>
<div class="big-num" id="repayLeft">—</div>
<p class="muted small" id="repayUsed">—</p>
<div class="meter" role="progressbar" aria-label="Daily repay budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="repayBar"></i></div>
<p class="muted small" id="repayNote">—</p>
<div class="two-col" style="margin-top:14px;gap:10px">
<div class="stat-box"><span>Gas left today</span><strong id="gasLeft">—</strong></div>
<div class="stat-box"><span>Bundle threshold</span><strong id="bundleThreshold">—</strong></div>
</div>
<p class="muted small" id="gasUsed" style="margin-top:9px">—</p>
</div>
</div>
<div class="quick" aria-label="Quick actions">
<button type="button" id="qaRefresh"><span class="qico" aria-hidden="true">↻</span><span>Refresh</span></button>
<a href="#activity" data-go="activity"><span class="qico" aria-hidden="true">≋</span><span>Activity</span></a>
<a href="#limits" data-go="limits"><span class="qico" aria-hidden="true">◎</span><span>Limits</span></a>
<a href="#vault" data-go="vault"><span class="qico" aria-hidden="true">▤</span><span>Vault</span></a>
</div>
<div class="grid2">
<div class="card">
<div class="row-between"><h2>Vault account</h2><a class="link" href="#vault" data-go="vault">Details</a></div>
<dl class="kv">
<dt>Network</dt><dd id="chainName">—</dd>
<dt>Contract</dt><dd class="addr" id="contractShort">—</dd>
<dt>Owner</dt><dd class="addr" id="ownerShort">—</dd>
<dt>Operator</dt><dd class="addr" id="operatorShort">—</dd>
<dt>Contract read</dt><dd id="vaultReadAt">—</dd>
</dl>
</div>
<div class="card">
<div class="row-between"><h2>Market watch</h2><span class="small muted">Read-only scan</span></div>
<div class="stat-strip" style="grid-template-columns:1fr 1fr;gap:10px">
<div class="stat-box"><span>Accounts read</span><strong id="watchAccounts">—</strong></div>
<div class="stat-box"><span>Alerts</span><strong id="watchAlerts">—</strong></div>
<div class="stat-box"><span>Failed reads</span><strong id="watchFailed">—</strong></div>
<div class="stat-box"><span>Block</span><strong id="watchBlock" style="font-size:13px">—</strong></div>
</div>
<p class="muted small" id="watchRead" style="margin:11px 0 0">—</p>
</div>
</div>
<div class="card" style="margin-bottom:16px">
<div class="row-between" style="margin-bottom:4px"><h2>Head-start measurement</h2><span class="pill" id="runState">Live run</span></div>
<div class="stat-strip">
<div class="stat-box"><span>Window left</span><strong id="windowLeft">—</strong></div>
<div class="stat-box"><span>Sweeps</span><strong id="sweeps">—</strong></div>
<div class="stat-box"><span>Liquidations seen</span><strong id="events">—</strong></div>
<div class="stat-box"><span>Median head start</span><strong id="medianLead">—</strong></div>
</div>
<p class="muted small" id="measureNote" style="margin:11px 0 0">—</p>
</div>
<div class="card">
<div class="row-between" style="margin-bottom:6px"><h2>Recent activity</h2><a class="link" href="#activity" data-go="activity">See all activity</a></div>
<ul class="list" id="recentList"><li class="empty">Loading activity…</li></ul>
</div>
<footer class="page-foot"><span>Read-only · no signing, no sends, no chain writes</span><span>Data comes from local keeper records.</span></footer>
</section>

<section class="view" id="view-activity" data-panel="activity" hidden>
<div class="view-head"><div><p class="term-kicker">Keeper // log stream</p><h1>Activity</h1><p>Signals, sweeps, checks and settled trades from the keeper records.</p></div><div class="top-actions"><button class="btn" id="auto" type="button" aria-pressed="true">Live updates on</button></div></div>
<div class="card">
<div class="toolbar">
<div class="chips" role="group" aria-label="Filter activity by kind">
<button class="chip" type="button" data-kind="all" aria-pressed="true">All</button>
<button class="chip" type="button" data-kind="liq" aria-pressed="false">Liquidations</button>
<button class="chip" type="button" data-kind="sweep" aria-pressed="false">Sweeps</button>
<button class="chip" type="button" data-kind="obs" aria-pressed="false">Observations</button>
<button class="chip" type="button" data-kind="clock" aria-pressed="false">Clock</button>
<button class="chip" type="button" data-kind="trade" aria-pressed="false">Trades</button>
</div>
<input class="search" id="search" type="search" placeholder="Search address, block, route…" aria-label="Search activity">
</div>
<p class="muted small" id="count" aria-live="polite" style="margin:0 0 8px">Loading…</p>
<ul class="list" id="journal"><li class="empty">Loading activity…</li></ul>
<p class="muted small" style="margin:12px 0 0">Shortcuts: <span class="mono">r</span> refresh · <span class="mono">/</span> search · <span class="mono">Esc</span> close details</p>
</div>
</section>

<section class="view" id="view-vault" data-panel="vault" hidden>
<div class="view-head"><div><p class="term-kicker">Keeper // account</p><h1>Vault</h1><p>Public account details, swap routes and the profit ledger.</p></div></div>
<div class="stack">
<div class="grid2">
<div class="card">
<h2>Vault account</h2>
<dl class="kv">
<dt>Network</dt><dd id="vChain">—</dd>
<dt>Contract</dt><dd class="addr" id="vContract">—</dd>
<dt>Recorded at block</dt><dd id="vReadBlock">—</dd>
<dt>Read at</dt><dd id="vReadAt">—</dd>
</dl>
</div>
<div class="card">
<h2>Keys &amp; roles</h2>
<dl class="kv">
<dt>Owner</dt><dd class="addr" id="vOwner">—</dd>
<dt>Operator</dt><dd class="addr" id="vOperator">—</dd>
<dt>Operator floor</dt><dd id="vFloor">—</dd>
</dl>
<p class="muted small" style="margin:12px 0 0">Public addresses only. No private key or secret is stored or shown on this page.</p>
</div>
</div>
<div class="grid2">
<div class="card">
<h2>Swap routes</h2>
<div class="big-num" id="vRoutesAllowed" style="font-size:20px">—</div>
<p class="muted small" id="vRoutesPending">—</p>
<ul class="list pending" id="vRoutesPendingList"><li class="muted">Loading routes…</li></ul>
</div>
<div class="card">
<h2>Profit ledger</h2>
<div class="big-num" id="vLedgerNet">—</div>
<p class="muted small" id="vLedgerSource">—</p>
<div class="stat-strip" style="grid-template-columns:1fr 1fr 1fr;margin-top:12px">
<div class="stat-box"><span>Attempts</span><strong id="vLedgerAttempts">—</strong></div>
<div class="stat-box"><span>Wins</span><strong id="vLedgerWins">—</strong></div>
<div class="stat-box"><span>Losses</span><strong id="vLedgerLosses">—</strong></div>
</div>
<p class="muted small" style="margin:10px 0 0">Break-even: <span id="vLedgerBreakEven">—</span></p>
</div>
</div>
<div class="card">
<h2>Recent settled trades</h2>
<ul class="list" id="vProfitList"><li class="empty">No settled trades recorded.</li></ul>
</div>
</div>
</section>

<section class="view" id="view-limits" data-panel="limits" hidden>
<div class="view-head"><div><p class="term-kicker">Keeper // guardrails</p><h1>Limits</h1><p>Read directly from policy.json. Nothing on this page changes a limit.</p></div></div>
<div class="stack">
<div class="card">
<div class="row-between"><h2>Daily repay budget</h2><span class="small muted" id="lRepayLeftText">—</span></div>
<div class="big-num" id="lDailyRepay">—</div>
<p class="muted small">Cumulative repayment allowed per UTC day. Remaining room follows today's recorded sends.</p>
</div>
<div class="three-col">
<div class="limit-card"><h3>Single repayment cap</h3><div class="val" id="lMaxDebt">—</div><p>Largest single repayment the keeper may make.</p></div>
<div class="limit-card"><h3>Daily gas cap</h3><div class="val" id="lDailyGas">—</div><p>Worst-case gas allowed per UTC day.</p></div>
<div class="limit-card"><h3>Gas per trade</h3><div class="val" id="lGasUsd">—</div><p>Refuse a trade whose gas cost exceeds this.</p></div>
<div class="limit-card"><h3>Gas price ceiling</h3><div class="val" id="lGasPrice">—</div><p>Above this the keeper waits.</p></div>
<div class="limit-card"><h3>Priority fee ceiling</h3><div class="val" id="lPriorityFee">—</div><p>Tip cap for a send.</p></div>
<div class="limit-card"><h3>Flash fee stop</h3><div class="val" id="lFlashFee">—</div><p>Refuse a flash fee above this.</p></div>
</div>
<div class="card">
<h2>Depth-capped slices</h2>
<div class="three-col">
<div class="limit-card"><h3>WETH slice</h3><div class="val" id="lSliceWeth">—</div><p>Largest WETH collateral slice per pool.</p></div>
<div class="limit-card"><h3>weETH slice</h3><div class="val" id="lSliceWeeth">—</div><p>Largest weETH collateral slice per pool.</p></div>
<div class="limit-card"><h3>Other collateral</h3><div class="val" id="lSliceDefault">—</div><p>Cap in units for all other collateral.</p></div>
</div>
<p class="rule" style="margin-top:12px">Each slice is converted to debt USD as <strong>units × price ÷ (1 + bonus)</strong>, so the seized collateral stays inside the cap.</p>
</div>
<div class="grid2">
<div class="card">
<h2>Same-block bundle</h2>
<div class="big-num" id="lBundle">—</div>
<p class="rule">Entries with a net above this amount must use the same-block bundle. With <strong>BUNDLE_SEND</strong> off or no signed payload armed, the entry is refused and never sent by the plain path.</p>
</div>
<div class="card">
<h2>Profit floor &amp; bonus</h2>
<dl class="kv">
<dt>Extra floor over gas</dt><dd id="lProfitFloor">—</dd>
<dt>Minimum liquidation bonus</dt><dd id="lMinBonus">—</dd>
<dt>Maximum slippage assumption</dt><dd id="lSlippage">—</dd>
</dl>
<p class="rule" style="margin-top:11px">Net after costs must be above zero. The contract floor is owner-set and is not changed here; the highest per-asset Aave bonus still ranks first.</p>
</div>
</div>
</div>
</section>

<div class="sheet" id="detailSheet" hidden>
<button class="scrim" type="button" data-close="detailSheet" aria-label="Close details"></button>
<div class="sheet-card" role="dialog" aria-modal="true" aria-labelledby="detailTitle">
<div class="sheet-head"><div><h2 id="detailTitle">Details</h2><p id="detailSub"></p></div><button class="close-btn" type="button" aria-label="Close details">✕</button></div>
<div id="detailBody"></div>
<div class="sheet-actions"><button class="btn" type="button" data-close="detailSheet">Close</button></div>
</div>
</div>

<div class="sheet" id="accountSheet" hidden>
<button class="scrim" type="button" data-close="accountSheet" aria-label="Close account"></button>
<div class="sheet-card notice" role="dialog" aria-modal="true" aria-labelledby="accountTitle">
<div class="sheet-head"><div><h2 id="accountTitle">Account &amp; security</h2><p>Read-only device session</p></div><button class="close-btn" type="button" aria-label="Close account">✕</button></div>
<dl class="kv" style="margin-bottom:12px">
<dt>Owner</dt><dd class="addr" id="aOwner">—</dd>
<dt>Operator</dt><dd class="addr" id="aOperator">—</dd>
<dt>Session</dt><dd>Expires after 12 hours</dd>
</dl>
<ul class="notice-list">
<li>This page can read local dashboard records only.</li>
<li>It cannot sign, send or change policy.</li>
<li>No camera, microphone or location access. No local files are opened.</li>
<li>No token or key value is shown on this page.</li>
</ul>
<div class="sheet-actions">
<form method="post" action="/logout" style="margin:0"><button class="btn primary" type="submit">Sign out</button></form>
<button class="btn" type="button" data-close="accountSheet">Close</button>
</div>
</div>
</div>

<p id="live" class="sr" aria-live="polite"></p>
</main>
</div>
<script>${SCRIPT}</script>
</body></html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
