/**
 * Cuentas y textos de la pantalla de práctica (E4-03), sin React ni DOM (se prueban con `node --test`,
 * tests/practiceView.test.ts). La lógica del modo Esperar está en `practice.ts`; el resultado al
 * terminar (E4-05), en `practiceResult.ts`.
 */
import { handsFor, type HandChoice } from './activeKeys.ts'
import type { PlayScore } from './playback.ts'
import type { ChordMode, WaitState } from './practice.ts'
import { GRADE_TEXT, type LastGrade, type TempoState } from './tempo.ts'

/** El estado de cualquier sesión (Esperar o Con tempo): la pantalla usa lo que tienen en común. */
export type PracticeState = WaitState | TempoState

/** Con qué se toca: teclado en pantalla, teclado MIDI o micrófono (E4-06). */
export type PracticeInput = 'screen' | 'midi' | 'mic'
export const PRACTICE_INPUTS: readonly PracticeInput[] = ['screen', 'midi', 'mic']

/** Modo de práctica: Esperar (E4-02) o Con tempo (E4-04). */
export type PracticeMode = 'wait' | 'tempo'

/** Opciones del selector de modo. `soon`: se ve apagado ("pronto"). */
export const PRACTICE_MODES: readonly { value: PracticeMode; label: string; soon?: boolean }[] = [
  { value: 'wait', label: 'Esperar' },
  { value: 'tempo', label: 'Con tempo' },
]

/**
 * Opciones del selector de entrada (en ese orden). `short`: lo que se ve en el celular (las tres
 * enteras no entran en 360 px). `hidden`: no se muestra.
 */
export const INPUT_OPTIONS: readonly { value: PracticeInput; label: string; short?: string; hidden?: boolean }[] = [
  { value: 'screen', label: 'En pantalla', short: 'Pantalla' },
  { value: 'midi', label: 'Teclado MIDI', short: 'MIDI' },
  { value: 'mic', label: 'Micrófono' },
]

/** Con el micrófono alcanza con la nota más aguda de cada mano (escucha una nota por vez). */
export function chordModeFor(input: PracticeInput): ChordMode {
  return input === 'mic' ? 'top' : 'all'
}

/** Avisos del micrófono (E4-06). */
export const MIC_CHORD_HELP = 'El micrófono escucha una nota por vez: en los acordes tocá o hacé sonar la más aguda.'
export const MIC_HEADPHONES_HELP = 'Usá auriculares: si no, el micrófono también escucha el acompañamiento y el metrónomo.'
export const MIC_BOTH_HANDS_HELP = 'Con las dos manos a la vez no distingue las dos notas: mejor una mano por vez.'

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

/** Progreso: paso actual (desde 1) de cuántos, compás (desde 1) y vuelta. */
export type Progress = { position: number; total: number; measure: number | null; round: number; percent: number }

export function progressOf(state: Pick<WaitState, 'practiceSteps' | 'position' | 'finished' | 'measure' | 'round'>): Progress {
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

// ---------- Con tempo (E4-04) ----------

/** "12 bien · 3 mal" con tempo: mal = equivocadas + faltaron. */
export function tempoMistakes(state: Pick<TempoState, 'wrong' | 'missed'>): number {
  return state.wrong + state.missed
}

/** "♩ = 96" (o "♩ = –" si todavía no se puede medir). */
export function tempoText(tempo: number | null): string {
  return `♩ = ${tempo ?? '–'}`
}

/** Qué decir de la última nota: "a tiempo", "temprano (−80 ms)", "tarde (+150 ms)", "faltó", "equivocada". */
export function gradeText(g: LastGrade | null): string {
  if (!g) return ''
  return GRADE_TEXT[g.grade] + gradeMs(g)
}

/** " (+150 ms)" para temprano / tarde; vacío en lo demás. */
export function gradeMs(g: LastGrade | null): string {
  if (!g || (g.grade !== 'early' && g.grade !== 'late') || g.offsetMs === null) return ''
  return ` (${g.offsetMs > 0 ? '+' : '−'}${Math.abs(g.offsetMs)} ms)`
}

/** La ayuda de una línea de la latencia. */
export const LATENCY_HELP = 'Subila si te marca «tarde» aunque toques justo.'
