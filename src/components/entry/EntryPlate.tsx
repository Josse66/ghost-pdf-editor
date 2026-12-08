import { FileUp, LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFilePicker } from '@/hooks/useFileOpen'
import { useFinePointer } from '@/hooks/usePointer'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import type { MessageKey } from '@/i18n/messages'
import { useDocument, type OpenError } from '@/store/document'
import { SavedList } from './SavedList'

const ERROR_TEXT: Record<OpenError, MessageKey> = {
  empty: 'errorEmpty',
  password: 'errorPassword',
  invalid: 'errorInvalid',
  'not-pdf': 'errorNotPdf',
  unknown: 'errorUnknown',
}

/** Sin documento, la lámina misma es el lugar para soltar el PDF. */
export function EntryPlate({ dragging }: { dragging: boolean }) {
  const t = useT()
  const pick = useFilePicker()
  const { status, fileName, error, progress } = useDocument()
  // Arrastrar y soltar solo existe con mouse o trackpad; en táctil no se ofrece.
  const canDrop = useFinePointer()

  return (
    <div className="flex min-h-full items-center justify-center px-4 py-8">
      <div
        className={cn(
          // Desde sm la lámina tiene proporción de hoja sin rebasar la altura disponible; en un
          // celular angosto esa proporción la haría más ancha que la columna, así que crece natural.
          // La hoja sola sobre la plaza, con la misma sombra larga que las páginas del PDF.
          'w-full shadow-[10px_12px_0_rgb(42_42_40/0.14)] transition-shadow duration-150 sm:max-w-[min(34rem,calc((100svh-8.5rem)/1.18))] lg:shadow-[22px_26px_0_rgb(42_42_40/0.16)]',
          dragging &&
            'shadow-[10px_12px_0_var(--ultramar)] lg:shadow-[22px_26px_0_var(--ultramar)]',
        )}
      >
        <div
          className={cn(
            'flex flex-col justify-center gap-6 bg-white px-6 py-10 sm:aspect-[1/1.18] sm:min-h-[22rem] sm:px-12 sm:py-0',
            dragging && 'outline-ultramar outline-2 -outline-offset-8 outline-dashed',
          )}
        >
          {status === 'loading' ? (
            <Loading name={fileName ?? ''} read={progress.read} total={progress.total} />
          ) : (
            <>
              {/* Lo que quedó a medias va primero: lo más probable es que se quiera seguir ahí. */}
              <SavedList />
              {status === 'error' && error && (
                <div role="alert">
                  {/* El nombre tachado es una entrada corregida: va en la serif de los cambios. */}
                  <p className="text-ink-7 decoration-ink-10 font-serif text-lg [overflow-wrap:anywhere] line-through decoration-2">
                    {fileName}
                  </p>
                  <p className="mt-1 text-[15px] leading-snug">{t(ERROR_TEXT[error])}</p>
                </div>
              )}
              <h1 className="text-[2rem] leading-tight font-semibold tracking-tight text-balance sm:text-[2.4rem]">
                {dragging ? t('dropActive') : t('dropTitle')}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button onClick={pick} className="h-11 px-5 text-[15px]">
                  <FileUp />
                  {status === 'error' ? t('chooseAnother') : t('choosePdf')}
                </Button>
                {canDrop && (
                  <span className="text-muted-foreground text-[15px]">{t('dropHint')}</span>
                )}
              </div>
              <p className="text-ink-8 flex items-start gap-2 text-sm">
                <LockKeyhole className="text-ink-8 mt-0.5 size-4 shrink-0" aria-hidden />
                {t('privacy')}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Loading({ name, read, total }: { name: string; read: number; total: number }) {
  const t = useT()
  const fraction = total ? read / total : 0
  return (
    <div aria-live="polite" className="flex flex-col gap-4">
      <h1 className="text-2xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">
        {t('loading', { name })}
      </h1>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total || 1}
        aria-valuenow={read}
        className="bg-ink-2 h-[3px] w-full overflow-hidden"
      >
        <div
          className="bg-ink-10 h-full origin-left transition-transform duration-200 ease-out"
          style={{ transform: `scaleX(${fraction})` }}
        />
      </div>
      <p className="tabular text-muted-foreground text-sm">
        {total ? t('loadingPages', { n: read, total }) : ' '}
      </p>
    </div>
  )
}

/** Sin documento, la columna de cambios explica la app en tres términos: editar, exportar, privado. */
export function Definitions() {
  const t = useT()
  const entries: [MessageKey, MessageKey][] = [
    ['defEditTerm', 'defEditBody'],
    ['defExportTerm', 'defExportBody'],
    ['defPrivateTerm', 'defPrivateBody'],
  ]
  return (
    <dl className="px-6 py-5">
      {entries.map(([term, body]) => (
        <div key={term} className="border-ink-3 border-b py-4 first:pt-0 last:border-b-0">
          <dt className="text-[19px] font-extrabold tracking-tight first-letter:uppercase">
            {t(term)}
          </dt>
          <dd className="text-ink-8 mt-1 text-[15px] leading-relaxed">{t(body)}</dd>
        </div>
      ))}
    </dl>
  )
}
