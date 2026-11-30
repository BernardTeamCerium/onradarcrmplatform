import "server-only";
import { leadFromFields } from "./inbound";
import { addLeads } from "./leads";
import { matchSource, OTHER } from "./sources";
import type { Client, Lead } from "./types";

/**
 * Netlify Forms: each lead-form submission on the client's Netlify sites. Netlify posts it here through a
 * "Form submission notification → HTTP POST request", and past submissions can be imported with the Netlify API.
 * Payload (webhook and API alike): { id, form_name, form_id, site_url, created_at, data: {...fields, ip, user_agent,
 * referrer}, ordered_human_fields: [{ title, name, value }], human_fields: { Title: value } }.
 */
export interface NetlifySubmission {
  id?: string;
  form_name?: string;
  form_id?: string;
  site_url?: string;
  created_at?: string;
  data?: Record<string, unknown>;
  human_fields?: Record<string, unknown>;
  ordered_human_fields?: { title?: string; name?: string; value?: unknown }[];
}

// Netlify's own bookkeeping fields, spam traps and tracking that aren't answers.
const SKIP = /^(ip|user[_-]?agent|referrer|form[_-]?name|bot[_-]?field|g-recaptcha-response|recaptcha|honeypot|_.*|utm_(medium|campaign|term|content|id)|fbclid|gclid|ttclid)$/i;

const text = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : v === null || v === undefined ? "" : typeof v === "object" ? "" : String(v)).trim();

function utmSource(data: Record<string, unknown>) {
  const direct = text(data.utm_source ?? data.utmSource ?? data.source_utm);
  if (direct) return direct;
  for (const k of ["referrer", "page", "page_url", "url", "landing_page"]) {
    const u = text(data[k]);
    if (!u) continue;
    try {
      const s = new URL(u).searchParams.get("utm_source");
      if (s) return s;
    } catch {
      /* not a URL */
    }
  }
  return "";
}

/** Builds a lead from one submission. `sourceOverride` (from the webhook URL's &source=) wins. */
export function leadFromNetlify(client: Client, sub: NetlifySubmission, sourceOverride?: string): Omit<Lead, "id" | "status" | "statusUpdatedAt"> {
  const data = sub.data ?? {};
  const pairs: [string, string][] = [];
  if (Array.isArray(sub.ordered_human_fields) && sub.ordered_human_fields.length) {
    for (const f of sub.ordered_human_fields) {
      const key = f.name ?? f.title ?? "";
      if (!key || SKIP.test(key)) continue;
      pairs.push([f.title || key, text(f.value)]);
    }
  } else {
    for (const [k, v] of Object.entries(data)) if (!SKIP.test(k)) pairs.push([k.replace(/[_-]+/g, " "), text(v)]);
  }
  // Source: the webhook's own source, else a utm_source / source field, else the form's name, else the site.
  const formSource = text(data.source ?? data.lead_source ?? data["lead-source"]);
  const candidates = [sourceOverride, utmSource(data), formSource, sub.form_name, sub.site_url].filter(Boolean) as string[];
  const matched = candidates.map((c) => matchSource(client, c)).find((m) => m !== OTHER);
  const lead = leadFromFields(client, pairs.filter(([l]) => !/^(source|lead source)$/i.test(l)), {
    source: matched ?? sourceOverride ?? (sub.form_name ? `Website form: ${sub.form_name}` : "Website form"),
    channel: "netlify",
    externalId: sub.id ? `netlify:${sub.id}` : undefined,
    receivedAt: sub.created_at && !Number.isNaN(Date.parse(sub.created_at)) ? new Date(sub.created_at).toISOString() : undefined,
  });
  if (matched) lead.source = matched;
  else if (sourceOverride) lead.source = sourceOverride;
  const extra: { question: string; answer: string }[] = [];
  if (sub.form_name) extra.push({ question: "Form", answer: sub.form_name });
  if (sub.site_url) extra.push({ question: "Website", answer: sub.site_url });
  const ref = text(data.referrer);
  if (ref) extra.push({ question: "Page", answer: ref });
  lead.answers.push(...extra);
  return lead;
}

// ---------------------------------------------------------------------------
// Importing past submissions with the Netlify API (personal access token).

const API = () => process.env.NETLIFY_API_URL || "https://api.netlify.com/api/v1";

async function nf<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API()}${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 401 || res.status === 403) throw new Error("Netlify rejected the access token. Create one under User settings → Applications → Personal access tokens.");
  if (res.status === 404) throw new Error(`Netlify couldn't find "${decodeURIComponent(path.split("/")[2] ?? "")}". Use the site's Netlify address (e.g. sfg-landing.netlify.app) or its site ID.`);
  if (!res.ok) throw new Error(`Netlify returned ${res.status}`);
  return (await res.json()) as T;
}

/** "https://sfg-landing.netlify.app/thanks" → "sfg-landing.netlify.app"; a site ID passes through. */
export const siteIdFrom = (s: string) => s.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");

export async function importNetlify(client: Client, opts: { token: string; sites: string[] }) {
  let read = 0;
  let added = 0;
  let skipped = 0;
  for (const site of opts.sites) {
    const id = encodeURIComponent(siteIdFrom(site));
    const forms = await nf<{ id: string; name: string }[]>(opts.token, `/sites/${id}/forms`);
    const formName = new Map(forms.map((f) => [f.id, f.name]));
    for (let page = 1; page <= 100; page++) {
      const subs = await nf<NetlifySubmission[]>(opts.token, `/sites/${id}/submissions?per_page=100&page=${page}`);
      if (!subs.length) break;
      read += subs.length;
      const leads = subs.map((s) => leadFromNetlify(client, { ...s, form_name: s.form_name ?? (s.form_id ? formName.get(s.form_id) : undefined) }));
      const r = await addLeads(client.id, leads);
      added += r.added;
      skipped += r.skipped;
      if (subs.length < 100) break;
    }
  }
  return { read, added, skipped };
}
