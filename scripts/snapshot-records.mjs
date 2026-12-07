// Read-only, encrypted export of production application tables. No auth secrets or object bytes.
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
process.umask(0o077);
const base=join(homedir(),'Library','Application Support','Capistor','Backups');
const keyPath=join(homedir(),'.capistor-keys','records.key');
const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:k}=process.env;
async function verify(file){
  const raw=await readFile(file);
  const d=createDecipheriv('aes-256-gcm',await readFile(keyPath),raw.subarray(0,12));
  d.setAuthTag(raw.subarray(12,28));
  const data=JSON.parse(gunzipSync(Buffer.concat([d.update(raw.subarray(28)),d.final()])));
  for(const [table,rows] of Object.entries(data.tables))if(rows.length!==data.counts[table])throw Error('Incomplete '+table);
  console.log('Verified snapshot',data.date, Object.keys(data.tables).length,'tables',data.counts);
}
if(process.argv[2]){await verify(process.argv[2]);process.exit(0)}
if(url!=='https://mqzxzvesyjfftddquxik.supabase.co'||!k)throw Error('Expected production environment');
await mkdir(base,{recursive:true,mode:0o700});
await mkdir(join(homedir(),'.capistor-keys'),{recursive:true,mode:0o700});
try{await writeFile(keyPath,randomBytes(32),{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
const headers={apikey:k,Authorization:'Bearer '+k};
const response=await fetch(url+'/rest/v1/',{headers});
if(!response.ok)throw Error('Schema unavailable');
const {definitions}=await response.json();
const date=new Date().toISOString(),tables={},counts={};
for(const name of ['client_orders','order_events','project_files','order_documents','project_meetings'])if(!definitions[name])throw Error('Missing table '+name);
for(const [name,schema] of Object.entries(definitions)){
 if(name==='api_limits')continue;
 const keys=Object.keys(schema.properties).filter(p=>schema.properties[p].description?.includes('Primary Key'));
 const order=keys.length?keys.join(','):Object.keys(schema.properties)[0];
 const rows=tables[name]=[];
 do {
  const res=await fetch(url+'/rest/v1/'+name+'?select=*&order='+order+'&offset='+rows.length+'&limit=500',{headers:{...headers,Prefer:'count=exact'}});
  if(!res.ok)throw Error(name+' '+res.status);
  const n=Number(res.headers.get('content-range')?.split('/')[1]);
  if(!Number.isInteger(n)||counts[name]!==undefined&&counts[name]!==n)throw Error('Changed count '+name);
  counts[name]=n;
  const page=await res.json();rows.push(...page);
  if(!page.length&&rows.length<n)throw Error('Missing rows');
 }while(rows.length<counts[name]);
}
const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',await readFile(keyPath),iv);
const body=Buffer.concat([cipher.update(gzipSync(JSON.stringify({date,tables,counts}))),cipher.final()]);
const file=join(base,date.replace(/:/g,'-')+'.aes');
await writeFile(file,Buffer.concat([iv,cipher.getAuthTag(),body]),{mode:0o600,flag:'wx'});
await verify(file);console.log(file);
