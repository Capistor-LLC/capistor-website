import { analyticsPath } from "./analyticsPaths";
import {searchSource} from "./attribution";
import { supabase } from "../lib/supabase";
export async function api<T>(
  action: string,
  body?: unknown,
  query: Record<string, string> = {},
): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(
    `/api/commerce?${new URLSearchParams({ action, ...query })}`,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(data.session
          ? { Authorization: `Bearer ${data.session.access_token}` }
          : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  const payload = await res
    .json()
    .catch(() => ({ error: "The service is temporarily unavailable." }));
  if (!res.ok)
    throw new Error(payload.error || "The request could not be completed.");
  return payload as T;
}
export async function trackJourney(
  eventType: "visit" | "product_view" | "product_click" | "checkout_start" | "checkout_details" |
    "checkout_abandoned" | "policy_view" | "document_load" | "route_transition",
  timing?: { elapsed_ms: number; ttfb_ms?: number },
) {
  try {
    if (localStorage.getItem("capistor-analytics-consent") !== "granted") return;
    const path = window.location.pathname;
    if (!analyticsPath(path, eventType.startsWith("checkout_"))) return;
    const current = Date.now();
    const storageKey = "capistor-analytics-browser";
    const stored = JSON.parse(localStorage.getItem(storageKey) || "null");
    const browser = stored && typeof stored.id === "string" && stored.expires > current
      ? stored
      : { id: crypto.randomUUID(), expires: current + 30 * 86400 * 1000 };
    localStorage.setItem(storageKey, JSON.stringify(browser));
    const source = searchSource();
    await fetch("/api/commerce?action=track", {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        consent: true,
        anonymous_id: browser.id,
        event_id: crypto.randomUUID(),
        event_type: eventType,
        path,
        ...(source ? { metadata: { search_source: source } } : {}),
        ...timing,
      }),
      keepalive: true,
    });
  } catch {
    /* Optional analytics must never interrupt the customer journey. */
  }
}
export async function exportRecord(
  id: string,
  format: "json" | "csv",
  reference: string,
) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(
    `/api/commerce?action=export&id=${encodeURIComponent(id)}&format=${format}`,
    { headers: { Authorization: `Bearer ${data.session?.access_token}` } },
  );
  if (!res.ok)
    throw new Error("Could not export this record. Please try again.");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${reference}.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function uploadFile(
  file: File,
  destination: { order_id?: string; item_id?: string },
  version: string,
) {
  if (file.size > 25 * 1024 * 1024)
    throw new Error("Maximum file size is 25 MB.");
  const buffer = await file.arrayBuffer();
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
  )
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const request = await api<{ id: string; url: string }>("upload", {
    ...destination,
    filename: file.name,
    size_bytes: file.size,
    sha256: hash,
    version_label: version,
  });
  const put = await fetch(request.url, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  });
  if (!put.ok)
    throw new Error("The upload did not complete. Please try again.");
  await api("finish-upload", { file_id: request.id });
}
