// Autoguardado de las ediciones en el dispositivo. Aquí solo vive el formato: qué se guarda, cómo
// se valida al leerlo y cuándo caduca. Dónde se guarda (OPFS) lo decide la app.
import type { BlockEdit, EditMap } from './history'

/** Cuánto se guardan los cambios sin exportar antes de borrarse solos. */
export const AUTOSAVE_TTL_MS = 30 * 24 * 60 * 60 * 1000

const VERSION = 1

/** Lo que queda guardado por cada PDF (la clave es la huella del archivo, no su nombre). */
export interface AutosaveRecord {
  v: typeof VERSION
  /** Nombre del archivo cuando se guardó: solo para mostrarlo. */
  name: string
  /** Milisegundos desde 1970. */
  savedAt: number
  edits: BlockEdit[]
}

export function toRecord(present: EditMap, name: string, now: number): AutosaveRecord {
  return { v: VERSION, name, savedAt: now, edits: [...present.values()] }
}

export function isExpired(record: Pick<AutosaveRecord, 'savedAt'>, now: number): boolean {
  return now - record.savedAt > AUTOSAVE_TTL_MS
}

/**
 * Lee un registro guardado; null si no se entiende (otra versión, archivo dañado a medias). Lo
 * guardado viene del disco, no de la app: se revisa campo por campo antes de confiar en él.
 */
export function parseRecord(text: string): AutosaveRecord | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(data) || data.v !== VERSION) return null
  if (typeof data.name !== 'string' || typeof data.savedAt !== 'number') return null
  if (!Array.isArray(data.edits) || !data.edits.every(isBlockEdit)) return null
  return { v: VERSION, name: data.name, savedAt: data.savedAt, edits: data.edits }
}

function isBlockEdit(value: unknown): value is BlockEdit {
  return (
    isObject(value) &&
    typeof value.blockId === 'string' &&
    Number.isInteger(value.page) &&
    (value.page as number) >= 1 &&
    typeof value.before === 'string' &&
    typeof value.after === 'string' &&
    Array.isArray(value.lines) &&
    value.lines.every((l) => typeof l === 'string') &&
    Array.isArray(value.runs) &&
    value.runs.every(
      (r) =>
        isObject(r) &&
        typeof r.text === 'string' &&
        Number.isInteger(r.style) &&
        (r.style as number) >= 0,
    )
  )
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Las ediciones que todavía calzan con el documento: el bloque existe y su texto original es el
 * mismo que cuando se editó. Si el lector parte distinto los bloques (otra versión de pdf.js),
 * una edición que ya no calza se deja fuera en vez de pegarse al bloque equivocado.
 */
export function matchingEdits(
  edits: readonly BlockEdit[],
  blockText: (blockId: string) => string | undefined,
): BlockEdit[] {
  return edits.filter((edit) => blockText(edit.blockId) === edit.before)
}
