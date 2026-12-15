/// <reference types="vite/client" />
import type { ReactNode } from 'react'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
} from '@tanstack/react-router'
import '@fontsource-variable/geist'
import { AppShell } from '../components/app/app-shell'
import '../styles.css'

const SITE_TITLE = 'chatdump | Public Share Link to Markdown'
const SITE_DESCRIPTION =
  'Convert ChatGPT, Claude, Gemini, Grok, and Meta AI share links into clean, deterministic Markdown.'
const SITE_URL = 'https://chatdump.khrees.com'
const SOCIAL_IMAGE = `${SITE_URL}/social-card.svg`

export const Route = createRootRoute({
  notFoundComponent: NotFoundComponent,
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: SITE_TITLE,
      },
      {
        name: 'description',
        content: SITE_DESCRIPTION,
      },
      {
        property: 'og:type',
        content: 'website',
      },
      {
        property: 'og:site_name',
        content: SITE_TITLE,
      },
      {
        property: 'og:title',
        content: SITE_TITLE,
      },
      {
        property: 'og:description',
        content: SITE_DESCRIPTION,
      },
      {
        property: 'og:url',
        content: SITE_URL,
      },
      {
        property: 'og:image',
        content: SOCIAL_IMAGE,
      },
      {
        property: 'og:image:width',
        content: '1200',
      },
      {
        property: 'og:image:height',
        content: '630',
      },
      {
        property: 'twitter:card',
        content: 'summary_large_image',
      },
      {
        property: 'twitter:title',
        content: SITE_TITLE,
      },
      {
        property: 'twitter:description',
        content: SITE_DESCRIPTION,
      },
      {
        property: 'twitter:image',
        content: SOCIAL_IMAGE,
      },
    ],
    links: [
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: '/favicon.svg',
        sizes: 'any',
      },
      {
        rel: 'apple-touch-icon',
        href: '/logo-mark.svg',
      },
      {
        rel: 'preconnect',
        href: 'https://fonts.googleapis.com',
      },
      {
        rel: 'preconnect',
        href: 'https://fonts.gstatic.com',
        crossOrigin: 'anonymous',
      },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:ital,wght@0,400..700;1,400..700&display=swap',
      },
    ],
  }),
  component: RootComponent,
})

function NotFoundComponent() {
  return (
    <main className="app-frame grid place-items-center">
      <section className="panel-shell grid w-full max-w-md gap-5 p-6">
        <div className="grid gap-2">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-line bg-paper px-3 py-1 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-ink-soft">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
            Not found
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            This page doesn't exist.
          </h1>
          <p className="text-sm leading-relaxed text-ink-muted">
            The link you opened doesn't match a route or a supported AI share link.
          </p>
        </div>

        <Link
          className="inline-flex h-9 w-fit items-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-accent-hover"
          to="/"
        >
          Back to chatdump
        </Link>
      </section>
    </main>
  )
}

function RootComponent() {
  return (
    <RootDocument>
      <AppShell>
        <Outlet />
      </AppShell>
    </RootDocument>
  )
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
