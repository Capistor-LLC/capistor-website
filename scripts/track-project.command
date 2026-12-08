#!/bin/zsh
set -eu
cd "${0:A:h}/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || [[ ! -d node_modules/tsx ]]; then
  print "This launcher requires Node.js and the website's existing npm dependencies."
  exit 1
fi
print 'Capistor · Review a scoped engineering session'
print 'Open Engineering hours in the project, then create a pairing code.'
print 'This optional session classifies approved design tools and research sites you select.'
print 'Design and opted-in research may consume authorized time. Idle, social and outside work are nonbillable.'
print 'Unverified browser signals and unavailable detection stay paused and are flagged for review.'
print 'Browser research is off by default. Opting in permits local Safari/Chrome hostname classification.'
print 'Only category evidence, bounded idle seconds, a session UUID and your task note are sent.'
print 'No URLs, hostnames, app names, screenshots or key contents are recorded or uploaded.'
print 'Detection runs only while this process is opted in. Commands: pause, resume, quit. Ctrl-C ends the session.'
read -rs 'token?Paste your scoped pairing code (hidden) and press Return: '
print
[[ "$token" =~ '^[A-Za-z0-9_-]{43}$' ]] || { print 'Invalid code. No tracking started.'; exit 1; }
read -r 'note?Describe the authorized project task: '
[[ -n "${note//[[:space:]]/}" && ${#note} -le 1000 ]] || { print 'A scoped task note is required. No tracking started.'; exit 1; }
read -r 'sites?Optional engineering research hostnames, separated by spaces. Press Return for none: '
args=()
for host in ${=sites}; do args+=(--research-host "$host"); done
read -r 'charge?Count eligible design/research as billable within the authorized cap? [y/N] '
[[ "$charge" == [Yy] ]] || args+=(--nonbillable)
read -r 'ok?I consent to this local session classification and category evidence. Start? [y/N] '
[[ "$ok" == [Yy] ]] || { print 'No tracking started.'; exit 0; }
export CAPISTOR_HOURLY_TOKEN="$token"
unset token
exec node --import tsx scripts/hourly-companion.mjs --consent-native-activity --origin https://capistortechnologies.com --note "$note" "${args[@]}"
