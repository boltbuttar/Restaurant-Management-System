import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import Link from "next/link";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { formatCents } from "@/domain/money";
import { requireStaff } from "@/server/auth";
import { getModifierGroups } from "@/server/queries/menu";

export const metadata: Metadata = { title: "Modifiers" };

function ruleText(min: number, max: number) {
  if (min === 0) return max === 1 ? "Optional, pick 1" : `Optional, up to ${max}`;
  return min === max ? `Required, pick ${min}` : `Required, pick ${min}–${max}`;
}

async function ModifiersPage() {
  const staff = await requireStaff("owner", "manager");
  const groups = await getModifierGroups(staff.locationId);
  return (
    <>
      <PageHeader
        title="Modifier groups"
        description="Reusable choices like sizes, add-ons, sauces, or the side and drink in a meal."
        actions={
          <ButtonLink href="/admin/menu/modifiers/new" variant="primary">
            Add group
          </ButtonLink>
        }
      />
      {groups.length === 0 ? (
        <EmptyState title="No modifier groups yet">Create one, then attach it to items from the item editor.</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
          {groups.map((g) => (
            <li key={g.id}>
              <Link href={`/admin/menu/modifiers/${g.id}`} className="block px-4 py-3 hover:bg-mist/60">
                <p className="font-medium">{g.name}</p>
                <p className="text-sm text-smoke">
                  {ruleText(g.min_select, g.max_select)} · used by {g.usedBy} item{g.usedBy === 1 ? "" : "s"}
                </p>
                <p className="mt-1 truncate text-sm text-smoke">
                  {g.options
                    .map((o) => (o.price_delta_cents ? `${o.name} (${o.price_delta_cents > 0 ? "+" : ""}${formatCents(o.price_delta_cents)})` : o.name))
                    .join(", ")}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default streamed(ModifiersPage);
