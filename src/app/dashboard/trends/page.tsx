import { redirect } from "next/navigation";

/** Trends now lives on the Reports tab ("Year by year"). */
export default function ClientTrendsPage() {
  redirect("/dashboard/reports#years");
}
