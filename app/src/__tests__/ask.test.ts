import { contextFor, familyDataFor, peopleNamedIn, suggestQuestions } from '@/family/ask'
import { buildIndex, type Person, type Tree } from '@/family/model'

const person = (id: string, name: string, childrenIds: string[] = [], profile: Person['profile'] = {}): Person => ({
  id,
  name,
  gender: 'MALE',
  childrenIds,
  profile,
})

const tree: Tree = {
  version: 3,
  rootId: 'karl',
  members: Object.fromEntries(
    [
      person('karl', 'Karl Alt', ['otto'], {
        deceased: true,
        comments: 'Loved bees',
        job: 'Baker',
        titleImageUrl: '/api/media/secret.jpg',
      }),
      person('otto', 'Otto Alt', ['me'], { comments: 'Private note' }),
      person('me', 'Kurt Alt'),
      person('paul', 'Paul Fern', [], { deceased: true, comments: 'Far away' }),
    ].map((p) => [p.id, p]),
  ),
}
const ix = buildIndex(tree)
const options = { meId: 'me', locale: 'de' as const }

describe('questions about the family', () => {
  test('finds people by name, also in the genitive, and prefers the full name', () => {
    expect(peopleNamedIn(ix, 'Wer war Karl?')).toEqual(['karl'])
    expect(peopleNamedIn(ix, 'Wer waren Karls Kinder?')).toEqual(['karl'])
    expect(peopleNamedIn(ix, 'Wer war Karl Alt?')).toEqual(['karl'])
    expect(peopleNamedIn(ix, 'Wer ist am ältesten?')).toEqual([])
  })

  test('passes on the named person with notes and their line without, nobody else and no photos', () => {
    const data = familyDataFor(ix, 'Wer war Karl?', options)
    expect(data).toContain('Loved bees')
    expect(data).toContain('Otto Alt')
    expect(data).not.toContain('Private note')
    expect(data).not.toContain('Paul')
    expect(data).not.toContain('secret.jpg')
  })

  test('a follow-up without a name is about the person before', () => {
    const data = familyDataFor(ix, 'Und was hat er gemacht?', { ...options, earlier: 'Wer war Paul?' })
    expect(data).toContain('Far away')
    expect(data).not.toContain('Karl')
  })

  test('without a name everyone goes along, without notes', () => {
    const data = familyDataFor(ix, 'Wer ist am ältesten?', options)
    expect(data.split('\n')).toHaveLength(4)
    expect(data).not.toContain('Loved bees')
  })

  test('for jobs and places only those go along', () => {
    expect(familyDataFor(ix, 'Welche Berufe gab es in der Familie?', options)).toBe('Baker: Karl Alt (Dein Großvater)')
    expect(familyDataFor(ix, 'What jobs did my ancestors have?', options)).toBe('Baker: Karl Alt (Dein Großvater)')
  })

  test('many people of one name go along with the basics only', () => {
    const many = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => person(`p${i}`, `P${i} Gross`, [], { comments: 'Long story' })).map((p) => [
        p.id,
        p,
      ]),
    )
    const data = familyDataFor(buildIndex({ version: 3, rootId: 'p0', members: many }), 'Wer war Gross?', options)
    expect(data.split('\n')).toHaveLength(9)
    expect(data).not.toContain('Long story')
  })

  test('the size of the context stays the same for usual questions', () => {
    expect(contextFor(500)).toBe(contextFor(9000))
    expect(contextFor(30_000)).toBeGreaterThan(contextFor(9000))
  })

  test('for "my ancestors" only they go along', () => {
    const data = familyDataFor(ix, 'Woher kamen meine Vorfahren?', options)
    expect(data).toContain('Karl Alt')
    expect(data).not.toContain('Paul')
  })

  test('suggests the selected person first and only what the tree can answer', () => {
    const picked = suggestQuestions(ix, 'me', 'otto')
    expect(picked).toHaveLength(4)
    expect(picked.slice(0, 2)).toEqual([
      { kind: 'whoIs', name: 'Otto Alt' },
      { kind: 'related', name: 'Otto Alt' },
    ])
    for (let i = 0; i < 20; i++) {
      const kinds = suggestQuestions(ix, 'me', null).map((s) => s.kind)
      expect(new Set(kinds).size).toBe(4)
      // No places and no great-grandparents in this tree
      expect(kinds).not.toContain('origins')
      expect(kinds).not.toContain('greatGrandparents')
    }
  })
})
