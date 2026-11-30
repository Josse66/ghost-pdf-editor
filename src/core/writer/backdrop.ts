// El fondo real debajo de un renglón, sin su texto. En pantalla el editor tapaba el texto viejo
// con un parche de un solo color: en degradados, imágenes o texturas se notaba el rectángulo.
// Aquí PDFium quita el texto del renglón (igual que al exportar) y dibuja solo ese recorte de la
// página, así lo que se ve al editar es lo mismo que saldrá en el archivo.
import type { Box } from '../engine'
import type { ViewBox } from '../geometry'
import { loadPage, removeText, withDocument, type Pdfium } from './erase'

export interface BackdropRequest {
  page: number
  /** Renglones cuyo texto se quita, en puntos PDF. */
  boxes: readonly Box[]
  /** El recorte que se dibuja, en puntos PDF. */
  crop: Box
  /** Caja visible de la página [x0, y0, x1, y1]; solo páginas sin rotar. */
  view: ViewBox
  /** Píxeles por punto PDF. */
  scale: number
}

export interface Backdrop {
  width: number
  height: number
  /** RGBA, fila por fila, listo para un ImageData. */
  rgba: Uint8ClampedArray
}

/** Pintar también las anotaciones (sellos, resaltados): son parte del fondo que se ve. */
const FPDF_ANNOT = 0x01
/** Blanco opaco en ARGB, como entero de 32 bits con signo. */
const WHITE = 0xffffffff | 0

export function renderBackdrop(
  pdfium: Pdfium,
  original: Uint8Array,
  request: BackdropRequest,
): Backdrop {
  return withDocument(pdfium, original, (ctx) => {
    const page = loadPage(pdfium, ctx.doc, request.page)
    let bitmap = 0
    try {
      const region = { key: 'backdrop', page: request.page, boxes: request.boxes }
      removeText(pdfium, ctx, page, [region], () => {})
      pdfium.FPDFPage_GenerateContent(page)

      const { crop, scale } = request
      const [x0, , , y1] = request.view
      const left = Math.floor((crop.x - x0) * scale)
      const top = Math.floor((y1 - (crop.y + crop.height)) * scale)
      const width = Math.max(1, Math.ceil(crop.width * scale))
      const height = Math.max(1, Math.ceil(crop.height * scale))
      const pageWidth = Math.round(pdfium.FPDF_GetPageWidthF(page) * scale)
      const pageHeight = Math.round(pdfium.FPDF_GetPageHeightF(page) * scale)

      // La página entera se dibuja desplazada: el mapa de bits solo guarda el recorte.
      bitmap = pdfium.FPDFBitmap_Create(width, height, 0)
      pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE)
      pdfium.FPDF_RenderPageBitmap(bitmap, page, -left, -top, pageWidth, pageHeight, 0, FPDF_ANNOT)

      // PDFium entrega BGRx con un paso de fila propio; el navegador quiere RGBA corrido.
      const stride = pdfium.FPDFBitmap_GetStride(bitmap)
      const buffer = pdfium.FPDFBitmap_GetBuffer(bitmap)
      const source = ctx.heap().subarray(buffer, buffer + stride * height)
      const rgba = new Uint8ClampedArray(width * height * 4)
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const s = y * stride + x * 4
          const d = (y * width + x) * 4
          rgba[d] = source[s + 2]!
          rgba[d + 1] = source[s + 1]!
          rgba[d + 2] = source[s]!
          rgba[d + 3] = 255
        }
      }
      return { width, height, rgba }
    } finally {
      if (bitmap) pdfium.FPDFBitmap_Destroy(bitmap)
      pdfium.FPDF_ClosePage(page)
    }
  })
}
