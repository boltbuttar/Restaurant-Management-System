import { getPublicMenu } from "@/server/public-menu";

/** The restaurant's name as a wordmark on sign-in pages. */
export async function BrandName() {
  return <p className="font-display text-3xl tracking-tight">{(await getPublicMenu())?.location.name ?? "Restaurant"}</p>;
}
