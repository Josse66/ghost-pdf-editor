// Cliente del worker de PDFium. Un solo worker para toda la app: exportar y pedir fondos comparten
// el motor ya descargado. Cada pedido lleva su número y su respuesta vuelve con el mismo.
import type { Backdrop, BackdropRequest } from '@/core/writer/backdrop'
import type { ExportRequest } from '@/core/writer/export'
import type { ExportStage, PdfiumJob, PdfiumReply } from '@/workers/pdfium.worker'

type FinalReply = Exclude<PdfiumReply, { type: 'stage' }>
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

interface Pending {
  resolve: (reply: FinalReply) => void
  onStage?: (stage: ExportStage) => void
}

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, Pending>()

function ensureWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('../workers/pdfium.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data: reply }: MessageEvent<PdfiumReply>) => {
    const job = pending.get(reply.id)
    if (!job) return
    if (reply.type === 'stage') return job.onStage?.(reply.stage)
    pending.delete(reply.id)
    job.resolve(reply)
  }
  w.onerror = (e) => {
    // Un worker que truena no se reutiliza; los pedidos en curso terminan con error.
    for (const [id, job] of pending)
      job.resolve({ id, type: 'error', failure: 'pdf', message: e.message })
    pending.clear()
    w.terminate()
    worker = null
  }
  worker = w
  return w
}

function send(
  job: DistributiveOmit<PdfiumJob, 'id'>,
  onStage?: (stage: ExportStage) => void,
): Promise<FinalReply> {
  const w = ensureWorker()
  const id = nextId++
  return new Promise((resolve) => {
    pending.set(id, { resolve, onStage })
    w.postMessage({ ...job, id })
  })
}

export function exportInWorker(request: ExportRequest, onStage: (stage: ExportStage) => void) {
  return send({ type: 'export', request }, onStage)
}

/** El fondo real de un renglón sin su texto; null si PDFium no pudo (se queda el parche de color). */
export async function backdropInWorker(
  original: Uint8Array,
  request: BackdropRequest,
): Promise<Backdrop | null> {
  const reply = await send({ type: 'backdrop', original, request })
  return reply.type === 'backdrop' ? reply.backdrop : null
}
