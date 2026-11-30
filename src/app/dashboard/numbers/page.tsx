import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ClientHeader } from "@/components/ClientHeader";
import { ClientTabs } from "@/components/ClientTabs";
import { NumbersView } from "@/components/NumbersView";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/store";
import { tabHidden } from "@/lib/tabs";

export const dynamic = "force-dynamic";

export default async function ClientNumbersPage({ searchParams }: { searchParams: Promise<{ month?: string; msg?: string }> }) {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin");
  const client = user.clientId ? await getClient(user.clientId) : null;
  if (!client) redirect("/dashboard");
  if (tabHidden(client, "numbers")) redirect("/dashboard");
  return (
    <AppShell user={user} client={client} active="dashboard">
      <div className="stack">
        <ClientHeader client={client} subtitle="Monthly numbers, entered by the team" />
        <ClientTabs base="/dashboard" active="numbers" hidden={client.hiddenTabs} />
        <NumbersView client={client} basePath="/dashboard/numbers" search={await searchParams} />
      </div>
    </AppShell>
  );
}
