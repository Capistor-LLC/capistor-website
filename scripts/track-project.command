#!/bin/zsh
set -eu
cd "${0:A:h}/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || [[ ! -d node_modules/tsx ]]; then
  echo "This launcher requires Node.js and the website's npm dependencies."
  exit 1
fi
print 'Capistor · Track an authorised project'
print 'Open Engineering hours in the project, then create a pairing code.'
print 'This session records billable time for approved design apps and any research sites you select.'
print 'It pauses for idle time, other apps and unlisted sites. Press Ctrl+C to stop.'
print 'Browser research is off by default. Adding sites permits local checks of the active Safari or Chrome tab.'
print 'Only activity categories and times are sent. No URLs, app names, screenshots or key contents are sent.'
read -rs 'token?Paste your project pairing code (hidden) and press Return: '
print
[[ ${#token} == 43 ]] || { print 'Invalid code. No tracking started.'; exit 1; }
read -r 'sites?Optional research hostnames, separated by spaces. Press Return for none: '
args=()
for host in ${=sites}; do args+=(--research-host "$host");done
read -r 'ok?Start billable tracking for this paired project? [y/N] '
[[ "$ok" == [Yy] ]] || { print 'No tracking started.'; exit 0; }
export CAPISTOR_HOURLY_TOKEN="$token"
unset token
exec node --import tsx scripts/hourly-companion.mjs --consent-native-activity --origin https://capistortechnologies.com --note "Project engineering" "${args[@]}"
