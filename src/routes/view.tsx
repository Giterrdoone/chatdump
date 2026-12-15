import { createFileRoute, redirect } from '@tanstack/react-router'
import { toReaderParams } from '@/lib/platform'

/** Backwards-compatible redirect: `/view?u=<share-url>` -> `/$tool/$id`. */
export const Route = createFileRoute('/view')({
  validateSearch: (search: Record<string, unknown>) => ({
    u: typeof search.u === 'string' ? search.u : '',
  }),
  beforeLoad: ({ search }) => {
    const raw = search.u.trim()
    if (!raw) throw redirect({ to: '/', replace: true })
    const target = toReaderParams(raw)
    if (!target) {
      throw redirect({
        to: '/',
        search: { u: raw, err: "That link isn't a supported AI share link." },
        replace: true,
      })
    }
    throw redirect({
      to: '/$tool/$id',
      params: { tool: target.tool, id: target.id },
      replace: true,
    })
  },
  component: () => null,
})
