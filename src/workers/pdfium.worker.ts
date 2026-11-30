// PDFium en un hilo aparte: exportar y dibujar el fondo real de un renglón sin su texto. El motor
// (wasm de ~4.6 MB) y las gemelas se descargan del propio origen la primera vez que se usan, y el
// visor no se congela mientras trabaja. Sin `wasmBinary`, PDFium bajaría el wasm de un CDN externo.
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import { renderBackdrop, type Backdrop, type BackdropRequest } from '@/core/writer/backdrop'
import { createPdfium, type Pdfium } from '@/core/writer/erase'
import { exportPdf, type ExportReport, type ExportRequest } from '@/core/writer/export'
import type { FontSource } from '@/core/writer/fonts'

/** Bajando el motor y las gemelas (solo la primera vez), o armando el PDF. */
export type ExportStage = 'engine' | 'writing'
/** Sin red al bajar el motor (la primera exportación la necesita) o un PDF que no se pudo reescribir. */
export type ExportFailure = 'network' | 'pdf'

/** Cada pedido lleva su número: exportar y pedir fondos pueden ir al mismo tiempo. */
export type PdfiumJob =
  | { id: number; type: 'export'; request: ExportRequest }
  | { id: number; type: 'backdrop'; original: Uint8Array; request: BackdropRequest }

export type PdfiumReply =
  | { id: number; type: 'stage'; stage: ExportStage }
  | { id: number; type: 'done'; bytes: Uint8Array; report: ExportReport }
  | { id: number; type: 'backdrop'; backdrop: Backdrop }
  | { id: number; type: 'error'; failure: ExportFailure; message: string }

/** Un recurso del propio origen que no llegó: sin conexión o despliegue a medias. */
class NetworkError extends Error {}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  let response: Response
  try {
    response = await fetch(url)
  } catch (error) {
    throw new NetworkError(String(error))
  }
  if (!response.ok) throw new NetworkError(`${url}: ${response.status}`)
  return response.arrayBuffer()
}

// Los WOFF de Fontsource (los mismos que pinta el editor), como URLs que se piden al exportar.
const fontFiles = import.meta.glob<string>(
  '/node_modules/@fontsource/{carlito,caladea,arimo,tinos,cousine,gelasio}/files/*-{400,700}-{normal,italic}.woff',
  { query: '?url', import: 'default' },
)

/** Primero el alfabeto latino, luego el extendido; los demás (griego, cirílico…) al final. */
const SUBSET_ORDER = ['latin', 'latin-ext']

const fonts: FontSource = async (family, bold, italic) => {
  const name = family.toLowerCase()
  const suffix = `-${bold ? 700 : 400}-${italic ? 'italic' : 'normal'}.woff`
  const matches = Object.keys(fontFiles)
    .filter((path) => path.includes(`/@fontsource/${name}/`) && path.endsWith(suffix))
    .map((path) => ({
      path,
      subset: path
        .split('/')
        .pop()!
        .slice(name.length + 1, -suffix.length),
    }))
    .sort((a, b) => rank(a.subset) - rank(b.subset))
  return Promise.all(
    matches.map(async ({ path }) => {
      const url = await fontFiles[path]!()
      return new Uint8Array(await fetchBytes(url))
    }),
  )
}

const rank = (subset: string) => {
  const i = SUBSET_ORDER.indexOf(subset)
  return i === -1 ? SUBSET_ORDER.length : i
}

let pdfium: Promise<Pdfium> | null = null
const loadPdfium = () => (pdfium ??= fetchBytes(wasmUrl).then(createPdfium))

const post = (reply: PdfiumReply, transfer: Transferable[] = []) =>
  self.postMessage(reply, { transfer })

self.onmessage = async ({ data: job }: MessageEvent<PdfiumJob>) => {
  const { id } = job
  try {
    if (job.type === 'backdrop') {
      const backdrop = renderBackdrop(await loadPdfium(), job.original, job.request)
      post({ id, type: 'backdrop', backdrop }, [backdrop.rgba.buffer, backdrop.mask.buffer])
      return
    }
    if (!pdfium) post({ id, type: 'stage', stage: 'engine' })
    const engine = await loadPdfium()
    post({ id, type: 'stage', stage: 'writing' })
    const { bytes, report } = await exportPdf(job.request, { pdfium: engine, fonts })
    post({ id, type: 'done', bytes, report }, [bytes.buffer])
  } catch (error) {
    // Si falló al bajar el motor, la próxima vez se vuelve a intentar.
    if (error instanceof NetworkError) pdfium = null
    post({
      id,
      type: 'error',
      failure: error instanceof NetworkError ? 'network' : 'pdf',
      message: error instanceof Error ? error.message : String(error),
    })
  }
}
