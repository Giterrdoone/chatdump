import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { toReaderParams } from '@/lib/platform'

/**
 * URL-prefix shortcut:
 *   chatdump.khrees.com/https://meta.ai/share/c/ZFb2Mi2dZI
 *   chatdump.khrees.com/meta.ai/share/c/ZFb2Mi2dZI
 * Redirects cleanly into the canonical `/$tool/$id` reader URL.
 */
export const Route = createFileRoute('/$')({
  beforeLoad: ({ params }) => {
    const raw = (params._splat ?? '').trim()
    if (!raw) throw notFound()
    const target = toReaderParams(raw)
    if (target) {
      throw redirect({
        to: '/$tool/$id',
        params: { tool: target.tool, id: target.id },
        replace: true,
      })
    }
    throw notFound()
  },
  component: () => null,
})
