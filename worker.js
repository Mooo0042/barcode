// Scan to Clipboard: one Worker that serves the page and relays scans over WebSockets.

export class Room {
  constructor(state) { this.state = state; }

  async fetch() {
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1]);
    this.broadcast(null);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  broadcast(skip) {
    const all = this.state.getWebSockets().filter(w => w !== skip);
    const m = JSON.stringify({ t: 'peers', n: all.length });
    for (const w of all) { try { w.send(m); } catch (e) {} }
  }

  webSocketMessage(ws, msg) {
    if (msg === 'ping') return;
    for (const w of this.state.getWebSockets()) {
      if (w !== ws) { try { w.send(msg); } catch (e) {} }
    }
  }

  webSocketClose(ws) {
    try { ws.close(); } catch (e) {}
    this.broadcast(ws);
  }

  webSocketError(ws) { this.broadcast(ws); }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const r = u.searchParams.get('r') || '';
      if (!/^[a-z0-9]{12,40}$/.test(r)) return new Response('Bad room', { status: 400 });
      return env.ROOM.get(env.ROOM.idFromName(r)).fetch(req);
    }
    return new Response(HTML, { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store' } });
  }
};

// NOTE: no backticks or dollar-brace sequences inside the page below.
const HTML = String.raw`<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Scan to Clipboard</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js"></script>
<style>
:root{--bg:#f6f6f4;--fg:#1c1c1a;--card:#fff;--mut:#6b6b66;--acc:#2a6df4;--ok:#1a8a4a;--bd:#ddddd6;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#eeeeea;--card:#222220;--mut:#9a9a94;--acc:#6b9bff;--ok:#4cc27f;--bd:#383835;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}
main{max-width:520px;margin:0 auto;padding:20px 16px 40px}
h1{font-size:22px;margin:8px 0 4px}
p{color:var(--mut);margin:4px 0 14px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:16px;margin:12px 0}
button{font:inherit;border:0;border-radius:10px;padding:12px 16px;background:var(--acc);color:#fff;cursor:pointer;width:100%;margin:6px 0}
img.qr{width:100%;max-width:300px;display:block;margin:8px auto;image-rendering:pixelated;background:#fff;padding:8px;border-radius:8px}
.hide{display:none!important}
.st{font-size:14px;color:var(--mut)}.st.ok{color:var(--ok);font-weight:600}
ul{list-style:none;padding:0;margin:8px 0}
li{display:flex;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--bd);border-radius:10px;margin:6px 0;cursor:pointer;word-break:break-all;font-family:ui-monospace,monospace}
li small{color:var(--mut);white-space:nowrap}
#last{font:600 22px ui-monospace,monospace;word-break:break-all;text-align:center;padding:10px}
label{display:flex;gap:8px;align-items:center;color:var(--mut)}
</style></head>
<body><main>
<h1>Scan to Clipboard</h1>

<div id="pcv" class="hide">
  <div class="card" id="pair">
    <b>Open this on your phone</b>
    <p>Scan with the phone's normal camera app.</p>
    <img id="qr" class="qr" alt="Phone link">
  </div>
  <div class="card">
    <div class="st" id="pst">Connecting…</div>
    <label><input type="checkbox" id="auto" checked> Copy each scan to the clipboard automatically</label>
    <p style="margin-bottom:0">Keep this tab in focus for auto-copy. Tap an entry to copy it again.</p>
    <ul id="list"></ul>
  </div>
</div>

<div id="phv" class="hide">
  <div class="card">
    <div class="st" id="hst">Connecting…</div>
    <video id="cam" class="hide" playsinline muted style="width:100%;border-radius:10px;background:#000"></video>
    <button id="go">Start camera</button>
    <div id="last">–</div>
  </div>
</div>
<p class="st" id="msg"></p>
</main>
<script>
var $=function(s){return document.querySelector(s)};
var P=new URLSearchParams(location.search);
var phone=P.has('r');
var room=P.get('r');
if(!phone){
  try{room=localStorage.getItem('room')}catch(e){}
  if(!room||!/^[a-z0-9]{12,40}$/.test(room)){
    var a=new Uint8Array(10);crypto.getRandomValues(a);
    room=Array.prototype.map.call(a,function(x){return (x%36).toString(36)}).join('')+'k2';
    try{localStorage.setItem('room',room)}catch(e){}
  }
}
var ws,timer;
function connect(){
  ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?r='+room);
  ws.onopen=function(){clearInterval(timer);timer=setInterval(function(){try{ws.send('ping')}catch(e){}},25000);status(false)};
  ws.onmessage=function(e){
    var m;try{m=JSON.parse(e.data)}catch(x){return}
    if(m.t==='peers')status(m.n>0);
    else if(m.t==='code'&&!phone)onCode(m.v);
  };
  ws.onclose=function(){status(false,true);setTimeout(connect,2000)};
}
function status(peer,down){
  var el=$(phone?'#hst':'#pst');
  el.className='st'+(peer?' ok':'');
  el.textContent=down?'Reconnecting…':peer?(phone?'PC connected':'Phone connected'):(phone?'Waiting for PC…':'Waiting for phone…');
}
connect();

if(!phone){
  $('#pcv').classList.remove('hide');
  var q=qrcode(0,'M');q.addData(location.origin+'/?r='+room);q.make();
  $('#qr').src=q.createDataURL(5,2);
  window.onCode=function(t){
    var li=document.createElement('li');
    li.innerHTML='<span></span><small></small>';
    li.firstChild.textContent=t;
    li.lastChild.textContent=new Date().toLocaleTimeString();
    li.onclick=function(){copy(t,li)};
    $('#list').prepend(li);
    if($('#auto').checked)copy(t,li);
  };
  window.copy=function(t,li){
    navigator.clipboard.writeText(t).then(
      function(){li.lastChild.textContent='copied'},
      function(){li.lastChild.textContent='tap to copy'});
  };
}else{
  $('#phv').classList.remove('hide');
  var lastT='',lastAt=0;
  function hit(t){
    var n=Date.now();
    if(t===lastT&&n-lastAt<2500){lastAt=n;return}
    lastT=t;lastAt=n;
    try{ws.send(JSON.stringify({t:'code',v:t}))}catch(e){return}
    $('#last').textContent=t;
    if(navigator.vibrate)navigator.vibrate(80);
  }
  var cons={video:{facingMode:'environment',width:{ideal:1920},height:{ideal:1080}}};
  $('#go').onclick=async function(){
    $('#go').classList.add('hide');
    var v=$('#cam');v.classList.remove('hide');
    try{
      if('BarcodeDetector' in window){
        // Chrome/Android: Google's own detector (ML Kit) built into the browser
        var d=new BarcodeDetector({formats:await BarcodeDetector.getSupportedFormats()});
        v.srcObject=await navigator.mediaDevices.getUserMedia(cons);
        await v.play();
        var busy=false;
        setInterval(async function(){
          if(busy||v.readyState<2)return;
          busy=true;
          try{var r=await d.detect(v);if(r.length)hit(r[0].rawValue)}catch(e){}
          busy=false;
        },120);
      }else{
        // Fallback (iOS Safari etc.): ZXing, the original Google barcode library
        var Z=ZXing,h=new Map();
        h.set(Z.DecodeHintType.TRY_HARDER,true);
        var F=Z.BarcodeFormat;
        h.set(Z.DecodeHintType.POSSIBLE_FORMATS,[F.CODABAR,F.ITF,F.CODE_39,F.CODE_93,F.CODE_128,F.EAN_13,F.EAN_8,F.UPC_A,F.UPC_E,F.QR_CODE,F.DATA_MATRIX,F.PDF_417,F.AZTEC]);
        var rd=new Z.BrowserMultiFormatReader(h,120);
        rd.decodeFromConstraints(cons,v,function(r){if(r)hit(r.getText())});
      }
    }catch(e){
      $('#go').classList.remove('hide');
      $('#msg').textContent='Camera unavailable: '+e;
    }
  };
}
</script></body></html>`;
