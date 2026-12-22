import type { NextConfig } from 'next'

const PORTAL_SECURITY_HEADERS = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cache-Control', value: 'no-store' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
]

const nextConfig: NextConfig = {
  transpilePackages: ['@hex/core', '@hex/db', '@hex/adapters'],
  async headers() {
    return [
      {
        source: '/p/:path*',
        headers: PORTAL_SECURITY_HEADERS,
      },
      {
        source: '/api/public/portal/:path*',
        headers: PORTAL_SECURITY_HEADERS,
      },
    ]
  },
}

export default nextConfig
