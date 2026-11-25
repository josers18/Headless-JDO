// In-memory turn telemetry scoped to the current page; tool previews are bounded.
(()=>{
  const turns=new Map();
  let sequence=0,host,panel,list,opener,view="stats";
  function argumentsPreview(args){
    if(args==null)return undefined;
    return JSON.stringify(args,(k,v)=>/authorization|credential|password|secret|access.token|refresh.token|api.key/i.test(k)?'[redacted]':v,2)?.slice(0,8000);
  }
  function usage(u){
    if(!Number.isFinite(u?.inputTokens)||!Number.isFinite(u?.outputTokens))return null;
    return {input:u.inputTokens,output:u.outputTokens,exact:u.exact!==false};
  }
  function update(id,surface,e){
    if(!turns.has(id)){
      turns.set(id,{n:++sequence,surface,started:Date.now(),status:'Running',iterations:new Map(),tools:[]});
      if(turns.size>100)turns.delete(turns.keys().next().value);
    }
    const t=turns.get(id);
    if(e.model)t.model=e.model;
    if(e.backend)t.backend=e.backend;
    if(e.type==='cached')t.cached=true;
    if(e.type==='usage_meta'){t.total=usage(e.usage);t.model=e.usage?.model||t.model}
    if(e.type==='iteration_usage')t.iterations.set(e.iteration,{usage:usage(e),duration:e.durationMs,model:e.model||t.model});
    if(e.type==='tool_use'||e.type==='tool_call'){
      t.tools.push({id:e.callId,name:e.tool||e.name,server:e.server,args:argumentsPreview(e.input),at:Date.now(),status:'Running'});
    }
    if(e.type==='tool_result'){
      const name=e.tool||e.name;
      let tool=t.tools.find(c=>c.status==='Running'&&(e.callId?c.id===e.callId:c.name===name&&c.server===e.server));
      if(!tool){tool={name,server:e.server};t.tools.push(tool)}
      tool.status=e.is_error||e.isError?'Error':'Completed';
      tool.ms=e.durationMs??(tool.at!=null?Date.now()-tool.at:undefined);
      tool.resultTokens=e.resultTokens;tool.preview=e.preview?.slice(0,1600);
    }
    if(['error','done','cancelled','fixture'].includes(e.type)){
      if(t.status==='Running'||(e.type==='error'&&t.status!=='Cancelled')){
        t.status=({error:'Error',done:'Completed',cancelled:'Cancelled',fixture:'Sample response'})[e.type];
        t.ms=t.cached||e.type==='fixture'?undefined:Date.now()-t.started;
      }
    }
    if(panel?.matches(':popover-open'))render();
  }
  document.addEventListener('horizon-turn',({detail:d})=>update(d.id,d.surface,d.event));
  document.addEventListener('horizon-visual-trace',({detail:c})=>{
    if(c.status==='Running'){update(c.traceId,'Visual research',{type:'tool_call',name:c.operation,callId:c.traceId});return}
    update(c.traceId,'Visual research',{type:'tool_result',callId:c.traceId,tool:c.tool||c.operation,server:c.server,durationMs:c.elapsed,isError:c.status==='Error'});
    const tool=turns.get(c.traceId).tools[0];tool.name=c.tool||c.operation;tool.server=c.server;tool.args=argumentsPreview(c.args??c.request);tool.preview=c.preview?.slice(0,1600);
    const u=c.usage||{},inputTokens=u.input_tokens??u.prompt_tokens??u.inputTokens,outputTokens=u.output_tokens??u.completion_tokens??u.outputTokens;
    update(c.traceId,'Visual research',{type:'usage_meta',usage:{inputTokens,outputTokens}});
    update(c.traceId,'Visual research',{type:c.status==='Cancelled'?'cancelled':c.status==='Error'?'error':'done'});
  });
  const text=(tag,content)=>{const el=document.createElement(tag);el.textContent=content;return el};
  const tokens=u=>u?(u.exact?'':'Estimated · ')+u.input.toLocaleString()+' in · '+u.output.toLocaleString()+' out · '+(u.input+u.output).toLocaleString()+' total':'Tokens unreported';
  function turnUsage(t){
    if(t.total)return t.total;
    const calls=[...t.iterations.values()];
    return calls.length&&calls.every(c=>c.usage)?calls.reduce((sum,c)=>({input:sum.input+c.usage.input,output:sum.output+c.usage.output,exact:sum.exact&&c.usage.exact}),{input:0,output:0,exact:true}):null;
  }
  function wireView(){
    const rows=[];
    for(const t of [...turns.values()].reverse()){
      for(const c of [...t.tools].reverse()){
        const row=document.createElement('details');row.dataset.id='wire-'+t.n+'-'+t.tools.indexOf(c);
        row.append(text('summary','#'+t.n+' · '+c.name+' · '+c.status),text('p',[c.server,c.ms==null||t.cached?null:c.ms+' ms',t.cached?'Cache replay':null].filter(Boolean).join(' · ')));
        for(const [label,value] of [['Request arguments',c.args],['Response preview',c.preview]])if(value!=null)row.append(text('h3',label),text('pre',value));
        rows.push(row);
      }
    }
    return rows.length?rows:[text('p','Tool requests and response previews appear here as calls run.')];
  }
  function render(){
    const expanded=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.id));
    for(const tab of panel.querySelectorAll('[data-view]'))tab.setAttribute('aria-pressed',String(tab.dataset.view===view));
    if(view==='wire'){
      const rows=wireView();for(const row of rows)if(expanded.has(row.dataset.id))row.open=true;
      list.replaceChildren(...rows);return;
    }
    const fragment=document.createDocumentFragment();
    const metrics=document.createElement('dl');
    const all=[...turns.values()],reported=all.filter(t=>!t.cached).map(turnUsage).filter(Boolean);
    const total=reported.reduce((sum,u)=>sum+u.input+u.output,0);
    for(const [label,value] of [['Turns',all.length],['Tool calls',all.filter(t=>!t.cached).reduce((sum,t)=>sum+t.tools.length,0)],['Reported tokens',reported.length?(reported.some(u=>!u.exact)?'≈':'')+total.toLocaleString():'—']]){
      const tile=document.createElement('div');tile.append(text('dt',label),text('dd',value));metrics.append(tile);
    }
    fragment.append(metrics);
    for(const [id,t] of [...turns].reverse()){
      const row=document.createElement('details');row.dataset.id=id;row.open=expanded.has(id);
      const iterations=[...t.iterations.values()];
      const sum=turnUsage(t);
      const summary=document.createElement('summary');
      summary.append(text('b','#'+t.n+' · '+t.surface),text('small',(t.cached?'Cache replay · ':'')+t.status+' · '+(t.model||'Model unreported')),text('span',tokens(sum)));
      row.append(summary,text('p','Started '+new Date(t.started).toLocaleTimeString()+(t.ms==null?'':' · End-to-end '+t.ms+' ms')+(t.backend?' · '+t.backend:'')));
      row.append(text('p',iterations.length+' reported model iterations · '+t.tools.length+' observed tool calls'));
      for(const [n,i] of t.iterations)row.append(text('p','Model call '+n+' · '+(i.model||t.model||'Model unreported')+' · '+tokens(i.usage)+(i.duration==null?'':' · '+i.duration+' ms')));
      for(const c of t.tools){row.append(text('p',(c.server?c.server+' / ':'')+c.name+' · '+c.status+(c.ms==null||t.cached?'':' · '+c.ms+' ms')+(c.resultTokens==null?'':' · ~'+c.resultTokens+' result tokens')));
        if(c.args)row.append(text('pre',c.args));if(c.preview)row.append(text('pre',c.preview));
      }
      fragment.append(row);
    }
    if(!turns.size)fragment.append(text('p','Waiting for a model turn or tool call in this tab.'));
    if(document.querySelector('#workspace-nav [data-open-telemetry]')&&![...turns.values()].some(t=>t.iterations.size)){
      const example=document.createElement('details');example.dataset.id='example';example.open=expanded.has('example');
      example.append(text('summary','Example model turn · illustrative values'),
        text('p','Morning brief · Bedrock / OpenAI · 1,820 input + 164 output = 1,984 tokens'),
        text('p','Model call 1 · 950 in · 46 out · 620 ms'),
        text('p','Salesforce CRM / soqlQuery · 190 ms'),
        text('p','Model call 2 · 870 in · 118 out · 840 ms'),
        text('p','Turn latency including orchestration · 1,710 ms'));
      fragment.append(example);
    }
    list.replaceChildren(fragment);
  }
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel?.matches(':popover-open')){panel.hidePopover();opener?.focus()}});
  document.addEventListener('click',e=>{
    const trigger=e.target.closest('[data-open-telemetry]');if(!trigger)return;
    if(!host){
      host=document.createElement('div');document.body.append(host);const root=host.attachShadow({mode:'open'});
      root.innerHTML=`<style>
        aside{box-sizing:border-box;position:fixed;inset:0 0 0 auto;margin:0;width:min(420px,100vw);height:100dvh;max-height:none;max-width:100vw;padding:0;color:var(--ink,var(--hz-text,CanvasText));background:var(--surface,var(--hz-surface,Canvas));border:0;border-left:1px solid var(--rule,#7778);box-shadow:-6px 0 20px #0002;font:14px/1.5 system-ui}
        aside:popover-open{display:flex;flex-direction:column}header,nav{display:flex;align-items:center;padding:0 18px;gap:12px}header{justify-content:space-between;padding-top:8px}
        h2{font:500 24px Georgia;margin:0}button{font:inherit;background:transparent;color:inherit;border:0;cursor:pointer}
        header button{font-size:30px;width:44px;height:44px}nav{border-bottom:1px solid var(--rule,#7778)}nav button{padding:8px 4px}
        nav [aria-pressed=true]{border-bottom:2px solid var(--violet,var(--hz-accent,currentColor));font-weight:650}
        main{min-height:0;overflow:auto;padding:14px 18px 32px}dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:0 0 18px}
        dl div{border:1px solid var(--rule,#7778);padding:8px;border-radius:6px}dt,small{font-size:12px}dd{font-size:20px;margin:0;font-variant-numeric:tabular-nums}
        details{border-top:1px solid var(--rule,#7778);padding:10px 0}summary{cursor:pointer}summary>*{display:block}small,p{opacity:.82}h3{font-size:12px;margin:8px 0 2px}
        pre{font:12px/1.4 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto;background:var(--paper,var(--hz-bg,Canvas));padding:8px}p,summary{overflow-wrap:anywhere}p{margin:8px 0}
        @media(min-width:1000px){:host-context(.feed-open) aside{right:340px}}
        @media(max-width:999px){:host-context(.feed-open) aside{bottom:32dvh;height:68dvh}}
        :host-context(.ask-pinned) aside{top:var(--ask-header-height,62px);height:calc(100dvh - var(--ask-header-height,62px))}
        @media(max-width:999px){:host-context(.ask-pinned) aside{bottom:var(--ask-clearance);height:auto}:host-context(.ask-pinned.feed-open) aside{bottom:calc(var(--ask-clearance) + 25dvh)}}
      </style><aside popover="manual" aria-label="Model telemetry"><header><h2>Model telemetry</h2><button aria-label="Close telemetry">×</button></header><nav aria-label="Telemetry views"><button data-view="stats">Stats</button><button data-view="wire">Wire</button></nav><main></main></aside>`;
      panel=root.querySelector('aside');list=panel.querySelector('main');
      panel.querySelector('header button').onclick=()=>{panel.hidePopover();opener?.focus()};
      panel.addEventListener('toggle',()=>{const open=panel.matches(':popover-open');document.body.classList.toggle('telemetry-open',open);opener?.setAttribute('aria-expanded',String(open))});
      for(const tab of panel.querySelectorAll('[data-view]'))tab.onclick=()=>{view=tab.dataset.view;render()};
    }
    opener=trigger;if(panel.matches(':popover-open')){panel.hidePopover();return}
    render();panel.showPopover();panel.querySelector('button').focus();
  });
})();
