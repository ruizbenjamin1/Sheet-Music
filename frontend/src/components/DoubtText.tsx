import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  /** El texto que se muestra (al cambiar, se vuelve a achicar y se mide de nuevo). */
  text: string
}

/**
 * Motivo del compás dudoso en la barra de corrección (E2-12). Ocupa hasta 2 líneas; si no entra,
 * aparece "más" y tocándolo se ve entero (con un máximo de alto y scroll si es muy largo).
 */
export default function DoubtText({ children, text }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [clamped, setClamped] = useState(false)
  const [shownText, setShownText] = useState(text)
  const bodyRef = useRef<HTMLSpanElement>(null)

  // Otro compás: se vuelve a mostrar achicado.
  if (shownText !== text) {
    setShownText(text)
    setExpanded(false)
  }

  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el || expanded) return
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1)
    check()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null
    observer?.observe(el)
    return () => observer?.disconnect()
  }, [text, expanded])

  const canToggle = expanded || clamped
  return (
    <div
      className={`doubt-text${expanded ? ' is-expanded' : ''}${canToggle ? ' can-toggle' : ''}`}
      aria-live="polite"
      onClick={canToggle ? () => setExpanded((e) => !e) : undefined}
    >
      <span ref={bodyRef} className="doubt-text-body">
        {children}
      </span>
      {canToggle && (
        // Sin onClick propio: el toque (o Enter) sube al contenedor.
        <button
          type="button"
          className="doubt-more"
          aria-expanded={expanded}
          aria-label={expanded ? 'Ver menos del motivo' : 'Ver el motivo completo'}
        >
          {expanded ? 'menos' : 'más'}
        </button>
      )}
    </div>
  )
}
