/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      // Older links pointed to a separate GDPR page; data-protection details now live in the privacy policy.
      { source: "/gdpr", destination: "/privacy#data-protection", permanent: false },
    ];
  },
};

export default nextConfig;
