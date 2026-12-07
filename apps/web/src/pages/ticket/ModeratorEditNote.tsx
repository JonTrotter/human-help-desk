import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Eraser } from 'lucide-react'
import type { ModeratorEdit } from '@/lib/tickets-api'
import { isoDateTime } from '@/lib/tickets-api'

const paragraphs = (text: string) => text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)

/** The neutral "Edited by a moderator" badge every reader sees (AC-009-78). */
export function EditedBadge() {
  return (
    <span
      data-testid="moderator-edit-badge"
      className="inline-flex items-center gap-1 rounded-sm bg-card px-2 text-caption text-foreground"
    >
      <Eraser aria-hidden className="size-3" />
      Edited by a moderator
    </span>
  )
}

/** Why a Moderator edited an item, as the author and Moderators read it (AC-009-78, AC-009-80). */
export function EditReasonLine({ reason }: { reason: 'personal_data' | 'content_policy' }) {
  return reason === 'personal_data' ? (
    'A moderator removed personal details before publishing this.'
  ) : (
    <>
      A moderator removed content that breaks the{' '}
      <Link className="text-primary underline" to="/legal/content-policy#held">
        Content Policy
      </Link>{' '}
      before publishing this.
    </>
  )
}

/**
 * A Moderator's edit (AC-009-78): the badge for every reader, and for the author, Moderators and Admins (`reason`
 * not null) why, and the original. Every string renders as React text only.
 */
export function ModeratorEditNote({
  edit,
  own,
  appeal = null,
  badge = true,
}: {
  edit: ModeratorEdit
  own: boolean
  appeal?: ReactNode
  /** False where the caller shows `EditedBadge` itself, as a reply does after its time. */
  badge?: boolean
}) {
  if (!badge && !edit.reason) return null
  return (
    <div className="mt-2 flex flex-col gap-2" data-testid="moderator-edit">
      {badge && (
        <p>
          <EditedBadge />
        </p>
      )}
      {edit.reason && (
        <div className="flex flex-col gap-2 text-small">
          <p>
            <EditReasonLine reason={edit.reason} />{' '}
            <time dateTime={edit.editedAt}>{isoDateTime(edit.editedAt)}</time>
          </p>
          {edit.original ? (
            <details>
              <summary className="min-h-11 cursor-pointer content-center">
                {own ? 'Show your original text' : 'Show the original text'}
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                {'body' in edit.original ? (
                  paragraphs(edit.original.body)
                ) : (
                  <>
                    <p className="text-label">{edit.original.summary}</p>
                    {paragraphs(edit.original.description)}
                  </>
                )}
              </div>
            </details>
          ) : (
            <p>
              {own
                ? 'Your original text was deleted 30 days after the edit.'
                : 'The original text was deleted 30 days after the edit.'}
            </p>
          )}
          {appeal}
        </div>
      )}
    </div>
  )
}
