import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { useFilePicker } from '@/hooks/useFileOpen'
import { useFormatDate, useT } from '@/i18n'
import { useAutosave } from '@/store/autosave'

/** Cuántos se muestran: los más recientes; los demás siguen guardados hasta caducar. */
const MAX_SHOWN = 3

/**
 * En la pantalla de inicio: los PDFs con cambios sin exportar guardados en este dispositivo.
 * Continuar abre la copia guardada con sus cambios; sin copia, pide elegir el mismo PDF.
 */
export function SavedList() {
  const t = useT()
  const formatDate = useFormatDate()
  const pick = useFilePicker()
  const savedDocs = useAutosave((s) => s.savedDocs)
  const refreshSaved = useAutosave((s) => s.refreshSaved)
  const continueSaved = useAutosave((s) => s.continueSaved)
  const discardSaved = useAutosave((s) => s.discardSaved)

  useEffect(() => {
    void refreshSaved()
  }, [refreshSaved])

  if (savedDocs.length === 0) return null

  return (
    <section aria-labelledby="saved-title" className="border-ink-10 border-b pb-5">
      <h2 id="saved-title" className="text-[17px] font-semibold">
        {t('recoverTitle')}
      </h2>
      <ul className="mt-2">
        {savedDocs.slice(0, MAX_SHOWN).map(({ key, record, hasCopy }) => {
          const n = record.edits.length
          return (
            <li key={key} className="border-ink-3 border-b py-3 last:border-b-0 last:pb-0">
              <p className="font-medium [overflow-wrap:anywhere]">{record.name}</p>
              <p className="tabular text-ink-8 text-sm">
                {t(n === 1 ? 'savedMetaOne' : 'savedMetaMany', {
                  n,
                  when: formatDate(record.savedAt),
                })}
              </p>
              {!hasCopy && <p className="text-ink-8 mt-1 text-sm">{t('savedNeedsFile')}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="pointer-coarse:h-11 pointer-coarse:px-4"
                  onClick={() => {
                    // Sin copia, el selector se abre ya (dentro del toque, o el navegador lo bloquea).
                    void continueSaved(key)
                    if (!hasCopy) pick()
                  }}
                >
                  {t('continueSaved')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="pointer-coarse:h-11 pointer-coarse:px-4"
                  onClick={() => void discardSaved(key)}
                >
                  {t('recoverDiscard')}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
