/**
 * Nombres de las notas (E3-03): Do Re Mi o C D E, con la alteración real (Fa♯, Si♭).
 * Sin React ni DOM: se prueba con `node --test` (tests/noteNames.test.ts).
 */

/** Cómo se nombran: `es` = Do Re Mi, `en` = C D E. La primera es la de fábrica. */
export const NAME_STYLES = ['es', 'en'] as const
export type NameStyle = (typeof NAME_STYLES)[number]

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const
const STEP_SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const ES: Record<string, string> = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' }

/** Una forma de escribir una altura: grado (`C`…`B`) y alteración (1 = ♯, -1 = ♭, 0 = natural). */
export type Spelling = { step: string; alter: number }

/** "♯", "♭", "♯♯"… (nada si es natural). Medios tonos raros (microtonos) se redondean. */
export function accidentalText(alter: number): string {
  const n = Math.round(alter)
  return n > 0 ? '♯'.repeat(n) : n < 0 ? '♭'.repeat(-n) : ''
}

/** "Fa♯", "Si♭", "C"…; con `octave`, "Do4" (4 = la del do central, como en el editor). */
export function noteName({ step, alter }: Spelling, style: NameStyle, octave?: number): string {
  const base = style === 'es' ? (ES[step] ?? step) : step
  return `${base}${accidentalText(alter)}${octave === undefined ? '' : octave}`
}

/** Clase de altura (0 = do … 11 = si). */
export function pitchClass(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12
}

/** Una nota con altura y cómo está escrita (lo que trae `indexNotes`). */
export type WrittenNote = { midi: number | null; step: string | null; alter: number }

/**
 * Cómo escribe la pieza cada clase de altura: la forma más usada (por ejemplo, si la pieza
 * escribe Fa♯ y nunca Sol♭, la tecla 66 se llama Fa♯). Empates: la primera que aparece.
 */
export function pieceSpellings(notes: Iterable<WrittenNote>): Map<number, Spelling> {
  const counts = new Map<number, Map<string, { spelling: Spelling; n: number }>>()
  for (const note of notes) {
    if (note.midi === null || !note.step || !(note.step in STEP_SEMITONES)) continue
    const pc = pitchClass(note.midi)
    let byName = counts.get(pc)
    if (!byName) counts.set(pc, (byName = new Map()))
    const alter = Math.round(note.alter)
    const key = `${note.step}${alter}`
    const entry = byName.get(key)
    if (entry) entry.n++
    else byName.set(key, { spelling: { step: note.step, alter }, n: 1 })
  }
  const out = new Map<number, Spelling>()
  for (const [pc, byName] of counts) {
    let best: { spelling: Spelling; n: number } | null = null
    for (const entry of byName.values()) if (!best || entry.n > best.n) best = entry
    if (best) out.set(pc, best.spelling)
  }
  return out
}

/**
 * Cómo escribir una tecla (altura MIDI): como la escribe la pieza si la usa; si no, las blancas
 * naturales y las negras con ♯ (o con ♭ si la armadura tiene bemoles, `fifths` < 0).
 * La octava sale del grado escrito (Si♯3 = 60, Do♭5 = 71).
 */
export function spellMidi(
  midi: number,
  spellings: ReadonlyMap<number, Spelling> = new Map(),
  fifths = 0,
): Spelling & { octave: number } {
  const pc = pitchClass(midi)
  let spelling = spellings.get(pc)
  if (!spelling) {
    const natural = STEPS.find((s) => STEP_SEMITONES[s] === pc)
    if (natural) spelling = { step: natural, alter: 0 }
    else if (fifths < 0) spelling = { step: STEPS.find((s) => STEP_SEMITONES[s] === pc + 1)!, alter: -1 }
    else spelling = { step: STEPS.find((s) => STEP_SEMITONES[s] === pc - 1)!, alter: 1 }
  }
  const octave = Math.floor((Math.round(midi) - spelling.alter - STEP_SEMITONES[spelling.step]) / 12) - 1
  return { ...spelling, octave }
}
