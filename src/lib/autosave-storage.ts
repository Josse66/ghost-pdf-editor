// Dónde viven los cambios autoguardados: el almacenamiento privado del navegador para este sitio
// (OPFS). No se ve en la carpeta de descargas ni sale del dispositivo. Junto a los cambios va una
// copia del PDF, para continuar con un toque desde la pantalla de inicio. Si el navegador no tiene
// OPFS se usa localStorage, solo para el texto de los cambios (ahí no cabe un PDF): entonces, para
// continuar, se pide elegir el archivo otra vez.
import { isExpired, parseRecord, type AutosaveRecord } from '@/core/edits/autosave'

const DIR = 'autosave'
const PREFIX = 'ghost-autosave:'

interface Backend {
  read(key: string): Promise<string | null>
  write(key: string, text: string): Promise<void>
  /** Borra los cambios y la copia del PDF. */
  remove(key: string): Promise<void>
  keys(): Promise<string[]>
  readCopy(key: string): Promise<Uint8Array | null>
  /** false si aquí no se pueden guardar copias. */
  writeCopy(key: string, bytes: Uint8Array): Promise<boolean>
  hasCopy(key: string): Promise<boolean>
}

/** Un PDF con cambios guardados, para la pantalla de inicio. */
export interface SavedDocument {
  key: string
  record: AutosaveRecord
  /** Hay copia del PDF: se continúa sin elegir el archivo. */
  hasCopy: boolean
}

/** La huella del archivo: el mismo PDF da la misma, aunque se renombre. */
export async function fileKey(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function loadRecord(key: string): Promise<AutosaveRecord | null> {
  const backend = await getBackend()
  const text = await backend?.read(key).catch(() => null)
  return text ? parseRecord(text) : null
}

/** Guarda los cambios y, la primera vez, la copia del PDF (si `original` viene). */
export async function saveRecord(
  key: string,
  record: AutosaveRecord,
  original?: Uint8Array,
): Promise<boolean> {
  const backend = await getBackend()
  if (!backend) return false
  try {
    if (original && !(await backend.hasCopy(key))) await backend.writeCopy(key, original)
    await backend.write(key, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

export async function loadCopy(key: string): Promise<Uint8Array | null> {
  const backend = await getBackend()
  return (await backend?.readCopy(key).catch(() => null)) ?? null
}

export async function removeRecord(key: string): Promise<void> {
  const backend = await getBackend()
  await backend?.remove(key).catch(() => {})
}

/**
 * Lo guardado que sigue vigente, lo más reciente primero. Borra de paso lo caducado, lo que no se
 * entiende y las copias que se quedaron sin cambios.
 */
export async function listSaved(now: number): Promise<SavedDocument[]> {
  const backend = await getBackend()
  if (!backend) return []
  const found: SavedDocument[] = []
  for (const key of await backend.keys().catch(() => [])) {
    const text = await backend.read(key).catch(() => null)
    const record = text ? parseRecord(text) : null
    if (!record || isExpired(record, now) || record.edits.length === 0) {
      await backend.remove(key).catch(() => {})
      continue
    }
    found.push({ key, record, hasCopy: await backend.hasCopy(key).catch(() => false) })
  }
  return found.sort((a, b) => b.record.savedAt - a.record.savedAt)
}

/** Si hay dónde guardar: sin esto, la app sigue avisando antes de perder cambios. */
export async function autosaveAvailable(): Promise<boolean> {
  return (await getBackend()) !== null
}

let backend: Promise<Backend | null> | null = null

function getBackend(): Promise<Backend | null> {
  backend ??= pickBackend()
  return backend
}

async function pickBackend(): Promise<Backend | null> {
  try {
    const root = await navigator.storage.getDirectory()
    const dir = await root.getDirectoryHandle(DIR, { create: true })
    // Safari viejo tiene OPFS pero sin escritura desde la página: se prueba antes de usarlo.
    const probe = await dir.getFileHandle('.probe', { create: true })
    if (typeof probe.createWritable !== 'function') throw new Error('sin createWritable')
    await dir.removeEntry('.probe')
    return opfs(dir)
  } catch {
    try {
      const test = `${PREFIX}probe`
      localStorage.setItem(test, '1')
      localStorage.removeItem(test)
      return local()
    } catch {
      return null
    }
  }
}

function opfs(dir: FileSystemDirectoryHandle): Backend {
  const json = (key: string) => `${key}.json`
  const pdf = (key: string) => `${key}.pdf`
  const exists = async (name: string) => {
    try {
      await dir.getFileHandle(name)
      return true
    } catch {
      return false
    }
  }
  const writeFile = async (name: string, data: string | Uint8Array) => {
    const handle = await dir.getFileHandle(name, { create: true })
    const writable = await handle.createWritable()
    await writable.write(data as FileSystemWriteChunkType)
    await writable.close()
  }
  return {
    async read(key) {
      try {
        return await (await (await dir.getFileHandle(json(key))).getFile()).text()
      } catch {
        return null
      }
    },
    write: (key, text) => writeFile(json(key), text),
    async remove(key) {
      await dir.removeEntry(json(key)).catch(() => {})
      await dir.removeEntry(pdf(key)).catch(() => {})
    },
    async keys() {
      // Una copia sin su .json también aparece, para que el barrido la limpie.
      const found = new Set<string>()
      for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) {
        const match = /^([0-9a-f]{64})\.(json|pdf)$/.exec(name)
        if (match) found.add(match[1]!)
      }
      return [...found]
    },
    async readCopy(key) {
      try {
        const file = await (await dir.getFileHandle(pdf(key))).getFile()
        return new Uint8Array(await file.arrayBuffer())
      } catch {
        return null
      }
    },
    async writeCopy(key, bytes) {
      await writeFile(pdf(key), bytes)
      return true
    },
    hasCopy: (key) => exists(pdf(key)),
  }
}

function local(): Backend {
  return {
    read: async (key) => localStorage.getItem(PREFIX + key),
    write: async (key, text) => localStorage.setItem(PREFIX + key, text),
    remove: async (key) => localStorage.removeItem(PREFIX + key),
    keys: async () =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX))
        .map((k) => k.slice(PREFIX.length)),
    readCopy: async () => null,
    writeCopy: async () => false,
    hasCopy: async () => false,
  }
}
