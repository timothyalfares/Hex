import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Hex — Milestone Sign-Off, Change Orders & Triggered Billing',
  description:
    'Get client sign-off on milestones, approve scope-creep change orders in seconds, and send triggered invoices from a zero-login branded client portal.',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=Mulish:wght@600;700&family=Source+Code+Pro:wght@500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-surface-low font-body text-on-surface antialiased">
        {children}
      </body>
    </html>
  )
}
