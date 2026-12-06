import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Eraser } from 'lucide-react'
import type { ModeratorEdit } from '@/lib/tickets-api'
import { isoDateTime } from '@/lib/tickets-api'

const paragraphs = (text: string) => text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)

/**
 * A Moderator's edit (AC-009-78): the badge for every reader, and for the author, Moderators and Admins (`reason`
 * not null) why, and the original. Every string renders as React text only.
 */
export function ModeratorEditNote({ edit, own, appeal = null }: { edit: ModeratorEdit; own: boolean; appeal?: ReactNode }) {
  return (
    <div className="mt-2 flex flex-col gap-2" data-testid="moderator-edit">
      <p>
        <span className="inline-flex items-center gap-1 rounded-sm bg-card px-2 text-caption text-foreground">
          <Eraser aria-hidden className="size-3" />
          Edited by a moderator
        </span>
      </p>
      {edit.reason && (
        <div className="flex flex-col gap-2 text-small">
          <p>
            {edit.reason === 'personal_data' ? (
              'A moderator removed personal details before publishing this.'
            ) : (
              <>
                A moderator removed content that breaks the{' '}
                <Link className="text-primary underline" to="/legal/content-policy#held">
                  Content Policy
                </Link>{' '}
                before publishing this.
              </>
            )}{' '}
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
