/** Additive, journaled restaurant-level food publication. Uses the existing
 * zero_photo_completion action/rollback mechanism; no one-photo coverage cap.
 * Requires an explicit screened manifest. Preview unless --publish. */
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import sharp from 'sharp';
import pg from 'pg';
import {verifiedSupabaseSsl} from './lib/verifiedSupabaseSsl.mjs';
import {fingerprintPhoto,providerPhotoAssetKey} from '../src/lib/photoFingerprint';
import {decideLocalFoodVision} from '../src/lib/zeroPhotoCompletion';
import type {DishPhoto} from '../src/lib/types';
const arg=(n:string)=>process.argv.find(v=>v.startsWith(`--${n}=`))?.slice(n.length+3);
async function main(){
 const path=arg('manifest');if(!path)throw Error('--manifest required');
 const manifest=JSON.parse(readFileSync(path,'utf8')),rows=manifest.photos;
 for(const row of rows)if(!row.entityId||!row.restaurantId||!row.identityEvidence||row.dishLinked||!row.contentHash||decideLocalFoodVision(row.labels??[])!=='food')throw Error('Invalid screened gallery row');
 const publish=process.argv.includes('--publish'),directory=resolve(dirname(path),'gallery-publication');mkdirSync(directory,{recursive:true});
 const key=createHash('sha256').update(JSON.stringify(rows.map((r:any)=>[r.restaurantId,r.url,r.contentHash]))).digest('hex'),journal=`${directory}/${key}.done.json`,backup=`${directory}/${key}.before.json`;
 if(existsSync(journal))return console.log(readFileSync(journal,'utf8'));
 if(publish&&existsSync(backup))throw Error('Interrupted publication: inspect preimage before retry');
 for(const line of readFileSync('.env.local','utf8').split('\n')){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
 const db=new pg.Client({connectionString:process.env.DATABASE_URL?.replace('[YOUR-PASSWORD]',encodeURIComponent(process.env.SUPABASE_DB_PASSWORD??'')),ssl:verifiedSupabaseSsl()});await db.connect();
 const runId=randomUUID();
 try{
   await db.query('begin isolation level repeatable read read only');
   const live=(await db.query("select place_id,entity_id from restaurants where place_id=any($1::text[]) and status='active'",[[...new Set(rows.map((r:any)=>r.restaurantId))]])).rows;
   for(const r of rows)if(!live.some(l=>l.place_id===r.restaurantId&&l.entity_id===r.entityId))throw Error('Restaurant identity changed');
   const previous=(await db.query('select * from photos where restaurant_id=any($1::text[])',[live.map(r=>r.place_id)])).rows;await db.query('rollback');
   console.log(JSON.stringify({candidates:rows.length,restaurants:live.length,mode:publish?'publish':'preview',runId}));if(!publish)return;
   writeFileSync(backup,JSON.stringify({at:new Date().toISOString(),runId,rows,previous},null,2),{flag:'wx'});
   await db.query("insert into zero_photo_completion_runs(id,status,mode,policy_version,before_metrics) values($1,'running','publish','website-gallery-enrichment-v1-20261105',$2)",[runId,{scopedRestaurants:live.length,preexistingPhotos:previous.length}]);
   const {persistSourcePhotos}=await import('../src/lib/db');let published=0,rejected=0;
   for(const venue of live){
     const candidates=rows.filter((r:any)=>r.restaurantId===venue.place_id),existing=previous.filter(p=>p.restaurant_id===venue.place_id);
     const hashes=new Set(existing.map(p=>p.content_hash)),urls=new Set(existing.flatMap(p=>[p.origin_url,p.storage_url]).filter(Boolean)),assets=new Set(existing.flatMap(p=>providerPhotoAssetKey(p.origin_url??p.storage_url)??[]));
     const valid:Array<{row:any,photo:DishPhoto}>=[];
     for(const row of candidates){
       const asset=providerPhotoAssetKey(row.url);if(hashes.has(row.contentHash)||urls.has(row.url)||(asset&&assets.has(asset)))continue;
       try{const res=await fetch(row.url,{headers:{accept:'image/*'},signal:AbortSignal.timeout(15000)});if(!res.ok||!res.headers.get('content-type')?.startsWith('image/'))throw Error('invalid image');const bytes=Buffer.from(await res.arrayBuffer());if(bytes.length>15_000_000)throw Error('oversized');const fingerprint=await fingerprintPhoto(bytes);if(fingerprint.contentHash!==row.contentHash)throw Error('bytes changed since screening');const meta=await sharp(bytes).metadata();
         valid.push({row,photo:{id:`gallery-${row.contentHash}`,url:row.url,dishName:null,dishDescription:null,isMenuMatch:false,source:'common_crawl',attribution:'owner',tier:3,width:meta.width??row.width,height:meta.height??row.height,loveCount:0,primaryVotes:0,photoAuthorType:'management',trustLabel:'management_photo',photoQualityScore:64,isHeroCandidate:false,isStorefront:false,isMenuPhoto:false,...fingerprint}});hashes.add(row.contentHash);if(asset)assets.add(asset);
       }catch{rejected++;}
     }
     if(!valid.length)continue;
     const snapshot=await persistSourcePhotos(venue.place_id,'common_crawl',valid.map(v=>v.photo));if(!snapshot)throw Error(`Persistence failed: ${venue.place_id}`);
     const saved=(await db.query('select id,content_hash from photos where restaurant_id=$1 and content_hash=any($2::text[]) and active and is_orderable and dedupe_reason is null',[venue.place_id,valid.map(v=>v.row.contentHash)])).rows;
     for(const {row} of valid){const photo=saved.find(p=>p.content_hash===row.contentHash);if(!photo){rejected++;continue;}
       await db.query(`insert into zero_photo_completion_actions(run_id,entity_id,restaurant_id,candidate_url,content_hash,decision,reason,dish_linked,photo_id,previous_photo_state,evidence) values($1,$2,$3,$4,$5,'published','screened_official_food_gallery',false,$6,null,$7)`,[runId,row.entityId,row.restaurantId,row.url,row.contentHash,photo.id,{identityEvidence:row.identityEvidence,pageUrl:row.pageUrl,detectedSource:row.source,labels:row.labels,snapshotId:snapshot}]);published++;
     }
     console.log(JSON.stringify({restaurant:candidates[0].restaurant,verified:valid.length,published:saved.length}));
   }
   const result={runId,published,rejected,at:new Date().toISOString(),rollback:`npm run acquisition:complete-zero-photo -- --rollback-run=${runId}`};
   await db.query("update zero_photo_completion_runs set status='completed',summary=$2,completed_at=now() where id=$1",[runId,result]);writeFileSync(journal,JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));
 }finally{await db.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
