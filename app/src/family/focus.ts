// src/family/focus.ts
// The family a poster puts in the focus: the person, their spouse and all their
// descendants with partners.

import { childrenOf, spouseOf, type Tree, type TreeIndex } from './model'

/** The focus person, their spouse and all their descendants: drawn highlighted */
export function focusFamily(tree: Tree, ix: TreeIndex, focusId: string): Set<string> {
  const out = new Set<string>()
  const walk = (id: string) => {
    if (out.has(id) || !tree.members[id]) return
    out.add(id)
    const s = spouseOf(ix, id)
    if (s && tree.members[s]) out.add(s)
    for (const k of [...childrenOf(ix, id), ...(s ? childrenOf(ix, s) : [])]) walk(k)
  }
  walk(focusId)
  return out
}
