/** Read-only campaign attribution and preservation check, separate from
 * whatever other acquisition jobs add while this pass is running. */
import {readFileSync,readdirSync,existsSync,writeFileSync} from 'node:fs';
import pg from 'pg';
import {verifiedSupabaseSsl} from './lib/verifiedSupabaseSsl.mjs';
const root=process.argv.find(a=>a.startsWith('--output='))?.slice(9)??'logs/maple-grove-enrichment';
async function main(){
 const before=JSON.parse(readFileSync(`${root}/http/before.json`,'utf8'));
 const snapshots:string[]=[],protectedIds=new Set<number>();
 const batchRoots=[root,...readdirSync(root).filter(d=>existsSync(`${root}/${d}/publication`)||existsSync(`${root}/${d}/gallery-publication`)).map(d=>`${root}/${d}`)];
 const publicationDirs=batchRoots.flatMap(r=>[`${r}/publication`,`${r}/gallery-publication`]).filter(d=>existsSync(d));
 function protect(rows:any[]){for(const p of rows)if(p.active&&p.is_orderable&&!p.is_storefront&&!p.dedupe_reason&&!p.duplicate_of_photo_id&&Date.parse(p.created_at)<=Date.parse(before.at))protectedIds.add(Number(p.id));}
 for(const folder of publicationDirs)for(const f of readdirSync(folder)){
   const j=JSON.parse(readFileSync(`${folder}/${f}`,'utf8'));
   if(f.endsWith('.done.json')&&j.snapshot)snapshots.push(j.snapshot);
   if(f.endsWith('.before.json'))protect(j.tables?.photos??j.previous??[]);
 }
 for(const line of readFileSync('.env.local','utf8').split('\n')){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
 const db=new pg.Client({connectionString:process.env.DATABASE_URL?.replace('[YOUR-PASSWORD]',encodeURIComponent(process.env.SUPABASE_DB_PASSWORD??'')),ssl:verifiedSupabaseSsl()});await db.connect();
 try{await db.query('begin isolation level repeatable read read only');
   const galleryDone=publicationDirs.filter(dir=>dir.endsWith('/gallery-publication')).flatMap(dir=>readdirSync(dir).filter(f=>f.endsWith('.done.json')).map(f=>JSON.parse(readFileSync(`${dir}/${f}`,'utf8'))));
   const gallerySnapshots=(await db.query("select distinct evidence->>'snapshotId' snapshot from zero_photo_completion_actions where run_id=any($1::uuid[]) and decision='published'",[galleryDone.map(r=>r.runId)])).rows;
   snapshots.push(...gallerySnapshots.map(r=>r.snapshot));
   const useful="p.active and p.is_orderable and not p.is_storefront and p.dedupe_reason is null and p.duplicate_of_photo_id is null";
   const rows=(await db.query(`select p.id,p.restaurant_id,p.source_snapshot_id,p.created_at,r.status restaurant_status,(${useful}) useful from photos p join restaurants r on r.place_id=p.restaurant_id where r.entity_id=any($1::uuid[])`,[before.restaurants.map((r:any)=>r.id)])).rows;
   const campaign=rows.filter(p=>p.useful&&p.restaurant_status==='active'&&snapshots.includes(p.source_snapshot_id)&&Date.parse(p.created_at)>Date.parse(before.at));
   const lost=[...protectedIds].filter(id=>!rows.some(p=>Number(p.id)===id&&p.useful));
   const extra=rows.filter(p=>p.useful&&p.restaurant_status==='active'&&Date.parse(p.created_at)>Date.parse(before.at)&&!snapshots.includes(p.source_snapshot_id));
   const oldCounts=before.restaurants.map((r:any)=>({name:r.name,before:r.photos,oldUsefulNow:rows.filter(p=>p.restaurant_id===r.place_id&&p.useful&&p.restaurant_status==='active'&&Date.parse(p.created_at)<=Date.parse(before.at)).length})).filter((r:any)=>r.before!==r.oldUsefulNow);
   const firstPhotos=before.restaurants.filter((r:any)=>r.photos===0&&campaign.some(p=>p.restaurant_id===r.place_id)).map((r:any)=>r.name);
   const result={at:new Date().toISOString(),baselineAt:before.at,campaignUsefulNewPhotos:campaign.length,campaignRestaurants:new Set(campaign.map(p=>p.restaurant_id)).size,restaurantsReceivingFirstPhotos:firstPhotos.length,firstPhotoRestaurants:firstPhotos,backgroundNewUsefulPhotos:extra.length,preexistingUsefulPhotosChecked:protectedIds.size,preexistingUsefulPhotosLost:lost,changedLegacyCounts:oldCounts,backgroundRows:extra.map(p=>({id:p.id,restaurantId:p.restaurant_id}))};
   await db.query('rollback');writeFileSync(`${root}/attribution.json`,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await db.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
