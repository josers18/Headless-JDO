// Read-only MCP Apps host. Widget scripts have an opaque origin and cannot call CRM.
if(!customElements.get('horizon-visuals')){
class HorizonVisuals extends HTMLElement {
  connectedCallback(){
    if(this.shadowRoot)return;
    this.attachShadow({mode:'open'});
    this.shadowRoot.innerHTML='<style>:host{display:block;min-width:0;max-width:100%;overflow-wrap:anywhere;color:inherit;font:14px/1.5 inherit}details{margin:12px 0;border:1px solid var(--rule,#7776);border-radius:7px;padding:10px 14px}summary,button{cursor:pointer}[hidden]{display:none!important}select,button,input{font:inherit;color:inherit;background:var(--surface,var(--hz-surface,Canvas));border:1px solid #8887;border-radius:5px;padding:5px 9px;max-width:100%}.list,.output{max-width:100%;overflow-x:auto}.line>*{min-width:0}.line{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0;align-items:center}input{flex:1;min-width:130px}iframe{display:block;border:0;width:100%;background:var(--surface,var(--hz-surface,Canvas))}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;border-bottom:1px solid #8886;padding:5px}p{margin:6px 0}</style><details><summary>Visual research</summary><p class="identity"></p><div class="line"><label>Source <select class="source"><option value="assets">Tableau visualizations</option><option value="models">Ask Tableau Analytics Agent</option><option value="dashboards">CRM Analytics dashboards</option><option value="datasets">CRM Analytics datasets</option></select></label><button class="load">Load catalog</button></div><div class="list"></div><p role="status"></p><div class="output"></div></details>';
    this.el('.identity').textContent=this.hasAttribute('preview')?'Live org reads through the local AFD360 connection.':'Live org reads under your Horizon session.';
    if(location.protocol==='file:'){
      this.el('.identity').textContent='The live visual catalog is available in the served preview.';
      const a=document.createElement('a');a.href='http://127.0.0.1:4391/';a.textContent='Open served Horizon preview';this.el('.list').append(a);this.el('.line').hidden=true;return;
    }
    const kind=this.getAttribute('asset-kind');
    if(kind){
      const names={assets:'Tableau visualizations',dashboards:'CRM Analytics dashboards',datasets:'CRM Analytics datasets',models:'Tableau Analytics Agent'};
      this.el('.source').value=kind;
      this.el('summary').textContent=names[kind];
      this.el('.identity').hidden=true;this.el('.source').parentElement.hidden=true;
      this.el('.load').textContent='Refresh catalog';
      this.el('details').addEventListener('toggle',()=>{if(this.el('details').open&&!this.loaded){this.loaded=true;this.catalog()}});
    }
    this.el('.load').onclick=()=>this.catalog();this.el('.source').onchange=()=>this.catalog();
  }
  el(selector){return this.shadowRoot.querySelector(selector)}
  disconnectedCallback(){this.dispose()}
  dispose(){if(this.themeListener)document.removeEventListener('horizon-theme-change',this.themeListener);this.controller?.abort();if(this.listener)window.removeEventListener('message',this.listener);clearTimeout(this.timer)}
  async readOperation(payload,signal){
    const start=performance.now(),started=new Date().toISOString(),traceId=crypto.randomUUID();
    const traceModule=this.getAttribute('trace-module') || 'Visual research';
    if(traceModule)document.dispatchEvent(new CustomEvent('horizon-visual-trace',{detail:{module:traceModule,traceId,started,operation:payload.op,request:payload,status:'Running'}}));
    let body,httpStatus,error;
    try{
      const response=await fetch('/api/visual-research',{method:'POST',headers:{'Content-Type':'application/json','x-horizon-run':traceId},body:JSON.stringify(payload),signal});
      httpStatus=response.status;body=await response.json();
      if(!response.ok||!body.result)throw Error(body.error||'The read failed.');
      return body;
    }catch(e){error=e.message;throw e}
    finally{
      if(traceModule){
        const result=body?.result;
        const payloadText=JSON.stringify(result??null);
        const usage=result?._meta?.usage??result?.structuredContent?.usage;
        const counts=Object.fromEntries(Object.entries(usage||{}).filter(([k,v])=>/token/i.test(k)&&typeof v==='number'));
        document.dispatchEvent(new CustomEvent('horizon-visual-trace',{detail:{module:traceModule,traceId,started,
          elapsed:Math.round(performance.now()-start),httpStatus,operation:payload.op,server:body?.server,tool:body?.tool,
          args:body?.args,request:payload,status:signal.aborted?'Cancelled':error||result?.isError?'Error':'Completed',
          error,usage:counts,telemetry:body?.telemetry,bytes:result?new TextEncoder().encode(payloadText).length:undefined,
          preview:result?payloadText.slice(0,3200):undefined,truncated:payloadText.length>3200}}));
      }
    }
  }
  async request(op,id='',question='',field=''){
    this.dispose();this.controller=new AbortController();const signal=this.controller.signal;
    this.el('.output').replaceChildren();this.el('[role=status]').textContent='Reading Salesforce…';
    try{
      const j=await this.readOperation({op,id,question,field},signal);
      if(j.result.isError)throw Error(j.result.content?.find(c=>c.type==='text')?.text?.slice(0,300)||'Salesforce returned a tool error.');
      this.el('[role=status]').textContent=j.server+' / '+j.tool;return j;
    }catch(e){if(!signal.aborted)this.el('[role=status]').textContent=e.message;return null}
  }
  data(j){const text=j.result.content?.find(c=>c.type==='text')?.text;try{if(!text)return j.result.structuredContent||{};return JSON.parse(text)}catch{return j.result.structuredContent||{answer:text}}}
  async catalog(){
    const source=this.el('.source').value,box=this.el('.list');box.replaceChildren();
    const j=await this.request(source);if(!j)return;
    const data=this.data(j),rows=data.visualizations||data.items||data.dashboards||data.datasets||[];
    if(!rows.length){box.textContent='No accessible assets returned.';return}
    if(source==='dashboards'||source==='datasets'){
      const picker=document.createElement('select');picker.setAttribute('aria-label',source==='dashboards'?'Dashboard':'Dataset');
      for(const row of rows)picker.add(new Option(row.label||row.name,row.id));
      const go=document.createElement('button');go.textContent=source==='dashboards'?'Explore dashboard':'Explore dataset';
      go.onclick=()=>source==='dashboards'?this.dashboard(picker.value):this.dataset(picker.value);
      picker.onchange=()=>{this.dispose();this.el('.output').replaceChildren();this.el('[role=status]').textContent=''};
      box.append(picker,go);return;
    }
    const line=document.createElement('div');line.className='line';
    const select=document.createElement('select');select.setAttribute('aria-label','Research asset');
    for(const r of rows)select.add(new Option(r.label||r.name||r.apiName,source==='models'?r.apiName:r.id));
    line.append(select);const question=document.createElement('input');question.placeholder='Question for this semantic model';question.maxLength=1200;question.setAttribute('aria-label',question.placeholder);
    if(source==='models')line.append(question);
    const go=document.createElement('button');go.textContent=source==='models'?'Ask analytic question':'Open visualization';
    go.onclick=async()=>{if(source==='models'&&!question.value.trim()){question.focus();return}const j=await this.request(source==='models'?'question':'visual',select.value,question.value);if(j)this.display(j)};
    line.append(go);box.append(line);
  }
  async dashboard(id){
    const j=await this.request('dashboard',id);if(!j)return;
    const data=this.data(j),out=this.el('.output');
    const link=document.createElement('a');link.href='/api/analytics-dashboard?id='+encodeURIComponent(id);
    link.textContent='Open '+(data.label||'dashboard')+' in Salesforce';link.target='_blank';link.rel='noopener';out.append(link);
    const refs=Array.isArray(data.datasets)?data.datasets.filter(r=>r?.id):[];
    if(!refs.length){const p=document.createElement('p');p.textContent='This dashboard lists no linked datasets.';out.append(p);return}
    const line=document.createElement('div');line.className='line';
    const picker=document.createElement('select');picker.setAttribute('aria-label','Linked dataset');
    for(const row of refs)picker.add(new Option(row.label||row.name,row.id));
    const button=document.createElement('button');button.textContent='Explore linked dataset';button.onclick=()=>this.dataset(picker.value);
    line.append(picker,button);out.append(line);
  }
  async dataset(id){
    const j=await this.request('dataset-fields',id);if(!j)return;
    const d=this.data(j),out=this.el('.output'),title=document.createElement('p');
    title.textContent=d.dataset+' · current dataset version '+d.version;out.append(title);
    const pick=document.createElement('select');pick.setAttribute('aria-label','Group dataset records by');
    pick.add(new Option('All records',''));
    for(const dim of d.dimensions)pick.add(new Option(dim.label,dim.field));
    const go=document.createElement('button');go.textContent='Count records';
    const controls=document.createElement('div');controls.className='line';controls.append(pick,go);out.append(controls);
    const results=document.createElement('div');out.append(results);
    go.onclick=async()=>{
      const field=pick.value,signal=this.controller.signal;
      go.disabled=true;pick.disabled=true;results.textContent='Reading dataset…';
      try{
        const response=await this.readOperation({op:'dataset-breakdown',id,field},signal);
        const data=this.data(response);if(signal.aborted)return;
        if(!Array.isArray(data.rows))throw Error('Dataset breakdown unavailable.');
        results.textContent=field?'Top 10 groups by record count across this dataset.':'Record count across this dataset.';
        title.textContent=data.dataset+' · current dataset version '+data.version;
        if(data.rows.length)this.table(results,data.columns,data.rows.map(r=>data.columns.map(c=>r[c])));
        else results.textContent='No records returned.';
        this.el('[role=status]').textContent=response.server+' / '+response.tool;
      }catch(e){if(!signal.aborted)results.textContent=e.message}
      finally{go.disabled=false;pick.disabled=false}
    };
  }
  table(parent,cols,rows){
    const t=document.createElement('table');let tr=t.createTHead().insertRow();
    for(const col of cols){const th=document.createElement('th');th.textContent=col;tr.append(th)}
    const body=t.createTBody();for(const row of rows){tr=body.insertRow();for(const cell of row)tr.insertCell().textContent=typeof cell==='object'?JSON.stringify(cell):String(cell??'')}
    parent.append(t);
  }
  queryTable(out,response){
    let payload=this.data(response);
    if(typeof payload.defaultExc==='string'){try{payload=JSON.parse(payload.defaultExc)}catch{return}}
    const query=payload.queryResults,rows=query?.queryData?.rows,fields=query?.queryMetadata?.fields;
    if(!Array.isArray(rows)||!fields)return;
    out.querySelector('.query-table')?.remove();
    const detail=document.createElement('details');detail.className='query-table';
    const summary=document.createElement('summary');summary.textContent='Chart data · '+rows.length+' rows';
    detail.append(summary);
    const columns=Object.entries(fields).sort((a,b)=>a[1].placeInOrder-b[1].placeInOrder);
    this.table(detail,columns.map(([key,m])=>m.label||m.displayName||key),rows.slice(0,100).map(r=>columns.map(([,m])=>r.values?.[m.placeInOrder])));
    if(rows.length>100){const note=document.createElement('small');note.textContent='Showing the first 100 rows.';detail.append(note)}
    out.append(detail);
  }
  display(j){
    const out=this.el('.output'),data=this.data(j),d=data.data||data,rows=d.rows||data.result;
    if(typeof data.answer==='string'){const p=document.createElement('p');p.textContent=data.answer;out.append(p)}
    if(Array.isArray(rows)&&rows.length){const cols=(d.columns||Object.keys(rows[0])).map(c=>typeof c==='string'?c:c.name);this.table(out,cols,rows.slice(0,50).map(r=>cols.map((c,i)=>Array.isArray(r)?r[i]:r[c])))}
    const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Tableau result and evidence';details.append(summary);const pre=document.createElement('pre');pre.textContent=JSON.stringify(data,null,2);details.append(pre);out.append(details);
    if(!j.html)return;
    const frame=document.createElement('iframe');frame.title='Salesforce HXL visualization';frame.sandbox='allow-scripts';frame.referrerPolicy='no-referrer';frame.height='360';
    const protocol=(direction,method)=>{if(this.hasAttribute('preview'))document.dispatchEvent(new CustomEvent('horizon-widget-message',{detail:{direction,method}}))};
    const send=(method,params)=>{protocol('Sent',method);frame.contentWindow?.postMessage({jsonrpc:'2.0',method,params},'*')};
    const appearance=()=>{
      const style=getComputedStyle(this);
      const token=(key,alt)=>style.getPropertyValue(key).trim()||style.getPropertyValue(alt).trim();
      const variables={
        '--color-background-primary':token('--paper','--hz-bg'),'--color-background-secondary':token('--surface','--hz-surface'),
        '--color-text-primary':token('--ink','--hz-text'),'--color-text-secondary':token('--muted','--hz-text-muted'),
        '--color-border-primary':token('--rule','--hz-border'),'--color-background-info':token('--violet','--hz-accent')
      };
      return {theme:style.colorScheme.includes('light')?'light':'dark',styles:{variables},displayMode:'inline',platform:'web',locale:navigator.language};
    };
    this.themeListener=()=>send('ui/notifications/host-context-changed',appearance());
    document.addEventListener('horizon-theme-change',this.themeListener);
    this.listener=async e=>{
      if(e.source!==frame.contentWindow||e.origin!=='null')return;
      const msg=e.data;if(!msg||msg.jsonrpc!=='2.0')return;
      protocol('Received',msg.method||'RPC reply');
      const reply=result=>frame.contentWindow.postMessage({jsonrpc:'2.0',id:msg.id,result},'*');
      if(msg.method==='ui/initialize'){reply({protocolVersion:msg.params?.protocolVersion||'2026-01-26',hostInfo:{name:'Horizon',version:'1'},hostCapabilities:{serverTools:{}},hostContext:appearance()})}
      else if(msg.method==='ui/notifications/initialized'){clearTimeout(this.timer);send('ui/notifications/tool-input',{arguments:j.args});send('ui/notifications/tool-result',j.result);this.el('[role=status]').textContent=j.server+' / '+j.tool+' · HXL connected'}
      else if(msg.method==='ui/notifications/size-changed'&&Number.isFinite(msg.params?.height))frame.height=String(Math.min(960,Math.max(180,msg.params.height)));
      else if(msg.method==='tools/call' && msg.params?.name==='run_semantic_query'){
        try{
          const response=await this.readOperation({op:'widget-query',query:msg.params.arguments},this.controller.signal);
          if(!frame.isConnected)return;
          reply(response.result);
          if(!response.result.isError){this.queryTable(out,response);this.el('[role=status]').textContent=j.tool+' · HXL received Tableau query data'}
          else this.el('[role=status]').textContent='Tableau returned a semantic query error.';
        }catch{if(frame.isConnected)reply({isError:true,content:[{type:'text',text:'The semantic query could not be completed.'}]})}
      }
      else if(msg.id!=null)frame.contentWindow.postMessage({jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'Unavailable in the read-only host'}},'*');
    };
    window.addEventListener('message',this.listener);
    const policy="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
    frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="'+policy+'">'+j.html;
    out.prepend(frame);this.timer=setTimeout(()=>{frame.remove();this.el('[role=status]').textContent=j.tool+' · Widget did not initialize. Open the Tableau result below.'},15000);
  }
}
customElements.define('horizon-visuals',HorizonVisuals);
}
