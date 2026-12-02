// A small, shared set of marks for the bankers' records, work and navigation.
const marks = {
  modelChip:'M6 6h12v12H6z M9 3v3 M15 3v3 M9 18v3 M15 18v3 M3 9h3 M3 15h3 M18 9h3 M18 15h3 M9 9h6v6H9z',
  agentSpark:'M10 3l2.1 6.1L18 11l-5.9 2.1L10 19l-2-5.9L2 11l6-1.9z M19 2l1 3 3 1-3 1-1 3-1-3-3-1 3-1z',
  coworkers:'M3 4h13v9H8l-4 3v-3H3z M17 8h4v10h-2v3l-5-3h-4v-3',
  home:'M2 11 12 3l10 8 M5 10v11h14V10 M10 21v-7h4v7',
  education:'M2 9 12 4l10 5-10 5z M6 12v5q6 5 12 0v-5 M22 9v8',
  career:'M3 8h18v12H3z M8 8V5h8v3 M3 12q9 5 18 0 M11 13h2v3h-2z',
  brief:'M2 18h20 M4 21h16 M6 15a6 6 0 0 1 12 0 M12 3v3 M3 8l2 2 M21 8l-2 2',
  pipeline:'M3 20V5 M3 20h18 M7 16v-4h3v4z M13 16V9h3v7z M19 16V5h2v11z',
  deposit:'M3 17h18 M5 20h14 M4 13l5-5 4 3 7-8 M15 3h5v5',
  signals:'M2 13h4l3-8 5 15 3-9 2 2h3',
  life:'M5 20Q4 7 19 4q2 14-11 14 M5 20l10-11',
  queue:'M3 5h3v3H3z M10 6h11 M3 11h3v3H3z M10 12h8 M3 17h3v3H3z M10 18h5',
  calendar:'M3 6h18v15H3z M3 11h18 M7 3v5 M17 3v5 M7 15h3',
  write:'M4 16 16 4l4 4L8 20l-5 1z M13 7l4 4',
  activity:'M12 3a9 9 0 1 1-8 5 M2 4v5h5 M12 7v5l4 2',
  ask:'M3 4h18v12H9l-5 4v-4H3z M7 8h10 M7 12h6',
  case:'M3 7h7l2 3h9v10H3z',
  email:'M2 5h20v14H2z M3 6l9 7 9-7',
  task:'M4 3h16v18H4z M7 12l3 3 7-7',
  call:'M7 3 4 4q-3 10 12 17l4-2-1-4-4-1-2 2q-4-2-6-6l2-2z',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v3 M8 21h8',
  database:'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0 M3 6v12c0 4 18 4 18 0V6 M3 12c0 4 18 4 18 0',
  clock:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18 M12 7v6l4 2',
  alert:'M12 3 2 20h20z M12 9v5 M12 17v.5',
  check:'M3 12l6 6L21 5'
};
const markTone = {home:'jade',education:'lilac',career:'gold',deposit:'jade',pipeline:'blue',calendar:'blue',case:'lilac',task:'gold',life:'jade',email:'blue',call:'jade',check:'jade',alert:'gold'};
function glyph(kind){
  return '<svg class="glyph '+(markTone[kind]||'neutral')+'" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="'+marks[kind]+'"/></svg>';
}
const profileMark={ellis:'career',sam:'home',maya:'education',harbor:'pipeline',north:'deposit',ridge:'pipeline'};
const sectionMark={brief:'brief',portfolio:'pipeline',signals:'signals',life:'life',queue:'queue',arc:'calendar',drafts:'write',session:'activity'};
const draftMark={Email:'email',Task:'task','Call script':'call'};
const modelMark={pipeline:'pipeline',deposit:'deposit',service:'case'};
// Each record and receipt in this design study is a local fixture.
const clients = {
  ellis: {name:'Jordan Ellis', event:'Started a new job', date:'Nov 16', context:'Jordan joined a new employer nine days ago. Their planned benefits check-in is two days overdue.', next:'Arrange a benefits check-in', task:'Benefits check-in · due Nov 23', opportunity:'No open opportunity', cases:'No open cases', balance:null},
  harbor: {name:'Harbor Mill Industries', event:'Credit renewal due Friday', date:'Nov 27', context:'Maya Chen will review the draw schedule for the $2.4M revolving credit line at 9:30 AM.', next:'Confirm the renewal draw schedule', task:'Prepare renewal terms · due today', opportunity:'Revolving credit renewal · $2.4M · Review', cases:'Collateral documentation · awaiting reply', balance:null},
  north: {name:'Northline Partners', event:'Operating deposits increased', date:'Nov 24', context:'Operating deposits rose from $720,000 on October 31 to $850,000 on November 24.', next:'Review deposit movement', task:'Treasury follow-up · due Nov 24', opportunity:'Treasury review · discovery', cases:'No open cases', balance:'$850,000 · Nov 24'}
};
const additionalProfiles = {
  maya:{name:'Maya Chen',event:'Graduation',date:'Nov 21',context:'Maya completed an executive finance program and remains the treasury contact at Harbor Mill Industries.',next:'Congratulate Maya on graduating'},
  ridge:{name:'Ridgeway Equipment',event:'Equipment line in review',date:'Nov 24',context:'The $1.4M equipment line is in the review stage of the commercial pipeline.',next:'Review the equipment line'},
  sam:{name:'Sam Rivera',event:'Bought a first home',date:'Nov 23',context:'Sam shared a first-home purchase during a relationship review. The move is scheduled for December.',next:'Schedule a post-move check-in'}
};
const profiles={...clients,...additionalProfiles};
const aliases={'Jordan Ellis':'ellis',Jordan:'ellis','Harbor Mill Industries':'harbor','Harbor Mill':'harbor','Northline Partners':'north',Northline:'north','Maya Chen':'maya',Maya:'maya','Ridgeway Equipment':'ridge',Ridgeway:'ridge','Sam Rivera':'sam',Sam:'sam'};
const namePattern=new RegExp('\\b('+Object.keys(aliases).sort((a,b)=>b.length-a.length).join('|')+')\\b','gi');
const aliasIds=Object.fromEntries(Object.entries(aliases).map(([name,id])=>[name.toLowerCase(),id]));
function linkNames(root){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode()){
    const node=walker.currentNode;
    if(!node.parentElement.closest('a,button,select,textarea,input,script,style,pre') && node.textContent.trim())nodes.push(node);
  }
  for(const node of nodes){
    const value=node.textContent;
    const matches=[...value.matchAll(namePattern)];
    if(!matches.length)continue;
    const fragment=document.createDocumentFragment();
    let cursor=0;
    for(const match of matches){
      fragment.append(value.slice(cursor,match.index));
      const id=aliasIds[match[0].toLowerCase()];
      const link=document.createElement('a');
      link.href='#profile-'+id;link.dataset.profile=id;link.className='profile-link';
      link.setAttribute('aria-haspopup','dialog');link.setAttribute('aria-label','Open profile for '+profiles[id].name);
      link.textContent=match[0];fragment.append(link);cursor=match.index+match[0].length;
    }
    fragment.append(value.slice(cursor));node.replaceWith(fragment);
  }
}
const milestones=[
  ['sam','Nov 23','Bought a first home','Relationship review'],
  ['maya','Nov 21','Completed a finance program','Client conversation'],
  ['ellis','Nov 16','Started a new job','Data 360 life event']
];
const priorities=[
  {id:'ellis',due:'2 days overdue',group:'Overdue',reason:'Job change and an outstanding benefits check-in.',source:'Life event + CRM task'},
  {id:'harbor',due:'09:30 today',group:'Today',reason:'Confirm the draw schedule ahead of Friday’s $2.4M renewal.',source:'Meeting + opportunity'},
  {id:'north',due:'1 day overdue',group:'Overdue',reason:'A $130K deposit increase warrants a treasury follow-up.',source:'Account balance + CRM task'}
];
const signals = [
  ['08:42','Benefits check-in overdue','CRM task','ellis','task'],['08:30','Renewal enters final review','CRM opportunity','harbor','pipeline'],
  ['08:12','Operating deposits up $130K','Data 360','north','deposit'],['Yesterday','Collateral request awaiting reply','CRM case','harbor','case'],
  ['Nov 16','New employer recorded','Data 360 life event','ellis','career']
];
const catalogs = {
  pipeline:{name:'Commercial pipeline', metric:'Open opportunities', unit:'USD millions', total:'$18.6M', rows:[['Discovery',8.6],['Proposal',6.2],['Review',3.8]],definition:'Sum of open opportunity amounts for Casey’s book, grouped by sales stage on November 24.',records:[['Harbor Mill renewal','$2.4M'],['Ridgeway equipment line','$1.4M']], scope:'Review-stage opportunities'},
  deposit:{name:'Financial Accounts',metric:'Operating deposits',unit:'USD thousands',total:'$850K',rows:[['Oct 31',720],['Nov 24',850]],definition:'Closing operating deposit balance for Northline at each observation date.',records:[['Oct 31 · Northline','$720,000'],['Nov 24 · Northline','$850,000']],scope:'Northline observations'},
  service:{name:'Case Model',metric:'Open cases',unit:'Cases',total:'3',rows:[['New',2],['In progress',1]],definition:'Open service cases in Casey’s book by status on November 24.',records:[['Collateral documentation','In progress'],['Address change','New'],['Statement request','New']],scope:'Open case records'}
};
const runtimeNames=['Bedrock · OpenAI','Coworker · Search Agent','Agentforce Models API'];
const models=['GPT 4.1','GPT 4.1 Mini'];
const state={page:'Today',runtime:runtimeNames[0],model:models[0],snoozed:false,dismissed:[],thread:0,threads:[
  {title:'Northline deposit movement',turns:[{q:'What changed at Northline?',a:clients.north.context,source:'Data 360 · Northline closing balances',query:'SELECT observation_date, balance FROM operating_deposits WHERE account = \'Northline\' ORDER BY observation_date',by:'Bedrock · OpenAI'}]},
  {title:'Upcoming renewals',turns:[{q:'Which renewal needs a decision?',a:clients.harbor.context,source:'CRM · Harbor Mill renewal',by:'Coworker · Search Agent'}]}],
  drafts:{harbor:{body:'Hi Maya, can we confirm the draw schedule for Friday’s renewal during our meeting?',status:'Draft',kind:'Email'},north:{body:'Review the operating deposit increase with the Northline treasury team.',status:'Draft',kind:'Task'}},
  semantic:null,search:'',chart:true,analytics:{},todayTurns:[],stack:[],log:[],composers:{},snapshot:'Available',feedTime:'08:42',theme:'Dark'};
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(text,act,id='',cls='',icon='')=>'<button class="'+cls+'" data-act="'+act+'" data-id="'+esc(id)+'">'+(icon?glyph(icon)+' ':'')+esc(text)+'</button>';
const row=(title,detail,cta,act,id)=>'<div class="row"><div><b>'+esc(title)+'</b><p>'+esc(detail)+'</p></div>'+button(cta,act,id)+'</div>';
const options=(list,current)=>list.map(v=>'<option '+(v===current?'selected':'')+'>'+esc(v)+'</option>').join('');
const by=()=>state.runtime===runtimeNames[2]?state.runtime+' · '+state.model:state.runtime;
try{
  const saved=JSON.parse(localStorage.getItem('horizon.preview.runtime'));
  if(saved&&runtimeNames.includes(saved.runtime))state.runtime=saved.runtime;
  if(saved&&models.includes(saved.model))state.model=saved.model;
}catch{}
const panelPreferenceKey='horizon.preview.panelLayout';
try{
  if(localStorage.getItem(panelPreferenceKey)==='center')document.body.dataset.panelLayout='center';
}catch{}
function panelLayoutSettings(){
  const selected=document.body.dataset.panelLayout||'side';
  return '<fieldset class="runtime-options"><legend>Detail view layout</legend>'+
    [['side','Side panel'],['center','Centered modal']].map(([value,label])=>'<label><input type="radio" name="panel-layout" value="'+value+'" '+(value===selected?'checked':'')+'>'+label+'</label>').join('')+'</fieldset>';
}
let pinnedAsk=null;
function askContext(){
  return pinnedAsk||{list:conversation(),key:contextKey(),page:state.page,semantic:state.semantic,thread:state.threads[state.thread]};
}
function openAsk(){
  pinnedAsk=askContext();
  document.body.classList.add('ask-pinned');
  $('#ask-launch').setAttribute('aria-expanded','true');
  paintConversation();
  const pop=$('#ask-popout');
  if(!pop.matches(':popover-open'))pop.showPopover();
  $('#question').focus({preventScroll:true});
}
function controls(){
  const icon=['modelChip','coworkers','agentSpark'][runtimeNames.indexOf(state.runtime)];
  const launch=$('#ask-launch');launch.innerHTML=glyph(icon)+'<span>Ask</span>';
  launch.title=launch.ariaLabel='Ask Horizon · '+by();
  $('#ask-runtime').textContent=by()+(state.runtime===runtimeNames[0]&&location.protocol!=='file:'?' · Sample book':' · Sample responses');
  document.querySelectorAll('.runtime').forEach(el=>el.innerHTML=options(runtimeNames,state.runtime));
  document.querySelectorAll('.ai-model').forEach(el=>el.innerHTML=options(models,state.model));
  document.querySelectorAll('.model-label').forEach(el=>el.hidden=state.runtime!==runtimeNames[2]);
}
function restoreStudyLink(){
  if(['#dispatch','#daybook'].includes(location.hash))location.replace('earlier-studies.html'+location.hash);
}
addEventListener('hashchange',restoreStudyLink);
function trace(action){
  state.log.unshift({action,by:by()});
  recordFeed({id:crypto.randomUUID(),started:Date.now(),source:'Preview interaction',title:action,status:'Local',details:evidence('Workspace',state.page)+evidence('Selected runtime',by())});
}
function toast(message){$('#notice').textContent=message;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#notice').textContent='',2800)}
function signalList(){return signals.map(([time,title,source,id,kind])=>'<div class="signal">'+glyph(kind)+'<time>'+time+'</time>'+button(title,'client',id)+'<span>'+source+' · '+clients[id].name+'</span></div>').join('')}
const sectionIds={brief:'Morning brief',portfolio:'Portfolio pulse',signals:'Live signals',life:'Life events',queue:'Priority queue',arc:'Today’s arc',drafts:'Draft actions',session:'Activity'};
function lifeEvents(){
  return '<section id="life" class="milestones"><div class="head"><h2>Recent life events</h2><small>November</small></div><div class="event-grid">'+milestones.map(([id,date,event,source])=>'<article class="milestone '+markTone[profileMark[id]]+'"><div class="milestone-mark">'+glyph(profileMark[id])+'</div><div class="milestone-info"><time>'+date+'</time><h3>'+event+'</h3><p>'+profiles[id].name+'</p><small>'+source+'</small></div></article>').join('')+'</div></section>';
}
function priorityQueue(){
  const available=priorities.filter(p=>!state.dismissed.includes(p.id)&&!(p.id==='ellis'&&state.snoozed));
  const filter=state.queueFilter||'All';
  const list=available.filter(p=>filter==='All'||p.group===filter);
  return '<section id="queue" class="panel"><div class="head"><h2>Priority queue</h2>'+button('Prep all','bulk')+'</div><div class="queue-filters" aria-label="Priority filters">'+['All','Overdue','Today'].map(f=>'<button data-act="filter" data-id="'+f+'" aria-pressed="'+(filter===f)+'">'+f+' <b>'+available.filter(p=>f==='All'||p.group===f).length+'</b></button>').join('')+'</div>'+list.map(p=>'<article class="priority"><span class="rank">'+(priorities.indexOf(p)+1)+'</span><div><small class="'+(p.group==='Overdue'?'alert':'')+'">'+glyph(p.group==='Overdue'?'alert':'calendar')+p.due+'</small><h3>'+clients[p.id].name+'</h3><p>'+p.reason+'</p><small>'+p.source+'</small></div>'+button('Prep','prep',p.id)+'</article>').join('')+(list.length?'':'<p>No priorities in this view.</p>')+(state.dismissed.length?button('Restore dismissed priorities','restore'):'')+'</section>';
}
function draftCards(){
  return '<section id="drafts" class="panel"><h2>Pre-drafted actions</h2><div class="draft-grid">'+Object.entries(state.drafts).map(([id,d])=>'<article class="draft-card"><div class="head"><span class="draft-kind">'+glyph(draftMark[d.kind])+d.kind+'</span><small>'+glyph(({Confirmed:'check',Failed:'alert','Confirmation unavailable':'alert',Submitting:'clock',Draft:'write'})[d.status])+esc(d.status)+'</small></div><h3>'+esc(profiles[d.clientId||id].next)+'</h3><p>'+esc(profiles[d.clientId||id].name)+'</p><blockquote>'+esc(d.body)+'</blockquote>'+button(d.status==='Draft'?'Review draft':'View action','draft',id,'review')+'</article>').join('')+'</div></section>';
}
let selectedSection='brief';
let railFrame=0;
let railJumpY=null;
function setSection(id){
  selectedSection=id;
  for(const btn of document.querySelectorAll('.section-rail button')){
    if(btn.dataset.id===id)btn.setAttribute('aria-current','location');else btn.removeAttribute('aria-current');
  }
}
function syncRail(){
  railFrame=0;if(!$('.section-rail')||railJumpY===scrollY)return;
  railJumpY=null;
  const tops=Object.keys(sectionIds).map(id=>({id,top:document.getElementById(id).getBoundingClientRect().top}));
  const before=tops.filter(s=>s.top<=Math.min(230,innerHeight*.3));
  const nearest=Math.max(...before.map(s=>s.top));
  const tied=before.filter(s=>Math.abs(s.top-nearest)<2);
  setSection(tied.find(s=>s.id===selectedSection)?.id||tied[0]?.id||'brief');
}
function jumpSection(id){
  const target=document.getElementById(id);if(!target)return;
  target.scrollIntoView({block:'start'});target.tabIndex=-1;target.focus({preventScroll:true});railJumpY=scrollY;setSection(id);
}
addEventListener('scroll',()=>{if(!railFrame)railFrame=requestAnimationFrame(syncRail)},{passive:true});
function sectionRail(){return '<nav class="section-rail" aria-label="Section navigation">'+Object.entries(sectionIds).map(([id,label])=>'<button data-act="jump" data-id="'+id+'">'+glyph(sectionMark[id])+esc(label)+'</button>').join('')+'</nav>'}
function briefPrep(){
  const harbor=state.snoozed;
  const opener=harbor?'What draws do you expect before Friday, and what timing should we reflect in the renewal?':'How is the new role going, and are there any benefits decisions you’d like to talk through?';
  const record=harbor?button('Credit renewal · $2.4M · Review','profile-record','harbor:Opportunity','','pipeline'):button('Benefits check-in · Due Nov 23','profile-record','ellis:Task','','task');
  return '<section class="brief-prep"><h3>Conversation opener</h3><blockquote>“'+opener+'”</blockquote><div class="brief-record"><small>Related '+(harbor?'opportunity':'task')+'</small>'+record+'</div></section>';
}
function today(){
  const pending=Object.values(state.drafts).filter(d=>['Draft','Failed'].includes(d.status)).length;
  return sectionRail()+'<div class="strip">'+button('2 overdue','overdue','','alert')+button('9:30 next meeting','prep','harbor')+button(pending+' pending drafts','jump','drafts')+button('50 open tasks','tasks')+'<label>Sections <select id="jump"><option value="">Jump to…</option>'+Object.entries(sectionIds).map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')+'</select></label></div><div class="layout">'+
  '<article class="feature" id="brief"><span class="label">Morning brief / Right now</span><h2>'+(state.snoozed?'Prepare for the Harbor Mill renewal.':'A new role for Jordan Ellis.')+'</h2><p>'+(state.snoozed?clients.harbor.context:clients.ellis.context)+'</p><div class="actions">'+(state.snoozed?button('Open meeting prep','prep','harbor','primary')+button('Undo snooze','snooze'):button('Prepare a call','prep','ellis','primary')+button('View context','client','ellis')+button('Snooze 1 hr','snooze'))+'</div>'+briefPrep()+'<details><summary>Why this comes first</summary><p>'+(state.snoozed?'The next appointment begins at 9:30. Jordan’s reminder returns at 9:45.':'A recent employer change and an overdue benefits task refer to the same client.')+'</p><small>'+(state.snoozed?'CRM opportunity · Banker calendar':'CRM task · Data 360 life event · Nov 25, 08:42')+'</small></details><div class="brief-utilities">'+button('Listen to brief','listen')+trailLink('brief')+'</div></article>'+
  '<article class="feature" id="portfolio"><span class="label">Portfolio pulse</span><p class="big">$2.4M</p><h3>Harbor Mill renewal</h3><p>63% of the $3.8M in review. Due Friday.</p><div class="segments" aria-hidden="true"><i></i><i></i><i></i></div><div class="legend"><span>Discovery 8.6M</span><span>Proposal 6.2M</span><span>Review 3.8M</span></div><div class="actions">'+button('Inspect stage breakdown','metric','pipeline')+'</div><div class="bookmetrics"><div><strong>$18.6M</strong><small>Open pipeline</small></div><div><strong>24</strong><small>Relationships</small></div><div><strong>3</strong><small>Reviews due</small></div></div><p class="meta">Casey’s book · Nov 24</p></article>'+
  '<aside class="panel" id="signals"><div class="head"><h2>Live signals</h2>'+button('Refresh','refresh')+'</div><small>Updated '+state.feedTime+'</small>'+signalList()+button('View full feed','feed')+'</aside>'+
  lifeEvents()+priorityQueue()+
  '<section class="panel" id="arc"><div class="head"><h2>Today’s arc</h2>'+button('Full schedule','calendar')+'</div>'+row('09:30 · Credit renewal','Harbor Mill Industries','Prep','prep','harbor')+row('11:00 · Treasury review','Northline Partners','Prep','prep','north')+row('14:00 · Follow-ups','Focus window · 30 minutes','Open','overdue')+'</section>'+
  draftCards()+
  '<section class="panel" id="session"><h2>Session activity</h2>'+button('Agent log ('+state.log.length+')','log')+'<br>'+button('Session spend','spend')+'</section></div>'+turns(state.todayTurns);
}
function turns(list){return list.filter(t=>!t.inComposer).map(t=>'<article class="turn"><small>'+esc(t.by)+'</small><h3>'+esc(t.q)+'</h3><p>'+esc(t.a)+'</p><details><summary>'+glyph('database')+'Answer evidence</summary><p>'+esc(t.source)+'</p>'+(t.query?'<pre>'+esc(t.query)+'</pre>':'')+'</details></article>').join('')}
function ask(){const t=state.threads[state.thread];return '<div class="research"><aside><div class="head"><h3>'+glyph('ask')+'Saved threads</h3>'+button('New thread','newthread')+'</div><div class="items">'+state.threads.map((t,i)=>'<div class="thread-item '+(i===state.thread?'selected':'')+'"><span>'+esc(t.title)+'</span>'+button('Open','thread',i)+'</div>').join('')+'</div></aside><section><div class="head"><h2>'+esc(t.title)+'</h2>'+button('Manage thread','manage')+'</div>'+turns(t.turns)+'<div class="chips">'+button('Explain deposit movement','ask')+button('Which renewal is due?','ask')+(t.turns.length?button('Show the supporting records','ask'):'')+'</div></section></div>'}
function table(headers,rows){return '<table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'}
function catalogItems(){const filtered=Object.entries(catalogs).filter(([,m])=>(m.name+' '+m.metric).toLowerCase().includes(state.search.toLowerCase()));return filtered.map(([id,m])=>'<button data-act="semantic" data-id="'+id+'" class="item '+(id===state.semantic?'selected':'')+'">'+glyph(modelMark[id])+esc(m.name)+'</button>').join('')||'<p>No matching semantic models.</p>'}
function analyze(){const m=catalogs[state.semantic];return '<div class="research"><aside><h3>'+glyph('database')+'Semantic models</h3><input aria-label="Search semantic models" id="search" placeholder="Search semantic models" value="'+esc(state.search)+'"><small>3 sample models</small><div class="items" id="catalog">'+catalogItems()+'</div></aside><section>'+(m?'<span class="label">'+m.name+'</span><h2>'+m.metric+'</h2><p class="big">'+m.total+'</p><p>'+m.definition+'</p><div class="actions">'+button('Metric definition','metric',state.semantic)+button(state.chart?'Show data table':'Show chart','chart')+button('Supporting rows','records',state.semantic)+'</div><small>'+m.unit+'</small>'+(state.chart?m.rows.map(([name,val])=>'<div class="chartrow"><span>'+name+'</span><i style="width:'+val/Math.max(...m.rows.map(r=>r[1]))*100+'%"></i><b>'+val+'</b></div>').join(''):table(['Group',m.unit],m.rows))+turns(state.analytics[state.semantic]||[])+'<div class="chips">'+button('Show the supporting records','ask')+'</div>':'<h2>Pick a model to explore.</h2><p>Search by business area or metric to open the model and inspect its data.</p>')+'</section></div>'}
function contextKey(){return state.page==='Analyze'?'analyze-'+state.semantic:state.page==='Ask My Data'?'thread-'+state.thread:'today'}
function render(){
  $('#heading').textContent=state.page==='Today'?'Good morning, Casey.':state.page;
  document.querySelectorAll('[data-page]').forEach(b=>{if(b.dataset.page===state.page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  $('#workspace').innerHTML=state.page==='Today'?today():state.page==='Analyze'?analyze():ask();
  $('#question').value=state.composers[askContext().key]||'';
  const ctx=askContext();
  $('#question').placeholder=ctx.page==='Analyze'&&ctx.semantic?'Ask about '+catalogs[ctx.semantic].name+'…':ctx.page==='Ask My Data'?'Continue this investigation…':'Ask about your book…';
  if(state.page==='Today'){
    for(const [id,kind] of Object.entries(sectionMark)){
      const heading=document.querySelector('#'+id+' .label')||document.querySelector('#'+id+' h2');
      heading.insertAdjacentHTML('afterbegin',glyph(kind));
      if(id!=='brief')document.getElementById(id).insertAdjacentHTML('beforeend',trailLink(id));
    }
    document.querySelectorAll('#arc .row').forEach(row=>{
      const kind=row.querySelector('[data-act]').dataset.act==='prep'?'calendar':'clock';
      row.insertAdjacentHTML('afterbegin',glyph(kind));
    });
  }
  if(state.page!=='Today')document.querySelector('.research section').insertAdjacentHTML('beforeend',trailLink(state.page==='Analyze'?'analyze':'ask')+'<horizon-visuals preview trace-module="'+(state.page==='Analyze'?'analyze':'ask')+'"></horizon-visuals>' );
  paintConversation();controls();linkNames($('#workspace'));setSection(selectedSection);
}
function openPanel(type,id=''){
  state.stack.push({type,id});
  if(!$('dialog').open){$('dialog').append($('#backend-feed'));if(pinnedAsk)$('dialog').show();else $('dialog').showModal()}
  drawer();
}
const clientFacts={
  ellis:['Retail','2019',''],harbor:['Commercial','2016',''],north:['Commercial','2020',''],
  maya:['Commercial contact','2021',''],ridge:['Commercial','2018',''],sam:['Retail','2024','']
};
function clientPanel(id){
  const c=profiles[id],[segment,since,aum]=clientFacts[id];
  const initials=c.name.split(' ').slice(0,2).map(word=>word[0]).join('');
  const hero='<section class="client-cover"><div class="client-monogram" aria-hidden="true">'+initials+'</div><div class="client-heading"><small>'+esc(segment)+' · Relationship since '+since+'</small><h2 id="drawer-title">'+esc(c.name)+'</h2></div></section>';
  const life=['ellis','maya','sam'].includes(id);
  const signal='<section class="client-event"><span class="client-event-icon">'+glyph(profileMark[id])+'</span><div><small>'+esc(c.date)+' · '+(life?'Life event':'Relationship activity')+'</small><h3>'+esc(c.event)+'</h3><p>'+esc(c.context)+'</p></div></section>';
  const next='<section class="client-next"><small>'+glyph('write')+' Recommended action</small><h3>'+esc(c.next)+'</h3><div class="actions">'+button('Review action','draft',id,'primary')+button('Prep me','prep',id)+button('Why now?','why',id)+'</div></section>';
  const opportunity=id==='ridge'?['Equipment line','Review · $1.4M · Closes Nov 30']:id==='harbor'?['Revolving credit renewal','Review · $2.4M · Closes Nov 27']:id==='north'?['Treasury review','Discovery · Amount unavailable · Close unscheduled']:null;
  const record=(icon,label,section,item)=>'<div class="client-record">'+glyph(icon)+'<div><small>'+label+'</small>'+(item?'<button data-act="profile-record" data-id="'+id+':'+section+'">'+esc(item[0])+' <span aria-hidden="true">↗</span></button><p>'+esc(item[1])+'</p>':'<p>None recorded</p>')+'</div></div>';
  const records='<section class="client-records"><h3>Relationship records</h3>'+record('pipeline','Open opportunities','Opportunity',opportunity)+record('task','Recent tasks','Task',c.task?[c.task.split(' · ')[0],'Open · '+c.task.split(' · ')[1]]:null)+record('case','Open cases','Case',id==='harbor'?['Collateral documentation','Awaiting reply · Normal priority']:null)+'</section>';
  const kpi=state.snapshot!=='Available'?'<p class="sub">Snapshot access unavailable. CRM context is shown here.</p>':id==='north'?'<div class="client-balance"><strong>$850,000</strong><span>Operating deposits · up $130,000</span>'+catalogs.deposit.rows.map(([date,value])=>'<div><small>'+date+'</small><i style="width:'+Math.round(100*value/850)+'%"></i><small>$'+value+'K</small></div>').join('')+'</div>':'<p class="sub">No client-scoped KPI available.</p>';
  return '<article class="client-profile">'+hero+'<div class="client-tools">'+button('Draft email','profileemail',id,'','email')+button('Ask about client','clientask',id,'','ask')+'</div><div class="client-overview">'+signal+next+'</div>'+records+
    '<section class="client-kpis"><h3>Portfolio KPIs</h3>'+kpi+'<p class="sub">Assets under management · '+esc(aum||'Unavailable')+'</p></section><div class="client-source"><small>Sample record · '+id.toUpperCase()+'</small>'+trailLink('client')+(clients[id]?button('Dismiss priority','dismiss',id):'')+'</div></article>';
}
const tracePlans={
  brief:['Morning brief',['salesforce_crm','soqlQuery','Read overdue tasks and today’s meetings'],['data_360','post_dc_query_sql','Match recent life events']],
  portfolio:['Portfolio pulse',['salesforce_crm','soqlQuery','Group opportunities by stage'],['tableau_next','analyze_data','Inspect portfolio metrics']],
  signals:['Live signals',['salesforce_crm','soqlQuery','Read changes to relationship records']],
  life:['Recent life events',['data_360','post_dc_query_sql','Read dated milestones']],
  queue:['Priority queue',['salesforce_crm','soqlQuery','Read outstanding work'],['data_360','post_dc_query_sql','Collect supporting signals']],
  arc:['Today’s arc',['salesforce_crm','soqlQuery','Read the banker’s calendar']],
  drafts:['Pre-drafted actions',['salesforce_crm','soqlQuery','Ground proposed actions in CRM records']],
  session:['Session activity'],client:['Client profile',['platform.headless-360','dispatch_readonly','Read the assigned account layout'],['salesforce_crm','soqlQuery','Read opportunities, tasks and cases']],
  prep:['Meeting prep',['salesforce_crm','soqlQuery','Read meeting and client context']],
  ask:['Ask My Data',['data_360','post_dc_query_sql','Query the observations supporting the answer']],
  analyze:['Analyze',['tableau_next','analyze_data','Query the selected semantic model']]
};
function trailLink(section){return '<button class="trace-link" data-act="trail" data-id="'+section+'">'+glyph('activity')+'Reasoning trail</button>'}
const feedEntries=new Map();
function recordFeed(entry){
  const feed=$('#backend-feed'),list=$('#feed-list');
  feedEntries.set(entry.id,entry);
  if(feedEntries.size>100){
    const oldest=feedEntries.keys().next().value;feedEntries.delete(oldest);
    list.querySelector('[data-event-id="'+oldest+'"]')?.remove();
  }
  let row=list.querySelector('[data-event-id="'+entry.id+'"]');
  if(!row){
    row=document.createElement('details');row.dataset.eventId=entry.id;list.prepend(row);
  }
  const stamp=new Date(entry.started).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
  row.innerHTML='<summary><small>'+esc(stamp)+' · '+esc(entry.source)+'</small><b>'+esc(entry.title)+'</b><span>'+esc(entry.status)+(entry.elapsed!=null?' · '+entry.elapsed+' ms':'')+'</span></summary>'+entry.details;
  feed.querySelector('.feed-empty').hidden=true;
}
function observeWorkspace(){
  const channel=crypto.randomUUID();
  function event(source,title,status,fields={},id=crypto.randomUUID(),started=Date.now(),elapsed){
    recordFeed({id,started,source,title,status,elapsed,details:Object.entries(fields).map(([key,value])=>evidence(key,value)).join('')});
  }
  const path=value=>{
    try{const u=new URL(value,location.href);return u.protocol==='data:'?'Embedded resource':u.pathname}catch{return 'Resource'}
  };
  document.addEventListener('horizon-widget-message',({detail})=>event('HXL message',detail.method,detail.direction));
  const navigation=performance.getEntriesByType('navigation')[0];
  event('Page','Opened Horizon','Loaded',{Page:path(location.href),Navigation:navigation?.type},crypto.randomUUID(),performance.timeOrigin);
  if(window.PerformanceObserver){
    const observer=new PerformanceObserver(list=>{
      for(const entry of list.getEntries()){
        if(entry.initiatorType==='fetch'||path(entry.name)==='/api/activity')continue;
        event('Resource',path(entry.name),entry.responseStatus>=400?'Error':'Loaded',{Initiator:entry.initiatorType,'HTTP status':entry.responseStatus||undefined,'Transferred bytes':entry.transferSize},crypto.randomUUID(),performance.timeOrigin+entry.startTime,Math.round(entry.duration));
      }
    });
    observer.observe({type:'resource',buffered:true});
  }
  for(const name of ['DOMContentLoaded','load'])window.addEventListener(name,()=>event('Page',name,'Ready'),{once:true});
  for(const name of ['click','change','submit'])document.addEventListener(name,e=>{
    if(e.target.closest?.('#backend-feed'))return;
    const target=e.composedPath().find(node=>node.matches?.('button,a,summary,select,form,input[type=checkbox],input[type=radio]'));
    if(!target)return;
    const label=target.getAttribute('aria-label')||target.labels?.[0]?.textContent||target.innerText||target.dataset.act||target.name||target.id||target.tagName;
    event('Interaction',label.trim().slice(0,90)||target.tagName,name,{Workspace:state.page});
  },true);
  if(location.protocol==='file:')return;
  let stream;
  function connect(){
    stream=new EventSource('/api/activity?channel='+channel);
    event('Event stream','Backend telemetry','Connecting');
    stream.onopen=()=>event('Event stream','Backend telemetry','Connected');
    stream.onerror=()=>event('Event stream','Backend telemetry','Reconnecting');
    stream.onmessage=({data})=>{
      const row=JSON.parse(data);
      event(row.source,row.title,row.status,row.fields,row.id,row.started,row.elapsed);
      const args=row.fields.arguments;
      if(args){
        const query=Object.entries(args).find(([k,v])=>typeof v==='string'&&(/sql|soql/i.test(k)||(/query|statement/i.test(k)&&/^\s*(select|with)\b/i.test(v))));
        if(!query&&row.title==='run_semantic_query')event('Semantic query',row.title,row.status,{Arguments:args,'MCP call ID':row.id},row.id+'-query',row.started,row.elapsed);
        if(query)event(/soql/i.test(row.title+' '+query[0])?'SOQL':'SQL',row.title,row.status,{Statement:query[1],'MCP call ID':row.id},row.id+'-query',row.started,row.elapsed);
      }
    };
  }
  connect();window.addEventListener('pagehide',()=>stream.close());window.addEventListener('pageshow',e=>{if(e.persisted)connect()});
  const nativeFetch=window.fetch.bind(window);
  window.fetch=async function(input,init){
    const url=new URL(input instanceof Request?input.url:input,location.href);
    const started=Date.now(),id=crypto.randomUUID(),title=(init?.method||(input instanceof Request?input.method:'GET'))+' '+path(url);
    event('HTTP',title,'Sending',{},id,started);
    if(url.origin===location.origin&&url.pathname.startsWith('/api/')){
      const headers=new Headers(init?.headers||(input instanceof Request?input.headers:undefined));
      headers.set('X-Horizon-Channel',channel);init={...init,headers};
    }
    try{const r=await nativeFetch(input,init);event('HTTP',title,r.ok?'Response headers':'Error',{Status:r.status},id,started,Date.now()-started);return r}
    catch(error){event('HTTP',title,error.name,{},id,started,Date.now()-started);throw error}
  };
  if(window.WebSocket){
    window.WebSocket=new Proxy(window.WebSocket,{construct(target,args){
      const socket=Reflect.construct(target,args),address=path(socket.url);
      event('WebSocket',address,'Connecting');
      for(const type of ['open','error','close','message'])socket.addEventListener(type,e=>{
        event('WebSocket',address,type==='message'?'Received':type,type==='close'?{Code:e.code}:{});
      });
      const send=socket.send.bind(socket);
      socket.send=data=>{send(data);event('WebSocket',address,'Sent')};
      return socket;
    }});
  }
}
observeWorkspace();
function toggleFeed(open,focus=true){
  try{sessionStorage.setItem('horizon.feedOpen',String(open))}catch{}
  const feed=$('#backend-feed');feed.hidden=!open;document.body.classList.toggle('feed-open',open);
  const toggle=$('[data-act=backend]');toggle.setAttribute('aria-expanded',String(open));
  if(!focus)return;
  if(open){feed.querySelector('button').focus({preventScroll:true})}
  else if(!$('dialog').open){(getComputedStyle(toggle).display!=='none'&&toggle.getClientRects().length?toggle:$('.workspace-toggle')).focus({preventScroll:true})}
}
try{if(sessionStorage.getItem('horizon.feedOpen')==='true')toggleFeed(true,false)}catch{}
document.addEventListener('horizon-brand-request',({detail:c})=>recordFeed({id:c.traceId,started:c.started,source:'Branding service',title:c.operation,status:c.status,elapsed:c.elapsed,details:evidence('Website',c.site)+evidence('HTTP status',c.httpStatus)}));
function logVisualCall(c){
  recordFeed({id:c.traceId,started:c.started,source:'Visual research',title:c.tool||c.operation,status:c.status,elapsed:c.elapsed,
    details:evidence('Server',c.server)+evidence('Request ID',c.traceId)+evidence(c.args?'MCP arguments':'Browser request',c.args??c.request)+
    evidence('HTTP status',c.httpStatus)+evidence('Server timings (ms)',c.telemetry)+evidence('Reported tokens',Object.keys(c.usage||{}).length?c.usage:undefined)+evidence('Result preview',c.preview)+evidence('Error',c.error)});
}
const visualCalls={ask:[],analyze:[]};
document.addEventListener('horizon-visual-trace',({detail})=>{
  logVisualCall(detail);if(detail.status==='Running')return;
  const history=visualCalls[detail.module];if(!history)return;
  history.push(detail);if(history.length>50)history.shift();
  const panel=state.stack.at(-1);
  if(panel?.type==='trail'&&panel.id===detail.module){
    const live=document.querySelector('#visual-calls');if(live)live.innerHTML=renderVisualCalls(detail.module);
  }
});
const sampleQueries={
  brief:["SELECT Subject, ActivityDate FROM Task WHERE IsClosed = false AND ActivityDate < TODAY","SELECT event_type, event_date FROM life_events ORDER BY event_date DESC"],
  portfolio:["SELECT StageName, SUM(Amount) FROM Opportunity WHERE IsClosed = false GROUP BY StageName",{utterance:'What share of the review stage is the Harbor Mill renewal?',targetEntityType:'sdm',targetEntityIdOrApiName:'SamplePipeline'}],
  signals:["SELECT Subject, Status, LastModifiedDate FROM Task ORDER BY LastModifiedDate DESC LIMIT 10"],
  life:["SELECT client_name, event_type, event_date FROM life_events ORDER BY event_date DESC LIMIT 3"],
  queue:["SELECT Subject, Priority, ActivityDate FROM Task WHERE IsClosed = false ORDER BY ActivityDate","SELECT client_name, signal FROM relationship_signals ORDER BY observed_at DESC"],
  arc:["SELECT Subject, StartDateTime FROM Event WHERE StartDateTime = TODAY ORDER BY StartDateTime"],
  drafts:["SELECT Subject, Description FROM Task WHERE IsClosed = false ORDER BY ActivityDate LIMIT 5"],
  client:[{accountId:'<selected account>'},"SELECT Name, StageName, Amount FROM Opportunity WHERE AccountId = '<selected account>'"],
  prep:["SELECT Subject, Description, StartDateTime FROM Event WHERE WhatId = '<selected account>'"],
  ask:["SELECT observation_date, balance FROM operating_deposits WHERE account = 'Northline' ORDER BY observation_date"],
  analyze:[{targetEntityType:'sdm',targetEntityIdOrApiName:'SamplePipeline',utterance:'Show pipeline by stage'}]
};
function evidence(label,value){
  if(value===undefined)return '';
  return '<h4>'+esc(label)+'</h4><pre>'+esc(typeof value==='string'?value:JSON.stringify(value,null,2))+'</pre>';
}
function renderVisualCalls(id){
  const history=visualCalls[id];
  if(!history.length)return '<p class="sub">Load a Visual research catalog or open a visualization to record a call here.</p>';
  return history.slice().reverse().map(c=>'<details class="trace-call"><summary>'+esc(c.tool||c.operation)+' · '+esc(c.status)+' · '+c.elapsed+' ms</summary>'+
    '<p>'+esc(c.server||'Visual research endpoint')+' · HTTP '+esc(c.httpStatus??'unavailable')+'</p>'+
    evidence('Browser request ID',c.traceId)+evidence('Started at',c.started)+evidence('Browser round-trip latency',c.elapsed+' ms')+
    evidence('Server timings (ms)',c.telemetry)+evidence(c.args?'MCP arguments sent':'Browser request',c.args??c.request)+evidence('Returned result size',c.bytes===undefined?undefined:c.bytes+' bytes (JSON)')+
    evidence('Token usage',Object.keys(c.usage).length?c.usage:'Not reported')+evidence('Error',c.error)+evidence(c.truncated?'Result preview · first 3,200 characters':'Result',c.preview)+'</details>').join('');
}
function tracePanel(id){
  const [title,...steps]=tracePlans[id];
  const live=visualCalls[id]?'<h3>Live visual research calls</h3><div id="visual-calls">'+renderVisualCalls(id)+'</div>':'';
  if(id==='session')return '<h3>Session activity</h3>'+state.log.map(e=>'<p>'+esc(e.action)+' · '+esc(e.by)+'</p>').join('')+(state.log.length?'':'<p>No session activity yet.</p>');
  const exampleOutputs={
    brief:[['Benefits check-in · 2 days overdue'],['Jordan Ellis · new employer']],portfolio:[catalogs.pipeline.rows,catalogs.pipeline.records],
    signals:[[signals[0]]],life:[milestones],queue:[priorities.map(p=>p.due),priorities.map(p=>p.source)],arc:[['09:30 · Harbor Mill']],
    drafts:[Object.values(state.drafts).map(d=>d.kind)],client:[['Account snapshot'],catalogs.pipeline.records],
    prep:[['09:30 · Harbor Mill renewal']],ask:[catalogs.deposit.rows],analyze:[catalogs.pipeline.rows]
  };
  return '<p class="sub">'+esc(title)+'</p>'+live+'<h3>Sample execution</h3><p>'+steps.length+' planned tool '+(steps.length===1?'call':'calls')+' · '+esc(by())+'</p>'+
    steps.map(([server,tool,work],i)=>{
      const q=sampleQueries[id]?.[i];
      const args=typeof q==='string'?(server==='data_360'?{sql:q}:{query:q}):q;
      return '<details class="trace-call" '+(i===0?'open':'')+'><summary>'+String(i+1).padStart(2,'0')+' · '+esc(work)+'</summary><p>'+esc(server)+' / '+esc(tool)+'</p>'+
      evidence('Example tool arguments',args)+evidence('Sample evidence',exampleOutputs[id]?.[i])+'</details>';
    }).join('')+'<p class="sub">These sample calls use fixture data. Latency and model token counts are available only when an execution reports them.</p>';
}
function drawer(){
  const {type,id}=state.stack.at(-1);
  const d=state.drafts[id],c=profiles[d?.clientId||id],m=catalogs[id];
  $('dialog').dataset.customer=[...state.stack].reverse().find(panel=>panel.type==='client')?.id||'';applyPalette();
  let title='',body='';
  switch(type){
    case 'client':title=c.name;body=clientPanel(id);break;
    case 'profile-record':{
      const [clientId,section]=id.split(':');const entity=profiles[clientId];
      title=section==='Task'?'Task details':section==='Case'?'Case details':'Opportunity details';
      body='<small>Sample '+section+' record</small><h3>'+esc(entity.name)+'</h3><p>'+esc(section==='Task'?entity.task:section==='Case'?entity.cases:entity.opportunity||'Equipment line · Review · $1.4M')+'</p><p>'+esc(entity.context)+'</p>'+button('Open client profile','client',clientId);
      break;
    }
    case 'why':title='Why now?';body='<p>'+c.context+'</p><h3>Next step</h3><p>'+c.next+'</p>'+trailLink('client');break;
    case 'trail':title='Reasoning trail';body=tracePanel(id);break;
    case 'prep':
      title=c.next;body='<span class="label">'+c.name+'</span><h3>Situation</h3><p>'+c.context+'</p><h3>Why it matters</h3><p>'+(({ellis:'The job change opens a timely conversation about benefits and payroll.',harbor:'Friday’s decision depends on the client’s expected draws.',north:'A larger operating balance may change near-term liquidity needs.'})[id]||c.context)+'</p><h3>Next step</h3><p>'+c.next+' with the client.</p><div class="actions">'+button('Create or edit draft','draft',id,'primary')+button('Client profile','client',id)+'</div><details><summary>Prep sources</summary><p>'+(c.task||'Relationship review')+'<br>'+c.event+' · '+c.date+'</p></details>';break;
    case 'draft':
      title=c.next;
      if(d.status==='Confirmed'||d.status==='Confirmation unavailable'||d.status==='Submitting'){
        body='<p class="receipt" role="status"><b>'+d.status+'</b><br>'+esc(d.receipt||'Waiting for the simulated CRM response…')+'</p><p>'+esc(d.body)+'</p><small>'+esc(d.by)+'</small>';
        if(d.status==='Confirmation unavailable')body+='<div class="actions">'+button('Check existing receipt','reconcile',id)+'</div>';
      }else{
        body='<p>'+d.kind+' · '+c.name+'</p>'+(d.status==='Failed'?'<p role="status" class="receipt">The simulated write failed. Your edits are saved.</p>':'')+
          '<label class="field">Action type<select id="kind">'+options(['Call script','Email','Task'],d.kind)+'</select></label><label class="field">Draft text<textarea id="draftbody">'+esc(d.body)+'</textarea></label><label class="field">Preview result<select id="outcome">'+options(['Confirmed','Confirmation unavailable','Failed'],d.outcome||'Confirmed')+'</select></label><div class="actions">'+button('Approve draft','approve',id,'primary')+'</div><small>Approval simulates a CRM action in this preview.</small>';
      }break;
    case 'feed':title='Live signals';body=signalList();break;
    case 'bulk':title='Prep your queue';body=Object.entries(clients).filter(([id])=>!state.dismissed.includes(id)&&!(state.snoozed&&id==='ellis')).map(([id,c])=>row(c.name,c.next,'Open prep','prep',id)).join('')||'Your queue is clear.';break;
    case 'tasks':case 'overdue':title=type==='tasks'?'Open tasks':'Overdue work';body='<p>'+ (type==='tasks'?'50 open tasks in the sample book. Three featured tasks are shown.':'Two tasks need follow-up.')+'</p>'+Object.entries(clients).filter(([id])=>type==='tasks'||id!=='harbor').map(([id,c])=>row(c.task,c.name,'Review','client',id)).join('');break;
    case 'calendar':title='Schedule';body='<label class="field">Range<select id="range">'+options(['Today','This week','This month'],state.range||'Today')+'</select></label>'+row('Nov 25 · 09:30','Harbor Mill credit renewal','Prep','prep','harbor')+row('Nov 25 · 11:00','Northline treasury review','Prep','prep','north')+row('Nov 25 · 14:00','Focus window · overdue calls','View tasks','overdue')+(state.range&&state.range!=='Today'?row('Nov 27 · 10:00','Renewal decision deadline','View client','client','harbor'):'');break;
    case 'metric':case 'records':title=type==='metric'?m.metric:m.scope;body='<span class="label">'+m.name+'</span><p>'+m.definition+'</p>'+table(['Group',m.unit],m.rows)+'<h3>'+m.scope+'</h3>'+table(['Record','Value'],m.records)+(id==='pipeline'?button('Open renewal profile','client','harbor'):id==='deposit'?button('Open deposit profile','client','north'):'');break;
    case 'log':title='Agent log';body=state.log.map(e=>'<div class="turn"><b>'+esc(e.action)+'</b><p>'+esc(e.by)+'</p></div>').join('')||'<p>Open client prep or ask a question to start the session log.</p>';break;
    case 'spend':title='Session spend';body='<p>Sample usage across the workspace.</p>'+table(['Runtime','Usage'],[[runtimeNames[0],'12,400 tokens · estimated $0.04'],[runtimeNames[1],'Usage unavailable'],[runtimeNames[2],'Usage unavailable']])+'<small>Illustrative baseline. Answer evidence is shown with each turn.</small>';break;
    case 'runtime-settings':
      title='Workspace settings';body=panelLayoutSettings()+'<fieldset class="runtime-options"><legend>Workspace runtime</legend>'+runtimeNames.map(name=>'<label><input type="radio" name="workspace-runtime" value="'+esc(name)+'" '+(state.runtime===name?'checked':'')+'>'+esc(name)+'</label>').join('')+'</fieldset><label class="field model-label">AI model<select class="ai-model"></select></label>';break;
    case 'branding':title='Theme library';body=themeSettings();break;
    case 'settings':title='Horizon preferences';body=panelLayoutSettings()+'<p>Casey Reynolds<br>Relationship banker · Eastern time</p>'+themeSettings()+'<label class="field">Preview account snapshot access<select id="snapshot">'+options(['Available','Permission unavailable'],state.snapshot)+'</select></label><a href="compare.html">View design studies</a>';break;
    case 'manage':title='Manage thread';body='<label class="field">Thread name<input id="threadname" value="'+esc(state.threads[state.thread].title)+'"></label>'+button('Save name','rename')+' · '+button('Delete sample thread','delete');break;
    case 'voice':title='Voice input preview';body='<p>Use a sample dictation to try the composer.</p>'+button('Insert “Which renewal is due?”','dictate');break;
  }
  const drawerMark=type==='client'?profileMark[id]:type==='draft'?draftMark[d.kind]:({prep:'calendar',calendar:'calendar',overdue:'alert',tasks:'task',feed:'signals',log:'activity',spend:'pipeline',bulk:'queue',voice:'mic',records:modelMark[id],metric:modelMark[id]})[type];
  $('#drawer').innerHTML=type==='client'?body:'<h2 id="drawer-title">'+(drawerMark?glyph(drawerMark):'')+esc(title)+'</h2>'+body;
  if(type==='runtime-settings')controls();
  if(type==='prep')$('#drawer').insertAdjacentHTML('beforeend',trailLink('prep'));
  linkNames($('#drawer'));
  document.querySelector('[data-act=back]').hidden=state.stack.length<2;
  $('dialog').scrollTop=0;
}
function closePanel(){state.stack=[];$('dialog').close()}
function conversation(){
  if(state.page==='Today')return state.todayTurns;
  if(state.page==='Ask My Data')return state.threads[state.thread].turns;
  return state.analytics[state.semantic]??=[];
}
function paintConversation(){
  const list=askContext().list,visible=list.filter(t=>t.inComposer);
  const box=$('#ask-conversation'),nearEnd=box.scrollHeight-box.scrollTop-box.clientHeight<50;
  box.innerHTML=visible.map(t=>'<div class="ask-pair"><p class="ask-user">'+esc(t.q)+'</p><div class="ask-answer">'+esc(t.a)+'</div>'+(t.error?'<p class="ask-error">'+esc(t.error)+'</p>':'')+'<small>'+esc(t.source||'')+'</small>'+(t.query?'<details><summary>Answer evidence</summary><pre>'+esc(t.query)+'</pre></details>':'')+'</div>').join('');
  linkNames(box);
  const pending=visible.some(t=>t.pending&&t.by===by());
  $('#ask-status').textContent=pending?(visible.at(-1).a?'Receiving response…':'Waiting for Bedrock…'):'';
  $('#composer .send').disabled=!!pending;
  if(nearEnd)box.scrollTop=box.scrollHeight;
}
async function liveAnswer(list,turn){
  const id=crypto.randomUUID(),{page:surface,semantic}=askContext();
  const report=event=>document.dispatchEvent(new CustomEvent('horizon-turn',{detail:{id,surface,event}}));
  report({type:'start'});let completed=false;
  try{
    const history=list.filter(t=>t!==turn&&t.inComposer&&t.by===turn.by&&!t.pending&&!t.error).slice(-6);
    const messages=history.flatMap(t=>[{role:'user',content:t.q},{role:'assistant',content:t.a.slice(0,8000)}]).concat({role:'user',content:turn.q});
    const context=JSON.stringify({workspace:surface,clients:profiles,metrics:semantic?catalogs[semantic]:catalogs.pipeline});
    const response=await fetch('/api/preview-ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages,context}),signal:AbortSignal.timeout(70000)});
    if(!response.ok)throw Error(response.status===503?'Bedrock is not connected to this preview.':'Ask request failed (HTTP '+response.status+').');
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();let buffer='';
    while(true){
      const {done,value}=await reader.read();if(done)break;buffer+=value;
      let newline;
      while((newline=buffer.indexOf('\n'))>=0){
        const event=JSON.parse(buffer.slice(0,newline));buffer=buffer.slice(newline+1);
        if(event.type==='start')report({type:'inference_meta',backend:'Bedrock',model:event.model});
        if(event.type==='text'){turn.a+=event.content;paintConversation()}
        if(event.type==='usage')report({...event,type:'iteration_usage',iteration:1,exact:true});
        if(event.type==='error')throw Error(event.message);
        if(event.type==='done')completed=true;
      }
    }
    if(!completed)throw Error('The response was interrupted.');
    report({type:'done'});
  }catch(error){turn.error=error.message;report({type:'error'})}
  finally{turn.pending=false;paintConversation()}
}
function askQuestion(q){
  q=q.trim();if(!q)return;
  const ctx=askContext();
  if(ctx.page==='Analyze'&&!ctx.semantic){toast('Choose a semantic model first.');return}
  const list=ctx.list,runtime=by();
  if(list.some(t=>t.by===runtime&&t.pending))return;
  openAsk();state.composers[askContext().key]='';$('#question').value='';
  if(ctx.page==='Ask My Data'&&!list.length)ctx.thread.title=q;
  if(state.runtime===runtimeNames[0]&&location.protocol!=='file:'){
    const turn={q,a:'',source:'Bedrock · Sample workspace data',by:runtime,pending:true,inComposer:true};
    list.push(turn);paintConversation();$('#ask-conversation').scrollTop=$('#ask-conversation').scrollHeight;void liveAnswer(list,turn);return;
  }
  const previous=list.at(-1);
  let a,source,query;
  if(ctx.page==='Analyze'){
    const m=catalogs[ctx.semantic];a=m.scope+' — '+m.records.map(r=>r.join(' · ')).join(', ')+'.';source='Tableau Next · '+m.name+' · Nov 24';
  }else{
    const supporting=/supporting|source|explain|why/i.test(q);
    const subject=supporting&&previous?previous.q+' '+previous.a:q;
    if(/northline|deposit/i.test(subject)){a=supporting?'Northline’s two closing balances were $720,000 and $850,000. Their difference is $130,000.':clients.north.context;source='Data 360 · Northline balances';query=state.threads.flatMap(t=>t.turns).find(t=>t.query)?.query||'SELECT observation_date, balance FROM operating_deposits WHERE account = \'Northline\''}
    else if(/harbor|renewal|pipeline/i.test(subject)){a=supporting?'Harbor Mill is $2.4M of $3.8M in review. The other $1.4M belongs to Ridgeway.':clients.harbor.context;source='CRM opportunity · Nov 27 renewal'}
    else if(/jordan|ellis|benefit|overdue/i.test(subject)){a=clients.ellis.context;source='Data 360 life event · CRM task'}
    else {a='This preview has records for Northline deposits, the Harbor Mill renewal and Jordan Ellis’s job change. Ask about one of those relationships.';source='Sample record coverage'}
  }
  document.dispatchEvent(new CustomEvent('horizon-turn',{detail:{id:crypto.randomUUID(),surface:state.page,event:{type:'fixture',backend:by()}}}));
  list.push({q,a,source:'Sample response · '+source,query,by:by(),inComposer:true});trace('Answered “'+q+'”');
  if(ctx.page==='Ask My Data'&&list.length===1)ctx.thread.title=q;
  paintConversation();$('#ask-conversation').scrollTop=$('#ask-conversation').scrollHeight;
}
function startDraft(id,kind='Call script',requireKind=false){
  const clientId=state.drafts[id]?.clientId||id;
  let key=id;
  if(requireKind&&state.drafts[id]&&state.drafts[id].kind!==kind)key=clientId+'-'+kind.toLowerCase();
  if(!state.drafts[key])state.drafts[key]={clientId,kind,body:'Hi '+profiles[clientId].name+', could we set aside time to '+profiles[clientId].next.toLowerCase()+'?',status:'Draft'};
  render();openPanel('draft',key);
}
function approve(id){
  const d=state.drafts[id];if(!['Draft','Failed'].includes(d.status)||!d.body.trim())return;
  d.by=by();d.status='Submitting';trace('Approved '+d.kind+' for '+profiles[d.clientId||id].name);drawer();render();
  setTimeout(()=>{d.status=d.outcome||'Confirmed';d.receipt=d.status==='Confirmed'?'Sample CRM receipt · OBS-'+id.toUpperCase():d.status==='Confirmation unavailable'?'The request was submitted. Check the existing receipt before taking further action.':'';render();if(state.stack.at(-1)?.type==='draft'&&state.stack.at(-1).id===id)drawer()},650);
}
document.addEventListener('click',e=>{
  const profile=e.target.closest('a[data-profile]');
  if(profile){e.preventDefault();const id=profile.dataset.profile;
    if(state.stack.at(-1)?.type!=='client'||state.stack.at(-1)?.id!==id){trace('Reviewed '+profiles[id].name);openPanel('client',id)}
    return;
  }
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.page){state.page=b.dataset.page;selectedSection='brief';railJumpY=null;render();scrollTo(0,0);return}
  const {act,id}=b.dataset;
  switch(act){
    case 'backend':toggleFeed($('#backend-feed').hidden);break;
    case 'hidebackend':toggleFeed(false);break;
    case 'runtime-settings':openPanel(act);break;
    case 'prep':case 'client':trace((act==='prep'?'Prepared ':'Reviewed ')+profiles[id].name);render();openPanel(act,id);break;
    case 'draft':startDraft(id);break;
    case 'profileemail':startDraft(id,'Email',true);break;
    case 'profile-record':case 'trail':case 'why':openPanel(act,id);break;
    case 'branding':themeTab=prefs.brands.some(t=>t.id===prefs.active)?'custom':'presets';openPanel('branding');break;
    case 'approve':approve(id);break;
    case 'reconcile':{const d=state.drafts[id];d.status='Confirmed';d.receipt='Existing sample CRM receipt · OBS-'+id.toUpperCase();trace('Checked existing receipt');render();drawer();break}
    case 'close':closePanel();break;
    case 'back':state.stack.pop();drawer();break;
    case 'snooze':state.snoozed=!state.snoozed;render();toast(state.snoozed?'Jordan snoozed until 9:45 AM.':'Jordan restored.');break;
    case 'dismiss':state.dismissed.push(id);closePanel();render();break;
    case 'restore':state.dismissed=[];render();break;
    case 'refresh':state.feedTime='08:45';trace('Refreshed signal feed');render();toast('Signal feed refreshed.');break;
    case 'jump':jumpSection(id);break;
    case 'filter':state.queueFilter=id;render();break;
    case 'newthread':pinnedAsk=null;state.threads.push({title:'New conversation',turns:[]});state.thread=state.threads.length-1;render();openAsk();break;
    case 'thread':state.thread=Number(id);render();break;
    case 'rename':state.threads[state.thread].title=$('#threadname').value.trim()||'New conversation';closePanel();render();break;
    case 'delete':state.threads.splice(state.thread,1);for(let i=state.thread;i<state.threads.length;i++)state.composers['thread-'+i]=state.composers['thread-'+(i+1)]||'';delete state.composers['thread-'+state.threads.length];if(!state.threads.length)state.threads.push({title:'New conversation',turns:[]});state.thread=0;closePanel();render();break;
    case 'semantic':state.semantic=id;state.chart=true;render();break;
    case 'chart':state.chart=!state.chart;render();break;
    case 'ask':askQuestion(b.textContent);break;
    case 'clientask':closePanel();state.composers[askContext().key]='Tell me about '+profiles[id].name;render();openAsk();break;
    case 'dictate':closePanel();state.composers[askContext().key]='Which renewal is due?';render();openAsk();break;
    case 'listen':if(!window.speechSynthesis){toast('Narration is unavailable in this browser.');break}if(speechSynthesis.speaking){speechSynthesis.cancel();b.textContent='Listen to brief';break}{const u=new SpeechSynthesisUtterance($('#brief h2').textContent+' '+$('#brief>p').textContent);u.onend=u.onerror=()=>b.textContent='Listen to brief';speechSynthesis.speak(u);b.textContent='Stop narration'}break;
    case 'metric':case 'records':case 'feed':case 'calendar':case 'bulk':case 'log':case 'spend':case 'overdue':case 'tasks':case 'settings':case 'manage':case 'voice':openPanel(act,id);break;
  }
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.name==='panel-layout'){
    document.body.dataset.panelLayout=el.value;
    try{localStorage.setItem(panelPreferenceKey,el.value)}catch{}
    return;
  }
  if(el.matches('[name=workspace-runtime],.ai-model')){if(el.name==='workspace-runtime')state.runtime=el.value;else state.model=el.value;try{localStorage.setItem('horizon.preview.runtime',JSON.stringify({runtime:state.runtime,model:state.model}))}catch{}controls();paintConversation();trace('Selected '+by());return}
  if(el.id==='jump'){jumpSection(el.value);el.value=''}
  if(el.id==='kind'||el.id==='outcome')state.drafts[state.stack.at(-1).id][el.id]=el.value;
  if(el.id==='range'){state.range=el.value;drawer()}
  if(el.id==='theme'){state.theme=el.value;document.body.classList.toggle('light',el.value==='Light')}
  if(el.id==='snapshot')state.snapshot=el.value;
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='draftbody'){state.drafts[state.stack.at(-1).id].body=el.value;document.querySelector('[data-act=approve]').disabled=!el.value.trim()}
  if(el.id==='question')state.composers[askContext().key]=el.value;
  if(el.id==='search'){state.search=el.value;$('#catalog').innerHTML=catalogItems()}
});
$('#ask-launch').addEventListener('click',e=>{
  e.preventDefault();
  if(pinnedAsk){
    $('#ask-popout').hidePopover();pinnedAsk=null;document.body.classList.remove('ask-pinned');
    $('#ask-launch').setAttribute('aria-expanded','false');
    $('#question').value=state.composers[contextKey()]||'';
    const detail=$('dialog');if(detail.open&&!detail.matches(':modal')){detail.close();detail.showModal()}
  }
  else openAsk();
});
new ResizeObserver(()=>document.body.style.setProperty('--ask-height',$('#ask-popout').offsetHeight+'px')).observe($('#ask-popout'));
new ResizeObserver(entries=>document.body.style.setProperty('--ask-header-height',entries[0].target.offsetHeight+'px')).observe(document.querySelector('body>header'));
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&$('dialog').open&&!$('dialog').matches(':modal')&&!document.querySelector('[data-open-telemetry][aria-expanded=true]'))closePanel();
});
$('#composer').onsubmit=e=>{e.preventDefault();askQuestion($('#question').value)};
$('dialog').addEventListener('close',()=>{if($('dialog').open)return;document.body.append($('#backend-feed'));state.stack=[];delete $('dialog').dataset.customer;applyPalette()});
for(const tab of document.querySelectorAll('header nav [data-page]')){
  tab.insertAdjacentHTML('afterbegin',glyph(({Today:'brief','Ask My Data':'ask',Analyze:'pipeline'})[tab.dataset.page]));
}
document.querySelector('[data-open-telemetry]').insertAdjacentHTML('afterbegin',glyph('pipeline'));
document.querySelector('[data-act=backend]').insertAdjacentHTML('afterbegin',glyph('signals'));
document.querySelector('[data-act=voice]').innerHTML=glyph('mic');
render();

if(location.hash==='#visual-research'){
  state.page='Ask My Data';render();
  const research=document.querySelector('horizon-visuals');
  if(research?.shadowRoot){research.shadowRoot.querySelector('details').open=true;research.scrollIntoView({block:'center'})}
}

const menuToggle=document.querySelector('.workspace-toggle');
const workspaceNav=document.querySelector('#workspace-nav');
function workspaceMenu(open){
  workspaceNav.classList.toggle('expanded',open);
  menuToggle.setAttribute('aria-expanded',String(open));menuToggle.setAttribute('aria-label',open?'Close workspace navigation':'Open workspace navigation');
}
menuToggle.addEventListener('click',()=>workspaceMenu(menuToggle.getAttribute('aria-expanded')!=='true'));
document.addEventListener('click',e=>{if(!menuToggle.contains(e.target))workspaceMenu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menuToggle.getAttribute('aria-expanded')==='true'){workspaceMenu(false);menuToggle.focus()}});
