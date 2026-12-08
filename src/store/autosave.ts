import { create } from 'zustand'
import { matchingEdits, toRecord, type AutosaveRecord } from '@/core/edits/autosave'
import { emptyHistory, type EditMap } from '@/core/edits/history'
import { flowText } from '@/core/edits/runs'
import {
  autosaveAvailable,
  fileKey,
  listSaved,
  loadCopy,
  loadRecord,
  removeRecord,
  saveRecord,
  type SavedDocument,
} from '@/lib/autosave-storage'
import { useDocument } from './document'
import { useEdits } from './edits'
import { useExport } from './export'

/** Espera tras el último cambio antes de escribir (escribir en cada tecla no hace falta). */
const SAVE_DELAY_MS = 500

interface AutosaveState {
  /** Huella del PDF abierto; null mientras se calcula o si no hay documento. */
  key: string | null
  /** Cambios de una sesión anterior de este mismo PDF, esperando «Recuperar» o «Descartar». */
  offer: AutosaveRecord | null
  /** Las ediciones que ya quedaron guardadas en el dispositivo. */
  saved: EditMap | null
  /** Si este navegador deja guardar (sin esto, la app avisa antes de perder cambios). */
  available: boolean
  /** PDFs con cambios guardados, para continuarlos desde la pantalla de inicio. */
  savedDocs: SavedDocument[]
  recover: () => Promise<void>
  discard: () => void
  refreshSaved: () => Promise<void>
  /**
   * Abre un PDF guardado y recupera sus cambios sin volver a preguntar. Sin copia del PDF devuelve
   * false: entonces hay que elegir el archivo (y, si es el mismo, se recupera igual).
   */
  continueSaved: (key: string) => Promise<boolean>
  discardSaved: (key: string) => Promise<void>
}

/** El PDF que se pidió continuar: al abrirse, sus cambios se recuperan sin ofrecerlos. */
let autoRecoverKey: string | null = null

export const useAutosave = create<AutosaveState>((set, get) => ({
  key: null,
  offer: null,
  saved: null,
  available: false,
  savedDocs: [],

  async recover() {
    const { offer } = get()
    if (!offer) return
    set({ offer: null })
    // Los bloques de las páginas con cambios se leen ya: la columna de Cambios y la exportación
    // los necesitan aunque la página todavía no se haya visto.
    const { engine } = await import('@/lib/engine')
    const { registerBlocks, blocks: known } = useEdits.getState()
    const texts = new Map<string, string>()
    for (const page of new Set(offer.edits.map((e) => e.page))) {
      if (page > (useDocument.getState().doc?.numPages ?? 0)) continue
      const blocks = await engine.getTextBlocks(page, 'paragraph')
      registerBlocks(blocks)
      for (const block of blocks) texts.set(block.id, flowText(block))
    }
    for (const [id, block] of known) if (!texts.has(id)) texts.set(id, flowText(block))
    useEdits.getState().restore(matchingEdits(offer.edits, (id) => texts.get(id)))
  },

  discard() {
    const { key } = get()
    set({ offer: null })
    if (key) void removeRecord(key).then(() => get().refreshSaved())
  },

  async refreshSaved() {
    set({ savedDocs: await listSaved(Date.now()) })
  },

  async continueSaved(key) {
    autoRecoverKey = key
    const saved = get().savedDocs.find((d) => d.key === key)
    const bytes = saved?.hasCopy ? await loadCopy(key) : null
    if (!saved || !bytes) return false
    const file = new File([bytes as BlobPart], saved.record.name || 'documento.pdf', {
      type: 'application/pdf',
    })
    await useDocument.getState().openFile(file)
    return true
  },

  async discardSaved(key) {
    await removeRecord(key)
    await get().refreshSaved()
  },
}))

/** Al abrir un PDF: limpia lo caducado y, si hay cambios guardados de este archivo, los ofrece. */
async function onDocumentReady(original: Uint8Array) {
  const [key, available] = await Promise.all([fileKey(original), autosaveAvailable()])
  // Mientras se calculaba la huella pudo abrirse otro archivo.
  if (useDocument.getState().original !== original) return
  const record = await loadRecord(key)
  if (useDocument.getState().original !== original) return
  const offer = record && record.edits.length > 0 ? record : null
  const continuing = offer !== null && autoRecoverKey === key
  autoRecoverKey = null
  useAutosave.setState({
    key,
    available,
    offer,
    saved: offer ? null : useEdits.getState().history.present,
  })
  // Se tocó «Continuar»: ya se dijo que sí, no se vuelve a preguntar.
  if (continuing) await useAutosave.getState().recover()
}

let timer: ReturnType<typeof setTimeout> | undefined

/** Escribe ya lo que haya pendiente (al pasar a segundo plano no se espera). */
async function flush() {
  clearTimeout(timer)
  timer = undefined
  const { key, offer, saved } = useAutosave.getState()
  const present = useEdits.getState().history.present
  // Con una oferta sin responder no se toca lo guardado: hay cambios que aún se pueden recuperar.
  if (!key || offer) return
  const exported = useExport.getState()
  // Exportado: lo guardado sobra aunque ya estuviera al día (se revisa antes que `saved`).
  const done = exported.status === 'done' && exported.exported === present
  if (!done && present === saved) return
  if (present.size === 0 || done) {
    await removeRecord(key)
  } else {
    const { fileName, original } = useDocument.getState()
    const record = toRecord(present, fileName ?? '', Date.now())
    // La copia del PDF se guarda una vez, con el primer cambio.
    if (!(await saveRecord(key, record, original ?? undefined))) return
  }
  // Solo si mientras tanto no se abrió otro PDF.
  if (useAutosave.getState().key === key) useAutosave.setState({ saved: present })
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(() => void flush(), SAVE_DELAY_MS)
}

/** Conecta el autoguardado con el documento, las ediciones y la exportación. Se llama una vez. */
export function startAutosave() {
  useDocument.subscribe((state, prev) => {
    if (state.original === prev.original) return
    // Lo del documento anterior ya se guardó al limpiar las ediciones (ver abajo).
    useAutosave.setState({ key: null, offer: null, saved: null })
    if (state.original) void onDocumentReady(state.original)
  })

  useEdits.subscribe((state, prev) => {
    if (state.history.present === prev.history.present) return
    if (state.history === emptyHistory) {
      // Se limpió para abrir otro PDF (no es «deshacer todo»): lo último del anterior se guarda
      // con su clave y ya nada más toca ese registro.
      clearTimeout(timer)
      const { key, offer, saved } = useAutosave.getState()
      const last = prev.history.present
      if (key && !offer && last.size > 0 && last !== saved)
        void saveRecord(
          key,
          toRecord(last, useDocument.getState().fileName ?? '', Date.now()),
          useDocument.getState().original ?? undefined,
        )
      useAutosave.setState({ key: null, offer: null, saved: null })
      return
    }
    // Editar sin responder la oferta es empezar de nuevo: lo anterior se descarta.
    if (useAutosave.getState().offer && state.history.present.size > 0)
      useAutosave.getState().discard()
    schedule()
  })

  // Exportar bien deja los cambios en el archivo descargado: ya no hace falta guardarlos aquí.
  useExport.subscribe((state, prev) => {
    if (state.status === 'done' && prev.status !== 'done') void flush()
  })

  // En el celular la app puede morir en segundo plano sin aviso: se guarda al salir de la vista.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush()
  })
  window.addEventListener('pagehide', () => void flush())
}
