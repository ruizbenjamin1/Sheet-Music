/**
 * Cuentas y textos de la pantalla de práctica (E4-03), sin React ni DOM (se prueban con `node --test`,
 * tests/practiceView.test.ts). La lógica del modo Esperar está en `practice.ts`.
 */
import { handsFor, type HandChoice } from './activeKeys.ts'
import type { PlayScore } from './playback.ts'
import type { WaitState } from './practice.ts'

/** Con qué se toca. `'mic'` llega en E4-06 (todavía no se muestra). */
export type PracticeInput = 'screen' | 'midi' | 'mic'
export const PRACTICE_INPUTS: readonly PracticeInput[] = ['screen', 'midi', 'mic']

/** Modo de práctica. `'tempo'` llega en E4-04 (se ve apagado). */
export type PracticeMode = 'wait' | 'tempo'

/** Opciones del selector de modo. Para sumar "Con tempo" alcanza con sacarle `soon`. */
export const PRACTICE_MODES: readonly { value: PracticeMode; label: string; soon?: boolean }[] = [
  { value: 'wait', label: 'Esperar' },
  { value: 'tempo', label: 'Con tempo', soon: true },
]

/** Opciones del selector de entrada (en ese orden). `hidden`: todavía no se muestra. */
export const INPUT_OPTIONS: readonly { value: PracticeInput; label: string; hidden?: boolean }[] = [
  { value: 'screen', label: 'En pantalla' },
  { value: 'midi', label: 'Teclado MIDI' },
  { value: 'mic', label: 'Micrófono', hidden: true },
]

/**
 * Las alturas que se practican (las de las manos elegidas), para el rango del teclado en pantalla:
 * así todas las teclas que hay que tocar entran y son lo más anchas posible. Si esa mano no tiene
 * notas, todas las de la pieza.
 */
export function practiceMidis(score: PlayScore | null, choice: HandChoice): number[] {
  if (!score) return []
  const hands = handsFor(choice)
  const all: number[] = []
  const mine: number[] = []
  for (const step of score.steps) {
    for (const n of step.notes) {
      all.push(n.midi)
      if (hands.includes(n.hand)) mine.push(n.midi)
    }
  }
  return mine.length > 0 ? mine : all
}

/** Compases con notas equivocadas, desde 1 (como los dudosos), para marcarlos en la partitura. */
export function wrongMeasures(state: Pick<WaitState, 'measures'> | null): number[] {
  if (!state) return []
  return state.measures.filter((m) => m.wrong > 0).map((m) => m.measure + 1)
}

const HAND_TEXT: Record<HandChoice, string> = {
  both: 'las dos manos',
  right: 'la mano derecha',
  left: 'la mano izquierda',
}

/** "Mano derecha", "Las dos manos"… (para el resumen de opciones). */
export function handLabel(choice: HandChoice): string {
  const t = HAND_TEXT[choice]
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Si la sesión no tiene nada para tocar (esa mano no tiene notas desde ese compás). */
export function emptyText(choice: HandChoice, fromMeasure: number): string {
  const where = fromMeasure > 0 ? `desde el compás ${fromMeasure + 1}` : 'en esta partitura'
  return `No hay notas de ${HAND_TEXT[choice]} ${where}. Elegí otra mano o empezá desde otro compás.`
}

/** "¡Terminaste! 38 de 40 notas bien." (el resultado completo es E4-05). */
export function finishedText(correct: number, wrong: number): string {
  const total = correct + wrong
  if (total === 0) return '¡Terminaste!'
  return `¡Terminaste! ${correct} de ${total} ${total === 1 ? 'nota' : 'notas'} bien.`
}

/** Progreso: paso actual (desde 1) de cuántos, compás (desde 1) y vuelta. */
export type Progress = { position: number; total: number; measure: number | null; round: number; percent: number }

export function progressOf(state: WaitState): Progress {
  const total = state.practiceSteps.length
  const position = Math.min(state.position + (state.finished ? 0 : 1), total)
  return {
    position,
    total,
    measure: state.measure === null ? null : state.measure + 1,
    round: state.round,
    percent: total === 0 ? 0 : Math.round(((state.finished ? total : state.position) / total) * 100),
  }
}
