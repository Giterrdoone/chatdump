import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { isValidShareId, parseToolAlias, type PlatformId } from '@/lib/platform'
import { ReaderView } from '@/components/reader/reader-page'

export const Route = createFileRoute('/$tool/$id')({
  beforeLoad: ({ params }) => {
    const canonical = parseToolAlias(params.tool)
    if (!canonical || !isValidShareId(params.id)) {
      throw notFound()
    }
    if (canonical !== params.tool) {
      throw redirect({
        to: '/$tool/$id',
        params: { tool: canonical, id: params.id },
        replace: true,
      })
    }
  },
  component: CanonicalReaderRoute,
})

function CanonicalReaderRoute() {
  const { tool, id } = Route.useParams()
  const canonical = parseToolAlias(tool) as PlatformId
  return <ReaderView tool={canonical} id={id} />
}
