/**
 * @jest-environment node
 */
import ELK from 'elkjs/lib/elk.bundled.js'
import { computeTreeLayout } from '@/family/layout/compute'
import { fitWrapped, wrappedLayout } from '@/family/layout/wrapped'
import { planWheel, wheelSegments } from '@/family/familyWheel'
import { buildChart, type ChartNode } from '@/family/familyUnits'
import { focusFamily } from '@/family/focus'
import { addRelative, starterTree } from '@/family/edit'
import { buildIndex, type Tree } from '@/family/model'
import { parsePosterSettings } from '@/storage/posterSettings'

const elk = new ELK()
const run = (g: unknown) => elk.layout(g as never) as never

/** Grandparents with four children, each with a partner and several children */
async function bigFamily() {
  let t = starterTree()
  const add = (ref: string, relation: 'CHILD' | 'SPOUSE', name: string) => {
    const r = addRelative(t, ref, { relation, name, gender: 'FEMALE' })
    t = r.tree
    return r.id
  }
  const root = Object.values(t.members).find((m) => m.childrenIds.length > 0)!.id
  const kids = [Object.values(t.members).find((m) => m.childrenIds.length === 0)!.id]
  for (let i = 2; i <= 4; i++) kids.push(add(root, 'CHILD', `Kind ${i}`))
  for (const [i, kid] of kids.entries()) {
    add(kid, 'SPOUSE', `Partner ${i}`)
    for (let j = 0; j < 2 + i; j++) {
      const g = add(kid, 'CHILD', `Enkel ${i}.${j}`)
      if (j === 0) for (let u = 0; u < 3; u++) add(g, 'CHILD', `Urenkel ${i}.${u}`)
    }
  }
  const tree = t as Tree
  const index = buildIndex(tree)
  const forest = buildChart(tree, index, await computeTreeLayout(tree, run))
  return { tree, index, forest, kids }
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('Space-saving tree', () => {
  it('places everyone once, without overlap, with clean lines', async () => {
    const { tree, forest } = await bigFamily()
    for (const limit of [Infinity, 900]) {
      const l = wrappedLayout(forest, limit)
      expect(new Set(l.cards.map((c) => c.id))).toEqual(new Set(Object.keys(tree.members)))
      for (let i = 0; i < l.cards.length; i++)
        for (let j = i + 1; j < l.cards.length; j++) expect(overlaps(l.cards[i], l.cards[j])).toBe(false)
      for (const c of l.cards) {
        expect(c.x + c.w).toBeLessThanOrEqual(l.width)
        expect(c.y + c.h).toBeLessThanOrEqual(l.height)
      }
      for (const c of l.connectors) {
        expect(c.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
        for (let i = 1; i < c.points.length; i++) expect(c.points[i]).not.toEqual(c.points[i - 1])
      }
      // Every child is reached by a line
      const children = new Set(l.connectors.map((c) => c.child))
      expect(children.size).toBe(Object.keys(tree.members).length - 2 - 4)
    }
  })

  it('gets taller and narrower and so larger on a poster', async () => {
    const { forest } = await bigFamily()
    const flat = wrappedLayout(forest, Infinity)
    const page = { w: 1300, h: 1600 }
    const fitted = fitWrapped(forest, page.w, page.h)
    expect(fitted.layout.width).toBeLessThan(flat.width)
    expect(fitted.scale).toBeGreaterThan(Math.min(page.w / flat.width, page.h / flat.height))
  })
})

describe('Family wheel', () => {
  it('splits the full circle by family size, with room for a focus', async () => {
    const { index, forest, kids } = await bigFamily()
    const root = forest[0]
    const segs = wheelSegments(root)
    const ring1 = segs.filter((s) => s.depth === 1)
    expect(ring1.reduce((a, s) => a + s.a1 - s.a0, 0)).toBeCloseTo(2 * Math.PI, 9)
    // Larger families get larger segments
    const span = (id: string) => ring1.find((s) => s.node.id === id)!
    expect(span(kids[3]).a1 - span(kids[3]).a0).toBeGreaterThan(span(kids[0]).a1 - span(kids[0]).a0)

    const focus = root.children.find((c) => c.id === kids[0])!
    const focused = wheelSegments(root, focus).find((s) => s.node === focus)!
    expect((focused.a1 - focused.a0) / (2 * Math.PI)).toBeCloseTo(0.45, 6)

    const plan = planWheel(
      root,
      segs,
      (n: ChartNode) => ({ widths: [index.byId.get(n.id)!.name.length * 0.5], scale: 1 }),
      170,
      6,
    )
    expect(plan).not.toBeNull()
    expect(plan!.rings.at(-1)!.outer).toBeLessThanOrEqual(170)
    expect(plan!.font).toBeGreaterThan(0.5)
  })

  it('highlights the focus family with descendants and partners', async () => {
    const { tree, index, kids } = await bigFamily()
    const family = focusFamily(tree, index, kids[1])
    expect(family.has(kids[1])).toBe(true)
    expect(family.has(kids[0])).toBe(false)
    expect(family.size).toBe(2 + 3 + 3)
  })
})

describe('Template settings', () => {
  it('keep the new styles and options', () => {
    const base = { content: 'all', detail: 'dates', withTree: true, texts: {}, linePerson: null, pair: null }
    expect(parsePosterSettings({ ...base, style: 'wheel', focus: 'p7' })).toMatchObject({ style: 'wheel', focus: 'p7' })
    expect(parsePosterSettings({ ...base, style: 'tree', compact: true })).toMatchObject({ compact: true })
    expect(parsePosterSettings({ ...base, style: 'compact' })).toBeNull()
  })
})
