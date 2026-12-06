// Sent on every response. No full Content-Security-Policy yet: frame-ancestors
// alone stops the site (including /login) being framed by other origins.
export const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

// Client portal and magic-link pages: never indexed, never stored by a shared
// cache. The proxy and the /auth/confirm route set these too; this covers any
// response that doesn't pass through them.
export const privateHeaders = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/portal/:path*", headers: privateHeaders },
      { source: "/auth/:path*", headers: privateHeaders },
    ];
  },
  async redirects() {
    return [
      // Older links pointed to a separate GDPR page; data-protection details now live in the privacy policy.
      { source: "/gdpr", destination: "/privacy#data-protection", permanent: false },
    ];
  },
};

export default nextConfig;
