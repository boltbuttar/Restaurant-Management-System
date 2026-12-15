import { ImageResponse } from "next/og";
import { getPublicMenu } from "@/server/public-menu";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Restaurant name and headline";

/** The card shown when a page without its own photo is shared. */
export default async function OpengraphImage() {
  const l = (await getPublicMenu())?.location;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#ddd0c0", color: "#2e2c1f", padding: 80, position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", right: -140, top: -140, width: 520, height: 520, borderRadius: 520, background: "#8f3d22" }} />
        <div style={{ display: "flex", fontSize: 40 }}>{l?.name ?? "Restaurant"}</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 88, lineHeight: 1.02, letterSpacing: -3, maxWidth: 820 }}>{l?.website.headline ?? "Good food, cooked with care."}</div>
          <div style={{ display: "flex", fontSize: 32, marginTop: 36, color: "#554e41" }}>{[l?.addressLine1, l?.city, l?.region].filter(Boolean).join(", ")}</div>
        </div>
      </div>
    ),
    size,
  );
}
