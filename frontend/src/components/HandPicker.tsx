import type { HandChoice } from '../lib/activeKeys'

type Props = {
  value: HandChoice
  onChange: (choice: HandChoice) => void
}

const OPTIONS: { value: HandChoice; label: string; title: string }[] = [
  { value: 'both', label: 'Las dos', title: 'Suenan las dos manos' },
  { value: 'right', label: 'Derecha', title: 'Suena solo la mano derecha (azul)' },
  { value: 'left', label: 'Izquierda', title: 'Suena solo la mano izquierda (naranja)' },
]

/**
 * Manos separadas (E3-04): "Las dos / Derecha / Izquierda", con los colores del teclado (hace
 * también de leyenda). La mano elegida suena y se ilumina; se puede cambiar mientras suena.
 */
export default function HandPicker({ value, onChange }: Props) {
  return (
    <div className="hand-picker" role="group" aria-label="Qué mano suena">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          className="hand-opt"
          aria-pressed={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          <span className={`kb-swatch is-${o.value}`} aria-hidden="true" />
          {o.label}
        </button>
      ))}
    </div>
  )
}
