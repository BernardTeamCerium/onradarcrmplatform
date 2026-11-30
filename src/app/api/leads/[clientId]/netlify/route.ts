import { checkKey } from "@/lib/inbound";
import { addLead } from "@/lib/leads";
import { leadFromNetlify, type NetlifySubmission } from "@/lib/netlifyForms";
import { getClient } from "@/lib/store";

/**
 * Netlify Forms webhook: in Netlify, Form submission notifications → HTTP POST request → this URL
 * (?key=<client inbound key>, optionally &source=TV to credit every form on that site to one source).
 */
export async function POST(req: Request, { params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const url = new URL(req.url);
  const client = await getClient(clientId);
  if (!client || !checkKey(client, url.searchParams.get("key"))) {
    return Response.json({ error: "Unknown client or key" }, { status: 401 });
  }
  let body: NetlifySubmission & { payload?: NetlifySubmission };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Send the Netlify form submission as JSON" }, { status: 400 });
  }
  const sub = body.payload ?? body; // some relays wrap the submission in { payload }
  const lead = leadFromNetlify(client, sub, url.searchParams.get("source")?.trim() || undefined);
  if (!lead.email && !lead.phone && lead.name === "Unknown Lead") {
    return Response.json({ ok: true, ignored: "No name, email or phone in this submission" });
  }
  const saved = await addLead(clientId, lead);
  return Response.json({ ok: true, leadId: saved.id, name: saved.name, source: saved.source });
}
