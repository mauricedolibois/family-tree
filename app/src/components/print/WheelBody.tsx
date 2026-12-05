// src/components/print/WheelBody.tsx
//
// The family wheel (family/familyWheel.ts): a couple in the middle, every
// generation of their descendants a ring further out, each branch in its own
// colour. With a focus person, the wheel centres on that person's parents and
// the person's family gets a large part of it in larger print; everyone outside
// the wheel (ancestors, other families) is listed small below it.

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Person, Tree, TreeIndex } from '@/family/model'
import type { TreeLayout } from '@/family/layout/types'
import { buildChart, type ChartNode } from '@/family/familyUnits'
import { planWheel, wheelSegments, WHEEL, type WheelSegment, type WheelText } from '@/family/familyWheel'
import { lifeYears, splitName } from '@/family/format'
import { useI18n } from '@/i18n/I18nProvider'

/** Soft colours that go with the gold of the sheet, one per branch */
const BRANCH_COLOURS = ['#C9A66B', '#8FB0A0', '#B7A0C8', '#D9A6A0', '#93AFC9', '#C2B580', '#A8C3B0', '#D2B48C']
/** Size of the focus family and of the couple in the middle, relative to the rest */
const FOCUS_SCALE = 1.3
const MIDDLE_SCALE = 1.15
/** How much larger than its base a ring with room may get */
const MAX_GROWTH = 1.5
const RINGS = '⚭ '
/** Printing can set text a hair wider than the screen */
const SAFETY = 0.97

type Wheel = {
  centre: ChartNode
  focus: ChartNode | null
  segments: WheelSegment[]
  /** Units outside the wheel, listed below it */
  others: ChartNode[]
}

/** Centre, focus and segments: with a focus person the wheel centres on their parents */
function makeWheel(forest: ChartNode[], focusId: string | null): Wheel {
  const parentOf = new Map<ChartNode, ChartNode>()
  const all: ChartNode[] = []
  const walk = (n: ChartNode) => {
    all.push(n)
    for (const c of n.children) {
      parentOf.set(c, n)
      walk(c)
    }
  }
  forest.forEach(walk)
  const target = focusId ? (all.find((n) => !n.elsewhere && (n.id === focusId || n.spouse === focusId)) ?? null) : null
  const centre = target ? (parentOf.get(target) ?? target) : forest[0]
  const focus = target && target !== centre ? target : null
  const inside = new Set<ChartNode>()
  const mark = (n: ChartNode) => {
    inside.add(n)
    n.children.forEach(mark)
  }
  mark(centre)
  return {
    centre,
    focus,
    segments: wheelSegments(centre, focus),
    others: all.filter((n) => !inside.has(n) && !n.elsewhere),
  }
}

export function WheelBody({
  widthMm,
  heightMm,
  k,
  tree,
  index,
  layout,
  focusId,
  onFit,
}: {
  widthMm: number
  heightMm: number
  k: number
  tree: Tree
  index: TreeIndex
  layout: TreeLayout
  /** Person whose family gets the focus; null for an even wheel */
  focusId: string | null
  /** Font size in mm of the names outside the focus, null if the wheel cannot fit */
  onFit: (fontMm: number | null, focusMm: number | null) => void
}) {
  const { t } = useI18n()
  const wheel = useMemo(() => makeWheel(buildChart(tree, index, layout), focusId), [tree, index, layout, focusId])
  const inFocus = useMemo(() => {
    const s = new Set<ChartNode>()
    const mark = (n: ChartNode) => {
      s.add(n)
      n.children.forEach(mark)
    }
    if (wheel.focus) mark(wheel.focus)
    return s
  }, [wheel])

  // Everyone outside the wheel: small, below it
  const othersText = wheel.others.map((n) => unitText(index, n)).join('; ')
  const othersFont = 1.15 * k
  const box = useRef<HTMLDivElement>(null)
  const [measure, setMeasure] = useState<((text: string, weight?: number) => number) | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    let cancelled = false
    const update = () => {
      if (cancelled) return
      const family = getComputedStyle(el).fontFamily
      const ctx = document.createElement('canvas').getContext('2d')
      if (!ctx) return
      setMeasure(() => (text: string, weight = 400) => {
        ctx.font = `${weight} 100px ${family}`
        return ctx.measureText(text).width / 100
      })
    }
    update()
    void document.fonts?.ready.then(update)
    return () => {
      cancelled = true
    }
  }, [])

  const othersLines = measure && othersText ? Math.ceil(((measure(othersText) + 8) * othersFont) / widthMm) : 0
  const othersMm = othersLines ? (othersLines * 1.35 + 1.2) * othersFont : 0
  const radius = Math.min(widthMm, heightMm - othersMm) / 2

  const plan = useMemo(() => {
    if (!measure) return null
    const line = (p: Person | undefined) => {
      if (!p) return 0
      const { given, surname } = splitName(p.name)
      return measure(given, 600) + measure(` ${surname}`) * 1.05 + measure(` ${lifeYears(p) ?? ''}`) * 0.85
    }
    const text = (n: ChartNode): WheelText => {
      const widths = [line(index.byId.get(n.id))]
      const spouse = n.spouse ? index.byId.get(n.spouse) : undefined
      if (spouse) {
        widths.push(
          n.elsewhere ? measure(t.print.familyWith(spouse.name)) * 0.9 + measure(RINGS) : line(spouse) + measure(RINGS),
        )
      }
      return { widths, scale: n === wheel.centre ? MIDDLE_SCALE : inFocus.has(n) ? FOCUS_SCALE : 1 }
    }
    const texts = new Map(wheel.segments.map((s) => [s.node, text(s.node)]))
    const planned = planWheel(wheel.centre, wheel.segments, text, radius, 4 + 2 * (k - 1))
    return planned ? { ...planned, texts } : null
  }, [measure, wheel, inFocus, index, radius, k, t])

  const f = plan ? plan.font * SAFETY : 0
  // Each ring as large as its segments allow, the focus apart from the rest; inner rings get larger
  const layoutOf = useMemo(() => {
    const out = new Map<WheelSegment, { scale: number; mode: 'arc' | 'radial' }>()
    if (!plan) return out
    const fits = (s: WheelSegment) => {
      const ring = plan.rings[s.depth - 1]
      const tx = plan.texts.get(s.node)!
      const long = Math.max(...tx.widths) * f
      const tall = tx.widths.length * WHEEL.line * f
      const deep = ring.outer - ring.inner - WHEEL.pad * f
      const angle = s.a1 - s.a0
      const arc = Math.min((angle * (ring.inner + WHEEL.pad * f) * 0.88) / long, deep / tall)
      const radial = Math.min((deep - WHEEL.pad * f) / long, (angle * (ring.inner + WHEEL.pad * f) * 0.85) / tall)
      return { arc, radial }
    }
    const groups = new Map<string, WheelSegment[]>()
    for (const s of wheel.segments) {
      if (!plan.rings[s.depth - 1]) continue
      const key = `${s.depth}:${inFocus.has(s.node)}`
      groups.set(key, [...(groups.get(key) ?? []), s])
    }
    for (const segs of groups.values()) {
      const base = scaleOf(segs[0].node)
      const top = base * MAX_GROWTH
      const rooms = new Map(segs.map((s) => [s, fits(s)]))
      // Every segment of the ring at least this large
      const ring = Math.min(
        Math.max(base, Math.min(...segs.map((s) => Math.max(rooms.get(s)!.arc, rooms.get(s)!.radial)))),
        top,
      )
      for (const s of segs) {
        const { arc, radial } = rooms.get(s)!
        // Along the ring at the top and bottom, outwards at the sides: so text lies nearly level
        const mid = (s.a0 + s.a1) / 2
        const preferArc = Math.abs(Math.sin(mid)) >= 0.6
        const mode: 'arc' | 'radial' = preferArc
          ? arc >= ring
            ? 'arc'
            : 'radial'
          : radial >= ring
            ? 'radial'
            : arc >= ring
              ? 'arc'
              : 'radial'
        const room = mode === 'arc' ? arc : radial
        out.set(s, { scale: Math.max(ring, Math.min(room, top)), mode })
      }
    }
    return out
    // scaleOf only reads the wheel and the focus
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, f, wheel, inFocus])
  const report = useRef(onFit)
  report.current = onFit
  useLayoutEffect(() => {
    if (!measure) return
    report.current(plan ? f : null, plan && wheel.focus ? f * FOCUS_SCALE : null)
  }, [plan, f, measure, wheel.focus])

  const cx = widthMm / 2
  const cy = (heightMm - othersMm) / 2
  const pt = (r: number, a: number) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`
  const sector = (r0: number, r1: number, a0: number, a1: number) => {
    const span = Math.min(a1 - a0, 2 * Math.PI - 1e-4)
    const b = a0 + span
    const large = span > Math.PI ? 1 : 0
    return `M${pt(r1, a0)}A${r1} ${r1} 0 ${large} 1 ${pt(r1, b)}L${pt(r0, b)}A${r0} ${r0} 0 ${large} 0 ${pt(r0, a0)}Z`
  }

  return (
    <div ref={box} className="flex h-full flex-col font-text text-ink">
      <div className="relative min-h-0 flex-1">
        {plan && (
          <svg
            className="absolute inset-0"
            width={`${widthMm}mm`}
            height={`${heightMm - othersMm}mm`}
            viewBox={`0 0 ${widthMm} ${heightMm - othersMm}`}
            aria-hidden
          >
            <defs>
              {wheel.segments.map((s, i) => {
                const ring = plan.rings[s.depth - 1]
                const look = layoutOf.get(s)
                if (!ring || look?.mode !== 'arc') return null
                return arcPaths(s, ring, f, look.scale, cx, cy).map((p, j) => (
                  <path key={`${i}-${j}`} id={`wheel-arc-${i}-${j}`} d={p.d} />
                ))
              })}
            </defs>
            {wheel.segments.map((s, i) => {
              const ring = plan.rings[s.depth - 1]
              if (!ring) return null
              const focused = inFocus.has(s.node)
              const colour = BRANCH_COLOURS[s.branch % BRANCH_COLOURS.length]
              return (
                <path
                  key={i}
                  d={sector(ring.inner, ring.outer, s.a0, s.a1)}
                  fill={colour}
                  fillOpacity={Math.max(0.16, (focused ? 0.62 : 0.5) - 0.07 * s.depth)}
                  stroke="#ffffff"
                  strokeWidth={0.18 * k}
                />
              )
            })}
            {wheel.focus && (
              <FocusOutline segments={wheel.segments} inFocus={inFocus} rings={plan.rings} sector={sector} k={k} />
            )}
            <circle
              cx={cx}
              cy={cy}
              r={plan.root}
              fill="rgb(var(--accent-soft))"
              stroke="rgb(var(--accent))"
              strokeWidth={0.25 * k}
            />
            <MiddleText node={wheel.centre} index={index} cx={cx} cy={cy} f={f * MIDDLE_SCALE} />
            {wheel.segments.map((s, i) => {
              const ring = plan.rings[s.depth - 1]
              const look = layoutOf.get(s)
              if (!ring || !look) return null
              const scale = look.scale
              const lines = lineContents(s.node, index, t.print.familyWith)
              if (look.mode === 'arc') {
                return arcPaths(s, ring, f, scale, cx, cy).map((p, j) => (
                  <text
                    key={`t${i}-${j}`}
                    fontSize={f * scale}
                    dominantBaseline="central"
                    textAnchor="middle"
                    fill="rgb(var(--ink))"
                  >
                    <textPath href={`#wheel-arc-${i}-${j}`} startOffset="50%">
                      {lines[p.line]}
                    </textPath>
                  </text>
                ))
              }
              const mid = (s.a0 + s.a1) / 2
              const right = Math.cos(mid) >= 0
              const deg = (mid * 180) / Math.PI + (right ? 0 : 180)
              // Centred in the depth of the ring
              const x = ((ring.inner + ring.outer) / 2) * (right ? 1 : -1)
              return (
                <g key={`t${i}`} transform={`translate(${cx} ${cy}) rotate(${deg})`}>
                  {lines.map((content, j) => (
                    <text
                      key={j}
                      x={x}
                      y={(j - (lines.length - 1) / 2) * WHEEL.line * f * scale}
                      fontSize={f * scale}
                      dominantBaseline="central"
                      textAnchor="middle"
                      fill="rgb(var(--ink))"
                    >
                      {content}
                    </text>
                  ))}
                </g>
              )
            })}
          </svg>
        )}
      </div>
      {othersText && (
        <p className="shrink-0 text-center leading-[1.35] text-ink-muted" style={{ fontSize: `${othersFont}mm` }}>
          <span style={{ color: 'rgb(var(--accent-deep))' }}>{t.print.alsoInFamily} </span>
          {othersText}
        </p>
      )}
    </div>
  )

  function scaleOf(n: ChartNode) {
    return n === wheel.centre ? MIDDLE_SCALE : inFocus.has(n) ? FOCUS_SCALE : 1
  }
}

/** The arcs the lines of a segment run on, upright on both halves of the wheel */
function arcPaths(
  s: WheelSegment,
  ring: { inner: number; outer: number },
  f: number,
  scale: number,
  cx: number,
  cy: number,
) {
  const mid = (s.a0 + s.a1) / 2
  const top = Math.sin(mid) < 0
  const rows = s.node.spouse ? 2 : 1
  const centre = (ring.inner + ring.outer) / 2
  const step = WHEEL.line * f * scale
  const pt = (r: number, a: number) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`
  const large = s.a1 - s.a0 > Math.PI ? 1 : 0
  return Array.from({ length: rows }, (_, line) => {
    // The first line is the upper one: further out on the top half, further in below
    const r = centre + ((rows - 1) / 2 - line) * step * (top ? 1 : -1)
    // Left to right as read: clockwise on the top half, back the other way below
    const d = top
      ? `M${pt(r, s.a0)}A${r} ${r} 0 ${large} 1 ${pt(r, s.a1)}`
      : `M${pt(r, s.a1)}A${r} ${r} 0 ${large} 0 ${pt(r, s.a0)}`
    return { line, d }
  })
}

function MiddleText({
  node,
  index,
  cx,
  cy,
  f,
}: {
  node: ChartNode
  index: TreeIndex
  cx: number
  cy: number
  f: number
}) {
  const lines = lineContents(node, index, () => '')
  return (
    <>
      {lines.map((content, j) => (
        <text
          key={j}
          x={cx}
          y={cy + (j - (lines.length - 1) / 2) * WHEEL.line * f}
          fontSize={f}
          dominantBaseline="central"
          textAnchor="middle"
          fill="rgb(var(--ink))"
        >
          {content}
        </text>
      ))}
    </>
  )
}

function FocusOutline({
  segments,
  inFocus,
  rings,
  sector,
  k,
}: {
  segments: WheelSegment[]
  inFocus: Set<ChartNode>
  rings: Array<{ inner: number; outer: number }>
  sector: (r0: number, r1: number, a0: number, a1: number) => string
  k: number
}) {
  const own = segments.filter((s) => inFocus.has(s.node))
  if (!own.length) return null
  const first = own.reduce((a, b) => (a.depth < b.depth ? a : b))
  const deepest = Math.max(...own.map((s) => s.depth))
  const outer = rings[deepest - 1]?.outer ?? rings[first.depth - 1].outer
  return (
    <path
      d={sector(rings[first.depth - 1].inner, outer, first.a0, first.a1)}
      fill="none"
      stroke="rgb(var(--accent))"
      strokeWidth={0.6 * k}
    />
  )
}

/** The lines of a unit: the person, then the spouse (or where the family is) */
function lineContents(n: ChartNode, index: TreeIndex, familyWith: (name: string) => string): React.ReactNode[] {
  const person = index.byId.get(n.id)
  const spouse = n.spouse ? index.byId.get(n.spouse) : undefined
  const out: React.ReactNode[] = []
  if (person) out.push(<NameSpans key="p" person={person} />)
  if (spouse) {
    out.push(
      n.elsewhere ? (
        <tspan key="s" fontStyle="italic" fill="rgb(var(--ink-muted))">
          <tspan fill="rgb(var(--accent))">{RINGS}</tspan>
          {familyWith(spouse.name)}
        </tspan>
      ) : (
        <tspan key="s">
          <tspan fill="rgb(var(--accent))">{RINGS}</tspan>
          <NameSpans person={spouse} />
        </tspan>
      ),
    )
  }
  return out
}

function NameSpans({ person }: { person: Person }) {
  const { given, surname } = splitName(person.name)
  const years = lifeYears(person)
  return (
    <>
      <tspan fontWeight={600}>{given || surname}</tspan>
      {given && surname && <tspan style={{ fontVariantCaps: 'all-small-caps' }}> {surname}</tspan>}
      {years && (
        <tspan fill="rgb(var(--ink-muted))" fontSize="0.85em">
          {' '}
          {years}
        </tspan>
      )}
    </>
  )
}

/** "Name and spouse" as plain text, for the list below the wheel */
function unitText(index: TreeIndex, n: ChartNode) {
  const name = (id: string | null) => (id ? (index.byId.get(id)?.name ?? '') : '')
  return n.spouse ? `${name(n.id)} ${RINGS}${name(n.spouse)}` : name(n.id)
}
