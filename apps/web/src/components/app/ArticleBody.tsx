/**
 * An article's body (Q183): plain-text sections as H2s, paragraphs split on blank lines, and the Note callout.
 * Author text renders as React text only, never as HTML and never auto-linked (AC-001-55).
 */
type Body = { appliesTo: string; symptoms: string; cause: string; resolution: string; note: string | null }

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim())

export function ArticleBody({ body, headingLevel = 2 }: { body: Body; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3'
  const sections: [string, string][] = [
    ['Symptoms', body.symptoms],
    ['Cause', body.cause],
    ['Resolution', body.resolution],
  ]
  return (
    <div className="flex flex-col gap-4">
      <p className="text-small text-muted-foreground">Applies to: {body.appliesTo}</p>
      {sections.map(([title, text]) => (
        <section key={title}>
          <H className="text-h2">{title}</H>
          {paragraphs(text).map((p, i) => (
            <p key={i} className="mt-2 whitespace-pre-line text-body">
              {p}
            </p>
          ))}
        </section>
      ))}
      {body.note && (
        <aside className="rounded-md border-l-4 border-primary bg-muted p-3 text-body">
          <strong>Note:</strong> {body.note}
        </aside>
      )}
    </div>
  )
}
