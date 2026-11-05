/** Read-only location evidence for an enrichment pass. No name-only approval. */
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {structuredLocationProof,visibleLocationProof,hasPermanentClosureNotice} from '../src/lib/structuredRollout';
import * as cheerio from 'cheerio';
import pg from 'pg';
import {verifiedSupabaseSsl} from './lib/verifiedSupabaseSsl.mjs';
const root=process.argv.find(a=>a.startsWith('--output='))?.slice(9)??'logs/maple-grove-enrichment';
async function main(){
 const closureReview=process.argv.find(a=>a.startsWith('--apply-closures='))?.slice(17);
 if(closureReview){
   const review=JSON.parse(readFileSync(closureReview,'utf8')),scope=JSON.parse(readFileSync(`${root}/http/before.json`,'utf8'));
   const journal=`${root}/closures.done.json`,backup=`${root}/closures.before.json`;if(existsSync(journal))return console.log(readFileSync(journal,'utf8'));
   if(existsSync(backup))throw Error('Inspect interrupted closure review before retry');
   for(const c of review.closures){if(!scope.restaurants.some((r:any)=>r.id===c.entityId)||!c.reason)throw Error('Unreviewed closure');const r=await fetch(c.url,{signal:AbortSignal.timeout(15000)});if(!r.ok||!hasPermanentClosureNotice(await r.text()))throw Error('Closure notice no longer available');}
   for(const line of readFileSync('.env.local','utf8').split('\n')){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
   const db=new pg.Client({connectionString:process.env.DATABASE_URL?.replace('[YOUR-PASSWORD]',encodeURIComponent(process.env.SUPABASE_DB_PASSWORD??'')),ssl:verifiedSupabaseSsl()});await db.connect();
   try{await db.query('begin');const ids=review.closures.map((c:any)=>c.entityId);
     const entities=(await db.query('select id,operating_status,backbone_state from restaurant_entities where id=any($1::uuid[]) for update',[ids])).rows;
     const restaurants=(await db.query('select place_id,entity_id,status from restaurants where entity_id=any($1::uuid[]) for update',[ids])).rows;
     const photos=(await db.query("select count(*)::int n from photos where restaurant_id=any($1::text[]) and source in ('user_upload','user_suggested')",[restaurants.map(r=>r.place_id)])).rows[0].n;
     if(photos)throw Error('This closure command excludes listings with first-party contributions; review those separately');
     writeFileSync(backup,JSON.stringify({at:new Date().toISOString(),review:review.closures,entities,restaurants},null,2),{flag:'wx'});
     await db.query("update restaurant_entities set operating_status='closed',backbone_state='quarantined',updated_at=now() where id=any($1::uuid[])",[ids]);
     await db.query("update restaurants set status='inactive',updated_at=now() where entity_id=any($1::uuid[])",[ids]);
     await db.query('commit');writeFileSync(journal,JSON.stringify({closed:ids,at:new Date().toISOString()}),{flag:'wx'});console.log({closed:ids.length});
   }catch(e){await db.query('rollback');throw e;}finally{await db.end();}return;
 }
 const groups=JSON.parse(readFileSync(`${root}/collected.json`,'utf8')),file=`${root}/identities.json`;
 const previous:any[]=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[];
 const done=new Map(previous.filter(r=>r.proofs.length||!process.argv.includes('--retry-held')).map(r=>[r.entityId,r]));let cursor=0;
 await Promise.all(Array.from({length:4},async()=>{while(cursor<groups.length){const g=groups[cursor++];if(done.has(g.entityId))continue;
   const row:any={entityId:g.entityId,name:g.name,address:g.address,proofs:[],attempts:[]};
   const known=g.routes.flatMap((r:any)=>r.pages.filter((p:any)=>p.locationProof).map((p:any)=>({url:p.finalUrl,proof:p.locationProof})));row.proofs.push(...known);
   const urls=[...new Set<string>([...g.websites.map((w:any)=>w.url),...g.routes.flatMap((r:any)=>r.pages.filter((p:any)=>/maple[-_]?grove|\/locations?\//i.test(p.finalUrl)).map((p:any)=>p.finalUrl))])].slice(0,4);
   for(const url of urls){if(row.proofs.length)break;try{const r=await fetch(url,{signal:AbortSignal.timeout(15000)});const html=await r.text(),$=cheerio.load(html);const proof=structuredLocationProof(html,g.name,g.address)??visibleLocationProof(html,g.name,g.address);$('script,style,noscript,svg').remove();const text=$('body').text().replace(/\s+/g,' ');const street=g.address.match(/^\d+/)?.[0]??'maple';const i=text.indexOf(street);row.attempts.push({url,status:r.status,finalUrl:r.url,title:$('title').text(),addressExcerpt:i>=0?text.slice(Math.max(0,i-70),i+200):text.slice(0,120)});if(r.ok&&proof)row.proofs.push({url:r.url,proof});}catch(e){row.attempts.push({url,error:String(e)});}}
   done.set(g.entityId,row);writeFileSync(file,JSON.stringify([...done.values()],null,2));
 }}));
 const rows=[...done.values()];console.log(JSON.stringify({restaurants:rows.length,proven:rows.filter(r=>r.proofs.length).length,held:rows.filter(r=>!r.proofs.length).map(r=>r.name)},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
