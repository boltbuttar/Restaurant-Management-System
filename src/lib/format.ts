/** "+15125550142" -> "(512) 555-0142" */
export function formatUsPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

export function formatAddress(l: { addressLine1: string | null; addressLine2?: string | null; city: string | null; region: string | null; postalCode: string | null }) {
  const street = [l.addressLine1, l.addressLine2].filter(Boolean).join(", ");
  const cityLine = [[l.city, l.region].filter(Boolean).join(", "), l.postalCode].filter(Boolean).join(" ");
  return { street, cityLine };
}

/** What Google Maps should look for: name plus address finds the business itself, not just the street number. */
export const mapQuery = (l: { name: string } & Parameters<typeof formatAddress>[0]) => {
  const a = formatAddress(l);
  return `${l.name}, ${a.street}, ${a.cityLine}`;
};
export const directionsUrl = (l: Parameters<typeof mapQuery>[0]) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery(l))}`;
