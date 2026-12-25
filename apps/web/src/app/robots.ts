import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const noindex = process.env.NEXT_PUBLIC_NOINDEX?.trim().toLowerCase() === 'true'
  if (noindex) {
    return {
      rules: {
        userAgent: '*',
        disallow: '/',
      },
    }
  }

  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/demo', '/privacy', '/terms'],
      disallow: ['/dashboard', '/api', '/p/', '/accept-invite', '/reset-password'],
    },
  }
}
