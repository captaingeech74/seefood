/** Prepare explicitly location-proven, food-screened photo publication.
 * Existing content and quarantines are never reactivated. No production writes. */
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import pg from 'pg';
import {verifiedSupabaseSsl} from './lib/verifiedSupabaseSsl.mjs';
import {providerPhotoAssetKey} from '../src/lib/photoFingerprint';
const arg=(n:string)=>process.argv.find(v=>v.startsWith(`--${n}=`))?.slice(n.length+3);
async function main(){
 const root=arg('output')??'logs/maple-grove-enrichment';
 const batch=arg('batch');if(batch&&!/^[a-z0-9-]+$/.test(batch))throw Error('Invalid batch name');
 const publicationRoot=batch?`${root}/${batch}`:root;
 const maxUnmatched=Number(arg('max-unmatched')??24);if(!Number.isInteger(maxUnmatched)||maxUnmatched<1||maxUnmatched>60)throw Error('max-unmatched must be 1–60');
 const groups=JSON.parse(readFileSync(`${root}/screened.json`,'utf8'));
 const identities=JSON.parse(readFileSync(`${root}/identities.json`,'utf8'));
 const review=arg('review')?JSON.parse(readFileSync(arg('review')!,'utf8')):{identityOverrides:[],excludeKeys:[],holdEntities:[]};
 for(const line of readFileSync('.env.local','utf8').split('\n')){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
 const db=new pg.Client({connectionString:process.env.DATABASE_URL?.replace('[YOUR-PASSWORD]',encodeURIComponent(process.env.SUPABASE_DB_PASSWORD??'')),ssl:verifiedSupabaseSsl()});await db.connect();
 let old:any[];
 try{await db.query('begin read only');
   old=(await db.query('select p.id,p.restaurant_id,p.content_hash,p.origin_url,p.storage_url,p.active,p.is_orderable,p.dedupe_reason from photos p where restaurant_id=any($1::text[])',[groups.map((g:any)=>g.candidates[0]?.restaurantId).filter(Boolean)])).rows;
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
 const structured:any[]=[],gallery:any[]=[],held:any[]=[];
 for(const g of groups){
   const identity=identities.find((r:any)=>r.entityId===g.entityId),override=review.identityOverrides.find((r:any)=>r.entityId===g.entityId);
   const proof=override?.evidence??identity?.proofs.map((p:any)=>`${p.url}: ${p.proof}`).join('; ');
   if(!proof||review.holdEntities.includes(g.entityId)){held.push({name:g.name,reason:'location_not_proven_or_explicit_hold'});continue;}
   const existing=old.filter((p:any)=>p.restaurant_id===g.candidates[0]?.restaurantId);
   const hashes=new Set(existing.map((p:any)=>p.content_hash)),urls=new Set(existing.flatMap((p:any)=>[p.origin_url,p.storage_url]).filter(Boolean)),assets=new Set(existing.flatMap((p:any)=>providerPhotoAssetKey(p.origin_url??p.storage_url)??[]));
   const picked:any[]=[];let unmatched=0;
   for(const r of g.approved){
     if(override?.allowedDomains&&!override.allowedDomains.some((d:string)=>new URL(r.pageUrl).hostname.replace(/^www\./,'')===d))continue;
     if(review.excludeKeys.includes(`${g.entityId}|${r.key}`))continue;
     if(hashes.has(r.contentHash)||urls.has(r.url))continue;
     const asset=providerPhotoAssetKey(r.url);if(asset&&assets.has(asset))continue;
     if(r.label&&/\b(?:gift|shirt|hoodie|apparel|special offer|happy hour|rewards|beer|cocktail|wine|soda|coca cola|drinks?|beverages?|coffee|latte|lemonade|iced tea|protein shake|smoothie)\b/i.test(r.label))continue;
     if(r.label&&/download|paypal|mobile app|app store|how to|^mango$|^coconut$|^blue majik$|^chia seeds?$|^cacao$|^avocado$|^pineapple$/i.test(r.label))continue;
     if((r.labels??[]).some((l:any)=>/^(?:drink|milkshake|seed|plant|tree)$/.test(l.name)&&l.confidence>=0.5))continue;
     const direct=Boolean(r.item&&/schema_org|network_json|platform_|named_food_photo/.test(r.item.method));
     // Dish identity requires recorded direct/named evidence. Other positive
     // food imagery remains unnamed, even when a filename sounds plausible.
     const linked=direct&&!review.unmatchedKeys?.includes(`${g.entityId}|${r.key}`)&&!/^(?:choose|choice|extra|add|side of|served|available|menu|rewards|our story|order|follow|locations?)\b/i.test(r.label??'');
     if(!linked&&unmatched>=maxUnmatched)continue;
     if(!linked)unmatched++;
     hashes.add(r.contentHash);if(asset)assets.add(asset);picked.push({...r,dishLinked:linked,identityEvidence:proof});
   }
   if(!picked.length)continue;
   for(const source of new Set(picked.filter(r=>r.dishLinked).map(r=>r.source))){
     const photos=picked.filter(r=>r.dishLinked&&r.source===source);
     structured.push({entityId:g.entityId,name:g.name,source,identityEvidence:proof,items:photos.map(r=>({...r.item,item:{...r.item.item,imageUrl:r.url}}))});
   }
   gallery.push(...picked.filter(r=>!r.dishLinked));
 }
 const manifest={createdAt:new Date().toISOString(),groups:structured};
 if(!process.argv.includes('--check-only')){
   if(existsSync(`${publicationRoot}/publication`)||existsSync(`${publicationRoot}/gallery-publication`))throw Error('Publication artifacts already exist. Use --check-only or a new --batch; preserve the original campaign manifests.');
   mkdirSync(publicationRoot,{recursive:true});writeFileSync(`${publicationRoot}/menu-manifest.json`,JSON.stringify(manifest,null,2));writeFileSync(`${publicationRoot}/gallery-manifest.json`,JSON.stringify({createdAt:manifest.createdAt,photos:gallery},null,2));
 }
 const selected=[...structured.flatMap(g=>g.items.map((e:any)=>({entityId:g.entityId,name:g.name,label:e.item.name,url:e.item.imageUrl}))),...gallery.map(r=>({entityId:r.entityId,name:r.restaurant,label:null,url:r.url}))];
 if(!process.argv.includes('--check-only'))writeFileSync(`${publicationRoot}/selected.json`,JSON.stringify(selected,null,2));
 console.log(JSON.stringify({structuredGroups:structured.length,matchedCandidates:structured.reduce((n,g)=>n+g.items.length,0),unmatchedCandidates:gallery.length,restaurants:new Set(selected.map(r=>r.entityId)).size,heldEntities:held.length},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
