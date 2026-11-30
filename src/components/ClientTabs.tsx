import Link from "next/link";

/** Section tabs for one client. `base` is the dashboard URL (/dashboard or /admin/clients/<id>). */
export function ClientTabs({
  base,
  active,
  admin,
  hidden,
}: {
  base: string;
  active: "dashboard" | "numbers" | "reports" | "calendar" | "marketing" | "geo" | "leads" | "pipeline" | "settings";
  admin?: boolean;
  /** Tabs the admin has hidden from this client (ignored for admins). */
  hidden?: string[];
}) {
  // Reporting is two tabs (Summary, Reports) plus Enter numbers; Engine, Production and Trends open from links on them.
  const tabs = [
    { key: "dashboard", label: "Summary", href: base },
    { key: "numbers", label: "Enter numbers", href: `${base}/numbers` },
    { key: "reports", label: "Reports", href: `${base}/reports` },
    { key: "pipeline", label: "Pipeline", href: `${base}/pipeline` },
    { key: "calendar", label: "Calendar", href: `${base}/calendar` },
    { key: "leads", label: "Leads", href: `${base}/leads` },
    // Marketing and Geo are for OnRadar admins only.
    ...(admin
      ? [
          { key: "marketing", label: "Marketing", href: `${base}/marketing` },
          { key: "geo", label: "Geo", href: `${base}/geo` },
          { key: "settings", label: "Settings", href: `${base}/settings` },
        ]
      : []),
  ];
  const shown = admin ? tabs : tabs.filter((t) => !hidden?.includes(t.key));
  return (
    <nav className="tabs" aria-label="Client sections">
      {shown.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
