// Run locally with node scripts/preview-horizon.mjs. Serve only design assets.
import http from 'node:http';
import {previewAsk} from './preview-ask.mjs';
import {websitePalette} from './website-palette.mjs';
import {readFile} from 'node:fs/promises';
import {require as tsRequire} from 'tsx/cjs/api';
const {researchOperation,datasetDrilldown,decodeResearchResult}=tsRequire('../lib/mcp/visualResearch.ts',import.meta.url);
const bridge='http://[::1]:5173/api';
const streams=new Map();
function openStream(req,res,channel){
  if(req.headers.host!=='127.0.0.1:4391'||req.headers['sec-fetch-site']==='cross-site'||!/^[a-f0-9-]{36}$/.test(channel)){res.writeHead(403).end();return}
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
  res.write(': connected\n\n');streams.set(channel,res);
  const keepAlive=setInterval(()=>res.write(': heartbeat\n\n'),20000);
  res.on('close',()=>{clearInterval(keepAlive);if(streams.get(channel)===res)streams.delete(channel)});
}
async function observed(req,source,title,fields,work){
  const stream=streams.get(req.headers['x-horizon-channel']);
  if(!stream)return work();
  const id=crypto.randomUUID(),started=Date.now();
  const publish=status=>{if(!stream.destroyed)stream.write('data: '+JSON.stringify({id,started,source,title,status,elapsed:Date.now()-started,fields})+'\n\n')};
  publish('Running');
  try{const value=await work();publish(value?.ok===false||value?.result?.isError?'Error':'Completed');return value}
  catch(error){publish('Error');throw error}
}
async function research(req,res){
  if(req.headers.host!=='127.0.0.1:4391'||req.headers.origin!=='http://127.0.0.1:4391'){res.writeHead(403).end();return}
  let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>160000){res.writeHead(413).end();return}}
  const {op,id='',question='',query,field=''}=JSON.parse(raw);
  const operation=researchOperation(op,id,question,query);
  const start=performance.now();
  const orgs=await observed(req,'Backend HTTP','Read connected orgs',{path:'/api/orgs'},async()=>(await fetch(bridge+'/orgs',{signal:AbortSignal.timeout(3000)})).json());
  const org=orgs.orgs.find(item=>item.myDomain==='https://storm-16a17dc388fbe6.demo.my.salesforce.com');
  if(!org)throw Error('Matching org unavailable');
  if(op==='dataset-fields'||op==='dataset-breakdown'){
    let lastTool;
    const data=await datasetDrilldown(async(name,args)=>{
      lastTool=name;
      const result=await observed(req,'MCP',name,{server:operation.url},async()=>{
        const response=await fetch(bridge+'/mcp/call',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orgId:org.id,url:operation.url,name,arguments:args}),signal:AbortSignal.timeout(65000)});
        if(!response.ok)throw Error('CRM Analytics unavailable.');
        return (await response.json()).result;
      });
      if(result.isError)throw Error('CRM Analytics read failed.');
      return decodeResearchResult(result);
    },id,op==='dataset-breakdown'?field:undefined);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({server:operation.url,tool:lastTool,result:{structuredContent:data}}));return;
  }
  const upstreamStart=performance.now();
  const {upstream,body}=await observed(req,'MCP',operation.name,{server:operation.url,arguments:operation.args},async()=>{
    const upstream=await fetch(bridge+(op==='widget-query'?'/mcp/app-call':'/mcp/call'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orgId:org.id,url:operation.url,name:operation.name,arguments:operation.args}),signal:AbortSignal.timeout(70000)});
    const body=await upstream.json();return {upstream,body,ok:upstream.ok,result:body.result};
  });
  const telemetry={orgLookupMs:Math.round(upstreamStart-start),bridgeRoundTripMs:Math.round(performance.now()-upstreamStart)};
  res.writeHead(upstream.ok?200:502,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({tool:operation.name,args:operation.args,server:operation.url,telemetry,...(upstream.ok?{result:body.result,html:body.ui?.html||''}:{error:'The org could not complete this read.'})}));
}
const design=new URL('../docs/design/',import.meta.url);
const assets=new Set(['horizon.html','observatory.css','observatory.js','horizon-brand.js','horizon-palettes.js','compare.html','earlier-studies.html','directions.css','daybook.png','dispatch.png','observatory.png','harbor-mill.jpg']);
const mime={html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',jpg:'image/jpeg'};
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/api/preview-ask'&&req.method==='POST'){await previewAsk(req,res);return}
    if(url.pathname==='/api/activity'&&req.method==='GET'){openStream(req,res,url.searchParams.get('channel')||'');return}
    if(url.pathname==='/api/visual-research'&&req.method==='POST'){await research(req,res);return}
    if(req.method!=='GET'){res.writeHead(405).end();return}
    if(url.pathname==='/api/brand/palette'){
      const site=url.searchParams.get('site')||'';
      if(req.headers.host!=='127.0.0.1:4391'||req.headers['sec-fetch-site']==='cross-site'||!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(site)){res.writeHead(400).end();return}
      const palette=await observed(req,'Branding service','Scan website styles',{site},()=>websitePalette(site));
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'private, max-age=300'}).end(JSON.stringify(palette));return;
    }
    if(url.pathname==='/api/brand/favicon'){
      const site=url.searchParams.get('site')||'';
      if(!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(site)){res.writeHead(400).end();return}
      const endpoint=new URL('https://t0.gstatic.com/faviconV2');
      endpoint.search=new URLSearchParams({client:'SOCIAL',type:'FAVICON',fallback_opts:'TYPE,SIZE,URL',size:'128',url:'https://'+site}).toString();
      const response=await observed(req,'Backend HTTP','Read site favicon',{site},()=>fetch(endpoint,{signal:AbortSignal.timeout(9000),redirect:'error'}));
      if(!response.ok||!response.headers.get('content-type')?.startsWith('image/')){res.writeHead(404).end();return}
      res.writeHead(200,{'Content-Type':response.headers.get('content-type'),'Cache-Control':'private, max-age=3600'}).end(Buffer.from(await response.arrayBuffer()));return;
    }
    const name=url.pathname.slice(1)||'horizon.html';
    const path=name==='public/observatory/design.css'?new URL('../public/observatory/design.css',import.meta.url):name==='public/horizon-telemetry.js'?new URL('../public/horizon-telemetry.js',import.meta.url):name==='public/horizon-visuals.js'?new URL('../public/horizon-visuals.js',import.meta.url):name==='app/themes.css'?new URL('../app/themes.css',import.meta.url):assets.has(name)?new URL(name,design):null;
    if(!path){res.writeHead(404).end();return}
    const data=await readFile(path);res.writeHead(200,{'Content-Type':mime[name.split('.').at(-1)]+'; charset=utf-8'}).end(data);
  }catch{res.writeHead(502).end()}
});
server.listen(4391,'127.0.0.1',()=>console.log('Horizon preview at http://127.0.0.1:4391/'));
