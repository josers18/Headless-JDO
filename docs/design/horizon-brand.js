// Standalone design preferences. The catalog shares its tokens with the application.
const brandKey='horizon.design.preferences.v2';
const baseThemes=[{id:'observatory-dark',name:'Observatory dark',mode:'dark'},{id:'observatory-light',name:'Observatory light',mode:'light'}];
let prefs={active:'observatory-dark',disabled:[],brands:[]};
try{const saved=JSON.parse(localStorage.getItem(brandKey));if(saved&&Array.isArray(saved.brands)&&Array.isArray(saved.disabled))prefs=saved}catch{}
let extraction=null;
let themeTab=prefs.brands.some(t=>t.id===prefs.active)?'custom':'presets';
function savePreferences(){try{localStorage.setItem(brandKey,JSON.stringify(prefs))}catch{toast('Browser storage is unavailable. Preferences apply to this session.')}}
function paletteList(){return [...baseThemes,...horizonPalettes,...prefs.brands]}
function mixHex(base,tint,weight){
  const rgb=[1,3,5].map(i=>Math.round(parseInt(base.slice(i,i+2),16)*(1-weight)+parseInt(tint.slice(i,i+2),16)*weight));
  return '#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join('');
}
function brandSurfaces(accent,mode){
  const dark=mode==='dark';
  return {bg:mixHex(dark?'#101216':'#ffffff',accent,dark?.09:.045),
    surface:mixHex(dark?'#202329':'#ffffff',accent,dark?.12:.025)};
}
function luminance(hex){
  const linear=[1,3,5].map(i=>{
    const channel=parseInt(hex.slice(i,i+2),16)/255;
    return channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4;
  });
  return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];
}
function readableAccent(accent,backgrounds,dark){
  // Retain the hue and choose the first tint that is legible on each surface.
  const target=dark?'#eff3f8':'#141a20';
  const start=mixHex(accent,dark?'#bfc8d2':'#596371',.24);
  for(let step=0;step<=20;step++){
    const candidate=mixHex(start,target,step/20);
    const fg=luminance(candidate);
    if(backgrounds.every(bg=>{
      const surface=luminance(bg);
      return (Math.max(fg,surface)+.05)/(Math.min(fg,surface)+.05)>=5;
    }))return candidate;
  }
  return target;
}
const colorRoles={
  paper:'Page background',surface:'Cards and dialogs',chrome:'Header', 'rail-bg':'Side navigation','active-bg':'Selected navigation',
  ink:'Primary text',muted:'Secondary text',rule:'Dividers and borders',violet:'Accent and focus',
  'brand-link':'Links and profile names','brand-action':'Primary buttons','brand-on-action':'Button text',
  'brand-secondary':'Secondary brand accent','brand-series':'Chart series',jade:'Positive signals',gold:'Attention signals'
};
function describeSwatch(hex){
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
  const max=Math.max(r,g,b),spread=max-Math.min(r,g,b);
  const sector=!spread?0:max===r?(g-b)/spread:max===g?2+(b-r)/spread:4+(r-g)/spread;
  return {hex,hue:(sector*60+360)%360,chroma:spread,light:luminance(hex)};
}
function hueDistance(a,b){return Math.abs((a-b+540)%360-180)}
function brandAccent(website,iconColors){
  const ranked=website.map(describeSwatch);
  const chromatic=ranked.filter(s=>s.chroma>.17);
  const logo=iconColors.map(describeSwatch).find(s=>s.chroma>.17);
  if(logo&&chromatic.length){
    // Prefer a frequently used site color in the same family as the logo.
    return (chromatic.find(s=>hueDistance(s.hue,logo.hue)<24)||chromatic[0]).hex;
  }
  return chromatic[0]?.hex||logo?.hex||ranked.find(s=>s.light>.08&&s.light<.6)?.hex||website[0]||iconColors[0]||'#8872b5';
}
function secondaryBrand(primary,swatches,iconColors){
  const distinct=s=>s.chroma>.18&&hueDistance(s.hue,primary.hue)>=35;
  const candidates=swatches.filter(distinct);
  // A hue present in both the logo and the stylesheet is stronger evidence
  // of a brand color than an isolated warning or success declaration.
  for(const mark of iconColors.map(describeSwatch).filter(distinct)){
    const match=candidates.find(s=>hueDistance(s.hue,mark.hue)<20);
    if(match)return match.hex;
    if(!swatches.length)return mark.hex;
  }
  return candidates[0]?.hex||iconColors.map(describeSwatch).find(distinct)?.hex;
}
function contrast(a,b){
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
function legible(color,backgrounds,ratio){
  const minimum=c=>Math.min(...backgrounds.map(bg=>contrast(c,bg)));
  if(minimum(color)>=ratio)return color;
  const target=minimum('#ffffff')>minimum('#000000')?'#ffffff':'#000000';
  for(let n=1;n<=24;n++){
    const candidate=mixHex(color,target,n/24);
    if(minimum(candidate)>=ratio)return candidate;
  }
  return target;
}
function roleValues(t){
  const dark=t.mode==='dark',over=t.roles||{},base=brandSurfaces(t.accent,t.mode);
  const paper=over.paper||t.bg||base.bg,surface=over.surface||t.surface||base.surface;
  const chrome=over.chrome||mixHex(surface,t.accent,.045),rail=over['rail-bg']||mixHex(paper,t.accent,.045);
  const selected=over['active-bg']||mixHex(surface,t.accent,dark?.16:.09);
  const grounds=[paper,surface,chrome,rail,selected];
  const swatches=(t.websiteColors?.length?t.websiteColors:t.colors||[]).map(describeSwatch);
  const brand=describeSwatch(t.accent);
  const family=swatches.filter(s=>s.chroma>.10&&hueDistance(s.hue,brand.hue)<35);
  function textTone(seed){
    const neutral=swatches.find(s=>s.chroma<.11&&contrast(s.hex,surface)>=10);
    return legible(t.ink||neutral?.hex||seed,grounds,7);
  }
  const ink=over.ink||textTone(dark?'#eff1f4':'#202329');
  const readableFamily=family.map(s=>({hex:s.hex,ratio:Math.min(...grounds.map(bg=>contrast(s.hex,bg)))})).filter(s=>s.ratio>=4.5);
  const linkContrast=dark?6:7.5;
  const link=readableFamily.sort((a,b)=>Math.abs(a.ratio-linkContrast)-Math.abs(b.ratio-linkContrast))[0]?.hex||t.accent;
  const secondary=secondaryBrand(brand,swatches,t.iconColors||[]);
  const secondaryAccent=over['brand-secondary']||legible(secondary||mixHex(t.accent,ink,.32),grounds,3);
  const semantic=(hue,range,fallback)=>legible(swatches.find(s=>s.chroma>.20&&hueDistance(s.hue,hue)<=range)?.hex||fallback,grounds,4.5);
  const action=over['brand-action']||legible(t.accent,grounds,3);
  return {paper,surface,chrome,'rail-bg':rail,'active-bg':selected,ink,
    muted:legible(mixHex(surface,ink,.64),grounds,4.5),rule:mixHex(surface,ink,.21),
    violet:legible(mixHex(t.accent,ink,.22),grounds,4.5),'brand-link':legible(link,grounds,4.5),
    'brand-action':action,'brand-on-action':legible(contrast('#111419',action)>contrast('#ffffff',action)?'#111419':'#ffffff',[action],4.5),
    'brand-secondary':secondaryAccent,'brand-series':legible(secondaryAccent,grounds,3),
    jade:semantic(143,42,'#538771'),gold:semantic(39,24,'#ac8249'),...over};
}
function roleEditor(t,kind){
  const roles=roleValues(t),groups=[['Website',t.websiteColors||[]],['Brand / favicon',t.colors||[]],['Horizon defaults',Object.values(roleValues({...t,roles:{}}))]];
  const seen=new Set(),choices=groups.map(([name,colors])=>[name,colors.filter(c=>/^#[a-f0-9]{6}$/i.test(c)&&!seen.has(c)&&seen.add(c))]);
  return '<div class="role-editor" data-editor="'+kind+'"><h3>Component colors</h3>'+Object.entries(colorRoles).map(([key,name])=>{
    const value=roles[key],manual=Object.hasOwn(t.roles||{},key);
    return '<div class="role-row"><label for="'+kind+'-'+key+'">'+name+'</label><input type="color" aria-label="Custom color for '+name+'" data-role-key="'+key+'" value="'+value+'"><select id="'+kind+'-'+key+'" data-role-key="'+key+'"><option value="auto" '+(manual?'':'selected')+'>Auto'+(manual?'':' · '+value.toUpperCase())+'</option>'+(!seen.has(value)&&manual?'<option selected>'+value+'</option>':'')+choices.filter(([,cs])=>cs.length).map(([group,cs])=>'<optgroup label="'+group+'">'+cs.map(c=>'<option value="'+c+'" '+(manual&&c===value?'selected':'')+'>'+c.toUpperCase()+'</option>').join('')+'</optgroup>').join('')+'</select></div>';
  }).join('')+'</div>';
}
async function brandRequest(operation,site,url,options,format){
  const traceId=crypto.randomUUID(),started=new Date().toISOString(),start=performance.now();
  const report=(status,httpStatus,elapsed)=>document.dispatchEvent(new CustomEvent('horizon-brand-request',{detail:{traceId,started,site,operation,status,httpStatus,elapsed}}));
  report('Running');
  let response;
  try{
    response=await fetch(url,options);
    if(!response.ok)throw Error('Branding request failed');
    const data=await response[format]();
    report('Completed',response.status,Math.round(performance.now()-start));return data;
  }catch(e){report('Error',response?.status,Math.round(performance.now()-start));throw e}
}
async function fetchWebsiteColors(host){
  try{
    const data=await brandRequest('Read website colors',host,'/api/brand/palette?site='+encodeURIComponent(host),{signal:AbortSignal.timeout(11000)},'json');
    return data.colors.filter(c=>/^#[a-f0-9]{6}$/i.test(c));
  }catch{}
  return [];
}
function brandIdentity(current){
  return prefs.labels?.[current.id]||{name:current.brandName||'Cumulus Bank',show:true};
}
function applyPalette(preview){
  const activeClient=document.querySelector('dialog[open]')?.dataset.customer;
  const active=preview||prefs.brands.find(t=>activeClient&&t.customer===activeClient)?.id||prefs.active;
  const current=paletteList().find(t=>t.id===active&&!prefs.disabled.includes(t.id))||baseThemes[0];
  const body=document.body;
  body.classList.toggle('light',current.mode==='light');
  document.documentElement.style.colorScheme=current.mode;
  document.documentElement.dataset.theme=current.id;
  for(const token of Object.keys(colorRoles))body.style.removeProperty('--'+token);
  if(current.bg){
    for(const [token,css,value] of [['paper','bg',current.bg],['surface','surface',current.surface],['violet','accent',current.accent],['ink','text',current.ink||(current.mode==='light'?'#202332':'#f2f3f7')],['muted','text-muted',current.mode==='light'?'#515467':'#bfc2cd'],['rule','border',current.mode==='light'?'#cfcfd7':'#444452']])
      body.style.setProperty('--'+token,'var(--hz-'+css+', '+value+')');
  }
  let paper=current.bg,surface=current.surface;
  if(current.brandName){
    const generated=brandSurfaces(current.accent,current.mode);
    // Older saved brands used the original preview colors until manually edited.
    const oldBase=current.mode==='dark'?['#191b29','#232637']:['#f5f3f8','#ffffff'];
    const dark=current.mode==='dark';
    const oldAuto=[mixHex(dark?'#101216':'#ffffff',current.accent,dark?.22:.085),mixHex(dark?'#202329':'#ffffff',current.accent,dark?.25:.035)];
    paper=(current.bg===oldAuto[0]||(!current.structural&&current.bg===oldBase[0]))?generated.bg:current.bg;
    surface=(current.surface===oldAuto[1]||(!current.structural&&current.surface===oldBase[1]))?generated.surface:current.surface;
    body.style.setProperty('--paper',paper);body.style.setProperty('--surface',surface);
  }
  if(current.accent){
    const chrome=mixHex(surface,current.accent,.06);
    const readable=readableAccent(current.accent,[paper,surface,chrome,mixHex(surface,current.accent,.13)],current.mode==='dark');
    body.style.setProperty('--violet',readable);
  }
  if(current.brandName)for(const [key,value] of Object.entries(roleValues({...current,bg:paper,surface})))body.style.setProperty('--'+key,value);
  const identity=brandIdentity(current);
  const bank=document.querySelector('.bank');bank.replaceChildren();bank.setAttribute('aria-label',identity.name);
  const mark=document.createElement('span');mark.className='customer-mark';bank.append(mark);
  if(current.logo){const img=new Image(42,42);img.src=current.logo;img.alt=identity.show?'':identity.name;mark.append(img)}
  else mark.textContent=identity.name.split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join('').toUpperCase();
  if(identity.show){const label=document.createElement('span');label.className='customer-label';label.textContent=identity.name;bank.append(label)}
  document.dispatchEvent(new Event('horizon-theme-change'));
  let icon=document.querySelector('link[rel="icon"]');if(!icon){icon=document.createElement('link');icon.rel='icon';document.head.append(icon)}
  if(current.logo){icon.href=current.logo}else icon.removeAttribute('href');
}
function paletteTiles(themes){
  return '<div class="theme-tiles">'+themes.map(t=>{
    const dark=t.mode==='dark';
    const bg=t.bg||(dark?'#191b29':'#f5f3f8'),surface=t.surface||(dark?'#232637':'#ffffff'),accent=t.accent||(dark?'#d4bdf0':'#67438a');
    const active=t.id===prefs.active;
    return '<button class="theme-tile" data-theme-id="'+esc(t.id)+'" aria-pressed="'+active+'" style="--tile-bg:'+bg+';--tile-panel:'+surface+';--tile-accent:'+accent+'"><span class="tile-page" aria-hidden="true"><i></i><b></b><em></em></span><span class="tile-caption">'+esc(t.name)+(active?' <span aria-label="Selected">✓</span>':'')+'</span></button>';
  }).join('')+'</div>';
}
function colorChoices(colors,current,attribute){
  return colors.map(color=>'<button class="color-choice" '+attribute+'="'+color+'" aria-label="Use '+color+'" aria-pressed="'+(color.toLowerCase()===current.toLowerCase())+'"><i style="background:'+color+'"></i>'+color.toUpperCase()+'</button>').join('');
}
function sampledColors(canvas){
  const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  const bins=new Map();
  for(let i=0;i<pixels.length;i+=4){
    const rgb=[pixels[i],pixels[i+1],pixels[i+2]];
    if(pixels[i+3]<160||Math.max(...rgb)-Math.min(...rgb)<24)continue;
    const color='#'+rgb.map(v=>(Math.round(v/17)*17).toString(16).padStart(2,'0')).join('');
    bins.set(color,(bins.get(color)||0)+1);
  }
  // Keep visually distinct colors so a small secondary mark survives dominant-color gradients.
  const distinct=[];
  for(const [color] of [...bins].sort((a,b)=>b[1]-a[1])){
    const similar=distinct.some(c=>[1,3,5].reduce((n,i)=>n+(parseInt(c.slice(i,i+2),16)-parseInt(color.slice(i,i+2),16))**2,0)<60**2);
    if(!similar)distinct.push(color);
    if(distinct.length===6)break;
  }
  return distinct;
}
async function restoreSwatches(t){
  if(!t||Array.isArray(t.colors))return;
  let recovered=[];
  if(t.logo){
    try{
      const img=new Image();img.src=t.logo;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=canvas.height=64;canvas.getContext('2d').drawImage(img,0,0,64,64);
      recovered=sampledColors(canvas);
    }catch{/* Keep the stored accent available if a legacy favicon cannot decode. */}
  }
  t.colors=[...new Set([t.accent,...recovered])];savePreferences();
  const target=document.querySelector('#saved-swatches');
  if(target?.dataset.brand===t.id)target.innerHTML=colorChoices(t.colors,t.accent,'data-saved-color');
}
function themeSettings(){
  const active=paletteList().find(t=>t.id===prefs.active)||baseThemes[0];
  const identity=brandIdentity(active);
  const tabs='<div class="theme-tabs" role="group" aria-label="Theme library">'+['presets','custom'].map(tab=>'<button data-theme-tab="'+tab+'" aria-pressed="'+(tab===themeTab)+'">'+(tab==='presets'?'Presets':'Custom')+'</button>').join('')+'</div>';
  const display='<details><summary>Display name</summary><label class="field">Display name<input id="identity-name" maxlength="64" value="'+esc(identity.name)+'"></label><label><input type="checkbox" id="identity-visible" '+(identity.show?'checked':'')+'> Show display name beside logo</label></details>';
  if(themeTab==='presets'){
    const families=[...new Set(horizonPalettes.map(t=>t.family))];
    const groups=families.map(f=>{
      const themes=horizonPalettes.filter(t=>t.family===f&&!prefs.disabled.includes(t.id));
      return themes.length?'<h3>'+esc(f)+'</h3>'+paletteTiles(themes):'';
    }).join('');
    return tabs+'<h3>Defaults</h3>'+paletteTiles(baseThemes)+groups+'<details><summary>Manage preset visibility</summary><div class="palette-library">'+horizonPalettes.map(t=>'<label><input type="checkbox" data-enable="'+esc(t.id)+'" '+(!prefs.disabled.includes(t.id)?'checked':'')+'><i style="background:'+t.accent+'"></i>'+esc(t.name)+'</label>').join('')+'</div></details>'+display;
  }
  const selected=prefs.brands.find(t=>t.id===prefs.active);
  if(selected&&!selected.colors)queueMicrotask(()=>restoreSwatches(selected));
  const accents=selected?'<h3>'+esc(selected.name)+' accents</h3><div class="color-choices" id="saved-swatches" data-brand="'+esc(selected.id)+'">'+colorChoices(selected.colors||[selected.accent],selected.accent,'data-saved-color')+'</div>':'';
  return tabs+'<h3>Saved customer themes</h3>'+(prefs.brands.length?paletteTiles(prefs.brands):'<p class="sub">Extract a website palette to create your first customer theme.</p>')+accents+(selected?button('Refresh website colors','refreshcolors')+'<span id="refresh-status" role="status"></span>'+roleEditor(selected,'saved'):'')+display+
    '<h3>Create a customer theme</h3><label class="field">Customer website<input type="url" id="brand-site" placeholder="https://customer.com"></label>'+button('Extract branding','extractbrand')+'<p class="sub" role="status" id="brand-status"></p><div id="brand-editor"></div>';
}
async function extractBrand(){
  const field=document.querySelector('#brand-site'),status=document.querySelector('#brand-status'),editor=document.querySelector('#brand-editor');
  editor.replaceChildren();extraction=null;
  let site;
  try{const raw=field.value.trim();site=new URL(raw.includes('://')?raw:'https://'+raw);if(!['https:','http:'].includes(site.protocol)||!site.hostname.includes('.')||site.username||site.password)throw Error()}catch{status.textContent='Enter a public customer website.';return}
  const submit=document.querySelector('[data-act=extractbrand]');submit.disabled=true;status.textContent='Reading the website styles and favicon…';
  const websiteRequest=fetchWebsiteColors(site.hostname);
  let accent='#8872b5',logo='',colors=[];
  try{
    const endpoint=location.protocol==='file:'?'https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&size=128&fallback_opts=TYPE,SIZE,URL&url='+encodeURIComponent(site.origin):'/api/brand/favicon?site='+encodeURIComponent(site.hostname);
    const icon=await brandRequest('Read website favicon',site.hostname,endpoint,{signal:AbortSignal.timeout(12000),credentials:'omit'},'blob');
    const image=await createImageBitmap(icon);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=64;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,64,64);image.close();logo=canvas.toDataURL('image/png');
    colors=sampledColors(canvas);accent=colors[0]||accent;
  }catch{/* Manual refinement remains available if the website has no retrievable icon. */}
  const websiteColors=await websiteRequest;
  const iconColors=colors;
  colors=[...new Set([...websiteColors,...iconColors])];
  accent=brandAccent(websiteColors,iconColors);
  if(!editor.isConnected)return;
  submit.disabled=false;extraction={logo,colors,iconColors,websiteColors,site:site.hostname,accent,mode:'dark',roles:{}};
  status.textContent=websiteColors.length?websiteColors.length+' distinct website colors found.': 'No website colors available. Use the brand colors and Horizon defaults below.';
  editor.innerHTML=(logo?'<img width="40" height="40" alt="Extracted favicon" src="'+logo+'">':'')+'<label class="field">Customer name<input id="brand-name" value="'+esc(site.hostname)+'"></label><label class="field">Base appearance<select id="brand-mode"><option>Dark</option><option>Light</option></select></label><label class="field">Accent<input type="color" id="brand-accent" value="'+accent+'"></label>'+'<div class="color-choices">'+colorChoices(colors,accent,'data-color')+'</div>'+roleEditor(extraction,'draft')+'<label class="field">Apply when this profile opens<select id="brand-customer"><option value="">Use workspace palette</option>'+Object.entries(profiles).map(([id,c])=>'<option value="'+id+'">'+esc(c.name)+'</option>').join('')+'</select></label><div class="actions">'+button('Save customer theme','savebrand','','primary')+'</div>';
}
document.addEventListener('pointerover',e=>{
  const tile=e.target.closest('[data-theme-id]');
  if(tile&&e.pointerType==='mouse'&&!tile.contains(e.relatedTarget))applyPalette(tile.dataset.themeId);
});
document.addEventListener('pointerout',e=>{
  const tile=e.target.closest('[data-theme-id]');
  if(tile&&e.pointerType==='mouse'&&!tile.contains(e.relatedTarget))applyPalette();
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.id==='identity-name'||el.id==='identity-visible'){
    prefs.labels??={};const name=document.querySelector('#identity-name').value.trim();
    prefs.labels[prefs.active]={name:name||'Cumulus Bank',show:document.querySelector('#identity-visible').checked};savePreferences();applyPalette();
  }
  if(el.id==='brand-mode'||el.id==='brand-accent'){
    const mode=document.querySelector('#brand-mode').value.toLowerCase();
    extraction.mode=mode;if(el.id==='brand-accent')extraction.customAccent=true;extraction.accent=document.querySelector('#brand-accent').value;
    document.querySelector('[data-editor="draft"]').outerHTML=roleEditor(extraction,'draft');
  }
  if(el.dataset.roleKey){
    const panel=el.closest('[data-editor]'),saved=panel.dataset.editor==='saved',t=saved?prefs.brands.find(x=>x.id===prefs.active):extraction;
    t.roles??={};if(el.value==='auto')delete t.roles[el.dataset.roleKey];else t.roles[el.dataset.roleKey]=el.value;
    if(saved){savePreferences();applyPalette()}
    panel.outerHTML=roleEditor(t,saved?'saved':'draft');
    document.getElementById((saved?'saved':'draft')+'-'+el.dataset.roleKey).focus({preventScroll:true});
  }
  if(el.dataset.enable){
    const id=el.dataset.enable;prefs.disabled=prefs.disabled.filter(x=>x!==id);
    if(!el.checked){prefs.disabled.push(id);if(prefs.active===id)prefs.active=baseThemes[0].id}
    savePreferences();applyPalette();drawer();document.querySelector('.palette-library').closest('details').open=true;
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.themeTab){themeTab=b.dataset.themeTab;drawer();document.querySelector('[data-theme-tab="'+themeTab+'"]').focus({preventScroll:true});return}
  if(b.dataset.themeId){
    const scroll=document.querySelector('dialog').scrollTop; prefs.active=b.dataset.themeId;savePreferences();applyPalette();drawer();document.querySelector('dialog').scrollTop=scroll;document.querySelector('[data-theme-id="'+prefs.active+'"]')?.focus({preventScroll:true});return;
  }
  if(b.dataset.act==='refreshcolors'){
    const t=prefs.brands.find(x=>x.id===prefs.active);b.disabled=true;
    const status=document.querySelector('#refresh-status');status.textContent=' Reading website…';
    fetchWebsiteColors(t.site||t.id.replace(/^customer-/,'').replace(/-(dark|light)$/,'')).then(colors=>{
      if(colors.length){
        const previous=brandSurfaces(t.accent,t.mode);
        t.iconColors??=(t.colors||[]).filter(c=>!(t.websiteColors||[]).includes(c));
        if(!t.customAccent)t.accent=brandAccent(colors,t.iconColors);
        const next=brandSurfaces(t.accent,t.mode);
        if(t.bg===previous.bg)t.bg=next.bg;
        if(t.surface===previous.surface)t.surface=next.surface;
        t.websiteColors=colors;t.colors=[...new Set([t.accent,...colors,...t.iconColors])];savePreferences();applyPalette();
        if(b.isConnected){drawer();document.querySelector('#refresh-status').textContent=' Component colors updated from '+colors.length+' website colors.'}
      }
      else if(b.isConnected){status.textContent=' No website colors available.';b.disabled=false}
    });return;
  }
  if(b.dataset.savedColor){
    const t=prefs.brands.find(t=>t.id===prefs.active);if(!t)return;
    const old=brandSurfaces(t.accent,t.mode),next=brandSurfaces(b.dataset.savedColor,t.mode);
    if(t.surface===old.surface)t.surface=next.surface;
    if(t.bg===old.bg)t.bg=next.bg;
    t.customAccent=true;t.accent=b.dataset.savedColor;savePreferences();applyPalette();
    for(const chip of b.parentElement.querySelectorAll('button'))chip.setAttribute('aria-pressed',String(chip===b));
    document.querySelector('[data-editor="saved"]').outerHTML=roleEditor(t,'saved');
    const tile=document.querySelector('[data-theme-id="'+t.id+'"]');
    if(tile){tile.style.setProperty('--tile-accent',t.accent);tile.style.setProperty('--tile-panel',t.surface);tile.style.setProperty('--tile-bg',t.bg)}
    return;
  }
  if(b.dataset.act==='extractbrand')void extractBrand();
  if(b.dataset.color){for(const chip of b.parentElement.querySelectorAll('button'))chip.setAttribute('aria-pressed',String(chip===b));const picker=document.querySelector('#brand-accent');picker.value=b.dataset.color;picker.dispatchEvent(new Event('change',{bubbles:true}))}
  if(b.dataset.act==='savebrand'&&extraction){
    const mode=document.querySelector('#brand-mode').value.toLowerCase(),name=document.querySelector('#brand-name').value.trim()||extraction.site;
    const id='customer-'+extraction.site+'-'+mode;
    const brand={id,name,brandName:name,structural:true,mode,colors:[...new Set([document.querySelector('#brand-accent').value,...extraction.colors])],logo:extraction.logo,iconColors:extraction.iconColors,customAccent:!!extraction.customAccent,accent:document.querySelector('#brand-accent').value,...brandSurfaces(extraction.accent,mode),site:extraction.site,websiteColors:extraction.websiteColors,roles:extraction.roles,customer:document.querySelector('#brand-customer').value};
    if(brand.customer)for(const t of prefs.brands)if(t.customer===brand.customer)t.customer='';
    prefs.brands=prefs.brands.filter(t=>t.id!==id).concat(brand);prefs.active=id;savePreferences();applyPalette();drawer();
  }
});
applyPalette();
