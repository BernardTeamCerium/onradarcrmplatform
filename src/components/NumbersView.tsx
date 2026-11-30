import Link from "next/link";
import { importMonthlyFile } from "@/app/actions/monthly";
import { count, money } from "@/lib/format";
import { loadMonthly } from "@/lib/monthly";
import type { Client } from "@/lib/types";
import { MonthlyForm } from "./MonthlyForm";

const label = (m: string, style: "long" | "short" = "long") =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: style, year: "numeric", timeZone: "UTC" });

/**
 * The team types each month's numbers here (no Google Sheet needed); the Summary and Reports tabs show them
 * with the rates worked out.
 */
export async function NumbersView({ client, basePath, search, admin }: { client: Client; basePath: string; search: { month?: string; msg?: string }; admin?: boolean }) {
  const entries = await loadMonthly(client.id);
  const now = new Date();
  // This month back three years, plus any older month that was entered.
  const values = new Set(Array.from({ length: 36 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7)));
  for (const e of entries) values.add(e.month);
  const months = [...values].sort().reverse().map((v) => ({ value: v, label: label(v) }));
  const entered = Object.fromEntries(entries.map((e) => [e.month, e.values]));
  const pick = /^\d{4}-\d{2}$/.test(search.month ?? "") ? search.month : undefined;
  const returnTo = `${basePath}${pick ? `?month=${pick}` : ""}`;
  const summaryHref = basePath.replace(/\/numbers$/, "") || "/dashboard";
  const cell = (v: number | undefined, isMoney?: boolean) => (v === undefined ? <span className="muted">—</span> : isMoney ? money(v) : count(v));

  return (
    <div className="stack">
      {search.msg && <p className="flash" role="status">{search.msg}</p>}

      <section className="card" id="monthly" style={{ scrollMarginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2>Enter this month&apos;s numbers</h2>
            <p className="muted small">
              Pick the month, type the numbers and save. They show straight away on the <Link href={summaryHref}>Summary</Link> and Reports tabs,
              with the connected rate, business per connected appointment and paid rate worked out.
            </p>
          </div>
        </div>
        <MonthlyForm key={pick ?? "current"} clientId={client.id} returnTo={returnTo} months={months} entries={entered} initialMonth={pick} />
      </section>

      <section className="card" style={{ padding: 0 }}>
        <div style={{ padding: "20px 20px 0" }}>
          <h2>Months entered</h2>
          <p className="muted small">{entries.length ? "Click Edit to change a month." : "Nothing entered yet."}</p>
        </div>
        {entries.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="compact">
              <thead>
                <tr>
                  <th>Month</th><th className="num">Appointments</th><th className="num">Connected</th><th className="num">Submitted business</th>
                  <th className="num">Paid business</th><th className="num">Pending submits</th><th>Last change</th><th />
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.month}>
                    <td><b>{label(e.month)}</b></td>
                    <td className="num">{cell(e.values.apptsSet)}</td>
                    <td className="num">{cell(e.values.connected)}</td>
                    <td className="num">{cell(e.values.submitted, true)}</td>
                    <td className="num">{cell(e.values.paid, true)}</td>
                    <td className="num">{cell(e.values.pending, true)}</td>
                    <td className="small secondary">
                      {new Date(e.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: client.timeZone })}
                      {e.updatedBy ? ` · ${e.updatedBy}` : ""}
                    </td>
                    <td><Link className="btn sm" href={`${basePath}?month=${e.month}#monthly`}>Edit</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Import a spreadsheet</h2>
            <p className="muted small">
              Have the numbers in Excel already? Upload the production report (.xlsx or .csv) with tabs like <i>Connected Appointments</i>,
              <i> Submitted Business</i>, <i>Paid Business</i> and <i>Chargebacks</i> (a block per year, months across). Every month in the file is
              filled in at once; importing again replaces those months rather than adding to them.
            </p>
          </div>
        </div>
        <form action={importMonthlyFile} className="row">
          <input type="hidden" name="clientId" value={client.id} />
          <input type="hidden" name="returnTo" value={basePath} />
          <input type="file" name="file" accept=".xlsx,.csv" required style={{ maxWidth: 360 }} />
          <button className="btn primary" type="submit">Import</button>
        </form>
      </section>

      <p className="muted small">
        Logging individual cases instead? Use the <Link href={`${summaryHref}/production`}>case log</Link>.
        {admin ? <> A reporting Google Sheet can also feed these numbers (<Link href={`${summaryHref}/settings#sheet`}>Settings</Link>); numbers entered here win for their month.</> : null}
      </p>
    </div>
  );
}
