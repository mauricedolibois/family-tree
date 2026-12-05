// src/family/layout/wrapped.ts
//
// A space-saving layout of the family tree for posters, in the same shape as the
// regular one (TreeLayout), so it is drawn with the same cards and lines. A large
// family drawn top-down is far wider than high; here
//   - children without children of their own stand below each other next to a
//     line, instead of side by side, and
//   - a row of siblings wider than a limit continues in a second row below,
//     reached by a line along its left edge.
// fitWrapped tries limits and keeps the one that gives the largest print.

import type { CardBox, Connector, MarriageLine, Point, TreeLayout } from './types'
import { CARD } from './types'
import type { ChartNode } from '../familyUnits'

const GAP_X = 28
/** From the parents down to their first row of children */
const DROP = 60
/** Between wrapped rows of siblings */
const ROW_GAP = 40
/** Between cards stacked below each other */
const STACK_GAP = 12
/** Room left of a stack for its line */
const INDENT = 26
const MARGIN = 16
const ROOT_GAP = 48

const unitWidth = (n: ChartNode) => (n.spouse && !n.elsewhere ? 2 * CARD.w + CARD.coupleGap : CARD.w)
const isLeaf = (n: ChartNode) => n.children.length === 0

/** Children in order; runs of two or more childless ones form a stack */
type Item = { kind: 'tree'; node: ChartNode } | { kind: 'stack'; nodes: ChartNode[] }

function items(n: ChartNode): Item[] {
  const out: Item[] = []
  for (const c of n.children) {
    const last = out[out.length - 1]
    if (isLeaf(c) && last && (last.kind === 'stack' || (last.kind === 'tree' && isLeaf(last.node)))) {
      if (last.kind === 'stack') last.nodes.push(c)
      else out[out.length - 1] = { kind: 'stack', nodes: [last.node, c] }
    } else out.push({ kind: 'tree', node: c })
  }
  return out
}

type Size = { w: number; h: number }

function stackSize(nodes: ChartNode[]): Size {
  return {
    w: INDENT + Math.max(...nodes.map(unitWidth)),
    h: nodes.length * CARD.h + (nodes.length - 1) * STACK_GAP,
  }
}

/** Rows of items, each row at most `limit` wide (but always at least one item) */
function rowsOf(sizes: Size[], limit: number): number[][] {
  const rows: number[][] = []
  let width = 0
  sizes.forEach((s, i) => {
    const row = rows[rows.length - 1]
    if (row && width + GAP_X + s.w <= limit) {
      row.push(i)
      width += GAP_X + s.w
    } else {
      rows.push([i])
      width = s.w
    }
  })
  return rows
}

export function wrappedLayout(forest: ChartNode[], limit: number): TreeLayout {
  const sizes = new Map<ChartNode, Size>()
  const measure = (n: ChartNode): Size => {
    if (sizes.has(n)) return sizes.get(n)!
    let size: Size
    if (isLeaf(n)) size = { w: unitWidth(n), h: CARD.h }
    else {
      const its = items(n).map((it) => (it.kind === 'tree' ? measure(it.node) : stackSize(it.nodes)))
      const rows = rowsOf(its, limit)
      const rowW = rows.map((r) => r.reduce((a, i) => a + its[i].w, 0) + (r.length - 1) * GAP_X)
      const rowH = rows.map((r) => Math.max(...r.map((i) => its[i].h)))
      size = {
        w: Math.max(unitWidth(n), ...rowW),
        h: CARD.h + DROP + rowH.reduce((a, b) => a + b, 0) + (rows.length - 1) * ROW_GAP,
      }
    }
    sizes.set(n, size)
    return size
  }

  const cards: CardBox[] = []
  const marriages: MarriageLine[] = []
  const connectors: Connector[] = []

  /** Draws a unit at (x, y); returns where lines to its children start */
  const unit = (n: ChartNode, x: number, y: number): Point => {
    cards.push({ id: n.id, x, y, w: CARD.w, h: CARD.h })
    if (n.spouse && !n.elsewhere) {
      const bx = x + CARD.w + CARD.coupleGap
      cards.push({ id: n.spouse, x: bx, y, w: CARD.w, h: CARD.h })
      const my = y + CARD.h / 2
      marriages.push({
        id: `${n.id}~${n.spouse}`,
        a: n.id,
        b: n.spouse,
        from: { x: x + CARD.w, y: my },
        to: { x: bx, y: my },
      })
      // From the rings between the two
      return { x: x + CARD.w + CARD.coupleGap / 2, y: my + 10 }
    }
    return { x: x + CARD.w / 2, y: y + CARD.h }
  }
  const parentsOf = (n: ChartNode) => (n.spouse && !n.elsewhere ? [n.id, n.spouse] : [n.id])
  const link = (parent: ChartNode, child: ChartNode, route: Point[]) => {
    // Without repeated points or points on a straight run: the rounded corners need real turns
    const points: Point[] = []
    for (const p of route) {
      const last = points[points.length - 1]
      if (last && last.x === p.x && last.y === p.y) continue
      const before = points[points.length - 2]
      if (before && last && ((before.x === last.x && last.x === p.x) || (before.y === last.y && last.y === p.y))) {
        points[points.length - 1] = p
        continue
      }
      points.push(p)
    }
    connectors.push({
      id: `${parent.id}>${child.id}:${connectors.length}`,
      parents: parentsOf(parent),
      child: child.id,
      points,
      adopted: false,
    })
  }

  const place = (n: ChartNode, x: number, y: number) => {
    const size = measure(n)
    const start = unit(n, x + (size.w - unitWidth(n)) / 2, y)
    if (isLeaf(n)) return
    const its = items(n)
    const itSizes = its.map((it) => (it.kind === 'tree' ? measure(it.node) : stackSize(it.nodes)))
    const rows = rowsOf(itSizes, limit)
    let rowTop = y + CARD.h + DROP
    const firstBus = y + CARD.h + DROP / 2
    rows.forEach((row, r) => {
      const bus = r === 0 ? firstBus : rowTop - ROW_GAP / 2
      // Later rows: down along the left edge, clear of the rows above
      const lead =
        r === 0
          ? [start, { x: start.x, y: bus }]
          : [start, { x: start.x, y: firstBus }, { x: x - GAP_X / 2, y: firstBus }, { x: x - GAP_X / 2, y: bus }]
      let left = x
      for (const i of row) {
        const it = its[i]
        const s = itSizes[i]
        if (it.kind === 'tree') {
          const cw = measure(it.node).w
          place(it.node, left, rowTop)
          const cx = left + cw / 2 - unitWidth(it.node) / 2 + CARD.w / 2
          link(n, it.node, [...lead, { x: cx, y: bus }, { x: cx, y: rowTop }])
        } else {
          const spine = left + INDENT / 2
          let cy = rowTop
          for (const c of it.nodes) {
            unit(c, left + INDENT, cy)
            const mid = cy + CARD.h / 2
            link(n, c, [...lead, { x: spine, y: bus }, { x: spine, y: mid }, { x: left + INDENT, y: mid }])
            cy += CARD.h + STACK_GAP
          }
        }
        left += s.w + GAP_X
      }
      rowTop += Math.max(...row.map((i) => itSizes[i].h)) + ROW_GAP
    })
  }

  // The largest family on top; smaller ones (e.g. an in-law's parents) in a row below it
  const [main, ...rest] = forest
  let width = 0
  let y = MARGIN
  if (main) {
    place(main, MARGIN, y)
    width = measure(main).w
    y += measure(main).h + ROOT_GAP
  }
  let x = MARGIN
  let rowH = 0
  for (const root of rest) {
    const s = measure(root)
    if (x > MARGIN && x - MARGIN + s.w > Math.max(width, limit)) {
      x = MARGIN
      y += rowH + ROOT_GAP
      rowH = 0
    }
    place(root, x, y)
    x += s.w + ROOT_GAP
    rowH = Math.max(rowH, s.h)
    width = Math.max(width, x - ROOT_GAP - MARGIN)
  }
  const height = (rest.length ? y + rowH : y - ROOT_GAP) + MARGIN
  return { cards, marriages, connectors, width: width + 2 * MARGIN, height }
}

/**
 * The wrapped layout that fits a page of `width` × `height` (px) at the largest
 * scale; tries row limits from one family wide to everything in one row.
 */
export function fitWrapped(forest: ChartNode[], width: number, height: number): { layout: TreeLayout; scale: number } {
  const full = wrappedLayout(forest, Infinity)
  let best = { layout: full, scale: Math.min(width / full.width, height / full.height) }
  const widest = 2 * CARD.w + CARD.coupleGap + INDENT
  for (let limit = widest; limit < full.width; limit *= 1.04) {
    const layout = wrappedLayout(forest, limit)
    const scale = Math.min(width / layout.width, height / layout.height)
    if (scale > best.scale) best = { layout, scale }
  }
  return best
}
