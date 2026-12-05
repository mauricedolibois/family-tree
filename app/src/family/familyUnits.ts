// src/family/familyUnits.ts
//
// The tree as families for the family wheel (familyWheel.ts): each unit is a
// person with their spouse, with the units of their children below. Everyone
// appears once with their descendants. A couple whose two partners both
// have parents in the tree hangs below one family; the other one shows a small
// box pointing there, so no parents seem to lose a child. Columns are the
// generations of the laid-out tree, so in-laws stand in their own generation.

import type { TreeLayout } from './layout/types'
import { childrenOf, parentsOf, spouseOf, type Tree, type TreeIndex } from './model'
import { generationRows } from './directory'

export type ChartNode = {
  id: string
  spouse: string | null
  /** Only a pointer: the couple and their children hang below the spouse's family */
  elsewhere: boolean
  /** Generation, 0 = oldest */
  column: number
  children: ChartNode[]
}

export function buildChart(tree: Tree, ix: TreeIndex, layout: TreeLayout): ChartNode[] {
  const inTree = (id: string) => !!tree.members[id]
  const parentsIn = (id: string) => parentsOf(ix, id).filter(inTree)
  const kidsIn = (id: string) => childrenOf(ix, id).filter(inTree)
  const spouseIn = (id: string) => {
    const s = spouseOf(ix, id)
    return s && inTree(s) ? s : null
  }
  const rows = generationRows(layout)
  // Left to right as in the tree, so siblings keep their order
  const order = new Map([...layout.cards].sort((a, b) => a.y - b.y || a.x - b.x).map((c, i) => [c.id, i] as const))
  const byOrder = (a: string, b: string) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity)

  // Descendants per person, to start with the largest family
  const counted = new Map<string, number>()
  const descendants = (id: string, seen = new Set<string>()): number => {
    if (counted.has(id)) return counted.get(id)!
    if (seen.has(id)) return 0
    seen.add(id)
    const n = kidsIn(id).reduce((sum, k) => sum + 1 + descendants(k, seen), 0)
    counted.set(id, n)
    return n
  }

  const placed = new Set<string>()
  const asSpouse = new Set<string>()
  const column = (id: string, fallback: number) => rows.get(id) ?? fallback

  const make = (id: string, fallback: number): ChartNode => {
    placed.add(id)
    const s = spouseIn(id)
    const spouse = s && !placed.has(s) ? s : null
    if (spouse) {
      placed.add(spouse)
      asSpouse.add(spouse)
    }
    const col = column(id, fallback)
    const kids = [...new Set([...kidsIn(id), ...(spouse ? kidsIn(spouse) : [])])].sort(byOrder)
    const children: ChartNode[] = []
    for (const k of kids) {
      if (placed.has(k)) {
        if (asSpouse.has(k)) {
          children.push({ id: k, spouse: spouseIn(k), elsewhere: true, column: column(k, col + 1), children: [] })
        }
        continue
      }
      children.push(make(k, col + 1))
    }
    return { id, spouse, elsewhere: false, column: col, children }
  }

  const familySize = (id: string) => {
    const s = spouseIn(id)
    return descendants(id) + (s ? descendants(s) : 0)
  }
  const people = Object.keys(tree.members).sort((a, b) => familySize(b) - familySize(a) || byOrder(a, b))
  const forest: ChartNode[] = []
  // At the top: people without parents whose spouse has none either
  for (const id of people) {
    if (placed.has(id) || parentsIn(id).length) continue
    const s = spouseIn(id)
    if (s && parentsIn(s).length) continue
    forest.push(make(id, 0))
  }
  // Anyone not reached (unusual data): on their own
  for (const id of people) if (!placed.has(id)) forest.push(make(id, column(id, 0)))
  return forest
}
