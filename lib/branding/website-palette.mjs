// Read public HTTPS styles as text. Pin each connection to a checked address, including redirects.
import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {BlockList} from 'node:net';
const blocked=new BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])blocked.addSubnet(address,prefix);
async function read(url,signal,hops=0){
  if(url.protocol!=='https:'||url.port||url.username||url.password||! /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname))throw Error('Invalid website');
  const addresses=await lookup(url.hostname,{family:4,all:true});
  if(!addresses.length||addresses.some(a=>blocked.check(a.address)))throw Error('Invalid address');
  const result=await new Promise((resolve,reject)=>{
    const req=https.get(url,{signal,agent:false,family:4,lookup:(_host,options,cb)=>options.all?cb(null,addresses):cb(null,addresses[0].address,4),headers:{'accept-encoding':'identity','user-agent':'Mozilla/5.0 (compatible; HorizonPalette/1.0)'}},res=>{
      res.on('error',reject);
      if(res.statusCode>=300&&res.statusCode<400&&res.headers.location){resolve({redirect:res.headers.location});res.destroy();return}
      if(res.statusCode!==200){reject(Error('Page unavailable'));res.destroy();return}
      const chunks=[];let bytes=0;
      res.on('data',chunk=>{bytes+=chunk.length;if(bytes>2_000_000){res.destroy(Error('Page too large'));return}chunks.push(chunk)});
      res.on('end',()=>resolve({url,text:Buffer.concat(chunks).toString()}));
    });
    req.on('error',reject);
  });
  if(!result.redirect)return result;
  if(hops>=4)throw Error('Too many redirects');
  return read(new URL(result.redirect,url),signal,hops+1);
}
function attr(tag,name){return tag.match(new RegExp('\\s'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))','i'))?.slice(1).find(Boolean)||''}
function colorsIn(css){
  const counts=new Map();
  for(const m of css.matchAll(/#([\da-f]{3,8})\b|\brgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)\s*\)/gi)){
    let hex=m[1]?.toLowerCase();
    if(hex){if(hex.length===3)hex=[...hex].map(c=>c+c).join('');if(hex.length!==6)continue}
    else hex=m.slice(2,5).map(n=>Math.min(255,Number(n)).toString(16).padStart(2,'0')).join('');
    counts.set('#'+hex,(counts.get('#'+hex)||0)+1);
  }
  const colors=[];
  for(const [hex] of [...counts].sort((a,b)=>b[1]-a[1])){
    if(colors.every(c=>[1,3,5].reduce((s,i)=>s+(parseInt(c.slice(i,i+2),16)-parseInt(hex.slice(i,i+2),16))**2,0)>32**2))colors.push(hex);
    if(colors.length===18)break;
  }
  return colors;
}
export async function websitePalette(site){
  const signal=AbortSignal.timeout(9500);
  const page=await read(new URL('https://'+site),signal);
  const html=page.text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
  const styles=[...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m=>m[1]);
  for(const tag of html.match(/<[a-z][^>]{0,12000}>/gi)||[]){
    if(/\sstyle\s*=/i.test(tag))styles.push(attr(tag,'style'));
    if(attr(tag,'name').toLowerCase()==='theme-color')styles.push(attr(tag,'content'));
  }
  const sheets=(html.match(/<link\b[^>]+>/gi)||[]).filter(t=>attr(t,'rel').toLowerCase().split(/\s+/).includes('stylesheet')).map(t=>attr(t,'href')).filter(Boolean);
  const fetched=await Promise.allSettled([...new Set(sheets)].slice(0,5).map(s=>read(new URL(s.replaceAll('&amp;','&'),page.url),signal)));
  for(const sheet of fetched)if(sheet.status==='fulfilled')styles.push(sheet.value.text);
  const declarations=styles.join(';').replace(/\/\*[\s\S]*?\*\//g,'').replace(/url\([^)]*\)/gi,'').replace(/[^{};]*\{/g,';');
  return {colors:colorsIn(declarations),stylesheets:fetched.filter(s=>s.status==='fulfilled').length};
}
