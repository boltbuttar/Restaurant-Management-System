import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const supabase = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const stripe = "https://js.stripe.com https://*.js.stripe.com";

/**
 * Content Security Policy. Scripts may only come from this site and Stripe, data
 * may only go to this site, Supabase and Stripe, and nobody may frame the pages.
 * 'unsafe-inline' is needed for scripts because pages are prerendered: Next's
 * inline bootstrap scripts can't carry a per-request nonce in a static page.
 * React escapes everything it renders, which is the main defense against XSS.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval' " : ""}${stripe}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase}`,
  "font-src 'self'",
  `connect-src 'self' ${supabase} ${supabase.replace(/^http/, "ws")} https://api.stripe.com${isDev ? " ws:" : ""}`,
  `frame-src ${stripe} https://hooks.stripe.com https://www.google.com`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://js.stripe.com")' },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  // Demo sites only: keeps a made-up restaurant out of search results.
  // robots.txt must keep allowing the pages, or search engines never see this.
  ...(process.env.HIDE_FROM_SEARCH === "true" ? [{ key: "X-Robots-Tag", value: "noindex" }] : []),
  // Browsers ignore this over plain http (localhost).
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  headers: async () => [{ source: "/(.*)", headers: securityHeaders }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
