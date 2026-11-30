import { redirect } from "next/navigation";

/** Trends now lives on the Reports tab ("Year by year"). */
export default async function AdminTrendsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/clients/${id}/reports#years`);
}
