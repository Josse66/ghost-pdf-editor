# Estado de Ghost PDF Editor

> **Último guardado:** 2026-11-30 · producción (`main`) en `557a3b4` (rediseño «Concreto», PR #4)
> · `dev` en `1a45fa4` = `main` + PWA + arreglos de la crítica + zoom + fondo real + muestra de fondos
> (CI en verde, **sin PR todavía**).
> Lo escribe y actualiza la skill `ghosteditor` (modo «guardar»). Si algo de aquí contradice lo que muestran
> git, GitHub o los archivos, **manda lo vivo**: dilo y actualiza este archivo.

## 1. Qué es el proyecto

Editor de PDF 100 % en el navegador: el usuario abre un PDF, **edita el texto que ya existe** directo sobre la página
sin romper el formato y exporta un PDF. Sin backend, el archivo nunca sale del dispositivo. Código abierto (MIT).

- Repo público: https://github.com/Josse66/ghost-pdf-editor (carpeta local `C:/dev/pdf-master`)
- Producción (`main`): https://ghost-pdf-editor.vercel.app
- Preview de `dev` (sin login): https://ghost-pdf-editor-git-dev-mdr-ghosts-projects.vercel.app
- Documentos guía: `PLAN.md` (fases y checkboxes), `PRODUCT.md` (producto), `DESIGN.md` (sistema visual),
  `CLAUDE.md` (reglas), `docs/fase0-hallazgos.md`, `reports/Tecnologías para editor PDF web.md` (investigación),
  `docs/decisiones/0001-licencia-mit.md`, `.impeccable/surfaces/src-app-tsx.md` (brief + contrato de dirección).

## 2. Dónde vamos

| Fase | Estado |
|---|---|
| 0 · Investigación y spikes | ✅ Hecha (falta solo corpus de PDFs reales del usuario, en `test-fixtures/privado/`) |
| 1 · Setup | ✅ Hecha (Vite 8, React 19, TS 6 estricto, Tailwind v4, shadcn, oxlint, Vitest 5, Playwright, CI, Vercel) |
| 2 · Motor de lectura + visor «Diccionario» | ✅ **En producción** (PR #1, merge `acfc64a`, 2026-10-26) |
| 3 · Capa de edición | ✅ **En producción** (PR #2, merge `13840d1`, 2026-10-27; probada en Android real) |
| 4 · Exportación (MVP) | ✅ **En producción** (PR #3, merge `3193b44`). Pruebas por píxeles hechas; corpus real: falta que el usuario ponga sus PDFs |
| 4.1 · Exploración de diseño | ✅ **En producción**: «Concreto» con losa flotante (PR #4, merge `557a3b4`) |
| 5 · Pulido, PWA, landing | 🔨 En curso en `dev`: PWA hecha; crítica + auditoría de Impeccable (28/40 y 15/20) con sus 3 P1 + 2 P2 corregidos; errores del usuario (zoom, fondos no blancos) corregidos. Falta: PR, autoguardado, movimiento, modo oscuro, landing, break-ui, v1.0 |

### Qué hace hoy la app (en `dev`)
- Abrir PDF (selector o arrastrar), render perezoso, abre en «ajustar a la página», zoom y Ctrl +/−/0.
- Uñeros (rangos en PDFs largos), palabras guía, revisión de cajas (líneas/párrafos).
- **Editar texto:** doble clic (o dos toques en celular) → editor en el lugar con la **fuente gemela**
  (Carlito/Calibri, Caladea/Cambria, Arimo/Arial-Helvetica, Tinos/Times, Cousine/Courier, Gelasio/Georgia),
  color de fondo y tinta leídos del render, línea base alineada, negritas/cursivas conservadas.
  Enter confirma, Esc cancela, Shift+Enter salto de línea, Ctrl+Z / Ctrl+Y.
- **Pellizcar para hacer zoom solo en el documento** (`src/hooks/usePinchZoom.ts`): la cabeza y las columnas no se
  mueven, un dedo recorre la lámina, el punto bajo los dedos se conserva, cerca de un ajuste vuelve a él. Con zoom
  manual la lámina puede pasarse del ancho. Al recorrerla de lado, la pista, el aviso de exportación y el pie
  «PÁGINA n · archivo» se quedan pegados al borde visible (`sticky`, solo en `dev`).
- **Fondo real al editar** (solo en `dev`): con fondo liso, el texto viejo se tapa con un parche del color medido; si
  el fondo no es parejo (degradado, foto, textura, `spread` > 60), PDFium quita ese texto y dibuja solo el recorte de
  la página (`src/core/writer/backdrop.ts`), así lo que se ve al editar es lo que sale al exportar.
- Columna de Cambios (escritorio) / hoja de Cambios (celular): «tachado → nuevo», «pág. n · Calibri → Carlito»,
  aviso si la fuente no tiene gemela, Restaurar.
- Avisos honestos: marca bermellón en lo editado; subrayado bermellón si el texto ya no cabe; escaneado sin texto;
  errores de archivo (vacío, dañado, contraseña, no PDF).
- **PWA** (solo en `dev`): instalable, abre sin conexión desde la segunda visita; la app y el visor se precachean, el
  motor de exportación y las fuentes se guardan al primer uso (`vite.config.ts`). Ícono propio desde
  `public/favicon.svg` (`scripts/make-icons.mjs`).
- **Sin perder cambios** (solo en `dev`): abrir otro PDF con cambios sin exportar pregunta antes, y el navegador avisa
  al recargar o cerrar (`src/store/unsaved.ts`). En celular, la pista de edición va sobre la hoja hasta el primer
  cambio; la revisión de cajas vive al fondo de la hoja de Cambios; botones de la losa a 44 px en táctil.
- **Exportar**: el botón se habilita con el primer cambio, muestra «Exportando…» y descarga
  `nombre-editado.pdf`. Corre en `src/workers/pdfium.worker.ts` (antes `export.worker.ts`; atiende exportar y fondos
  con un número por pedido vía `src/lib/pdfium.ts`). PDFium wasm y gemelas se piden al propio origen solo al usarse. El resultado se avisa arriba de Cambios (y sobre la lámina en celular): línea de estado si salió
  igual, aviso bermellón si hubo avisos o error; cada entrada dice su aviso («letras un poco apretadas…»).

## 3. Lo último que pasó y la pregunta pendiente

**Lo último:** la Fase 3 (con zoom de pellizco, que al usuario le encantó) se juntó a `main`. El usuario cerró las 4
decisiones de la Fase 4 en lo recomendado y se construyó el **motor de exportación** en `src/core/writer/`:
PDFium borra los objetos de texto por posición → `gc.ts` tira el contenido viejo suelto → `fit.ts` acomoda cada
línea (espacio libre → Tz 85 % → achicar; títulos centrados siguen centrados) → pdf-lib dibuja con la gemela
recortada → guardado completo sin flujos de objetos. Devuelve un reporte (`notErased`, `squeezed`, `shrunk`,
`overflow`, `missingGlyphs`) para que la app avise. La prueba `export.test.ts` confirma que ni pdf.js ni PDFium
recuperan el texto viejo, que el resto queda intacto y que el PDF crece solo ~15 KB. Comentó que el diseño «se ve un
poco simple»: **lo dejamos para el final** (Fase 5).

Después se **conectó a la app** (worker, botón, avisos, e2e que descarga y relee el PDF) y se verificó en el navegador
de escritorio y en vista móvil.

El usuario exportó desde su celular y funcionó. Se pasó `/impeccable harden` por el flujo: «Preparando…» mientras
baja el motor la primera vez, aviso específico sin conexión (con Reintentar en el aviso), nombres larguísimos que
se parten, Ctrl/⌘ S exporta; e2e de sin-red → reintentar. Se abrió el **PR #3** `dev`→`main` con auto-merge.
El usuario preguntó por qué Chrome decía que accedía a su ubicación: la app no usa geolocalización (verificado en
código, build y preview); lo más probable es el indicador de Android sobre la app Chrome. En los previews Vercel
inyecta su barra de comentarios (`vercel.live`), que tampoco la usa; se puede apagar en Vercel si molesta.

Luego: pruebas por píxeles (`export.test.ts`, 0 cambios fuera de lo editado) y corpus privado (`npm run test:corpus`,
se salta solo sin PDFs). **Fase 4.1 en la rama `design`**: tres rondas de direcciones de Impeccable (bocetos en
`.impeccable/mocks/decision/`); el usuario eligió **Concreto** (arquitectura de González de León) y luego pidió otra
cabeza: se compararon «Losa flotante» y «Barra de fichas» en su celular y **ganó la Losa** (cabeza flotando sobre una
plaza con retícula, con la misma sombra larga que la hoja). Revisión final de Impeccable: ship. `DESIGN.md` reescrito.
Se juntó `design` en `dev` y se abrió el PR #4 a `main`.

El PR #4 se juntó: **Concreto está en producción**. Se arrancó la Fase 5 en `dev`: PWA instalable y sin conexión
(el usuario la instaló desde el preview de `dev` y funciona), luego `/impeccable critique` + `audit` (corridos en un
solo contexto, sin subagentes; reporte en `.impeccable/critique/`) y se corrigieron sus 5 hallazgos (ver «Qué hace hoy
la app»).

**Sesión 2026-11-30.** El usuario pidió **seguir con el plan del proyecto y, en el camino, ir puliendo los errores que
note** (no solo arreglar el último). Se acordó el orden de la sección 4. Se corrigieron dos errores que reportó:
- **Zoom** (`0c6f122`): lo que rodea la hoja ya no se pierde al recorrerla con zoom; el e2e de pellizco lo comprueba y
  falla sin el arreglo.
- **Fondos no blancos** (`c3cb094`): se reprodujo con `factura-color.pdf`. El **PDF exportado ya salía bien** (el texto
  se borra); el problema era solo **en pantalla**, donde el parche de un color se notaba sobre degradados. Ahora se
  dibuja el fondo real con PDFium (ver «Qué hace hoy la app»).
- Para probarlo se creó `muestra-fondos.pdf` (7 fondos) y se publicó en
  https://ghost-pdf-editor-git-dev-mdr-ghosts-projects.vercel.app/muestras/muestra-fondos.pdf (`1a45fa4`).

**Pregunta pendiente para el usuario (hacerla al retomar):**
> ¿Cómo te fue con la muestra de fondos en el celular? Si funciona, abro el PR de `dev` a producción (PWA + arreglos
> de la crítica + zoom + fondo real) con auto-merge y sigo con el autoguardado.
> Opciones: «Funciona, abre el PR» (→ `gh pr create --base main --head dev`, auto-merge con merge commit, luego
> pendiente 2) · «Algo se ve raro» (→ pedir captura o el PDF, corregir en `dev`).

## 4. Pendientes concretos (en orden)

Orden acordado con el usuario el 2026-11-30 (plan del proyecto + errores que vaya notando, que entran a la fila):

1. **PR `dev`→`main`** (PWA + crítica + zoom + fondo real) con auto-merge, cuando el usuario pruebe la muestra.
   Después: el usuario borra la PWA instalada desde el preview y se queda con la de producción.
2. **Autoguardado** del log de ediciones en el dispositivo (OPFS), para no perder cambios si se cierra la app. Encaja
   con el aviso de `src/store/unsaved.ts`.
2b. **Ghost como visor de PDF** (idea del usuario, ver `PLAN.md` Fase 5): «Compartir → Ghost» en Android
   (`share_target`), «Abrir con» en escritorio (`file_handlers`) y ver lo exportado en la misma app. Ojo: el visor
   de PDF del navegador de Xiaomi dibuja mal degradados (cuña blanca); el visor de Xiaomi, pdf.js y PDFium, bien.
3. **Movimiento:** `find-animation-opportunities` → `animate`, luego `review-animations` + `animation-performance`.
4. **Modo oscuro** (mundo Concreto en oscuro; `DESIGN.md` lo marca como pendiente).
5. **Landing** con `design-taste-frontend` (requiere al usuario).
6. **`break-ui`** final, `DESIGN.md` al día y **v1.0 pública**.

Sueltos, sin fecha:
- Corpus real: el usuario pone sus PDFs en `test-fixtures/privado/` y corre `npm run test:corpus`.
- Ramas `design`, `design-losa` y `design-fichas`: se pueden borrar cuando el usuario lo apruebe.
- Sin cancelar exportación todavía (tarda segundos).
- De `PLAN.md`: orden de lectura por columnas para navegar con Tab; OCR (v4) — caso real: PDF escaneado de Notion;
  prueba en iPhone real (ya se probó en Android).

## 5. Decisiones abiertas

Para la Fase 5 (preguntar cuando toque cada paso):
- **Autoguardado:** ¿cuánto tiempo se guardan los cambios en el dispositivo y se ofrece recuperarlos al reabrir el
  mismo PDF? (Propuesta: guardar el log por archivo en OPFS y ofrecer «Recuperar cambios» al volver a abrirlo.)
- **Modo oscuro:** ¿sigue el sistema del dispositivo o lleva un interruptor? La hoja del PDF nunca se oscurece.
- **Landing:** dirección y textos (requiere al usuario con `design-taste-frontend`).
- ¿iOS Safari de primera clase? Presupuesto de IA (ver `PLAN.md` §9).

## 6. Decisiones ya tomadas (no reabrir sin razón)

- Licencia **MIT** (se puede reevaluar AGPL solo si nos bloqueamos; mupdf.js queda fuera).
- Stack: pdf.js 6 (lectura/render), **@cantoo/pdf-lib + @cantoo/fontkit** (pdf-lib original pierde glifos en el
  subset; cantoo con `@pdf-lib/fontkit` truena), **@embedpdf/pdfium** para edición nativa (Fase 4 / v2).
- **Fase 4 (2026-10-27):** borrado real de los glifos editados con PDFium (`@embedpdf/pdfium`) desde el MVP, nunca
  solo tapar; guardado **completo**; prueba automática de que el texto viejo no se recupera. Texto que no cabe:
  espacio libre a la derecha → Tz/Tc hasta ~85 % → reflujo → reducir tamaño al final. Sin gemela: la más parecida
  + aviso.
- Unidad de edición: **párrafo/línea**, no fragmento (editar fragmentos encima el texto siguiente).
- Dirección visual **«Concreto»** (Fase 4.1, reemplaza al «Diccionario»): rampa de concreto `#F3F2EF`…`#2A2A28`,
  azul `#24466B` solo para lo activo, rojo `#A8322A` solo para avisos, Archivo como única letra, aristas a 90°, plaza
  con retícula de 24 px y **sombra larga y recta** (elegida por el usuario) solo en la hoja, la losa y el uñero
  actual. La cabeza es una **losa flotante**. Ver `DESIGN.md` y el contrato en `.impeccable/surfaces/src-app-tsx.md`.
- Flujo git: trabajar en `dev` → preview → PR `dev`→`main` con auto-merge (merge commit). `main` protegida: exige el
  check `check` del CI. Previews de Vercel sin login (protección de forks activa).
- i18n español (base) + inglés desde el inicio. Interfaz para usuario ocasional y frecuente, celular y escritorio
  con el mismo peso.

## 7. Cómo trabajar en este repo

- Comandos: `npm run dev` · `typecheck` · `lint` · `format` · `test` (unit) · `test:browser` · `test:e2e` ·
  `build` · `fixtures:long` y `fixtures:break` (PDFs de prueba generados, no versionados) · `review:capture`
  (capturas de revisión; requiere `npm run dev`).
- Interruptor de casos de prueba **solo en dev**: `http://localhost:5173/?fixture=<demo|long-name|300|mixed|rotated|scanned|empty|truncated|not-pdf|password>&lang=<es|en>`.
- `scripts/try-edit.mjs`: prueba guiada de edición con Playwright (requiere `npm run dev`).
- `node scripts/make-sample-pdf.mjs`: regenera `muestra-fondos.pdf` (en `test-fixtures/generated/` y en
  `public/muestras/`, publicado en `/muestras/muestra-fondos.pdf` para probar desde el celular).
- `node scripts/make-icons.mjs`: regenera los íconos de la PWA desde `public/favicon.svg`.
- Para probar la exportación sin que Vite recargue: `npm run build` y `npx vite preview --port 4173`.
- Vercel CLI instalada y con sesión (josse66). En PowerShell usar **`vercel.cmd`** (la política de scripts bloquea
  `vercel.ps1`; no cambiarla, es configuración de seguridad del usuario).
- `gh` autenticado como Josse66. El servidor de preview de la app: `.claude/launch.json` (nombre `dev`, puerto 5173).
- Antes de tocar UI: leer la skill `impeccable` (su `craft-floor.md`) y respetar `DESIGN.md`. En móvil: `mobile-native`.
  En movimiento: `emil-design-eng`/`animate`. `src/core/` es TS puro, sin React ni skills de diseño.
- Al terminar una tarea de fase: marcar su checkbox en `PLAN.md`.

## 8. Trampas técnicas ya resueltas (no repetirlas)

- pdf.js 6: el documento ya no tiene `destroy()` → destruir la **loading task**. Usar `fontExtraProperties: true`
  para leer el nombre real de la fuente desde `commonObjs` (tras `getOperatorList`).
- pdf.js tarda en cancelar un render: encadenar renders por canvas (si no, el viejo dibuja a otra escala encima).
- Medir la línea base del texto editado **después** de cargar la gemela (`document.fonts.load`), o queda ~2px abajo.
- Contornos de selección pegados a la caja (`outline-offset-0`); separados tapan la línea vecina.
- iOS hace zoom al enfocar texto < 16px: el editor táctil se pinta a ≥16px y se escala con `transform` (nunca
  `maximum-scale`).
- Exportación (Spike 4, `docs/fase0-hallazgos.md`): usar los **WOFF** de Fontsource convertidos a TTF
  (`core/fonts/woff.ts`), nunca WOFF2 (truena al recortar) ni el WOFF sin convertir (los lectores no lo abren).
  Embeber **sin ligaduras** (`liga/clig/dlig: false`) o el texto copiado sale mal. La raya «–» de Carlito se ve más
  corta que la de Calibri: es la gemela, no un error. PDFium deja el contenido viejo como objeto suelto → `gc.ts` +
  guardar con `useObjectStreams: false`. Ver un export: `EXPORT_OUT=ruta.pdf npx vitest run src/core/writer` y
  `node spikes/render-page.mjs ruta.pdf salida.png`.
- El wasm de PDFium se importa como `@embedpdf/pdfium/pdfium.wasm?url` (la ruta `dist/…` no está en los `exports`
  del paquete). Siempre pasarle `wasmBinary`: si no, PDFium lo baja de jsDelivr (rompe la promesa de privacidad).
  La primera exportación en `npm run dev` recarga la página porque Vite optimiza deps nuevas: es solo en desarrollo.
- Zoom con pellizco: el visor lleva `touch-action: pan-x pan-y` (nunca `maximum-scale`); el canvas limita su
  densidad a ~12 M píxeles (iOS no dibuja canvases de más de ~16,7 M). El e2e simula dos dedos con CDP
  (`Input.dispatchTouchEvent`) en el perfil `android`.
- `sticky` de lado dentro del visor: el elemento necesita un contenedor tan ancho como la lámina ampliada
  (`w-fit min-w-full`) y un ancho propio igual al visible; si su bloque contenedor mide lo que el visor, no se pega.
- Chrome imprime `repeating-linear-gradient` como un patrón que pdf.js dibuja mal: para texturas de prueba, usar
  `<canvas>` (sale como imagen). `text-shadow` puede duplicar el texto en el PDF: evitarlo en fixtures.
- Fondo real (`backdrop.ts`): PDFium entrega BGRx con su propio paso de fila; convertir a RGBA. Blanco en
  `FPDFBitmap_FillRect` es `0xffffffff | 0` (entero con signo).
- En Bash, nunca meter comillas invertidas de JS/Markdown dentro de `node -e "..."` ni en `sed`: Bash las ejecuta y
  deja huecos. Usar el editor para esos cambios.
- Playwright: `getByRole('figure', { name: 'Página 1', exact: true })` (sin `exact` choca con «Página 10»).
- Tests en Node usan `pdfjs-dist/legacy/build/pdf.mjs`; la app usa la build normal con worker `?url`.
- El detector de Impeccable marca nombres de fuentes en tests y bocetos: se ignoran **por archivo** con
  `impeccable hooks ignore-value <regla> "*" --file <ruta> --reason "..."` (nunca `ignore-rule` sin permiso).

## 9. Sobre el usuario

- Responder en **español, tono casual**. Explicar la jerga en palabras simples (está aprendiendo; viene de Full Stack Open).
- **Dicta por voz:** interpretar homófonos por contexto («Meet» = MIT) y decir la interpretación en una línea.
- Quiere investigación profunda que incluya **tecnología nueva o subutilizada**, no solo lo que ya existe.
- Prueba en el preview antes de pasar a producción. Aprueba explícitamente cambios de configuración (repo, Vercel).
- Idea de producto: código abierto ahora; quizá un costo muy bajo más adelante.
- En diseño decide **viendo las opciones funcionando en su celular** (ramas separadas con preview) y le gusta
  **combinar** lo mejor de varias. Las páginas de decisión de Impeccable a veces se le cierran: si `--wait` devuelve
  `PAGE CLOSED`, preguntarle por chat; y la página solo muestra bocetos guardados después de `--start`.
- Cuando dice «termina» o «continúa», quiere que se avance sin más preguntas de las necesarias.
- Cuando reporta un error, no quiere que el proyecto se detenga en él: **seguir con el plan y meter los errores a la
  fila**. Para probar algo en el celular, prefiere que se le dé un PDF de muestra publicado en el preview.
