import type { NextConfig } from 'next'

const BASELINE_SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Content-Security-Policy',
    value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  },
  ...(process.env.NODE_ENV === 'production'
    ? [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload',
        },
      ]
    : []),
]

const PORTAL_SECURITY_HEADERS = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cache-Control', value: 'no-store' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Content-Security-Policy',
    value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  },
]

const nextConfig: NextConfig = {
  transpilePackages: ['@hex/core', '@hex/db', '@hex/adapters'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: BASELINE_SECURITY_HEADERS,
      },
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
