// El fondo real de un renglón sobre un degradado: sin texto y con los colores del degradado.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import type { PageInfo, TextBlock } from '../engine'
import { renderBackdrop } from './backdrop'
import { createPdfium, type Pdfium } from './erase'
import { open, toBuffer } from './test-utils'

/** El mayor rango de color dentro de una columna: alto si hay texto, bajo en un degradado lateral. */
function maxColumnRange(rgba: Uint8ClampedArray, width: number, height: number): number {
  let worst = 0
  for (let x = 0; x < width; x++) {
    let min = 765
    let max = 0
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4
      const sum = rgba[i]! + rgba[i + 1]! + rgba[i + 2]!
      min = Math.min(min, sum)
      max = Math.max(max, sum)
    }
    worst = Math.max(worst, max - min)
  }
  return worst
}

describe('fondo real sin el texto (factura-color.pdf, franja en degradado)', () => {
  let pdfium: Pdfium
  let original: Uint8Array
  let block: TextBlock
  let info: PageInfo

  beforeAll(async () => {
    const wasm = await readFile('node_modules/@embedpdf/pdfium/dist/pdfium.wasm')
    pdfium = await createPdfium(toBuffer(wasm))
    original = new Uint8Array(await readFile('test-fixtures/generated/factura-color.pdf'))
    const engine = await open(original)
    const { pages } = await engine.load(toBuffer(original))
    info = pages[0]!
    block = (await engine.getTextBlocks(1, 'paragraph')).find((b) =>
      b.text.startsWith('Texto sobre degradado'),
    )!
    await engine.destroy()
  })

  it('quita el texto y deja el degradado', () => {
    const scale = 3
    const backdrop = renderBackdrop(pdfium, original, {
      page: 1,
      boxes: block.lines ?? [block],
      crop: block,
      view: info.view,
      scale,
    })
    expect(backdrop.width).toBe(Math.ceil(block.width * scale))
    expect(backdrop.height).toBe(Math.ceil(block.height * scale))
    // Sin texto, cada columna es casi de un solo color (el degradado corre de lado).
    expect(maxColumnRange(backdrop.rgba, backdrop.width, backdrop.height)).toBeLessThan(40)

    // El extremo izquierdo es morado y el derecho naranja: es el degradado, no un parche liso.
    const at = (x: number) => {
      const i = (Math.floor(backdrop.height / 2) * backdrop.width + x) * 4
      return [backdrop.rgba[i]!, backdrop.rgba[i + 1]!, backdrop.rgba[i + 2]!] as const
    }
    const [lr, , lb] = at(1)
    const [rr, rg, rb] = at(backdrop.width - 2)
    expect(lb).toBeGreaterThan(lr - 40) // más azul-morado a la izquierda
    expect(rr).toBeGreaterThan(rb + 60) // naranja a la derecha
    expect(rr).toBeGreaterThan(rg)
  })

  it('el mismo recorte con su texto sí tiene columnas con texto (la prueba mira de verdad)', () => {
    const withText = renderBackdrop(pdfium, original, {
      page: 1,
      boxes: [],
      crop: block,
      view: info.view,
      scale: 3,
    })
    expect(maxColumnRange(withText.rgba, withText.width, withText.height)).toBeGreaterThan(150)
  })
})
