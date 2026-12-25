import { InteractiveDemoShell } from '@/components/interactive-demo-shell'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Interactive Demo — Hex',
  description:
    'Try Hex’s zero-login client portal: approve a change order, sign off a milestone, and simulate an invoice payment right in your browser.',
}

export default function DemoPage() {
  return <InteractiveDemoShell />
}
