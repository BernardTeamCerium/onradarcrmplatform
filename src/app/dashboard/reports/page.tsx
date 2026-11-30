import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ClientHeader } from "@/components/ClientHeader";
import { ClientTabs } from "@/components/ClientTabs";
import { ReportsView } from "@/components/ReportsView";
import { TrendsView } from "@/components/TrendsView";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/store";
import { tabHidden } from "@/lib/tabs";

export const dynamic = "force-dynamic";

export default async function ClientReportsPage({ searchParams }: { searchParams: Promise<{ year?: string; agent?: string; source?: string }> }) {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin");
  const client = user.clientId ? await getClient(user.clientId) : null;
  if (!client) redirect("/dashboard");
  if (tabHidden(client, "reports")) redirect("/dashboard");
  return (
    <AppShell user={user} client={client} active="dashboard">
      <div className="stack">
        <ClientHeader client={client} subtitle="The numbers in depth: month by month and year by year" />
        <ClientTabs base="/dashboard" active="reports" hidden={client.hiddenTabs} />
        <ReportsView client={client} basePath="/dashboard/reports" search={await searchParams} />
        <section className="stack" id="years" style={{ marginTop: 16, scrollMarginTop: 16 }}>
          <div>
            <h2 style={{ margin: 0 }}>Year by year</h2>
            <p className="muted small" style={{ margin: "4px 0 0" }}>Submitted, paid and chargebacks for the last three years against targets, with growth and what&apos;s needed to hit this year&apos;s goals.</p>
          </div>
          <TrendsView client={client} />
        </section>
      </div>
    </AppShell>
  );
}
