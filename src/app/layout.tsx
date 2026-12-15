import type { Metadata, Viewport } from "next";
import { Fraunces, Instrument_Sans } from "next/font/google";
import { getPublicMenu } from "@/server/public-menu";
import "./globals.css";

// Self-hosted at build time by next/font: no layout shift, no runtime request to Google.
const instrumentSans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument-sans", display: "swap" });
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  axes: ["opsz", "SOFT"],
});

/** Defaults; public pages set their own with pageMetadata(). The name is the one in Settings. */
export async function generateMetadata(): Promise<Metadata> {
  const name = (await getPublicMenu())?.location.name ?? "Restaurant";
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
    title: { default: name, template: `%s | ${name}` },
  };
}

export const viewport: Viewport = { themeColor: "#f5f1ea" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-US" className={`${instrumentSans.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
