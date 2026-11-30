import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ClientHeader } from "@/components/ClientHeader";
import { ClientTabs } from "@/components/ClientTabs";
import { ReportsView } from "@/components/ReportsView";
import { TrendsView } from "@/components/TrendsView";
import { requireAdmin } from "@/lib/auth";
import { getClient } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ year?: string; agent?: string; source?: string }>;
}) {
  const user = await requireAdmin();
  const { id } = await params;
  const client = await getClient(id);
  if (!client) notFound();
  return (
    <AppShell user={user} active="overview">
      <p className="small" style={{ marginBottom: 12 }}>
        <Link href="/admin" className="muted">← All clients</Link>
      </p>
      <div className="stack">
        <ClientHeader client={client} subtitle="The numbers in depth: month by month and year by year" />
        <ClientTabs base={`/admin/clients/${id}`} active="reports" admin />
        <ReportsView client={client} basePath={`/admin/clients/${id}/reports`} search={await searchParams} admin />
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
