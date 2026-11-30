// Densidad del canvas de una página: píxeles del dispositivo por píxel CSS. La comparten la lámina
// y el fondo real del editor, para que los dos se dibujen con el mismo detalle.

/** iOS no dibuja canvases de más de ~16,7 M píxeles; se deja margen. */
export const MAX_CANVAS_PIXELS = 12_000_000

/** Con mucho zoom la densidad baja para no pasar del límite de píxeles por canvas. */
export function pageDensity(widthPt: number, heightPt: number, scale: number): number {
  const area = widthPt * heightPt * scale * scale
  return Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(MAX_CANVAS_PIXELS / area))
}
