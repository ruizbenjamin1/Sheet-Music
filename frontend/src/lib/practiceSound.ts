/**
 * Sonido de lo que toca el usuario mientras practica (E4-03). Suenan las notas del teclado en
 * pantalla y del de la compu, **no** las del teclado MIDI (ahí suena el Casio y la app no lo
 * duplica). La nota suena mientras está apretada: ataque al apretar y se suelta al soltar.
 * Si la misma altura la tienen apretada las dos fuentes, se suelta cuando la sueltan las dos.
 *
 *   const stop = startUserNoteSound()   // al entrar a practicar
 *   stop()                              // al salir: suelta lo que suena
 *
 * Si el piano todavía no cargó, la nota no suena (no queda sonando tarde).
 */
import type { Sampler } from 'tone'
import { subscribeNoteInput, type NoteEvent, type NoteSource } from './noteInput.ts'
import { loadedSampler, toneIfLoaded, type ToneModule } from './piano.ts'

/** Las fuentes que hace sonar la app. */
export const SOUNDING_SOURCES: readonly NoteSource[] = ['screen', 'computer']

export type UserSoundDeps = {
  getTone?: () => Pick<ToneModule, 'Frequency' | 'now'> | null
  getSampler?: () => Pick<Sampler, 'triggerAttack' | 'triggerRelease'> | null
  subscribe?: (fn: (e: NoteEvent) => void) => () => void
}

export function startUserNoteSound(deps: UserSoundDeps = {}): () => void {
  const getTone = deps.getTone ?? toneIfLoaded
  const getSampler = deps.getSampler ?? loadedSampler
  const subscribe = deps.subscribe ?? subscribeNoteInput
  /** Altura → fuentes que la tienen sonando (solo las que de verdad sonaron). */
  const sounding = new Map<number, Set<NoteSource>>()

  const noteName = (tone: Pick<ToneModule, 'Frequency'>, midi: number) => tone.Frequency(midi, 'midi').toNote()

  const unsubscribe = subscribe((e) => {
    if (!SOUNDING_SOURCES.includes(e.source)) return
    const tone = getTone()
    const sampler = getSampler()
    if (e.type === 'on') {
      if (!tone || !sampler) return
      const sources = sounding.get(e.midi) ?? new Set<NoteSource>()
      sounding.set(e.midi, sources)
      sources.add(e.source)
      // Un ataque nuevo aunque ya sonara (otra fuente): se oye el golpe.
      sampler.triggerAttack(noteName(tone, e.midi), tone.now(), Math.max(0.05, Math.min(1, e.velocity / 127)))
      return
    }
    const sources = sounding.get(e.midi)
    if (!sources?.has(e.source)) return
    sources.delete(e.source)
    if (sources.size > 0) return
    sounding.delete(e.midi)
    if (tone && sampler) sampler.triggerRelease(noteName(tone, e.midi), tone.now())
  })

  return () => {
    unsubscribe()
    const tone = getTone()
    const sampler = getSampler()
    if (tone && sampler) for (const midi of sounding.keys()) sampler.triggerRelease(noteName(tone, midi), tone.now())
    sounding.clear()
  }
}
