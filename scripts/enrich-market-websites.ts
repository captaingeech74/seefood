/** Explicit market enrichment pass. Collection is read-only; publication uses
 * the existing reviewed/additive publisher, separately. Does not alter nightly
 * scheduler state, leases, or other source jobs. */
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {verifiedSupabaseSsl} from './lib/verifiedSupabaseSsl.mjs';
import {crawlWebsiteV3} from '../src/crawler/websiteV3';

const arg=(name:string)=>process.argv.find(v=>v.startsWith(`--${name}=`))?.slice(name.length+3);
async function main(){
  const market=arg('market');if(!market||!/^[-a-z0-9]+$/.test(market))throw Error('--market required');
  const root=arg('output')??`logs/market-enrichment/${market}`;mkdirSync(root,{recursive:true});
  for(const line of readFileSync('.env.local','utf8').split('\n')){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
  delete process.env.SCRAPFLY_KEY;
  const db=new pg.Client({connectionString:process.env.DATABASE_URL?.replace('[YOUR-PASSWORD]',encodeURIComponent(process.env.SUPABASE_DB_PASSWORD??'')),ssl:verifiedSupabaseSsl()});await db.connect();
  let restaurants:any[];
  try{await db.query('begin isolation level repeatable read read only');
  restaurants=(await db.query(`select e.id,e.name,e.address,r.place_id,r.slug,
    (select count(*)::int from menu_items i where i.restaurant_id=r.place_id and i.active) menu_items,
    (select count(*)::int from photos p where p.restaurant_id=r.place_id and p.active and p.is_orderable and not p.is_storefront and p.dedupe_reason is null and p.duplicate_of_photo_id is null) photos,
    (select count(distinct coalesce(p.content_hash,p.id::text))::int from photos p where p.restaurant_id=r.place_id and p.active and p.is_orderable and not p.is_storefront and p.dedupe_reason is null and p.duplicate_of_photo_id is null) unique_photos,
    (select count(distinct p.menu_item_id)::int from photos p where p.restaurant_id=r.place_id and p.active and p.is_orderable and not p.is_storefront and p.dedupe_reason is null and p.duplicate_of_photo_id is null) pictured_dishes,
    coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'url',w.url,'domain',w.domain,'platforms',w.platforms)) from restaurant_websites w where w.entity_id=e.id and w.active),'[]') websites
    from restaurant_entities e join restaurants r on r.entity_id=e.id and r.status='active'
    where exists(select 1 from acquisition_market_entities m where m.entity_id=e.id and m.market_key=$1 and m.active)
    order by e.name,r.place_id`,[market])).rows;
  }finally{await db.query('rollback').catch(()=>{});await db.end();}
  const counts=restaurants.map(r=>r.unique_photos);
  const snapshot={at:new Date().toISOString(),market,totals:{restaurants:restaurants.length,withWebsites:restaurants.filter(r=>r.websites.length).length,zero:counts.filter(n=>n===0).length,one:counts.filter(n=>n===1).length,twoToFour:counts.filter(n=>n>=2&&n<5).length,fivePlus:counts.filter(n=>n>=5).length,tenPlus:counts.filter(n=>n>=10).length,photos:restaurants.reduce((n,r)=>n+r.photos,0),uniquePhotos:counts.reduce((a,b)=>a+b,0),picturedDishes:restaurants.reduce((n,r)=>n+r.pictured_dishes,0),menuItems:restaurants.reduce((n,r)=>n+r.menu_items,0)},restaurants};
  const snapshotPath=`${root}/${arg('snapshot')??'before'}.json`;
  if(!existsSync(snapshotPath))writeFileSync(snapshotPath,JSON.stringify(snapshot,null,2),{flag:'wx'});
  console.log(JSON.stringify(snapshot.totals));
  if(!process.argv.includes('--collect'))return;
  const wanted=new Set<string>(arg('selection')?JSON.parse(readFileSync(arg('selection')!,'utf8')):(arg('entities')??'').split(',').filter(Boolean));
  const targets=restaurants.filter(r=>!wanted.size||wanted.has(r.id)).flatMap(r=>r.websites.map((w:any)=>({websiteId:w.id,entityId:r.id,jobId:'enrichment',leaseToken:'read-only',url:w.url,domain:w.domain,restaurantName:r.name,restaurantAddress:r.address,marketKeys:[market],attempts:1,existingPhotos:r.unique_photos}))).sort((a,b)=>a.existingPhotos-b.existingPhotos);
  const unique=[...new Map(targets.map(t=>{const u=new URL(t.url);return [`${t.entityId}|${u.hostname.replace(/^www\./,'')}${u.pathname.replace(/\/$/,'')}${u.search}`,t]})).values()];
  let index=0;
  const domainTails=new Map<string,Promise<void>>();
  const concurrency=Math.max(1,Math.min(6,Number(arg('concurrency')??4)));
  await Promise.all(Array.from({length:concurrency},async()=>{while(index<unique.length){
    const target=unique[index++],key=createHash('sha256').update(`${target.entityId}|${target.url}`).digest('hex').slice(0,16),file=`${root}/${key}.json`;
    if(existsSync(file)&&!process.argv.includes('--force'))continue;
    try{const previous=domainTails.get(target.domain)??Promise.resolve();const work=previous.then(()=>crawlWebsiteV3(target,{renderEnabled:!process.argv.includes('--http-only'),maxPages:12,deepDiscovery:false}));domainTails.set(target.domain,work.then(()=>{},()=>{}));const result=await work;writeFileSync(file,JSON.stringify({target,result},null,2));console.log(JSON.stringify({name:target.restaurantName,status:result.status,platforms:result.platforms,pages:result.pages.length,items:result.items.length,linked:result.linkedPhotos.length,named:result.namedPhotos.length,generic:result.genericPhotos.length}));}
    catch(e){writeFileSync(`${root}/${key}.error.json`,JSON.stringify({target,error:String(e)}));}
  }}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
