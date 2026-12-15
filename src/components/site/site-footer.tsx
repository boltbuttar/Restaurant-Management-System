import Link from "next/link";
import { weeklyHours } from "@/domain/hours";
import { formatAddress, formatUsPhone } from "@/lib/format";
import type { PublicMenu } from "@/server/public-menu";

export function SiteFooter({ menu, hasBlog }: { menu: PublicMenu | null; hasBlog: boolean }) {
  const l = menu?.location;
  const addr = l ? formatAddress(l) : null;
  return (
    <footer className="mt-auto bg-char text-cream">
      <div className="mx-auto grid max-w-[88rem] gap-10 px-5 py-16 sm:px-[5%] sm:grid-cols-3">
        <div>
          <p className="font-display text-4xl">{l?.name ?? "Restaurant"}</p>
          {addr && (
            <address className="mt-4 not-italic text-cream/75">
              {addr.street}<br />{addr.cityLine}
              {l?.phone && <><br /><a href={`tel:${l.phone}`} className="hover:text-cream">{formatUsPhone(l.phone)}</a></>}
            </address>
          )}
        </div>
        {menu && (
          <div>
            <h2 className="font-display text-xl">Hours</h2>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-cream/85">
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
          <h2 className="font-display text-xl">Explore</h2>
          <ul className="mt-4 space-y-2 text-cream/85">
            <li><Link href="/menu" className="hover:text-cream">Menu</Link></li>
            {l?.ordering.enabled && <li><Link href="/order-online" className="hover:text-cream">Order online</Link></li>}
            {l?.reservations.enabled && <li><Link href="/reserve" className="hover:text-cream">Reserve a table</Link></li>}
            <li><Link href="/about" className="hover:text-cream">About us</Link></li>
            <li><Link href="/contact" className="hover:text-cream">Contact and directions</Link></li>
            {hasBlog && <li><Link href="/blog" className="hover:text-cream">Blog</Link></li>}
            {([["Instagram", l?.website.instagramUrl], ["Facebook", l?.website.facebookUrl]] as const).map(([name, href]) =>
              href && <li key={name}><a href={href} target="_blank" rel="noopener noreferrer" className="hover:text-cream">{name}</a></li>)}
            <li><Link href="/login" className="hover:text-cream">Staff sign in</Link></li>
          </ul>
        </div>
      </div>
      <p className="mx-auto max-w-[88rem] px-5 pb-8 sm:px-[5%] text-sm text-cream/70">© {l?.name ?? "Restaurant"}. Prices exclude tax.</p>
    </footer>
  );
}
