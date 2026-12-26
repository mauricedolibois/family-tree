// src/components/ask/AskFamily.tsx
// "Ask about the family", bottom left on desktop: a deliberately faint sparkle for those
// who know it, and a small chat. Answers come from a local model in Ollama on the
// person's own computer (docs/ask.md); the browser talks to it directly, the server of
// the app is not involved. Ollama is only looked for once the chat is open.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Check, ChevronDown, Copy, Sparkle, X } from 'lucide-react'
import { Answer } from './Answer'
import { SETUP_FILE, windowsSetup } from './windowsSetup'
import { contextFor, familyDataFor, OLLAMA_URL, SMALL_CONTEXT, suggestQuestions, SYSTEM_PROMPT } from '@/family/ask'
import { useFamily } from '@/components/app/FamilyProvider'
import { useView } from '@/components/app/ViewProvider'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/i18n/I18nProvider'

/** The local models, or what is in the way */
type Connection = 'checking' | 'not running' | 'not allowed' | string[]
type Message = { role: 'user' | 'assistant'; content: string }
type OllamaModel = { name: string; remote_host?: string; remote_model?: string }

const MODEL_KEY = 'stammbaum:fragen:modell'
const SMALL_MODEL = 'gemma3:4b'

const shortName = (model: string) => model.replace(/:latest$/, '')

async function connect(): Promise<Connection> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`)
    const { models } = (await res.json()) as { models: OllamaModel[] }
    // Ollama's cloud models would send the family data away
    return models.filter((m) => !m.remote_host && !m.remote_model && !/[:-]cloud$/.test(m.name)).map((m) => m.name)
  } catch {
    // Refused for this page looks the same as not running; an opaque request tells them apart
    return fetch(OLLAMA_URL, { mode: 'no-cors' }).then(
      () => 'not allowed',
      () => 'not running',
    )
  }
}

type Part = { error?: string; message?: { content?: string }; total?: number; completed?: number }

/** What Ollama writes while it works: one JSON object per line */
async function* readParts(res: Response): AsyncGenerator<Part> {
  if (!res.ok || !res.body) throw new Error(`Ollama ${res.status}`)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  for (;;) {
    const { done, value } = await reader.read()
    rest += done ? '\n' : decoder.decode(value, { stream: true })
    const lines = rest.split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      const part = JSON.parse(line) as Part
      if (part.error) throw new Error(part.error)
      yield part
    }
    if (done) return
  }
}

/** The model stays loaded this long after the last question */
const KEEP_ALIVE = '30m'

const post = (path: string, body: object, signal?: AbortSignal) =>
  fetch(`${OLLAMA_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

/** Models that think first would take many times longer; those can be told not to */
async function thinks(model: string): Promise<boolean> {
  try {
    const { capabilities } = (await (await post('/api/show', { model })).json()) as { capabilities?: string[] }
    return !!capabilities?.includes('thinking')
  } catch {
    return false
  }
}

export function AskFamily() {
  const { t } = useI18n()
  const { birthdays } = useView()
  const [open, setOpen] = useState(false)

  return (
    // The list of birthdays takes this corner while it is open
    <div className={birthdays && !open ? 'hidden' : 'hidden md:block'}>
      {open ? (
        <Chat onClose={() => setOpen(false)} />
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t.ask.title}
          className="absolute bottom-2 left-2 z-10 grid h-7 w-7 place-items-center rounded-full text-ink-faint opacity-50 hover:opacity-100 focus-visible:opacity-100"
        >
          <Sparkle className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

function Chat({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n()
  const { index } = useFamily()
  const { meId, selectedId } = useView()
  const [connection, setConnection] = useState<Connection>('checking')
  const [chosen, setChosen] = useState<string | null>(() => {
    try {
      return localStorage.getItem(MODEL_KEY)
    } catch {
      return null
    }
  })
  const [messages, setMessages] = useState<Message[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement | null>(null)
  const suggestions = useMemo(() => suggestQuestions(index, meId, selectedId), [index, meId, selectedId])

  const models = Array.isArray(connection) ? connection : []
  const model = chosen && models.includes(chosen) ? chosen : models[0]
  const ready = !!model

  // Until there is a model, look again every few seconds: it connects by itself
  useEffect(() => {
    if (ready) return
    let timer: ReturnType<typeof setTimeout>
    let closed = false
    const look = async () => {
      const found = await connect()
      if (closed) return
      setConnection(found)
      timer = setTimeout(look, 3000)
    }
    void look()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [ready])

  // Load the model as soon as the chat is open, not only with the first question
  useEffect(() => {
    if (!model) return
    post('/api/generate', { model, keep_alive: KEEP_ALIVE, options: { num_ctx: SMALL_CONTEXT } }).catch(() => {
      /* the first question then loads it */
    })
  }, [model])

  // Closing the chat also stops the answer being written
  useEffect(() => () => request.current?.abort(), [])

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [messages, busy, failed])

  const choose = (name: string) => {
    setChosen(name)
    try {
      localStorage.setItem(MODEL_KEY, name)
    } catch {
      /* storage unavailable: only for now */
    }
  }

  const ask = async (raw: string) => {
    const question = raw.trim()
    if (!question || busy) return
    const before = messages
    const earlier = before.filter((m) => m.role === 'user').at(-1)?.content
    const next: Message[] = [...before, { role: 'user', content: question }]
    const abort = new AbortController()
    request.current = abort
    setMessages(next)
    setText('')
    setFailed(false)
    setBusy(true)
    try {
      const system = `${SYSTEM_PROMPT}\n\nFamily data:\n${familyDataFor(index, question, { meId, locale, earlier })}`
      // The question and answer before are enough for "and his parents?"
      const talk = next.slice(-3)
      const chars = system.length + talk.reduce((sum, m) => sum + m.content.length, 0)
      const res = await post(
        '/api/chat',
        {
          model,
          messages: [{ role: 'system', content: system }, ...talk],
          keep_alive: KEEP_ALIVE,
          ...((await thinks(model)) && { think: false }),
          options: { temperature: 0.2, num_ctx: contextFor(chars), num_predict: 300 },
        },
        abort.signal,
      )
      let answer = ''
      for await (const part of readParts(res)) {
        answer += part.message?.content ?? ''
        if (answer.trim()) setMessages([...next, { role: 'assistant', content: answer }])
      }
      if (!answer.trim()) throw new Error('empty answer')
    } catch {
      if (abort.signal.aborted) return
      // The question returns to the field; if Ollama was closed, the chat says so
      setMessages(before)
      setText(question)
      setFailed(true)
      const now = await connect()
      if (!abort.signal.aborted) setConnection(now)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label={t.ask.title}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="surface absolute bottom-4 left-3 z-30 flex max-h-[min(520px,calc(100%-2rem))] w-[360px] flex-col rounded-card border border-frame/60 shadow-lifted"
    >
      <header className="flex shrink-0 items-center justify-between px-3 pt-2">
        {/* Choice of the model: an invisible select on top of its name */}
        <span className="relative flex h-7 min-w-0 items-center gap-1.5 rounded-control px-1.5 text-[13px] text-ink-muted focus-within:bg-canvas-raised focus-within:text-ink hover:text-ink">
          <Sparkle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {ready && (
            <>
              <span className="truncate">{shortName(model)}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </>
          )}
          {ready && (
            <select
              aria-label={t.ask.model}
              title={t.ask.model}
              value={model}
              disabled={busy}
              onChange={(e) => choose(e.target.value)}
              className="absolute inset-0 w-full cursor-pointer opacity-0"
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {shortName(m)}
                </option>
              ))}
            </select>
          )}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.ask.close}
          className="grid h-7 w-7 place-items-center rounded-full text-ink-faint hover:bg-canvas-raised hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {!ready ? (
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-4 pt-1 text-[15px] leading-snug text-ink-muted">
          <Setup connection={connection} />
        </div>
      ) : (
        <>
          <div aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 py-2">
            {messages.length === 0 && (
              <>
                <p className="text-[13px] leading-snug text-ink-muted">{t.ask.privacy}</p>
                <ul className="flex flex-col items-start gap-1.5 pt-1">
                  {suggestions.map((s) => {
                    const question = 'name' in s ? t.ask[s.kind](s.name) : t.ask[s.kind]
                    return (
                      <li key={question}>
                        <button
                          type="button"
                          onClick={() => void ask(question)}
                          className="rounded-control border border-card-rule bg-card px-3 py-1.5 text-left text-[15px] text-ink hover:border-line hover:bg-canvas-raised"
                        >
                          {question}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
            {messages.map((m, i) =>
              m.role === 'user' ? (
                <p
                  key={i}
                  className="ml-8 self-end whitespace-pre-wrap break-words rounded-card bg-accent-soft px-3 py-2 text-[15px] text-ink"
                >
                  {m.content}
                </p>
              ) : (
                <Answer key={i} text={m.content} />
              ),
            )}
            {busy && messages.at(-1)?.role === 'user' && (
              <p role="status" className="flex items-center gap-2 text-[15px] text-ink-muted">
                <Spinner /> {t.ask.thinking}
              </p>
            )}
            {failed && (
              <p role="alert" className="text-[15px] text-danger">
                {t.ask.failed}
              </p>
            )}
            <div ref={end} />
          </div>
          <form
            className="flex shrink-0 items-center gap-2 border-t border-card-rule p-3"
            onSubmit={(e) => {
              e.preventDefault()
              void ask(text)
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              autoFocus
              aria-label={t.ask.placeholder}
              placeholder={t.ask.placeholder}
              className="h-10 min-w-0 flex-1 rounded-control border border-card-rule bg-card px-3 text-[15px] text-ink placeholder:text-ink-faint"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              aria-label={t.ask.send}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-control bg-primary text-on-primary hover:bg-primary-hover disabled:bg-primary/50"
            >
              <ArrowUp className="h-[18px] w-[18px]" />
            </button>
          </form>
        </>
      )}
    </section>
  )
}

/**
 * All steps at once, ticked off as they are done. On Windows a setup file does the work;
 * elsewhere, or if preferred, the command is run by hand and the model loads from here.
 */
function Setup({ connection }: { connection: Connection }) {
  const { t } = useI18n()
  const [percent, setPercent] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [byHand, setByHand] = useState(() => !/Windows/.test(navigator.userAgent))
  const [saved, setSaved] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  if (connection === 'checking') {
    return (
      <p role="status" className="flex items-center gap-2">
        <Spinner /> {t.ask.checking}
      </p>
    )
  }
  const allowed = Array.isArray(connection)
  const running = connection !== 'not running'

  if (!byHand && (saved || !allowed)) {
    const save = () => {
      const file = new Blob([windowsSetup(window.location.origin, SMALL_MODEL, t.ask.file)], { type: 'text/plain' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = SETUP_FILE
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
      setSaved(true)
    }
    return (
      <>
        <ol className="flex flex-col gap-3">
          <Step n={1} done={saved}>
            <Button size="sm" variant={saved ? 'secondary' : 'primary'} onClick={save}>
              {t.ask.getSetup}
            </Button>
          </Step>
          <Step n={2} done={allowed}>
            <p className="text-ink">{t.ask.openSetup(SETUP_FILE)}</p>
            <p className="text-[13px]">{t.ask.warning}</p>
          </Step>
          <Step n={3} done={false}>
            <p className="flex items-center gap-2 text-ink">
              {saved && <Spinner />} {t.ask.waitSetup}
            </p>
            <p className="text-[13px]">{t.ask.permission}</p>
          </Step>
        </ol>
        <button
          type="button"
          onClick={() => setByHand(true)}
          className="self-start text-[13px] text-ink-faint underline"
        >
          {t.ask.byHand}
        </button>
      </>
    )
  }

  // Stopped halfway, Ollama carries on from there next time
  const pull = async () => {
    const abort = new AbortController()
    request.current = abort
    setFailed(false)
    setPercent(0)
    try {
      const res = await post('/api/pull', { model: SMALL_MODEL }, abort.signal)
      // The model itself comes first and is by far the largest part
      for await (const { total, completed } of readParts(res)) {
        if (total) setPercent((p) => Math.max(p ?? 0, Math.floor(((completed ?? 0) / total) * 100)))
      }
    } catch {
      if (abort.signal.aborted) return
      setFailed(true)
      setPercent(null)
    }
  }

  return (
    <>
      <ol className="flex flex-col gap-3">
        <Step n={1} done={running}>
          <a
            href="https://ollama.com/download"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent-deep underline"
          >
            {t.ask.getOllama}
          </a>
        </Step>
        <Step n={2} done={allowed}>
          <p>{t.ask.allow}</p>
          <Command text={allowCommand(navigator.userAgent, window.location.origin)} />
          <p>{t.ask.restart}</p>
        </Step>
        <Step n={3} done={false}>
          {percent === null ? (
            <Button size="sm" disabled={!allowed} onClick={() => void pull()}>
              {t.ask.loadModel}
            </Button>
          ) : (
            <p role="status" className="flex items-center gap-2">
              <Spinner /> {t.ask.loading(percent)}
            </p>
          )}
          {failed && (
            <p role="alert" className="text-danger">
              {t.ask.failed}
            </p>
          )}
        </Step>
      </ol>
      {!running && <p className="text-[13px]">{t.ask.permission}</p>}
    </>
  )
}

function Step({ n, done, children }: { n: number; done: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-card-rule text-[13px]">
        {done ? <Check className="h-3.5 w-3.5 text-accent-deep" /> : n}
      </span>
      {/* What is done needs no more explanation */}
      <div className={done ? 'min-w-0 flex-1 opacity-50' : 'flex min-w-0 flex-1 flex-col items-stretch gap-1.5'}>
        {done && Array.isArray(children) ? children[0] : children}
      </div>
    </li>
  )
}

/** Ollama only answers websites listed in OLLAMA_ORIGINS */
function allowCommand(userAgent: string, origin: string): string {
  if (/Windows/.test(userAgent)) return `setx OLLAMA_ORIGINS "${origin}"`
  if (/Mac/.test(userAgent)) return `launchctl setenv OLLAMA_ORIGINS "${origin}"`
  return `OLLAMA_ORIGINS="${origin}" ollama serve`
}

function Command({ text }: { text: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* the text can still be selected by hand */
    }
  }
  return (
    <div className="flex items-center gap-1 rounded-control border border-card-rule bg-card py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 select-all break-words text-[13px] text-ink">{text}</code>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={t.ask.copy}
        title={t.ask.copy}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-control text-ink-muted hover:bg-canvas-raised hover:text-ink"
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  )
}
