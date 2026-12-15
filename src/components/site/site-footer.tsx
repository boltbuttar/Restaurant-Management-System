import Link from "next/link";
import { weeklyHours } from "@/domain/hours";
import { formatAddress, formatUsPhone } from "@/lib/format";
import type { PublicMenu } from "@/server/public-menu";

export function SiteFooter({ menu, hasBlog }: { menu: PublicMenu | null; hasBlog: boolean }) {
  const l = menu?.location;
  const addr = l ? formatAddress(l) : null;
  return (
    <footer className="mt-auto bg-char text-bone">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:grid-cols-3">
        <div>
          <p className="font-display text-3xl">{l?.name ?? "Restaurant"}</p>
          {addr && (
            <address className="mt-4 not-italic text-bone/75">
              {addr.street}<br />{addr.cityLine}
              {l?.phone && <><br /><a href={`tel:${l.phone}`} className="hover:text-bone">{formatUsPhone(l.phone)}</a></>}
            </address>
          )}
        </div>
        {menu && (
          <div>
            <h2 className="text-sm tracking-[0.18em] text-bone/60 uppercase">Hours</h2>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-bone/85">
              {weeklyHours(menu.hours).map((d) => (
                <div key={d.day} className="contents">
                  <dt>{d.day.slice(0, 3)}</dt>
                  <dd className="tabular">{d.ranges.length ? d.ranges.join(", ") : "Closed"}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <div>
          <h2 className="text-sm tracking-[0.18em] text-bone/60 uppercase">Explore</h2>
          <ul className="mt-4 space-y-2 text-bone/85">
            <li><Link href="/menu" className="hover:text-bone">Menu</Link></li>
            {l?.ordering.enabled && <li><Link href="/order-online" className="hover:text-bone">Order online</Link></li>}
            {l?.reservations.enabled && <li><Link href="/reserve" className="hover:text-bone">Reserve a table</Link></li>}
            <li><Link href="/about" className="hover:text-bone">About us</Link></li>
            <li><Link href="/contact" className="hover:text-bone">Contact and directions</Link></li>
            {hasBlog && <li><Link href="/blog" className="hover:text-bone">Blog</Link></li>}
            {([["Instagram", l?.website.instagramUrl], ["Facebook", l?.website.facebookUrl]] as const).map(([name, href]) =>
              href && <li key={name}><a href={href} target="_blank" rel="noopener noreferrer" className="hover:text-bone">{name}</a></li>)}
            <li><Link href="/login" className="hover:text-bone">Staff sign in</Link></li>
          </ul>
        </div>
      </div>
      <p className="mx-auto max-w-6xl px-5 pb-8 text-sm text-bone/50">© {l?.name ?? "Restaurant"}. Prices exclude tax.</p>
    </footer>
  );
}
