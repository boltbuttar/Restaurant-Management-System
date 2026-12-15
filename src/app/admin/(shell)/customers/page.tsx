import type { Metadata } from "next";
import Link from "next/link";
import { streamed } from "@/components/admin/page-skeleton";
import { Button, EmptyState, Input, PageHeader } from "@/components/ui";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { formatUsPhone } from "@/lib/format";
import { requireStaff } from "@/server/auth";
import { CUSTOMERS_PAGE_SIZE, listCustomers } from "@/server/queries/customers";
import { getToday } from "@/server/queries/reports";

export const metadata: Metadata = { title: "Customers" };

async function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  const staff = await requireStaff(...FRONT_ROLES);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = Math.min(1000, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const [{ customers, total }, { timeZone }] = await Promise.all([listCustomers(staff.locationId, { q, page }), getToday(staff.locationId)]);
  const day = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium" });
  const href = (p: number) => `/admin/customers?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;
  return (
    <>
      <PageHeader
        title="Customers"
        description="Guests who ordered or booked with an email address."
        actions={
          <form role="search" className="flex gap-2">
            <Input name="q" defaultValue={q} placeholder="Name, email or phone" aria-label="Search customers" className="w-60!" />
            <Button type="submit">Search</Button>
          </form>
        }
      />
      {customers.length === 0 ? (
        <EmptyState title={q ? "Nobody matches" : "No customers yet"}>{q ? "Try part of a name, an email address or at least four digits of a phone number." : "They appear after the first online order or reservation."}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-paper" tabIndex={0} role="region" aria-label="Customer list">
          <table className="w-full min-w-2xl text-sm">
            <thead className="border-b border-line text-left text-xs text-smoke">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Name</th>
                <th scope="col" className="px-4 py-3 font-medium">Contact</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Orders</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Last order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-mist">
                  <td className="px-4 py-3"><Link href={`/admin/customers/${c.id}`} className="font-medium hover:text-ember">{c.name}</Link></td>
                  <td className="px-4 py-3 text-smoke">{c.email}{c.phone && <span className="block">{formatUsPhone(c.phone)}</span>}</td>
                  <td className="tabular px-4 py-3 text-right">{c.order_count}</td>
                  <td className="px-4 py-3 text-right">{c.last_order_at ? day.format(new Date(c.last_order_at)) : <span className="text-smoke">Reservations only</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > CUSTOMERS_PAGE_SIZE && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={href(page - 1)} className="text-ember hover:underline">← Previous</Link> : <span />}
          <span className="text-smoke">Page {page} of {Math.ceil(total / CUSTOMERS_PAGE_SIZE)}</span>
          {page * CUSTOMERS_PAGE_SIZE < total ? <Link href={href(page + 1)} className="text-ember hover:underline">Next →</Link> : <span />}
        </nav>
      )}
    </>
  );
}

export default streamed(CustomersPage);
