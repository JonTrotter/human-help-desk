import { LoadingLine } from '@/components/app/LoadingLine'

/**
 * The page-loading state (AC-002-65): what `main` shows on the first page of a visit while that page's code loads.
 * A visually hidden status and the loading line after 1 s (AC-002-38); no skeleton, no H1, no animation. When the
 * page arrives and shows its own waiting state in the same commit, the loading line's clock carries on (AC-002-40).
 */
export function PageLoading() {
  return (
    <div data-testid="page-loading">
      <p className="sr-only" role="status">
        Loading the page…
      </p>
      <LoadingLine />
    </div>
  )
}
