/** Read-only recovery of public website photos from saved collection evidence.
 * Produces an inspectable, locally screened manifest. Never publishes. */
import {existsSync,mkdirSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {canonicalizeWebsiteImageUrl,mergeWebsiteItemEvidence} from '../src/crawler/websiteV3';
import {decideLocalFoodVision,type VisionLabel} from '../src/lib/zeroPhotoCompletion';
const arg=(n:string)=>process.argv.find(v=>v.startsWith(`--${n}=`))?.slice(n.length+3);
async function main(){
 const root=arg('output')??'logs/maple-grove-enrichment';mkdirSync(`${root}/images`,{recursive:true});
 const base=JSON.parse(readFileSync(`${root}/http/before.json`,'utf8'));
 const market=base.market,live=new Map<string,any>(base.restaurants.map((r:any)=>[r.id,r]));
 const records:any[]=[];
 function collect(dir:string){if(!existsSync(dir))return;for(const file of readdirSync(dir)){if(!/^[a-f0-9]{16}\.json$/.test(file))continue;const entry=JSON.parse(readFileSync(`${dir}/${file}`,'utf8'));const id=entry.target?.entityId??entry.target?.entity_id;if(live.has(id)&&entry.result)records.push({...entry,id,file:`${dir}/${file}`});}}
 const since=arg('since')??new Date(Date.parse(base.at)-7*86400000).toISOString().slice(0,10);
 const nightly='logs/structured-platform-rollout';for(const d of readdirSync(nightly).filter(s=>s>=since))if(statSync(`${nightly}/${d}`).isDirectory())collect(`${nightly}/${d}`);
 collect(`${root}/http`);collect(`${root}/render`);
 const groups:any[]=[];
 for(const [id,restaurant]of live){
   const runs=records.filter(r=>r.id===id);if(!runs.length)continue;
   const items=mergeWebsiteItemEvidence(runs.flatMap(r=>r.result.items));
   const candidates=new Map<string,any>();
   function add(url:string,label:string|null,pageUrl:string,source:string,rank:number,item?:any){const canonical=canonicalizeWebsiteImageUrl(url,pageUrl);if(!canonical||/logo|favicon|avatar|\.svg(?:\?|$)|cdninstagram|fbcdn|googleusercontent\.com\/a-/i.test(canonical))return;const row={entityId:id,restaurant:restaurant.name,restaurantId:restaurant.place_id,url:canonical,label,pageUrl,source,rank,item};const old=candidates.get(canonical);if(!old||rank>old.rank)candidates.set(canonical,row);}
   for(const e of items)if(e.item.imageUrl&&e.confidence>=0.85)add(e.item.imageUrl,e.item.name,e.evidenceUrl,e.sourceKey,100,e);
   for(const r of [...runs].reverse())for(const p of r.result.namedPhotos)add(p.url,p.label,p.evidenceUrl,r.result.platforms[0]??'schema_org',70);
   for(const r of [...runs].reverse())for(const url of r.result.genericPhotos)add(url,null,r.target.url,r.result.platforms[0]??'schema_org',30);
   const max=Number(arg('max-candidates')??60);
   const rows=[...candidates.values()].sort((a,b)=>b.rank-a.rank).slice(0,max);
   groups.push({entityId:id,name:restaurant.name,address:restaurant.address,websites:restaurant.websites,previousPhotos:restaurant.unique_photos,routes:runs.map(r=>({file:r.file,url:r.target.url,pages:r.result.pages,platforms:r.result.platforms,publishers:r.result.publishers})),items,candidates:rows});
 }
 writeFileSync(`${root}/collected.json`,JSON.stringify(groups,null,2));
 if(!process.argv.includes('--screen')){console.log(JSON.stringify({restaurants:groups.length,candidates:groups.reduce((n,g)=>n+g.candidates.length,0)}));return;}
 const rows=groups.flatMap(g=>g.candidates);let index=0,done=0;
 await Promise.all(Array.from({length:10},async()=>{while(index<rows.length){const row=rows[index++];row.key=createHash('sha256').update(row.url).digest('hex').slice(0,20);const file=`${root}/images/${row.key}.jpg`,meta=`${root}/images/${row.key}.json`;
   if(existsSync(meta)){Object.assign(row,JSON.parse(readFileSync(meta,'utf8')));continue;}
   try{const r=await fetch(row.url,{headers:{accept:'image/*'},signal:AbortSignal.timeout(12000)});if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))throw Error(`http_${r.status}`);const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>15_000_000)throw Error('oversized');const m=await sharp(bytes).metadata();if((m.width??0)<300||(m.height??0)<220||(m.width??1)/(m.height??1)>2.8||(m.width??1)/(m.height??1)<0.35)throw Error('dimensions');row.contentHash=createHash('sha256').update(bytes).digest('hex');row.width=m.width;row.height=m.height;await sharp(bytes).rotate().resize({width:800,height:800,fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toFile(file);row.localPath=file;}
   catch(e){row.error=String(e);}
   writeFileSync(meta,JSON.stringify({contentHash:row.contentHash,width:row.width,height:row.height,localPath:row.localPath,error:row.error}));
   if(++done%200===0)console.log(JSON.stringify({downloaded:done,total:rows.length}));
 }}));
 const binary=`${root}/apple-vision-classify`;if(!existsSync(binary))execFileSync('xcrun',['swiftc','scripts/apple-vision-classify.swift','-o',binary]);
 const downloaded=[...new Map(rows.filter(r=>r.localPath).map(r=>[r.contentHash,r])).values()];
 const labels=new Map<string,VisionLabel[]>();
 for(const f of readdirSync(root).filter(f=>/^vision-.*\.jsonl$/.test(f)))for(const line of readFileSync(`${root}/${f}`,'utf8').trim().split('\n').filter(Boolean)){const r=JSON.parse(line);if(!r.error)labels.set(r.id,r.labels);}
 const ready=downloaded.filter(r=>!labels.has(r.contentHash));
 for(let i=0;i<ready.length;i+=100){const batch=ready.slice(i,i+100),cache=`${root}/vision-${createHash('sha256').update(batch.map(r=>r.contentHash).join()).digest('hex').slice(0,16)}.jsonl`;let output:string;
   if(existsSync(cache))output=readFileSync(cache,'utf8');else{const res=spawnSync(binary,[],{input:batch.map(r=>JSON.stringify({id:r.contentHash,path:r.localPath})).join('\n')+'\n',encoding:'utf8',maxBuffer:20*1024*1024,timeout:180000});if(res.status!==0)throw Error(res.stderr);output=res.stdout;writeFileSync(cache,output);}
   for(const line of output.trim().split('\n').filter(Boolean)){const r=JSON.parse(line);if(!r.error)labels.set(r.id,r.labels);}console.log(JSON.stringify({classified:Math.min(i+100,ready.length),total:ready.length}));
 }
 for(const g of groups){const hashes=new Set<string>();g.approved=g.candidates.filter((r:any)=>{r.labels=labels.get(r.contentHash);r.decision=r.labels?decideLocalFoodVision(r.labels):'failed';if(r.decision!=='food'||hashes.has(r.contentHash))return false;hashes.add(r.contentHash);return true;});}
 writeFileSync(`${root}/screened.json`,JSON.stringify(groups,null,2));
 let sheetIndex=0;const selection=process.argv.includes('--selected-only')?new Set(JSON.parse(readFileSync(arg('selection-file')??`${root}/selected.json`,'utf8')).map((r:any)=>`${r.entityId}|${r.url}`)):undefined;
 const selected=groups.flatMap(g=>g.approved).filter(r=>!selection||selection.has(`${r.entityId}|${r.url}`)).map((r,i)=>({...r,reviewIndex:i}));
 writeFileSync(`${root}/review-roster.json`,JSON.stringify(selected,null,2));
 for(let start=0;start<selected.length;start+=48){const batch=selected.slice(start,start+48),tiles=[];for(let i=0;i<batch.length;i++){const r=batch[i],img=await sharp(r.localPath).resize(180,140,{fit:'contain',background:'#eeeeee'}).jpeg().toBuffer();const label=`${r.reviewIndex} ${r.restaurant}\n${r.label??'unnamed food'}`.slice(0,100).replace(/[<>&]/g,'');const words=label.match(/.{1,27}/g)??[];const svg=Buffer.from(`<svg width="180" height="60">${words.slice(0,3).map((s,j)=>`<text x="3" y="${15+j*16}" font-size="11" fill="white">${s}</text>`).join('')}</svg>`);tiles.push({input:img,left:(i%6)*180,top:Math.floor(i/6)*200},{input:svg,left:(i%6)*180,top:Math.floor(i/6)*200+140});}
   await sharp({create:{width:1080,height:Math.ceil(batch.length/6)*200,channels:3,background:'#151515'}}).composite(tiles).jpeg().toFile(`${root}/${selection?'selected-review':'review'}-${sheetIndex++}.jpg`);
 }
 console.log(JSON.stringify({restaurants:groups.length,candidates:rows.length,downloaded:downloaded.length,food:selected.length,restaurantsWithFood:groups.filter(g=>g.approved.length).length,sheets:sheetIndex}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
