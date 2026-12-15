import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { TableOrder } from "@/components/site/table-order";
import { VisitOrders } from "@/components/site/visit-orders";
import { getGuestTable, tableTopic } from "@/server/dine-in";
import { getPublicMenu } from "@/server/public-menu";
import { isStripeConfigured } from "@/server/stripe";
import { syncPaymentFromReturn } from "@/server/tracking";

export const metadata: Metadata = { title: "Order at your table" };

/** Where the QR code on a table leads. Ordering opens once staff have seated a party there. */
export default function TablePage(props: PageProps<"/t/[token]">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] py-24"><div className="h-80 animate-pulse rounded-3xl bg-ash/50" /></div>}>
      <Table {...props} />
    </Suspense>
  );
}

async function Table({ params, searchParams }: PageProps<"/t/[token]">) {
  const [{ token: qr }, sp] = await Promise.all([params, searchParams]);
  if (typeof sp.order === "string" && typeof sp.payment_intent === "string") await syncPaymentFromReturn(sp.order, sp.payment_intent);
  const [table, menu] = await Promise.all([getGuestTable(qr), getPublicMenu()]);
  if (!table || !menu) notFound();
  const l = menu.location;
  const canOrder = table.seated && l.tableOrdering;

  return (
    <>
      <LiveRefresh topic={tableTopic(qr)} />
      <TableOrder
        source={{ kind: "table", qr }}
        restaurant={l.name}
        place={`Table ${table.label}`}
        categories={menu.categories}
        timeZone={l.timezone}
        canOrder={canOrder}
        stripeKey={isStripeConfigured() ? (process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null) : null}
        submitLabel="Send to the kitchen"
        sentMessage="on its way to the kitchen. We'll bring it to your table."
      >
        <div className="mx-auto max-w-[88rem] space-y-8 px-5 sm:px-[5%] pt-10 pb-8">
          <div>
            <h1 className="font-display text-5xl tracking-tight sm:text-6xl">{canOrder ? "What can we bring you?" : "Welcome."}</h1>
            <p className="mt-3 max-w-xl text-lg text-char/80">
              {canOrder
                ? "Order whenever you're ready, as often as you like. It all goes on one bill for the table."
                : table.seated
                  ? "Here's our menu. Your server will take your order."
                  : "Here's our menu. Ordering from this page opens as soon as our team has seated you."}
            </p>
          </div>
          <VisitOrders orders={table.orders} />
        </div>
      </TableOrder>
    </>
  );
}
