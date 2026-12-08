// Dónde viven los cambios autoguardados: el almacenamiento privado del navegador para este sitio
// (OPFS). No se ve en la carpeta de descargas ni sale del dispositivo. Si el navegador no lo
// tiene, se usa localStorage (los registros son chicos: solo el texto de los cambios).
import { isExpired, parseRecord, type AutosaveRecord } from '@/core/edits/autosave'

const DIR = 'autosave'
const PREFIX = 'ghost-autosave:'

interface Backend {
  read(key: string): Promise<string | null>
  write(key: string, text: string): Promise<void>
  remove(key: string): Promise<void>
  keys(): Promise<string[]>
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

export async function saveRecord(key: string, record: AutosaveRecord): Promise<boolean> {
  const backend = await getBackend()
  if (!backend) return false
  try {
    await backend.write(key, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

export async function removeRecord(key: string): Promise<void> {
  const backend = await getBackend()
  await backend?.remove(key).catch(() => {})
}

/** Borra lo que ya caducó o no se entiende. Se llama al abrir un PDF. */
export async function sweepExpired(now: number): Promise<void> {
  const backend = await getBackend()
  if (!backend) return
  for (const key of await backend.keys().catch(() => [])) {
    const text = await backend.read(key).catch(() => null)
    const record = text ? parseRecord(text) : null
    if (!record || isExpired(record, now)) await backend.remove(key).catch(() => {})
  }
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
  const name = (key: string) => `${key}.json`
  return {
    async read(key) {
      try {
        const handle = await dir.getFileHandle(name(key))
        return await (await handle.getFile()).text()
      } catch {
        return null
      }
    },
    async write(key, text) {
      const handle = await dir.getFileHandle(name(key), { create: true })
      const writable = await handle.createWritable()
      await writable.write(text)
      await writable.close()
    },
    async remove(key) {
      await dir.removeEntry(name(key)).catch(() => {})
    },
    async keys() {
      const found: string[] = []
      for await (const entryName of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
        if (entryName.endsWith('.json')) found.push(entryName.slice(0, -'.json'.length))
      return found
    },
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
  }
}
