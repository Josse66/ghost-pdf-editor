// El fondo real debajo de un renglón, sin su texto. En pantalla el editor tapaba el texto viejo
// con un parche de un solo color: en degradados, imágenes o texturas se notaba el rectángulo.
// Aquí PDFium quita el texto del renglón (igual que al exportar) y dibuja solo ese recorte de la
// página, así lo que se ve al editar es lo mismo que saldrá en el archivo.
import type { Box } from '../engine'
import type { ViewBox } from '../geometry'
import { loadPage, removeText, withDocument, type DocumentContext, type Pdfium } from './erase'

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
  /**
   * Hasta cuántos píxeles de pantalla por píxel de imagen pdf.js suaviza las imágenes
   * (`devicePixelRatio · 4/3`). Más ampliadas, las dibuja sin suavizar; el fondo hace lo mismo
   * para no verse borroso junto a la página. Sin esto, siempre se suaviza.
   */
  smoothUpTo?: number
}

export interface Backdrop {
  /**
   * Dónde empieza el recorte, en píxeles desde la esquina de la página, a la escala pedida. Es la
   * cuadrícula de píxeles de la lámina: colocarlo ahí (y no en la caja exacta) evita que el fondo
   * quede corrido medio píxel y se note el corte en texturas y fotos.
   */
  left: number
  top: number
  /** La escala a la que se dibujó (píxeles por punto PDF). */
  scale: number
  width: number
  height: number
  /** RGBA, fila por fila, listo para un ImageData. */
  rgba: Uint8ClampedArray
  /**
   * 1 por píxel donde estaban las letras quitadas (con un halo). Solo ahí hace falta el dibujo de
   * PDFium; en el resto la app usa los píxeles de la lámina, idénticos a los de alrededor.
   */
  mask: Uint8Array
}

/** Pintar también las anotaciones (sellos, resaltados): son parte del fondo que se ve. */
const FPDF_ANNOT = 0x01
/** Dibujar las imágenes sin suavizar, píxel a píxel. */
const FPDF_RENDER_NO_SMOOTHIMAGE = 0x2000
const FPDF_PAGEOBJ_IMAGE = 3
/** Blanco opaco en ARGB, como entero de 32 bits con signo. */
const WHITE = 0xffffffff | 0

export function renderBackdrop(
  pdfium: Pdfium,
  original: Uint8Array,
  request: BackdropRequest,
): Backdrop {
  return withDocument(pdfium, original, (ctx) => {
    const page = loadPage(pdfium, ctx.doc, request.page)
    try {
      const { crop, scale } = request
      const [x0, , , y1] = request.view
      const left = Math.floor((crop.x - x0) * scale)
      const top = Math.floor((y1 - (crop.y + crop.height)) * scale)
      const width = Math.max(1, Math.ceil(crop.width * scale))
      const height = Math.max(1, Math.ceil(crop.height * scale))
      const smooth =
        request.smoothUpTo === undefined ||
        imageZoom(pdfium, ctx, page, crop, scale) <= request.smoothUpTo
      const flags = FPDF_ANNOT | (smooth ? 0 : FPDF_RENDER_NO_SMOOTHIMAGE)
      const draw = () => renderCrop(pdfium, ctx, page, { left, top, width, height, scale, flags })

      // Dos veces: con el texto y sin él. Lo que cambia entre las dos es la silueta de las letras.
      const withText = draw()
      const region = { key: 'backdrop', page: request.page, boxes: request.boxes }
      removeText(pdfium, ctx, page, [region], () => {})
      pdfium.FPDFPage_GenerateContent(page)
      const rgba = draw()
      const mask = textMask(withText, rgba, width, height, Math.max(1, Math.round(scale / 3)))
      return { left, top, scale, width, height, rgba, mask }
    } finally {
      pdfium.FPDF_ClosePage(page)
    }
  })
}

interface CropArea {
  left: number
  top: number
  width: number
  height: number
  scale: number
  flags: number
}

/** Dibuja solo el recorte: la página entera desplazada sobre un mapa de bits del tamaño del recorte. */
function renderCrop(
  pdfium: Pdfium,
  ctx: DocumentContext,
  page: number,
  { left, top, width, height, scale, flags }: CropArea,
): Uint8ClampedArray {
  const pageWidth = Math.round(pdfium.FPDF_GetPageWidthF(page) * scale)
  const pageHeight = Math.round(pdfium.FPDF_GetPageHeightF(page) * scale)
  const bitmap = pdfium.FPDFBitmap_Create(width, height, 0)
  try {
    pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE)
    pdfium.FPDF_RenderPageBitmap(bitmap, page, -left, -top, pageWidth, pageHeight, 0, flags)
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
    return rgba
  } finally {
    pdfium.FPDFBitmap_Destroy(bitmap)
  }
}

/** Un cambio menor a esto entre los dos dibujos es ruido, no una letra. */
const TEXT_THRESHOLD = 8

/**
 * 1 donde había letras (más un halo de `radius` px para el antialiasing), 0 en el resto. Fuera
 * de la silueta, el fondo es el mismo con y sin texto: ahí la app puede usar los píxeles de la
 * propia lámina, que coinciden exacto con lo que se ve alrededor.
 */
function textMask(
  withText: Uint8ClampedArray,
  without: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const hit = new Uint8Array(width * height)
  for (let i = 0; i < hit.length; i++) {
    const p = i * 4
    const d = Math.max(
      Math.abs(withText[p]! - without[p]!),
      Math.abs(withText[p + 1]! - without[p + 1]!),
      Math.abs(withText[p + 2]! - without[p + 2]!),
    )
    if (d > TEXT_THRESHOLD) hit[i] = 1
  }
  // Dilatar: primero a lo ancho, luego a lo alto (un cuadrado de lado 2·radius + 1).
  const wide = new Uint8Array(hit.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!hit[y * width + x]) continue
      for (let k = Math.max(0, x - radius); k <= Math.min(width - 1, x + radius); k++)
        wide[y * width + k] = 1
    }
  }
  const mask = new Uint8Array(hit.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!wide[y * width + x]) continue
      for (let k = Math.max(0, y - radius); k <= Math.min(height - 1, y + radius); k++)
        mask[k * width + x] = 1
    }
  }
  return mask
}

/**
 * Cuántos píxeles de salida ocupa cada píxel de la imagen que más cubre el recorte (la que se
 * nota). 0 si no hay imagen: entonces el suavizado no importa. PDFium decide para todo el
 * recorte a la vez; pdf.js, imagen por imagen, así que se sigue a la dominante.
 */
function imageZoom(pdfium: Pdfium, ctx: DocumentContext, page: number, crop: Box, scale: number) {
  const scratch = ctx.malloc(16)
  const float = (i: number) => ctx.getValue(scratch + i * 4, 'float')
  const int = (i: number) => ctx.getValue(scratch + i * 4, 'i32')
  let best = 0
  let zoom = 0
  try {
    for (let i = 0; i < pdfium.FPDFPage_CountObjects(page); i++) {
      const obj = pdfium.FPDFPage_GetObject(page, i)
      if (pdfium.FPDFPageObj_GetType(obj) !== FPDF_PAGEOBJ_IMAGE) continue
      if (!pdfium.FPDFPageObj_GetBounds(obj, scratch, scratch + 4, scratch + 8, scratch + 12))
        continue
      const [l, b, r, t] = [float(0), float(1), float(2), float(3)]
      const overlap =
        Math.max(0, Math.min(r, crop.x + crop.width) - Math.max(l, crop.x)) *
        Math.max(0, Math.min(t, crop.y + crop.height) - Math.max(b, crop.y))
      if (overlap <= best) continue
      if (!pdfium.FPDFImageObj_GetImagePixelSize(obj, scratch, scratch + 4)) continue
      const [w, h] = [int(0), int(1)]
      if (w <= 0 || h <= 0) continue
      best = overlap
      zoom = Math.max(((r - l) * scale) / w, ((t - b) * scale) / h)
    }
  } finally {
    ctx.free(scratch)
  }
  return zoom
}
