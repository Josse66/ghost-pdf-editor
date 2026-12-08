import type { CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { useFormatDate, useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { useAutosave } from '@/store/autosave'

/**
 * Cambios de una sesión anterior de este mismo PDF, guardados en el dispositivo. No es un aviso de
 * error: el título va en tinta (el rojo es solo para avisos) y Recuperar es la acción azul.
 */
export function RecoverNotice({ className, style }: { className?: string; style?: CSSProperties }) {
  const t = useT()
  const formatDate = useFormatDate()
  const offer = useAutosave((s) => s.offer)
  const recover = useAutosave((s) => s.recover)
  const discard = useAutosave((s) => s.discard)
  if (!offer) return null
  const n = offer.edits.length
  const when = formatDate(offer.savedAt)

  return (
    <div role="status" className={cn('border-ink-10 border-b pb-4', className)} style={style}>
      <p className="text-foreground text-[17px] font-semibold">{t('recoverTitle')}</p>
      <p className="text-ink-8 mt-1 text-[15px] leading-relaxed">
        {t(n === 1 ? 'recoverBodyOne' : 'recoverBodyMany', { n, when })}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          className="pointer-coarse:h-11 pointer-coarse:px-4"
          onClick={() => void recover()}
        >
          {t('recover')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="pointer-coarse:h-11 pointer-coarse:px-4"
          onClick={discard}
        >
          {t('recoverDiscard')}
        </Button>
      </div>
    </div>
  )
}
