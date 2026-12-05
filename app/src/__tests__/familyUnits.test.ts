/**
 * @jest-environment node
 */
import ELK from 'elkjs/lib/elk.bundled.js'
import { computeTreeLayout } from '@/family/layout/compute'
import { addRelative, starterTree } from '@/family/edit'
import { buildChart, type ChartNode } from '@/family/familyUnits'
import { buildIndex, type Tree } from '@/family/model'

const elk = new ELK()
const run = (g: unknown) => elk.layout(g as never) as never

/** Grandparents, three children (one married to an in-law with parents), grandchildren */
function family() {
  let t = starterTree()
  const add = (ref: string, relation: 'CHILD' | 'SPOUSE' | 'PARENT', name: string) => {
    const r = addRelative(t, ref, { relation, name, gender: 'FEMALE' })
    t = r.tree
    return r.id
  }
  const [a, b] = Object.values(t.members).filter((m) => m.childrenIds.length > 0)
  const c1 = Object.values(t.members).find((m) => m.childrenIds.length === 0)!.id
  const c2 = add(a.id, 'CHILD', 'Kind Zwei')
  const c3 = add(a.id, 'CHILD', 'Kind Drei')
  const s1 = add(c1, 'SPOUSE', 'Partner Eins')
  const s2 = add(c2, 'SPOUSE', 'Partner Zwei')
  const inLaw = add(s2, 'PARENT', 'Schwiegermutter')
  const g1 = add(c1, 'CHILD', 'Enkel Eins')
  const g2 = add(c2, 'CHILD', 'Enkel Zwei')
  const g3 = add(c2, 'CHILD', 'Enkel Drei')
  return { tree: t as Tree, ids: { a: a.id, b: b.id, c1, c2, c3, s1, s2, inLaw, g1, g2, g3 } }
}

const all = (forest: ChartNode[]) => {
  const out: ChartNode[] = []
  const walk = (n: ChartNode) => {
    out.push(n)
    n.children.forEach(walk)
  }
  forest.forEach(walk)
  return out
}

describe('Families as units', () => {
  it('shows everyone once, couples in one box, in-law families pointing to the couple', async () => {
    const { tree, ids } = family()
    const forest = buildChart(tree, buildIndex(tree), await computeTreeLayout(tree, run))
    const nodes = all(forest)
    const shown = nodes.filter((n) => !n.elsewhere).flatMap((n) => [n.id, ...(n.spouse ? [n.spouse] : [])])
    expect(new Set(shown).size).toBe(shown.length)
    expect(new Set(shown)).toEqual(new Set(Object.keys(tree.members)))

    // The grandparents' family comes first, as one box
    expect([forest[0].id, forest[0].spouse].sort()).toEqual([ids.a, ids.b].sort())
    expect(forest[0].children.map((c) => c.id)).toEqual(expect.arrayContaining([ids.c1, ids.c2, ids.c3]))
    // Married in without parents: in the partner's box
    expect(nodes.find((n) => n.id === ids.c1)?.spouse).toBe(ids.s1)
    // Married in with a parent in the tree: the couple hangs below one family, the other points there
    const couple = nodes.find((n) => !n.elsewhere && (n.id === ids.c2 || n.id === ids.s2))!
    expect(couple.children.map((c) => c.id).sort()).toEqual([ids.g2, ids.g3].sort())
    const inLaw = forest.find((n) => n.id === ids.inLaw)!
    expect(inLaw.children).toHaveLength(1)
    expect(inLaw.children[0]).toMatchObject({ elsewhere: true, children: [] })
    // Columns follow the generations
    expect(couple.column).toBe(forest[0].column + 1)
    expect(nodes.find((n) => n.id === ids.g2)!.column).toBe(forest[0].column + 2)
  })
})
