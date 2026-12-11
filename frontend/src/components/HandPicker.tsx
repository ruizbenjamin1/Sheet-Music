import type { HandChoice } from '../lib/activeKeys'

type Props = {
  value: HandChoice
  onChange: (choice: HandChoice) => void
  /** Para qué es: escuchar (reproductor, de fábrica) o practicar (E4-03). Cambia la descripción. */
  purpose?: 'play' | 'practice'
  /** Apagado (en la práctica, mientras carga el piano antes de empezar). */
  disabled?: boolean
}

const LABELS: { value: HandChoice; label: string }[] = [
  { value: 'both', label: 'Las dos' },
  { value: 'right', label: 'Derecha' },
  { value: 'left', label: 'Izquierda' },
]

const TEXTS = {
  play: {
    group: 'Qué mano suena',
    title: {
      both: 'Suenan las dos manos',
      right: 'Suena solo la mano derecha (azul)',
      left: 'Suena solo la mano izquierda (naranja)',
    },
  },
  practice: {
    group: 'Qué mano practicás',
    title: {
      both: 'Practicás las dos manos',
      right: 'Practicás la mano derecha (azul)',
      left: 'Practicás la mano izquierda (naranja)',
    },
  },
} as const

/**
 * Manos separadas (E3-04): "Las dos / Derecha / Izquierda", con los colores del teclado (hace
 * también de leyenda). En el reproductor, la mano elegida suena y se ilumina (se puede cambiar
 * mientras suena); en la práctica (E4-03), es la mano que tocás.
 */
export default function HandPicker({ value, onChange, purpose = 'play', disabled = false }: Props) {
  const texts = TEXTS[purpose]
  return (
    <div className="hand-picker" role="group" aria-label={texts.group}>
      {LABELS.map((o) => (
        <button
          key={o.value}
          type="button"
          className="hand-opt"
          aria-pressed={value === o.value}
          title={texts.title[o.value]}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          <span className={`kb-swatch is-${o.value}`} aria-hidden="true" />
          {o.label}
        </button>
      ))}
    </div>
  )
}
