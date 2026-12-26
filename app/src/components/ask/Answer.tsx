// src/components/ask/Answer.tsx
// An answer of the model: paragraphs, lists, headings (as bold lines), bold and italic.
// Built from React elements only, so nothing in the text can become HTML; links and
// images stay plain text and never load anything.

import { Fragment, type ReactNode } from 'react'

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part))
      return (
        <strong key={i} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      )
    if (/^\*[^*]+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>
    return <Fragment key={i}>{part}</Fragment>
  })
}

const BULLET = /^\s*[-*•]\s+/
const NUMBER = /^\s*\d+[.)]\s+/
const HEADING = /^\s*#{1,6}\s+/

type Block = { kind: 'p' | 'ul' | 'ol' | 'h'; lines: string[] }

function blocksOf(text: string): Block[] {
  const blocks: Block[] = []
  let open = false
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      open = false
      continue
    }
    const kind = BULLET.test(line) ? 'ul' : NUMBER.test(line) ? 'ol' : HEADING.test(line) ? 'h' : 'p'
    const content = line.replace(kind === 'ul' ? BULLET : kind === 'ol' ? NUMBER : HEADING, '').trim()
    const last = blocks.at(-1)
    // Models often put blank lines between the items of one list
    if (last?.kind === kind && (kind === 'ul' || kind === 'ol' || (kind === 'p' && open))) last.lines.push(content)
    else blocks.push({ kind, lines: [content] })
    open = true
  }
  return blocks
}

export function Answer({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 break-words font-text text-[17px] leading-snug text-ink">
      {blocksOf(text).map((b, i) => {
        if (b.kind === 'p' || b.kind === 'h')
          return (
            <p key={i} className={b.kind === 'h' ? 'font-semibold' : undefined}>
              {b.lines.map((line, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {inline(line)}
                </Fragment>
              ))}
            </p>
          )
        const List = b.kind
        return (
          <List
            key={i}
            className={`flex flex-col gap-1 pl-5 marker:text-accent-deep ${b.kind === 'ul' ? 'list-disc' : 'list-decimal'}`}
          >
            {b.lines.map((line, j) => (
              <li key={j}>{inline(line)}</li>
            ))}
          </List>
        )
      })}
    </div>
  )
}
