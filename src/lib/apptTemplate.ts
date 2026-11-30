import type { Client } from "./types";

/**
 * Client appointments on a Google Calendar. Agents (or the booking tool) use one simple template so OnRadar can
 * tell client appointments from internal meetings and read the prospect's details:
 *
 *   Title:        Appt - Jane Smith - New money
 *   Description:  Phone: (985) 555-0142
 *                 Email: jane@example.com
 *                 Location: Covington, LA
 *                 Assets: $500,000
 *                 Type: New money
 */

export const DEFAULT_APPT_KEYWORDS = ["Appt", "Appointment", "Consultation"];

export const TEMPLATE_TITLE = "Appt - Jane Smith - New money";
export const TEMPLATE_DESCRIPTION = ["Phone: (985) 555-0142", "Email: jane@example.com", "Location: Covington, LA", "Assets: $500,000", "Type: New money"].join("\n");

export function calendarFilterOf(client: Client) {
  const f = client.calendarFilter;
  return { mode: f?.mode ?? "smart", keywords: f?.keywords?.length ? f.keywords : DEFAULT_APPT_KEYWORDS };
}

export interface TemplateFields {
  /** Title starts with an appointment keyword ("Appt - …"). */
  isTemplate: boolean;
  /** A keyword appears anywhere in the title. */
  hasKeyword: boolean;
  name?: string;
  phone?: string;
  email?: string;
  city?: string;
  state?: string;
  assets?: number;
  assetsLabel?: string;
  type?: string;
  age?: string;
}

const LABELS: [RegExp, keyof TemplateFields][] = [
  [/^(client|prospect|name|client name|attendee|invitee)$/i, "name"],
  [/^(phone|phone number|cell|mobile)$/i, "phone"],
  [/^(email|e-mail|email address)$/i, "email"],
  [/^(location|city|city\/state|city, state|address)$/i, "city"],
  [/^(state)$/i, "state"],
  [/^(assets|investable assets|portfolio|savings|amount|retirement savings)$/i, "assetsLabel"],
  [/^(type|meeting type|appointment type|appt type|purpose|reason)$/i, "type"],
  [/^(age)$/i, "age"],
];

/** "$500,000" → 500000; "$250k-$500k" → 375000 (middle of the range); "1.2M" → 1200000. */
export function assetsValue(label: string) {
  const nums = [...label.replace(/,/g, "").matchAll(/\$?\s*(\d+(?:\.\d+)?)\s*([kKmM])?/g)]
    .map((m) => Number(m[1]) * (m[2] ? (m[2].toLowerCase() === "m" ? 1_000_000 : 1_000) : 1))
    .filter((n) => n >= 1000);
  if (!nums.length) return undefined;
  return nums.length > 1 ? Math.round((nums[0] + nums[1]) / 2) : nums[0];
}

export function parseEvent(title: string, description: string, location: string, keywords: string[]): TemplateFields {
  const kw = keywords.map((k) => k.toLowerCase()).filter(Boolean);
  const t = title.trim();
  const lower = t.toLowerCase();
  const out: TemplateFields = {
    isTemplate: kw.some((k) => lower.startsWith(k)),
    hasKeyword: kw.some((k) => lower.includes(k)),
  };
  // Title: "Appt - Jane Smith - New money" (dash, en dash, pipe or colon between parts).
  if (out.isTemplate) {
    const parts = t.split(/\s+[-–—|:]\s+|\s*[|:]\s*/).map((p) => p.trim()).filter(Boolean);
    if (parts[1]) out.name = parts[1];
    if (parts[2]) out.type = parts.slice(2).join(" - ");
  }
  // Description: "Label: value" lines (HTML from Google is reduced to text first).
  const desc = description.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  for (const line of desc.split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Za-z][A-Za-z /,]{1,30}?)\s*:\s*(.+)$/);
    if (!m) continue;
    const key = LABELS.find(([re]) => re.test(m[1].trim()))?.[1];
    if (key && out[key] === undefined) (out as unknown as Record<string, string>)[key] = m[2].trim();
  }
  const place = String(out.city ?? location ?? "").trim();
  const cs = place.match(/([A-Za-z .'-]+),\s*([A-Z]{2})\b/);
  if (cs) {
    out.city = cs[1].trim().split(/\s{2,}/).pop();
    out.state ??= cs[2];
  } else if (out.city && /^\d/.test(out.city)) out.city = undefined; // a street address without a city
  if (out.assetsLabel) out.assets = assetsValue(out.assetsLabel);
  return out;
}

/** Whether an event counts as a client appointment under the client's setting. */
export function isClientAppointment(mode: "smart" | "keywords" | "all", f: TemplateFields, matchedLead: boolean) {
  if (mode === "all") return true;
  if (mode === "keywords") return f.hasKeyword;
  return f.hasKeyword || matchedLead || !!(f.email || f.phone);
}
