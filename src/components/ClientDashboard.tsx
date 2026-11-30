import Link from "next/link";
import { getDashboardData } from "@/lib/metrics";
import { count, money, shortDate } from "@/lib/format";
import type { DateRange } from "@/lib/ranges";
import type { Client, DailyPoint } from "@/lib/types";
import { ClientHeader } from "./ClientHeader";
import { ClientTabs } from "./ClientTabs";
import { Funnel } from "./Funnel";
import { KpiGrid } from "./KpiGrid";
import { MonthlySummary } from "./MonthlySummary";
import { RangePicker } from "./RangePicker";
import { TrendChart, type TrendPoint } from "./TrendChart";

function toTrend(daily: DailyPoint[]): { bucket: "day" | "week"; points: TrendPoint[] } {
  if (daily.length <= 45) {
    return { bucket: "day", points: daily.map((d) => ({ label: shortDate(d.date), leads: d.leads, appointments: d.appointments })) };
  }
  const points: TrendPoint[] = [];
  for (let i = 0; i < daily.length; i += 7) {
    const chunk = daily.slice(i, i + 7);
    points.push({
      label: `Wk of ${shortDate(chunk[0].date)}`,
      leads: chunk.reduce((s, d) => s + d.leads, 0),
      appointments: chunk.reduce((s, d) => s + d.appointments, 0),
    });
  }
  return { bucket: "week", points };
}

export async function ClientDashboard({
  client,
  range,
  basePath,
  adminView = false,
  msg,
}: {
  client: Client;
  range: DateRange;
  basePath: string;
  adminView?: boolean;
  msg?: string;
}) {
  const data = await getDashboardData(client, range);
  const trend = toTrend(data.daily);
  const lastDay = new Date(range.end.getTime() - 86_400_000).toISOString().slice(0, 10);

  return (
    <div className="stack">
      <ClientHeader
        client={client}
        subtitle={`${range.label} · ${shortDate(range.start.toISOString().slice(0, 10))} – ${shortDate(lastDay)}`}
      >
        {data.sheet ? (
          <span className="badge"><span className="dot" style={{ background: "var(--good)" }} />{data.sheet.url ? "Live from reporting sheet" : "Live from monthly numbers"}</span>
        ) : data.source === "ghl" ? (
          <span className="badge"><span className="dot" style={{ background: "var(--good)" }} />Live from OnRadar CRM</span>
        ) : data.source === "own" ? (
          <span className="badge"><span className="dot" style={{ background: "var(--good)" }} />Live</span>
        ) : (
          <span className="badge"><span className="dot" style={{ background: "var(--ink-muted)" }} />Sample data</span>
        )}
      </ClientHeader>

      <ClientTabs base={adminView ? `/admin/clients/${client.id}` : "/dashboard"} active="dashboard" admin={adminView} hidden={client.hiddenTabs} />

      <RangePicker basePath={basePath} active={range.key} />

      {data.warnings.map((w) => (
        <p key={w} className="notice">{w}</p>
      ))}

      <MonthlySummary client={client} range={range} base={basePath} msg={msg} />

      <div className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
        <h2 style={{ margin: 0 }}>Marketing &amp; leads</h2>
        {(adminView || data.source === "ghl") && <Link className="small" href={`${basePath}/engine`}>Outreach activity: texts, emails and calls →</Link>}
      </div>

      <KpiGrid metrics={data.metrics} previous={data.previous} agent={client.primaryAgent} />

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Leads and appointments</h2>
              <p className="muted small">New leads and connected appointments per {trend.bucket}</p>
            </div>
          </div>
          <TrendChart points={trend.points} bucket={trend.bucket} />
          <details className="table-view">
            <summary>Show as table</summary>
            <div className="table-wrap" style={{ maxHeight: 280, marginTop: 8 }}>
              <table>
                <thead>
                  <tr><th>{trend.bucket === "day" ? "Day" : "Week"}</th><th className="num">Leads</th><th className="num">Appointments</th></tr>
                </thead>
                <tbody>
                  {trend.points.map((p) => (
                    <tr key={p.label}><td>{p.label}</td><td className="num">{count(Number(p.leads))}</td><td className="num">{count(Number(p.appointments))}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Lead to sale</h2>
              <p className="muted small">How leads moved through the pipeline this period</p>
            </div>
          </div>
          <Funnel metrics={data.metrics} />
          <div style={{ borderTop: "1px solid var(--grid)", marginTop: 20, paddingTop: 16 }} className="row">
            <div style={{ flex: 1 }}>
              <div className="muted small">Marketing spend</div>
              <div style={{ fontSize: 20, fontWeight: 650 }}>{money(data.metrics.spend)}</div>
            </div>
            <div style={{ flex: 1 }}>
              <div className="muted small">Submitted premium</div>
              <div style={{ fontSize: 20, fontWeight: 650 }}>{money(data.metrics.premium)}</div>
            </div>
          </div>
        </section>
      </div>

      <p className="muted small">
        {data.sheet ? `${data.sheet.url ? `Numbers from your reporting sheet “${data.sheet.name}”` : "Numbers entered by the team"} (updated ${new Date(data.sheet.syncedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: client.timeZone })}). Other numbers: ` : ""}
        {data.source === "ghl"
          ? "Live from OnRadar CRM"
          : data.source === "own"
            ? "Live from your Leads tab: leads are counted when they arrive and move through the funnel as their status is updated"
            : "Sample data shown until your OnRadar CRM account is connected"} ·
        updated {new Date(data.fetchedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}. Marketing spend is
        entered by your OnRadar account manager. Submitted premium is the value of applications submitted{data.source === "own" ? "" : " in your CRM"}
        {client.averagePremium > 0 ? `, or ${money(client.averagePremium)} per application when none is recorded` : ""}.
      </p>
    </div>
  );
}
