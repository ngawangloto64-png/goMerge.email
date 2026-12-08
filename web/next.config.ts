import type { NextConfig } from 'next';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';

/**
 * The browser only talks to the Next.js origin. Requests for the API, the Google OAuth
 * callback, open-pixel, click-redirect and unsubscribe paths are proxied to the Node server,
 * which keeps session cookies same-origin.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API_ORIGIN}/api/:path*` },
      { source: '/t/:path*', destination: `${API_ORIGIN}/t/:path*` },
      { source: '/u/:path*', destination: `${API_ORIGIN}/u/:path*` },
    ];
  },
};

export default nextConfig;
