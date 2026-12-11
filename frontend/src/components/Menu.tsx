import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { DotsIcon } from './icons'

/**
 * Menú "⋯" (el de la partitura y el de cada ficha de Mis partituras). Se cierra tocando afuera o
 * con Esc.
 */
export default function Menu({
  open,
  onOpenChange,
  label = 'Más opciones',
  className = '',
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  label?: string
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  // Que no se salga de la pantalla (las fichas de la columna izquierda en el celular): se corre.
  useLayoutEffect(() => {
    const pop = popRef.current
    if (!open || !pop) return
    pop.style.translate = ''
    const rect = pop.getBoundingClientRect()
    const margin = 12
    const shift = rect.left < margin ? margin - rect.left : rect.right > innerWidth - margin ? innerWidth - margin - rect.right : 0
    if (shift) pop.style.translate = `${Math.round(shift)}px 0`
    else pop.style.translate = ''
  }, [open])
  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onOpenChange(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Que Esc cierre solo el menú (y no saque además la nota elegida en el editor).
      e.stopPropagation()
      onOpenChange(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onOpenChange])
  return (
    <div className={`menu ${className}`.trim()} ref={ref}>
      <button
        type="button"
        className="icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <DotsIcon />
      </button>
      {open && (
        <div className="menu-pop" role="menu" ref={popRef}>
          {children}
        </div>
      )}
    </div>
  )
}
