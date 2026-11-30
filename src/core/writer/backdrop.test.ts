// El fondo real de un renglón sobre un degradado: sin texto y con los colores del degradado.
import { readFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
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

    // La silueta de las letras: algo del recorte, nunca todo (el resto se toma de la lámina).
    const covered = backdrop.mask.reduce((sum, v) => sum + v, 0) / backdrop.mask.length
    expect(covered).toBeGreaterThan(0.05)
    expect(covered).toBeLessThan(0.8)
  })

  it('sin letras que quitar, la silueta queda vacía', () => {
    const untouched = renderBackdrop(pdfium, original, {
      page: 1,
      boxes: [],
      crop: block,
      view: info.view,
      scale: 3,
    })
    expect(untouched.mask.every((v) => v === 0)).toBe(true)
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

describe('el fondo real se ve como la página (muestra-fondos.pdf, textura ampliada)', () => {
  const S = 3
  let pdfium: Pdfium
  let original: Uint8Array
  let block: TextBlock
  let info: PageInfo
  let page: ImageData

  beforeAll(async () => {
    const wasm = await readFile('node_modules/@embedpdf/pdfium/dist/pdfium.wasm')
    pdfium = await createPdfium(toBuffer(wasm))
    original = new Uint8Array(await readFile('test-fixtures/generated/muestra-fondos.pdf'))
    const engine = await open(original)
    const { pages } = await engine.load(toBuffer(original))
    info = pages[0]!
    block = (await engine.getTextBlocks(1, 'paragraph')).find((b) =>
      b.text.startsWith('Franjas diagonales'),
    )!
    await engine.destroy()

    // Lo que dibuja pdf.js, como en la lámina (en Node su devicePixelRatio es 1).
    const task = pdfjs.getDocument({ data: original.slice() })
    const doc = await task.promise
    const viewport = (await doc.getPage(1)).getViewport({ scale: S })
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    const context = canvas.getContext('2d')
    await (await doc.getPage(1)).render({ canvas, canvasContext: context, viewport } as never)
      .promise
    page = context.getImageData(0, 0, canvas.width, canvas.height) as unknown as ImageData
    await task.destroy()
  })

  /** Diferencia media con la página en las filas de holgura (sin texto en ninguno de los dos). */
  function differenceFromPage(smoothUpTo?: number): number {
    const crop = {
      x: block.x - 1,
      y: block.y - 1,
      width: block.width + 2,
      height: block.height + 2,
    }
    const backdrop = renderBackdrop(pdfium, original, {
      page: 1,
      boxes: block.lines ?? [block],
      crop,
      view: info.view,
      scale: S,
      smoothUpTo,
    })
    const [x0, , , y1] = info.view
    const left = Math.floor((crop.x - x0) * S)
    const top = Math.floor((y1 - (crop.y + crop.height)) * S)
    let sum = 0
    let n = 0
    for (const y of [0, 1, backdrop.height - 2, backdrop.height - 1]) {
      for (let x = 0; x < backdrop.width; x++) {
        const i = (y * backdrop.width + x) * 4
        const j = ((top + y) * page.width + left + x) * 4
        for (let k = 0; k < 3; k++) sum += Math.abs(backdrop.rgba[i + k]! - page.data[j + k]!)
        n += 3
      }
    }
    return sum / n
  }

  it('ampliada, la imagen no se suaviza, igual que en pdf.js (si no, se ve borrosa)', () => {
    expect(differenceFromPage(4 / 3)).toBeLessThan(1.2)
  })

  it('suavizándola siempre sí se aleja de la página (la prueba mira de verdad)', () => {
    expect(differenceFromPage()).toBeGreaterThan(1.8)
  })
})
