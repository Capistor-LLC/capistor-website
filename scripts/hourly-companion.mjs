#!/usr/bin/env node
// Explicitly opt-in local activity classifier. No installation or background service.
import { execFile as callbackExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { classifyHourlyActivity,researchDomain,researchBrowsers } from '../server/hourly-activity.ts';
const execFile=promisify(callbackExecFile);
const argv=process.argv.slice(2);
function flag(name){const index=argv.indexOf(name);return index<0?undefined:argv[index+1]}
if(argv.includes('--help')){
 console.log(`Optional Capistor macOS engineering-time companion

Run only when you choose to track a paid, authorized project.
node --import tsx scripts/hourly-companion.mjs --consent-native-activity --origin https://YOUR-SITE --note "Scoped engineering task" [--research-host docs.example.org] [--nonbillable]

Create a scoped pairing code in that project's Engineering hours panel.
Supply it through CAPISTOR_HOURLY_TOKEN, preferably with a hidden shell read.
No token is stored on disk. Pairing expires in eight hours and can be revoked in the portal.

The companion reads only the frontmost app bundle and system idle locally.
For an explicitly allowlisted research browser, it transiently reads the current
URL to classify its hostname, then discards it. No titles, URLs, hostnames,
keystrokes, screenshots or app identifiers are recorded or sent to Capistor.
Only active/idle, design/research, the task note and billable choice are sent.
Ordinary browsing, social sites, unknown apps, permission failures and idle
pause tracking. A lost connection expires server time within 90 seconds.

macOS may ask for Automation permissions. Deny permission to fail closed.
Commands in this terminal: pause, resume, quit. Ctrl-C pauses and exits.
This tool measures opted-in activity, not work quality or project completion.`);
 process.exit(0);
}
if(process.platform!=='darwin'||!argv.includes('--consent-native-activity'))throw Error('macOS and explicit --consent-native-activity are required.');
const origin=new URL(flag('--origin')||'');
if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
 !(origin.protocol==='https:'||(origin.protocol==='http:'&&['localhost','127.0.0.1'].includes(origin.hostname))))throw Error('Use the exact HTTPS app origin.');
const token=process.env.CAPISTOR_HOURLY_TOKEN;
if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('Set the scoped CAPISTOR_HOURLY_TOKEN from the portal.');
delete process.env.CAPISTOR_HOURLY_TOKEN;
const note=(flag('--note')||'').trim();if(!note||note.length>1000)throw Error('Describe the authorized project task with --note.');
const hosts=new Set(argv.flatMap((v,i)=>v==='--research-host'?[researchDomain(argv[i+1]||'')]:[]));
const billable=!argv.includes('--nonbillable');
let optedIn=true,busy=false,wasActive=false,lastSent=0,ending=false,lastReason='';
async function localState(){
 try{
  const [front,idle]=await Promise.all([
   execFile('/usr/bin/osascript',['-e','tell application "System Events" to get bundle identifier of first application process whose frontmost is true'],{timeout:4000,maxBuffer:2048}),
   execFile('/usr/sbin/ioreg',['-c','IOHIDSystem','-d','4'],{timeout:4000,maxBuffer:1048576}),
  ]);
  const bundle=front.stdout.trim();const nanoseconds=idle.stdout.match(/"HIDIdleTime"\s*=\s*(\d+)/)?.[1];
  const idleSeconds=nanoseconds?Number(nanoseconds)/1e9:NaN;
  let researchHost=null;
  if(researchBrowsers.has(bundle)&&hosts.size&&idleSeconds<60){
   const script=bundle==='com.apple.Safari'?'tell application "Safari" to get URL of current tab of front window':'tell application "Google Chrome" to get URL of active tab of front window';
   const response=await execFile('/usr/bin/osascript',['-e',script],{timeout:4000,maxBuffer:8192});
   try{const current=new URL(response.stdout.trim());if(current.protocol==='https:')researchHost=current.hostname;}
   catch{/* Missing or restricted browser context stays paused. */}
   response.stdout='';
  }
  return classifyHourlyActivity({bundle,idleSeconds,researchHost},hosts);
 }catch{return {active:false,reason:'Activity detection or Automation permission unavailable'};}
}
async function send(active,category){
 const response=await fetch(origin.origin+'/api/commerce?action=hourly-companion-heartbeat',{
  method:'POST',headers:{Origin:origin.origin,Authorization:'Hourly '+token,'Content-Type':'application/json'},
  body:JSON.stringify({request_key:randomUUID(),active,category,billable,note}),signal:AbortSignal.timeout(10000),redirect:'error',
 });
 if(!response.ok){
  if([401,403,409].includes(response.status))ending=true;
  throw Error('Tracking request rejected ('+response.status+'). Review the portal before continuing.');
 }
 const result=await response.json();if(result.capped){ending=true;console.log('Authorized time cap reached. Tracking stopped.');}
 wasActive=active;lastSent=Date.now();
}
async function tick(){
 if(busy||ending)return;busy=true;
 try{
  const state=optedIn?await localState():{active:false,reason:'Manually paused'};
  if(state.reason!==lastReason){console.log(state.reason);lastReason=state.reason;}
  if(state.active||wasActive||Date.now()-lastSent>60000){
   if(!state.active||!wasActive||Date.now()-lastSent>=30000)await send(state.active,state.category);
  }
 }catch(error){console.error(error.message);wasActive=false;}
 finally{busy=false;if(ending)await stop();}
}
const controls=createInterface({input:process.stdin,output:process.stdout});
controls.on('line',line=>{switch(line.trim().toLowerCase()){
 case 'pause':optedIn=false;void tick();break;
 case 'resume':optedIn=true;void tick();break;
 case 'quit':void stop();break;
 default:console.log('Commands: pause, resume, quit.');
}});
let interval;
async function stop(){
 ending=true;if(interval)clearInterval(interval);
 try{await send(false);}catch{console.error('Could not confirm pause. The server lease expires within 90 seconds.');}
 controls.close();process.exit(0);
}
process.on('SIGINT',()=>void stop());process.on('SIGTERM',()=>void stop());
console.log('Opted-in project tracking started. Only category/activity and your task note leave this device. Commands: pause, resume, quit.');
interval=setInterval(()=>void tick(),5000);await tick();
