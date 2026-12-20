import type { NextConfig } from "next";

/**
 * Security headers (Week 4 hardening). User text is rendered through
 * React (escaped by default) and there is no dangerouslySetInnerHTML
 * anywhere in the app; these headers are defence in depth.
 * Note: campaign images may be external https URLs chosen by creators,
 * so img-src allows https: + data: (inline SVG art) only.
 */
const securityHeaders = [
  // HSTS only in production builds (Loop 41) — browsers ignore it over
  // plain http, and dev on localhost must never pin https.
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security",
         value: "max-age=31536000; includeSubDomains" }]
    : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // Loop 107 Note: do not advertise the framework in a header.
  poweredByHeader: false,
  // Loop 149: middleware owns URL normalisation (case/slashes/index)
  // in ONE 308 hop; Next's built-in trailing-slash redirect ran first
  // and turned /DISCOVER/ into a two-hop /DISCOVER -> /discover.
  skipTrailingSlashRedirect: true,
  // Loop 210 regression guard: /campaigns (no slug) must answer a
  // real redirect status. The page-level redirect() streams behind
  // the root loading skeleton and degrades to 200, so the redirect
  // lives in config where it runs before rendering.
  async redirects() {
    return [{ source: "/campaigns", destination: "/discover", permanent: false }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default nextConfig;
