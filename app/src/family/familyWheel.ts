// src/family/familyWheel.ts
//
// The family wheel for wall posters: the oldest couple in the middle, each
// generation a ring further out, every family a segment as wide as its share of
// the youngest generation. Each child of the couple in the middle starts a branch
// that keeps one colour all the way out.
//
// Text runs along the ring where the segment is long enough, otherwise outwards
// along the radius. The font is the largest at which every name fits; each ring
// is as deep as its text needs.

import type { ChartNode } from './familyUnits'

export type WheelSegment = {
  node: ChartNode
  /** Ring, 1 = children of the couple in the middle */
  depth: number
  /** Angles in radians, clockwise, 0 = to the right */
  a0: number
  a1: number
  /** Which child of the middle couple the segment descends from */
  branch: number
}

/**
 * Segments of all descendants, starting at the top and going clockwise. With a
 * focus, that family gets `share` of the wheel (or more, if it has it anyway).
 */
export function wheelSegments(root: ChartNode, focus: ChartNode | null = null, share = 0.45): WheelSegment[] {
  const inFocus = new Set<ChartNode>()
  const mark = (n: ChartNode) => {
    inFocus.add(n)
    n.children.forEach(mark)
  }
  if (focus && focus !== root) mark(focus)
  const leaves = (n: ChartNode, focused: boolean): number =>
    n.children.length ? n.children.reduce((a, c) => a + leaves(c, focused), 0) : focused === inFocus.has(n) ? 1 : 0
  const inside = leaves(root, true)
  const outside = leaves(root, false)
  // Leaves of the focus count this much more, so it gets its share of the circle
  const boost = inside && outside ? Math.max(1, (share * outside) / ((1 - share) * inside)) : 1
  const weights = new Map<ChartNode, number>()
  const weight = (n: ChartNode): number => {
    if (!weights.has(n)) {
      const own = inFocus.has(n) ? boost : 1
      weights.set(n, n.children.length ? n.children.reduce((a, c) => a + weight(c), 0) : own)
    }
    return weights.get(n)!
  }
  const out: WheelSegment[] = []
  const walk = (n: ChartNode, depth: number, a0: number, a1: number, branch: number) => {
    if (depth > 0) out.push({ node: n, depth, a0, a1, branch })
    let a = a0
    n.children.forEach((c, i) => {
      const span = ((a1 - a0) * weight(c)) / weight(n)
      walk(c, depth + 1, a, a + span, depth === 0 ? i : branch)
      a += span
    })
  }
  walk(root, 0, -Math.PI / 2, (3 * Math.PI) / 2, -1)
  return out
}

/** Spacing in em */
export const WHEEL = {
  /** Height of one line of text */
  line: 1.2,
  /** Space around the text inside a ring */
  pad: 0.7,
  /** Room the text in the middle leaves to the edge of its circle */
  rootPad: 0.6,
}

export type WheelRing = { inner: number; outer: number; mode: 'arc' | 'radial' }
export type WheelPlan = { font: number; root: number; rings: WheelRing[] }

/** A unit's text: width of each line (person, spouse) in em, and its size relative to the font */
export type WheelText = { widths: number[]; scale: number }

/**
 * Ring sizes and the largest font (mm) at which every text fits within `radius`.
 */
export function planWheel(
  root: ChartNode,
  segments: WheelSegment[],
  text: (n: ChartNode) => WheelText,
  radius: number,
  maxFont: number,
): WheelPlan | null {
  const depth = Math.max(0, ...segments.map((s) => s.depth))
  const byDepth = Array.from({ length: depth + 1 }, (_, d) => segments.filter((s) => s.depth === d))
  const texts = new Map(segments.map((s) => [s.node, text(s.node)]))
  const long = (t: WheelText) => Math.max(...t.widths) * t.scale
  const tall = (t: WheelText) => t.widths.length * WHEEL.line * t.scale

  const at = (f: number): WheelPlan | null => {
    const middle = text(root)
    let r = Math.hypot((long(middle) * f) / 2, (tall(middle) * f) / 2) + WHEEL.rootPad * f
    let rootR = r
    const rings: WheelRing[] = []
    for (let d = 1; d <= depth; d++) {
      const segs = byDepth[d]
      if (!segs.length) break
      const ts = segs.map((s) => texts.get(s.node)!)
      // Along the ring: every line fits on the shortest arc it runs on
      const arcDepth = Math.max(...ts.map(tall)) * f + WHEEL.pad * f
      const innermost = r + (WHEEL.pad * f) / 2 + 0.5 * WHEEL.line * f
      if (segs.every((s, i) => (s.a1 - s.a0) * innermost >= long(ts[i]) * f + WHEEL.pad * f)) {
        rings.push({ inner: r, outer: r + arcDepth, mode: 'arc' })
        r += arcDepth
        continue
      }
      // Outwards: the longest name sets the depth, the lines stand side by side. Narrow
      // segments need the ring further out; the ring inside grows to meet it.
      const radialDepth = Math.max(...ts.map(long)) * f + 2 * WHEEL.pad * f
      const needed = Math.max(...segs.map((s, i) => (tall(ts[i]) * f + 0.2 * f) / (s.a1 - s.a0) - WHEEL.pad * f))
      if (needed > r) {
        if (rings.length) rings[rings.length - 1].outer = needed
        else rootR = needed
        r = needed
      }
      rings.push({ inner: r, outer: r + radialDepth, mode: 'radial' })
      r += radialDepth
    }
    return r <= radius ? { font: f, root: rootR, rings } : null
  }

  let lo = 0.5
  let hi = maxFont
  if (!at(lo)) return null
  if (at(hi)) return at(hi)
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (at(mid)) lo = mid
    else hi = mid
  }
  return at(lo)
}
