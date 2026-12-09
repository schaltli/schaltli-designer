import type { Metadata } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'

export const metadata: Metadata = {
  title: 'Schaltli Designer',
  description: 'Schaltli Designer - a designer for MQTT-driven e-paper/embedded display screens',
  // Not to be translated, with translate="no" below: a translator swaps the
  // page's texts behind React's back (public/translate-guard.js), and the
  // handbook names every label in English, as the designer shows it.
  other: { google: 'notranslate' },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" translate="no">
      <head>
        {/* Before React's first render: a page translated anyway must not
            fall over (e2e/page-translation.spec.ts). */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/translate-guard.js" />
        {/* The broker the server names (SCHALTLI_BROKER_URL, #82), set
            before the page connects anywhere: a plain script, so the page
            itself stays static and the value is the running server's. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/api/broker-default" />
      </head>
      <body className={`font-sans ${GeistSans.variable} ${GeistMono.variable}`}>
        {children}
      </body>
    </html>
  )
}
