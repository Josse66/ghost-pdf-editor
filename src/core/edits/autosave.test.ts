import { describe, expect, it } from 'vitest'
import { AUTOSAVE_TTL_MS, isExpired, matchingEdits, parseRecord, toRecord } from './autosave'
import type { BlockEdit } from './history'

const edit = (blockId: string, before: string, after: string): BlockEdit => ({
  blockId,
  page: 1,
  before,
  after,
  runs: [{ text: after, style: 0 }],
  lines: [after],
})

describe('autoguardado', () => {
  it('ida y vuelta: lo guardado se lee igual', () => {
    const present = new Map([['p1-b1', edit('p1-b1', 'Hola', 'Adiós')]])
    const record = toRecord(present, 'contrato.pdf', 1000)
    expect(parseRecord(JSON.stringify(record))).toEqual(record)
  })

  it('no confía en lo que no entiende', () => {
    expect(parseRecord('no es json')).toBeNull()
    expect(parseRecord('[]')).toBeNull()
    expect(parseRecord(JSON.stringify({ v: 99, name: 'a', savedAt: 1, edits: [] }))).toBeNull()
    const broken = { v: 1, name: 'a', savedAt: 1, edits: [{ blockId: 'x', page: 0 }] }
    expect(parseRecord(JSON.stringify(broken))).toBeNull()
    const badRun = { ...edit('x', 'a', 'b'), runs: [{ text: 'b', style: -1 }] }
    expect(parseRecord(JSON.stringify({ v: 1, name: 'a', savedAt: 1, edits: [badRun] }))).toBeNull()
  })

  it('caduca a los 30 días', () => {
    expect(isExpired({ savedAt: 0 }, AUTOSAVE_TTL_MS)).toBe(false)
    expect(isExpired({ savedAt: 0 }, AUTOSAVE_TTL_MS + 1)).toBe(true)
  })

  it('solo recupera ediciones cuyo bloque sigue diciendo lo mismo', () => {
    const blocks = new Map([
      ['p1-b1', 'Hola'],
      ['p1-b2', 'Texto que cambió'],
    ])
    const kept = matchingEdits(
      [edit('p1-b1', 'Hola', 'Adiós'), edit('p1-b2', 'Otro', 'X'), edit('p9-b1', 'Nada', 'Y')],
      (id) => blocks.get(id),
    )
    expect(kept.map((e) => e.blockId)).toEqual(['p1-b1'])
  })
})
