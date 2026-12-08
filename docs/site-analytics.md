# Site analytics and availability monitoring

Open **Business workspace → Site analytics** with the owner or admin role and two-factor authentication. The dashboard separates consented public traffic from operational order counts.

## What the site measures

- Public page views and repeat views by language. Repeat views count additional views by the same consenting browser within the report window. Distinct browsers are an estimate of reach. Multiple devices, cleared storage and opt-outs affect these counts.
- Document load time and time to first byte from the browser's Navigation Timing API. Internal links have a separate time-to-render sample. It measures the route's committed page shell, which may still be fetching data. The dashboard uses the 75th percentile and reports the number of measured samples.
- Counts for consented product views, product selections, checkout started and request saved, along with broad Google referral and Google Ads categories.
- Aggregated counts of orders created in the reporting window that are now marked paid or completed. These counts come directly from order records and have independent coverage from consented traffic.

Tracking sends no authentication cookie, bearer token, order ID, contact details, query string or form data. Direct paths in private account areas are out of scope. Checkout actions are counted as a general stage. The published content check on the server prevents arbitrary paths from being stored as page names. A browser identifier expires after 30 days and is cleared when consent is withdrawn. The daily worker task purges the new observations after 30 days and probe readings after 180 days. Existing operational audit records retain their original lifecycle.

## Activate the independent uptime monitor

1. Apply `supabase/migrations/0012_site_analytics.sql`.
2. Generate a 32-byte random key with `openssl rand -hex 32`. Compute its SHA-256 locally over the exact 64-character hexadecimal value without a newline. Insert the hash only in Supabase using the SQL editor or a secured migration session.

   ```sql
   insert into public.website_probe_sources (name, key_hash)
   values ('github-actions', decode('<sha256-hex-of-monitor-key>', 'hex'))
   on conflict (name) do update set key_hash = excluded.key_hash;
   ```

3. In the GitHub repository hosting the deployed website, create the Actions variable `PROBE_DB_URL` for the production Supabase HTTPS project URL and the Actions variable `PROBE_DB_PUBLIC_KEY` for its public anonymous/publishable key. Add the original 64-character monitor key as the repository secret `PROBE_INGEST_KEY`. The workflow needs neither the Supabase service-role key nor Cloudflare credentials. Rotate the ingest key by repeating steps 2–3.
4. Once the workflow is on the repository's default branch, run **Actions → Capistor uptime → Run workflow**. Confirm that the two readings appear in Site analytics and that the Actions log reports the homepage and catalogue response checks.

GitHub runs the checks outside Cloudflare, approximately every 10 minutes. The probe validates both public HTTP responses and sends the outcomes directly to Supabase. Failures are recorded even if the website is unreachable. If Supabase is unavailable, details remain in the workflow log. Missing checks and unobserved windows are displayed as gaps. Use the first and last observed failure and the next successful check to bound an interruption. This sampled monitor cannot resolve the exact onset or recovery time, establish continuous regional availability, or verify Stripe, mail delivery or every private route. A single sampled monitor does not establish a multi-region availability SLA.

See [Navigation Timing API](https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/Navigation_timing) and [GitHub scheduling limits](https://docs.github.com/en/actions/how-tos/troubleshoot-workflows#scheduled-workflows-running-at-unexpected-times).
