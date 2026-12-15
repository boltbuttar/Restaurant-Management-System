import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { streamed } from "@/components/admin/page-skeleton";
import { SalesChart } from "@/components/admin/sales-chart";
import { RankedBars, Stat } from "@/components/admin/stat";
import { Button, Card, EmptyState, Input, PageHeader, buttonClass, cn } from "@/components/ui";
import { formatCents } from "@/domain/money";
import { averageOrder, change, chartBuckets, daysBetween, fullDate, hourLabel, parseRange, peakHours, PRESETS, type Report } from "@/domain/report";
import { requireStaff } from "@/server/auth";
import { getReport, getToday } from "@/server/queries/reports";

export const metadata: Metadata = { title: "Reports" };

const TYPE = { pickup: "Pickup", dine_in: "Dine-in", delivery: "Delivery" };
const PAYMENT = { card: "Card online", counter: "At the counter" };
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const orders = (n: number) => `${n.toLocaleString("en-US")} order${n === 1 ? "" : "s"}`;

async function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  const staff = await requireStaff("owner", "manager");
  const [sp, { today }] = await Promise.all([searchParams, getToday(staff.locationId)]);
  const range = parseRange(sp, today);
  const r = await getReport(staff.locationId, range.from, range.to);
  const days = daysBetween(range.from, range.to);
  const t = r.totals;
  const versus = days === 1 ? "vs the day before" : `vs the ${days} days before`;
  const csv = (kind: string) => `/admin/reports/export?${new URLSearchParams({ kind, from: range.from, to: range.to })}`;
  const title = range.from === range.to ? fullDate(range.from) : `${fullDate(range.from)} – ${fullDate(range.to)}`;

  return (
    <>
      <PageHeader title="Reports" description={`${title}. Paid orders, by pickup or serving day.`} />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <nav aria-label="Date range" className="flex flex-wrap gap-1">
          {PRESETS.map((p) => (
            <Link key={p.key} href={`/admin/reports?range=${p.key}`} aria-current={p.key === range.key ? "page" : undefined}
              className={cn("rounded-lg px-3 py-2 text-sm font-medium", p.key === range.key ? "bg-char text-paper" : "hover:bg-line")}>
              {p.label}
            </Link>
          ))}
        </nav>
        <form key={`${range.from}${range.to}`} className="flex flex-wrap items-center gap-2" aria-label="Custom range">
          <Input type="date" name="from" aria-label="From" defaultValue={range.from} required className="w-36!" />
          <span className="text-sm text-smoke">to</span>
          <Input type="date" name="to" aria-label="To" defaultValue={range.to} required className="w-36!" />
          <Button type="submit">Show</Button>
        </form>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Net sales" value={formatCents(t.net_cents)} delta={change(t.net_cents, r.previous.net_cents)} versus={versus} />
        <Stat label="Orders" value={t.orders.toLocaleString("en-US")} delta={change(t.orders, r.previous.orders)} versus={versus} />
        <Stat label="Average order" value={formatCents(averageOrder(t))} delta={change(averageOrder(t), averageOrder(r.previous))} versus={versus} />
        <Stat label="Kitchen time" value={r.kitchen.median_minutes === null ? "–" : `${Math.round(r.kitchen.median_minutes)} min`}
          note={r.kitchen.p90_minutes === null ? "From order to ready" : `Typical. 9 in 10 within ${Math.round(r.kitchen.p90_minutes)} min`} />
      </div>

      {t.orders === 0 ? (
        <div className="mt-6"><EmptyState title="No paid orders in this period">Pick another date range. Orders count once they are paid.</EmptyState></div>
      ) : (
        <div className="mt-6 space-y-6">
          {days > 1 && (
            <Card title={days > 62 ? "Net sales by week" : "Net sales by day"} actions={<CsvLink href={csv("days")} label="sales by day" />}>
              <SalesChart key={`${range.from}${range.to}`} buckets={chartBuckets(r.by_day)} />
            </Card>
          )}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Popular items" actions={<CsvLink href={csv("items")} label="all items" />}>
              <RankedBars empty="No items sold." rows={r.items.slice(0, 10).map((i) => ({ name: i.name, value: i.cents, text: formatCents(i.cents), note: `${i.quantity.toLocaleString("en-US")} sold` }))} />
            </Card>
            <Card title="Sales summary" actions={<CsvLink href={csv("orders")} label="every order" />}><Money r={r} /></Card>
          </div>
          <Card title="Peak hours"><PeakHours r={r} from={range.from} to={range.to} /></Card>
          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="Order type">
              <RankedBars empty="–" rows={r.by_type.map((x) => ({ name: TYPE[x.key], value: x.net_cents, text: formatCents(x.net_cents), note: orders(x.orders) }))} />
            </Card>
            <Card title="Collected by">
              <RankedBars empty="–" rows={r.by_payment.map((x) => ({ name: PAYMENT[x.key], value: x.total_cents, text: formatCents(x.total_cents), note: orders(x.orders) }))} />
            </Card>
            <Card title="Guests"><Guests r={r} /></Card>
          </div>
        </div>
      )}
    </>
  );
}

function CsvLink({ href, label }: { href: string; label: string }) {
  // A plain <a>: this is a file download, not a page.
  return <a href={href} download className={buttonClass("ghost", "sm")}><Download className="size-4" aria-hidden /> CSV<span className="sr-only">, {label}</span></a>;
}

type Line = { label: string; value: string; total?: boolean };
function Lines({ rows }: { rows: Line[] }) {
  return (
    <dl className="text-sm">
      {rows.map((l) => (
        <div key={l.label} className={cn("flex justify-between gap-3 py-1.5", l.total && "mb-1 border-t border-line pt-2 font-semibold")}>
          <dt>{l.label}</dt>
          <dd className="tabular">{l.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Money({ r }: { r: Report }) {
  const t = r.totals;
  const line = (label: string, cents: number, total = false): Line => ({ label, value: formatCents(cents), total });
  const ifAny = (label: string, cents: number) => (cents ? [line(label, cents)] : []);
  return (
    <>
      <Lines rows={[
        line("Items", t.gross_cents),
        ...ifAny("Discounts", -t.discount_cents),
        line("Net sales", t.net_cents, true),
        ...ifAny("Service charge", t.service_cents),
        line("Sales tax", t.tax_cents),
        line("Tips (paid online)", t.tip_cents),
        ...ifAny("Refunds", -t.refunded_cents),
        line("Collected", t.total_cents - t.refunded_cents, true),
      ]} />
      <p className="mt-3 text-xs text-smoke">{orders(r.cancelled)} cancelled, not included. Stripe&apos;s card fees are not deducted.</p>
    </>
  );
}

function Guests({ r: { guests: g } }: { r: Report }) {
  return (
    <Lines rows={[
      { label: "Reservations", value: `${g.reservations} (${g.covers} guests)` },
      { label: "Walk-ins", value: `${g.walk_ins} (${g.walk_in_covers} guests)` },
      { label: "No-shows", value: String(g.no_shows) },
      { label: "Cancelled", value: String(g.cancelled) },
    ]} />
  );
}

/** One hue, light to dark. Every cell also shows its number, so color is never the only cue. */
function PeakHours({ r, from, to }: { r: Report; from: string; to: string }) {
  const p = peakHours(r.hours, from, to);
  if (!p) return <p className="text-sm text-smoke">Not enough orders yet.</p>;
  return (
    <>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Peak hours table">
        <table className="w-full min-w-xl border-separate border-spacing-0.5 text-center text-xs">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Day</span></th>
              {p.columns.map((h) => <th key={h} scope="col" className="pb-1 font-medium text-smoke">{hourLabel(h)}</th>)}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((row) => (
              <tr key={row.weekday}>
                <th scope="row" className="w-12 pr-2 text-left font-medium text-smoke">{WEEKDAY[row.weekday]}</th>
                {row.cells.map((v, i) => {
                  const share = v / p.max;
                  return (
                    <td
                      key={p.columns[i]}
                      className={cn("tabular h-8 rounded", v === 0 ? "bg-mist text-smoke" : share > 0.75 ? "text-paper" : "text-char")}
                      style={v ? { backgroundColor: `color-mix(in srgb, var(--color-ember) ${Math.round(share > 0.75 ? 70 + share * 30 : 8 + share * 60)}%, white)` } : undefined}
                    >
                      {v === 0 ? "·" : v < 10 ? v.toFixed(1).replace(/\.0$/, "") : Math.round(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-smoke">Average orders per hour. Darker is busier. Food booked for later counts at the time it was booked for.</p>
    </>
  );
}

export default streamed(ReportsPage);
