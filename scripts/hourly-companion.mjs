#!/usr/bin/env node
// Explicitly opt-in local classification. This is never installed as a background service.
import { execFile as callbackExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import {
  classifyHourlyActivity,
  HourlyCompanionSession,
  researchDomain,
  researchBrowsers,
} from '../server/hourly-activity.ts';

const execFile = promisify(callbackExecFile);
const argv = process.argv.slice(2);
function flag(name) {
  const index = argv.indexOf(name);
  return index < 0 ? undefined : argv[index + 1];
}
if (argv.includes('--help')) {
  console.log(`Optional Capistor macOS engineering-time companion

Run only when you choose to track an authorized project.
node --import tsx scripts/hourly-companion.mjs --consent-native-activity --origin https://YOUR-SITE --note "Scoped engineering task" [--research-host docs.example.org] [--nonbillable]

Create a scoped pairing code in that project's Engineering hours panel.
Supply it through CAPISTOR_HOURLY_TOKEN, preferably with a hidden shell read.
No token or device observation is stored on disk. Pairing can be revoked in the portal.

Only a session UUID, activity category, fixed session billing choice, bounded idle
seconds and your task note are sent. Categories distinguish design, opted-in
research, idle, outside scope, social, unverified browser, unavailable detection,
manual pause and session end. Only design and opted-in research can be active.
Every category change is submitted immediately after detection. Unchanged active
and paused states are submitted at least every 30 seconds while connected.

The frontmost application and system idle are classified locally every 5 seconds.
For an explicitly opted-in browser, the current URL is examined transiently only
to classify its hostname and is then discarded. No titles, URLs, hostnames,
keystrokes, screenshots or app identifiers are saved or uploaded. Ordinary browsing
is outside scope. Social activity is nonbillable. Unverified or unavailable
signals remain paused and separately flagged for project review.

At 60 seconds of detected idle, tracking pauses and sends up to 90 idle seconds
so the server can trim the unconfirmed idle tail rather than billing idle grace.
A missing heartbeat expires the server lease within 90 seconds. Review unconfirmed
intervals in the portal after a connection failure.

macOS may request Automation permission. Denying it leaves detection unavailable.
Commands in this terminal: pause, resume, quit. Ctrl-C ends the session safely.
A final end follows any in-flight request. Concurrent quit/stop requests share one
shutdown, and an unconfirmed end is retried once with its original command ID.
This tool classifies opted-in activity. Engineering findings still need review.`);
  process.exit(0);
}
if (process.platform !== 'darwin' || !argv.includes('--consent-native-activity'))
  throw Error('macOS and explicit --consent-native-activity are required.');

const origin = new URL(flag('--origin') || '');
if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
    !(origin.protocol === 'https:' || (origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname))))
  throw Error('Use the exact HTTPS app origin.');
const token = process.env.CAPISTOR_HOURLY_TOKEN;
if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token))
  throw Error('Set the scoped CAPISTOR_HOURLY_TOKEN from the portal.');
delete process.env.CAPISTOR_HOURLY_TOKEN;
const note = (flag('--note') || '').trim();
if (!note || note.length > 1000) throw Error('Describe the authorized project task with --note.');
const hosts = new Set(argv.flatMap((value, index) => value === '--research-host' ? [researchDomain(argv[index + 1] || '')] : []));
const billable = !argv.includes('--nonbillable');

async function localState() {
  let front;
  let idle;
  try {
    [front, idle] = await Promise.all([
      execFile('/usr/bin/osascript', ['-e', 'tell application "System Events" to get bundle identifier of first application process whose frontmost is true'], { timeout: 4000, maxBuffer: 2048 }),
      execFile('/usr/sbin/ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { timeout: 4000, maxBuffer: 1048576 }),
    ]);
    const bundle = front.stdout.trim();
    const nanoseconds = idle.stdout.match(/"HIDIdleTime"\s*=\s*(\d+)/)?.[1];
    const idleSeconds = nanoseconds ? Number(nanoseconds) / 1e9 : NaN;
    front.stdout = '';
    idle.stdout = '';
    let researchHost = null;
    let browserVerified = false;
    // Without research opt-in, browser context is not queried and remains outside scope.
    if (researchBrowsers.has(bundle) && hosts.size && idleSeconds < 60) {
      try {
        const script = bundle === 'com.apple.Safari'
          ? 'tell application "Safari" to get URL of current tab of front window'
          : 'tell application "Google Chrome" to get URL of active tab of front window';
        const response = await execFile('/usr/bin/osascript', ['-e', script], { timeout: 4000, maxBuffer: 8192 });
        try {
          const current = new URL(response.stdout.trim());
          browserVerified = true;
          if (current.protocol === 'https:') researchHost = current.hostname;
        } finally {
          response.stdout = '';
        }
      } catch {
        // Browser permission/signal failures are separate from ordinary outside work.
        browserVerified = false;
      }
    }
    return classifyHourlyActivity({ bundle, idleSeconds, researchHost, browserVerified }, hosts);
  } catch {
    return { active: false, reason_code: 'unavailable', reason: 'Activity detection unavailable' };
  } finally {
    if (front) front.stdout = '';
    if (idle) idle.stdout = '';
  }
}

class TrackingRequestError extends Error {
  constructor(status) {
    super('Tracking request was not accepted. Review the portal before continuing.');
    this.terminal = [401, 403, 409].includes(status);
  }
}
async function sendEvidence(evidence) {
  const response = await fetch(origin.origin + '/api/commerce?action=hourly-companion-heartbeat', {
    method: 'POST',
    headers: { Origin: origin.origin, Authorization: 'Hourly ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(evidence),
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  });
  if (!response.ok) throw new TrackingRequestError(response.status);
  return response.json();
}

let interval;
let finishPromise;
let controls;
const session = new HourlyCompanionSession({
  sessionId: randomUUID(),
  billable,
  note,
  readActivity: localState,
  sendEvidence,
  requestId: randomUUID,
  now: Date.now,
  onState: state => console.log(state.reason),
  onError: error => {
    console.error('Tracking evidence could not be confirmed. Review the session record before relying on its totals.');
    if (error instanceof TrackingRequestError && error.terminal) void finish();
  },
  onLimit: () => {
    console.log('Authorized time cap reached. Ending this session.');
    void finish();
  },
});

function finish() {
  if (finishPromise) return finishPromise;
  if (interval) clearInterval(interval);
  console.log('Ending the session and confirming the final nonbillable state…');
  finishPromise = (async () => {
    const confirmed = await session.stop();
    if (!confirmed)
      console.error('Session end could not be confirmed. Review the portal. The remaining server lease expires within 90 seconds.');
    controls?.close();
    process.stdin.pause();
    process.exitCode = confirmed ? 0 : 1;
  })();
  return finishPromise;
}

controls = createInterface({ input: process.stdin, output: process.stdout });
controls.on('line', line => {
  switch (line.trim().toLowerCase()) {
    case 'pause': void session.pause(); break;
    case 'resume': void session.resume(); break;
    case 'quit': void finish(); break;
    default: console.log('Commands: pause, resume, quit.');
  }
});
controls.on('close', () => { void finish(); });
process.on('SIGINT', () => { void finish(); });
process.on('SIGTERM', () => { void finish(); });
console.log('Opted-in project session started. Only category evidence, bounded idle time and your task note leave this device.');
console.log('Commands: pause, resume, quit.');
interval = setInterval(() => { void session.tick(); }, 5000);
await session.tick();
