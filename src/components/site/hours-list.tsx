import { weeklyHours } from "@/domain/hours";
import type { PublicMenu } from "@/server/public-menu";

export function HoursList({ hours }: { hours: PublicMenu["hours"] }) {
  return (
    <dl className="divide-y divide-ash border-y border-ash">
      {weeklyHours(hours).map((d) => (
        <div key={d.day} className="flex justify-between gap-4 py-3">
          <dt>{d.day}</dt>
          <dd className="tabular text-right text-char/80">{d.ranges.length ? d.ranges.join(", ") : "Closed"}</dd>
        </div>
      ))}
    </dl>
  );
}
