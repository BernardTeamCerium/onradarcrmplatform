"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getLocation } from "@/lib/ghl";
import { fetchIcs, googleAddressProblem } from "@/lib/ics";
import { deleteSheet, loadSheet } from "@/lib/sheet";
import { HIDEABLE_TABS } from "@/lib/tabs";
import { withBooked } from "@/lib/appointments";
import { removeSampleLeads } from "@/lib/leads";
import { clearMetricsCache } from "@/lib/metrics";
import { withProduction } from "@/lib/production";
import { DEFAULT_SOURCES, deleteLogo, isSampleAgent, getClient, newId, randomSecret, slugify, updateDb, writeLogo } from "@/lib/store";
import type { Client, Role } from "@/lib/types";

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const settingsPath = (id: string, msg: string) => `/admin/clients/${id}/settings?msg=${encodeURIComponent(msg)}`;

async function mutateClient(id: string, fn: (c: Client) => void) {
  await updateDb((db) => {
    const client = db.clients.find((c) => c.id === id);
    if (!client) throw new Error("Client not found");
    fn(client);
  });
  clearMetricsCache(id);
  revalidatePath("/", "layout");
}

const LOGO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
};

async function saveLogo(clientId: string, file: File) {
  const ext = LOGO_EXT[file.type];
  if (!ext) throw new Error("Logo must be a PNG, JPG, WEBP, or SVG file.");
  if (file.size > 2 * 1024 * 1024) throw new Error("Logo must be under 2 MB.");
  const name = `${clientId}-${Date.now()}${ext}`;
  await writeLogo(name, Buffer.from(await file.arrayBuffer()));
  return name;
}

export async function createClient(form: FormData) {
  await requireAdmin();
  const name = str(form, "name");
  if (!name) redirect("/admin/clients/new?msg=Name+is+required");
  const id = newId("cl");
  await updateDb((db) => {
    db.clients.push({
      id,
      name,
      slug: slugify(name),
      industry: str(form, "industry") || undefined,
      brandColor: str(form, "brandColor") || "#1f3a5f",
      ghl: { locationId: str(form, "locationId"), apiToken: str(form, "apiToken"), applicationStageKeywords: ["application", "submitted"] },
      spend: [],
      averagePremium: Number(str(form, "averagePremium")) || 0,
      figures: [],
      yearly: [],
      sources: DEFAULT_SOURCES,
      agents: [],
      timeZone: "America/Chicago",
      typeformSecret: randomSecret(),
      inboundKey: randomSecret(),
      demoMode: !str(form, "apiToken"),
      createdAt: new Date().toISOString(),
    });
  });
  const logo = form.get("logo");
  if (logo instanceof File && logo.size > 0) {
    try {
      const file = await saveLogo(id, logo);
      await mutateClient(id, (c) => (c.logo = file));
    } catch (err) {
      redirect(settingsPath(id, `Client created, but the logo was not saved: ${(err as Error).message}`));
    }
  }
  revalidatePath("/admin");
  redirect(settingsPath(id, "Client created. Add marketing spend and a login for them below."));
}

export async function updateProfile(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const logo = form.get("logo");
  let logoFile: string | undefined;
  if (logo instanceof File && logo.size > 0) {
    try {
      logoFile = await saveLogo(id, logo);
    } catch (err) {
      redirect(settingsPath(id, (err as Error).message));
    }
  }
  const previous = (await getClient(id))?.logo;
  await mutateClient(id, (c) => {
    c.name = str(form, "name") || c.name;
    c.slug = slugify(c.name);
    c.industry = str(form, "industry") || undefined;
    c.brandColor = str(form, "brandColor") || c.brandColor;
    c.averagePremium = Math.max(0, Number(str(form, "averagePremium")) || 0);
    c.primaryAgent = str(form, "primaryAgent") || undefined;
    if (logoFile) c.logo = logoFile;
  });
  if (logoFile && previous && !/^(https?:|\/)/.test(previous)) {
    await deleteLogo(previous);
  }
  redirect(settingsPath(id, "Profile saved."));
}

export async function removeLogo(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const previous = (await getClient(id))?.logo;
  await mutateClient(id, (c) => (c.logo = undefined));
  if (previous && !/^(https?:|\/)/.test(previous)) await deleteLogo(previous);
  redirect(settingsPath(id, "Logo removed."));
}

export async function updateGhl(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const token = str(form, "apiToken");
  await mutateClient(id, (c) => {
    c.ghl.locationId = str(form, "locationId");
    if (token) c.ghl.apiToken = token;
    if (form.get("clearToken") === "on") c.ghl.apiToken = "";
    c.ghl.applicationStageKeywords = str(form, "applicationStageKeywords")
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    c.demoMode = form.get("demoMode") === "on";
  });
  redirect(settingsPath(id, "CRM connection saved."));
}

export async function testConnection(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const client = await getClient(id);
  if (!client?.ghl.apiToken || !client.ghl.locationId) {
    redirect(settingsPath(id, "Add a Location ID and Private Integration token first."));
  }
  let msg: string;
  try {
    const loc = await getLocation({ locationId: client.ghl.locationId, apiToken: client.ghl.apiToken });
    msg = `Connected to CRM sub-account "${loc.name}".`;
  } catch (err) {
    msg = `Connection failed: ${(err as Error).message}`;
  }
  redirect(settingsPath(id, msg));
}

export async function addSpend(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const month = str(form, "month");
  const amount = Number(str(form, "amount"));
  if (!/^\d{4}-\d{2}$/.test(month) || !Number.isFinite(amount) || amount < 0) {
    redirect(settingsPath(id, "Enter a month and a marketing spend amount of 0 or more."));
  }
  await mutateClient(id, (c) => {
    c.spend.push({ id: newId("sp"), month, amount, note: str(form, "note") || undefined, source: str(form, "source") || undefined });
    c.spend.sort((a, b) => b.month.localeCompare(a.month));
  });
  redirect(settingsPath(id, "Marketing spend added."));
}

export async function deleteSpend(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const spendId = str(form, "spendId");
  await mutateClient(id, (c) => (c.spend = c.spend.filter((s) => s.id !== spendId)));
  redirect(settingsPath(id, "Marketing spend entry removed."));
}

export async function saveFigures(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const month = str(form, "month");
  const num = (key: string) => {
    const v = str(form, key).replace(/[$,\s]/g, "");
    return v === "" ? undefined : Number(v);
  };
  const appointments = num("appointments");
  const premium = num("premium");
  const bad = (v: number | undefined) => v !== undefined && (!Number.isFinite(v) || v < 0);
  if (!/^\d{4}-\d{2}$/.test(month) || bad(appointments) || bad(premium) || (appointments === undefined && premium === undefined)) {
    redirect(settingsPath(id, "Enter a month and at least one figure (0 or more)."));
  }
  await mutateClient(id, (c) => {
    c.figures = c.figures.filter((f) => f.month !== month);
    c.figures.push({ id: newId("fig"), month, appointments: appointments === undefined ? undefined : Math.round(appointments), premium });
    c.figures.sort((a, b) => b.month.localeCompare(a.month));
  });
  redirect(settingsPath(id, "Monthly figures saved."));
}

export async function deleteFigures(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const figId = str(form, "figId");
  await mutateClient(id, (c) => (c.figures = c.figures.filter((f) => f.id !== figId)));
  redirect(settingsPath(id, "Monthly figures removed."));
}

const YEAR_FIELDS = [
  "submitted", "paid", "chargebacks", "apptsSet", "connectedAppts",
  "targetSubmitted", "targetPaid", "targetChargebacks", "targetApptsSet", "targetConnectedAppts",
] as const;

export async function saveYear(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const year = Number(str(form, "year"));
  const original = Number(str(form, "originalYear")) || year;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) redirect(settingsPath(id, "Enter a valid year.") + "#yearly");
  const record: Record<string, number | undefined> = {};
  for (const f of YEAR_FIELDS) {
    const raw = str(form, f).replace(/[$,\s]/g, "");
    const n = raw === "" ? undefined : Number(raw);
    if (n !== undefined && (!Number.isFinite(n) || n < 0)) redirect(settingsPath(id, `Check the ${f} value for ${year}.`) + "#yearly");
    record[f] = n;
  }
  await mutateClient(id, (c) => {
    c.yearly = c.yearly.filter((y) => y.year !== original && y.year !== year);
    c.yearly.push({
      year,
      submitted: record.submitted ?? 0,
      paid: record.paid ?? 0,
      chargebacks: record.chargebacks ?? 0,
      apptsSet: record.apptsSet ?? 0,
      connectedAppts: record.connectedAppts ?? 0,
      targetSubmitted: record.targetSubmitted,
      targetPaid: record.targetPaid,
      targetChargebacks: record.targetChargebacks,
      targetApptsSet: record.targetApptsSet,
      targetConnectedAppts: record.targetConnectedAppts,
    });
    c.yearly.sort((a, b) => a.year - b.year);
  });
  redirect(settingsPath(id, `${year} saved.`) + "#yearly");
}

export async function deleteYear(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const year = Number(str(form, "year"));
  await mutateClient(id, (c) => (c.yearly = c.yearly.filter((y) => y.year !== year)));
  redirect(settingsPath(id, `${year} removed.`) + "#yearly");
}

export async function saveSources(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const names = form.getAll("name").map((v) => String(v).trim());
  const matches = form.getAll("match").map((v) => String(v));
  const seen = new Set<string>();
  const sources = names
    .map((name, i) => ({
      name,
      match: (matches[i] ?? "").split(",").map((k) => k.trim().toLowerCase()).filter(Boolean),
    }))
    .filter((src) => src.name && !seen.has(src.name.toLowerCase()) && seen.add(src.name.toLowerCase()));
  await mutateClient(id, (c) => {
    c.sources = sources.map((src) => ({ name: src.name, match: src.match.length ? src.match : [src.name.toLowerCase()] }));
  });
  redirect(settingsPath(id, "Marketing sources saved.") + "#sources");
}

export async function saveAgents(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const ids = form.getAll("agentId").map(String);
  const names = form.getAll("agentName").map((v) => String(v).trim());
  const crm = form.getAll("crmUserId").map((v) => String(v).trim());
  const ics = form.getAll("googleIcsUrl").map((v) => String(v).trim().replace(/^webcal:/i, "https:"));
  if (ics.some((u) => u && !/^https:\/\/[^\s]+$/i.test(u))) {
    redirect(settingsPath(id, "Google Calendar addresses must start with https:// (use the secret address in iCal format).") + "#agents");
  }
  for (let i = 0; i < ics.length; i++) {
    const problem = ics[i] ? googleAddressProblem(ics[i]) : null;
    if (problem) redirect(settingsPath(id, `${names[i] || "Agent"}: ${problem}`) + "#agents");
  }
  const tz = str(form, "timeZone");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    redirect(settingsPath(id, "That time zone isn't recognised. Use a name like America/Chicago.") + "#agents");
  }
  await mutateClient(id, (c) => {
    c.agents = names
      .map((name, i) => ({ id: ids[i] || newId("ag"), name, crmUserId: crm[i] || undefined, googleIcsUrl: ics[i] || undefined }))
      .filter((a) => a.name);
    c.timeZone = tz || c.timeZone;
    c.calendarSamples = form.get("calendarSamples") === "on";
  });
  // Try each calendar now so a wrong address shows up here, not later on the Calendar tab.
  const zone = (await getClient(id))?.timeZone ?? "America/Chicago";
  const checks = await Promise.all(
    names.map(async (name, i) => {
      if (!name || !ics[i]) return null;
      try {
        const events = await fetchIcs(ics[i], zone, true);
        return `${name}'s Google Calendar is connected (${events.length} event${events.length === 1 ? "" : "s"} found).`;
      } catch (err) {
        return `${name}'s Google Calendar couldn't be read: ${(err as Error).message}.`;
      }
    }),
  );
  redirect(settingsPath(id, ["Agents saved.", ...checks.filter(Boolean)].join(" ")) + "#agents");
}

/**
 * Takes a client out of demo: sample data is switched off everywhere and every piece of sample data is removed
 * (sample/test leads and their bookings, sample production entries, monthly figure overrides, sample agents).
 * Real entries (yearly results, spend, logged production, real leads, settings) are kept.
 */
export async function goLive(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  if (str(form, "confirm").toUpperCase() !== "GO LIVE") redirect(settingsPath(id, "Type GO LIVE to confirm.") + "#go-live");
  const client = await getClient(id);
  if (!client) redirect("/admin");

  const leadIds = new Set(await removeSampleLeads(id));
  const bookings = await withBooked(id, (list) => {
    const before = list.length;
    for (let i = list.length - 1; i >= 0; i--) if (leadIds.has(list[i].leadId)) list.splice(i, 1);
    return before - list.length;
  });
  const production = await withProduction(client, (entries) => {
    const before = entries.length;
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].sample) entries.splice(i, 1);
    return before - entries.length;
  });
  let figures = 0;
  let agents = 0;
  await mutateClient(id, (c) => {
    figures = c.figures.length;
    agents = c.agents.filter(isSampleAgent).length;
    c.figures = [];
    c.agents = c.agents.filter((a) => !isSampleAgent(a));
    c.demoMode = false;
    c.calendarSamples = false;
  });

  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const removed = [
    plural(leadIds.size, "sample lead"),
    bookings && plural(bookings, "booking"),
    plural(production, "sample production entry").replace("entrys", "entries"),
    figures && plural(figures, "monthly figure override"),
    agents && plural(agents, "sample agent"),
  ].filter(Boolean);
  redirect(settingsPath(id, `${client.name} is live. Removed ${removed.join(", ")}.`));
}

export async function deleteClient(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  if (str(form, "confirm") !== "DELETE") redirect(settingsPath(id, 'Type DELETE to confirm removing this client.'));
  await updateDb((db) => {
    db.clients = db.clients.filter((c) => c.id !== id);
    db.users = db.users.filter((u) => u.clientId !== id);
  });
  clearMetricsCache(id);
  revalidatePath("/admin");
  redirect("/admin");
}

export async function createUser(form: FormData) {
  await requireAdmin();
  const email = str(form, "email").toLowerCase();
  const password = str(form, "password");
  const role = (str(form, "role") === "admin" ? "admin" : "client") as Role;
  const clientId = str(form, "clientId") || undefined;
  const back = str(form, "returnTo") || "/admin/users";
  const sep = back.includes("?") ? "&" : "?";
  const fail = (m: string) => redirect(`${back}${sep}msg=${encodeURIComponent(m)}`);

  if (!email || !email.includes("@")) fail("Enter a valid email.");
  if (password.length < 8) fail("Password must be at least 8 characters.");
  if (role === "client" && !clientId) fail("Choose which client this user belongs to.");

  const ok = await updateDb(async (db) => {
    if (db.users.some((u) => u.email === email)) return false;
    db.users.push({
      id: newId("usr"),
      email,
      name: str(form, "name") || email,
      passwordHash: await bcrypt.hash(password, 10),
      role,
      clientId: role === "client" ? clientId : undefined,
      createdAt: new Date().toISOString(),
    });
    return true;
  });
  if (!ok) fail("A user with that email already exists.");
  revalidatePath("/admin", "layout");
  redirect(`${back}${sep}msg=${encodeURIComponent(`Login created for ${email}.`)}`);
}

export async function resetPassword(form: FormData) {
  await requireAdmin();
  const userId = str(form, "userId");
  const password = str(form, "password");
  const back = str(form, "returnTo") || "/admin/users";
  const sep = back.includes("?") ? "&" : "?";
  if (password.length < 8) redirect(`${back}${sep}msg=${encodeURIComponent("Password must be at least 8 characters.")}`);
  const hash = await bcrypt.hash(password, 10);
  await updateDb((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (u) u.passwordHash = hash;
  });
  redirect(`${back}${sep}msg=${encodeURIComponent("Password updated.")}`);
}

export async function deleteUser(form: FormData) {
  const admin = await requireAdmin();
  const userId = str(form, "userId");
  const back = str(form, "returnTo") || "/admin/users";
  const sep = back.includes("?") ? "&" : "?";
  if (userId === admin.id) redirect(`${back}${sep}msg=${encodeURIComponent("You can't delete your own account.")}`);
  await updateDb((db) => {
    db.users = db.users.filter((u) => u.id !== userId);
  });
  revalidatePath("/admin", "layout");
  redirect(`${back}${sep}msg=${encodeURIComponent("User removed.")}`);
}

export async function savePipelineStages(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const seen = new Set<string>();
  const stages = str(form, "stages")
    .split(/\r?\n/)
    .map((s) => s.trim().slice(0, 40))
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
  if (form.get("reset") === "on" || stages.length === 0) {
    await mutateClient(id, (c) => (c.pipelineStages = undefined));
    redirect(settingsPath(id, "Pipeline stages reset to the defaults.") + "#stages");
  }
  await mutateClient(id, (c) => (c.pipelineStages = stages.slice(0, 20)));
  redirect(settingsPath(id, "Pipeline stages saved.") + "#stages");
}

/** Which tabs the client's own logins see (Overview always shows; admins see everything). */
export async function saveClientTabs(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const shown = new Set(form.getAll("show").map(String));
  await mutateClient(id, (c) => {
    const hidden = HIDEABLE_TABS.map((t) => t.key).filter((k) => !shown.has(k));
    c.hiddenTabs = hidden.length ? hidden : undefined;
  });
  redirect(settingsPath(id, "Client view saved.") + "#client-view");
}

export async function disconnectSheet(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  if (await loadSheet(id)) await deleteSheet(id);
  clearMetricsCache(id);
  revalidatePath("/", "layout");
  redirect(settingsPath(id, "Reporting sheet disconnected. Its numbers no longer show (remove the script from the sheet too).") + "#sheet");
}

/** Which Google Calendar events count as client appointments. */
export async function saveCalendarFilter(form: FormData) {
  await requireAdmin();
  const id = str(form, "clientId");
  const mode = str(form, "mode");
  const keywords = str(form, "keywords").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 20);
  if (!["smart", "keywords", "all"].includes(mode)) redirect(settingsPath(id, "Choose which events count.") + "#appt-filter");
  if (mode === "keywords" && keywords.length === 0) redirect(settingsPath(id, "Add at least one title word.") + "#appt-filter");
  await mutateClient(id, (c) => {
    c.calendarFilter = { mode: mode as "smart" | "keywords" | "all", keywords };
  });
  redirect(settingsPath(id, "Calendar filter saved.") + "#appt-filter");
}
