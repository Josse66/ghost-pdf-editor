// PDF de muestra con fondos variados (blanco, oscuro, degradados, textura, foto, tarjeta), para
// probar la edición sobre fondos que no son blancos. Se genera con Chrome como los demás de prueba.
// Uso: node scripts/make-sample-pdf.mjs
//   → test-fixtures/generated/muestra-fondos.pdf y public/muestras/muestra-fondos.pdf (se publica
//     con la app para abrirlo desde el celular: /muestras/muestra-fondos.pdf).
import { copyFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const html = resolve('test-fixtures/generated/html/muestra-fondos.html')
const out = 'test-fixtures/generated/muestra-fondos.pdf'

const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(pathToFileURL(html).href)
await page.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true })
await browser.close()

await mkdir('public/muestras', { recursive: true })
await copyFile(out, 'public/muestras/muestra-fondos.pdf')
console.log('ok')
