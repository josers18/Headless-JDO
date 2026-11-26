// Buffer page-local events from the first navigation, including turns emitted before the panel opens.
(()=>{
  // Capture before hydration; the workspace takes over this queue when it mounts.
  const pending = window.horizonTelemetryQueue = [];
  function capture(kind, detail) {
    if (!document.documentElement.dataset.telemetryScope) return;
    const entry = {kind, detail, at:Date.now()};
    if (window.horizonTelemetryReceive) window.horizonTelemetryReceive(entry);
    else { pending.push(entry); if (pending.length > 1200) pending.shift(); }
  }
  document.addEventListener("horizon-turn",e=>capture("turn",e.detail));
  document.addEventListener("horizon-visual-trace",e=>capture("visual",e.detail));
  const rows=new Map();
  let open=false;
  const redact=(key,value)=>/authorization|credential|password|secret|access.token|refresh.token|api.key/i.test(key)?"[redacted]":value;
  function record(source,title,detail={},id=crypto.randomUUID()){
    rows.set(id,{source,title,detail,at:Date.now()});
    if(rows.size>350)rows.delete(rows.keys().next().value);
    if(open)paint(id);
  }
  function paint(id){
    const host=document.getElementById("feed-list");
    if(!host)return;
    const row=rows.get(id);
    const item=document.getElementById("feed-"+id)||document.createElement("details");
    item.id="feed-"+id;
    const label=document.createElement("summary");
    label.textContent=new Date(row.at).toLocaleTimeString()+" · "+row.source+" · "+row.title;
    const body=document.createElement("pre");body.textContent=JSON.stringify(row.detail,redact,2).slice(0,12000);
    item.replaceChildren(label,body);
    host.prepend(item);
    if(host.children.length>350)host.lastElementChild.remove();
  }
  document.addEventListener("click",e=>{
    if(e.target.closest?.("[data-feed-open],[data-feed-close]")){
      open=!open;const panel=document.getElementById("backend-feed");panel.hidden=!open;document.body.classList.toggle("feed-open",open);
      if(open){document.getElementById("feed-list").replaceChildren();for(const id of rows.keys())paint(id)}
    } else if(!e.target.closest?.("#backend-feed")){
      const target=e.target.closest?.("button,a,select,summary");
      if(target)record("Interaction",(target.getAttribute("aria-label")||target.textContent||target.tagName).trim().slice(0,100));
    }
  });
  const nativeFetch=window.fetch.bind(window);
  window.fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:input,location.href);
    const title=(init?.method||(input instanceof Request?input.method:"GET"))+" "+url.pathname;
    const id=crypto.randomUUID(),start=performance.now();
    record("HTTP",title,{status:"Sending"},id);
    try{const r=await nativeFetch(input,init);record("HTTP",title,{status:r.status,latencyMs:Math.round(performance.now()-start)},id);return r}
    catch(error){record("HTTP",title,{error:error.name},id);throw error}
  };
  if(window.WebSocket)window.WebSocket=new Proxy(window.WebSocket,{construct(target,args){
    const socket=Reflect.construct(target,args),path=new URL(socket.url).pathname;
    record("WebSocket",path,{status:"Connecting"});
    for(const type of ["open","message","error","close"])socket.addEventListener(type,()=>record("WebSocket",path,{status:type}));
    const send=socket.send.bind(socket);socket.send=data=>{send(data);record("WebSocket",path,{status:"Sent"})};return socket;
  }});
  document.addEventListener("horizon-turn",({detail})=>{const e=detail.event;if(e.type!=="text_delta"&&e.type!=="token")record(detail.surface,e.tool||e.name||e.type,e)});
  for(const type of ["horizon-visual-trace","horizon-brand-request","horizon-widget-message"])document.addEventListener(type,({detail})=>record(type.slice(8),detail.operation||detail.method||detail.status,detail));
  let socket;
  function stream(){
    if(!document.querySelector(".obs-shell")||socket)return;
    socket=new EventSource("/api/activity");
    socket.onopen=()=>record("Event stream","Backend connected");
    socket.onmessage=e=>{try{const r=JSON.parse(e.data);capture("backend",r);record(r.source,r.title,r,r.id)}catch{}};
    socket.onerror=()=>record("Event stream","Backend disconnected");
  }
  document.addEventListener("DOMContentLoaded",stream,{once:true});window.addEventListener("pageshow",stream);
  window.addEventListener("pagehide",()=>{socket?.close();socket=null});
  stream();record("Navigation",location.pathname);
})();
