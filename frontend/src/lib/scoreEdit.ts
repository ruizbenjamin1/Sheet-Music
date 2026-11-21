/**
 * Ediciones sobre el MusicXML (formato `score-partwise`).
 *
 * La fuente de verdad es el documento XML: cada edición cambia solo los `<note>` que tocan
 * (y lo mínimo alrededor: `<backup>`, ligaduras, barras de corcheas) y deja todo lo demás igual.
 * Las notas se identifican por su índice: el orden de los `<note>` en el documento
 * (parte → compás → elemento), ver `indexNotes`.
 *
 * Usa solo DOM básico (childNodes, getAttribute, createElement…), así anda en el navegador
 * y en las pruebas con @xmldom/xmldom.
 */

export type NoteType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th'

/** Lo que se puede hacer con la nota elegida. */
export type EditOp =
  /** Subir o bajar un grado (Do → Re), con la alteración que pide la armadura. */
  | { kind: 'step'; delta: 1 | -1 }
  /** Subir o bajar un semitono. */
  | { kind: 'semitone'; delta: 1 | -1 }
  /** Poner sostenido (1), bemol (-1) o becuadro (0). */
  | { kind: 'alter'; alter: -1 | 0 | 1 }
  /** Cambiar la figura (redonda, blanca…). A todo el acorde. */
  | { kind: 'duration'; type: NoteType }
  /** Poner o sacar el puntillo. A todo el acorde. */
  | { kind: 'dot' }
  /** Nota (o acorde) → silencio; silencio → nota. */
  | { kind: 'rest' }
  /** Borrar: en un acorde saca esa nota; si es sola, queda un silencio de igual duración. */
  | { kind: 'delete' }
  /** Agregar una nota al acorde (una tercera arriba de la más aguda). */
  | { kind: 'chordAdd' }
  /** Sacar la nota elegida del acorde. */
  | { kind: 'chordRemove' }

export type EditResult = { ok: true; selected: number } | { ok: false; error: string }

type Clef = { sign: string; line: number; octaveChange: number }

/** Datos de un `<note>` del documento. */
export type NoteInfo = {
  /** Orden en el documento (identificador de la nota). */
  index: number
  el: Element
  partId: string
  /** Índice del compás dentro de la parte (0 = el primero). */
  measure: number
  staff: number
  voice: string
  /** Momento en que empieza, en redondas desde el principio del compás. */
  onset: number
  grace: boolean
  /** Tiene `<chord/>` (suena con la nota anterior). */
  chord: boolean
  rest: boolean
  /** Altura MIDI (60 = do central); `null` para silencios y notas sin altura. */
  midi: number | null
  step: string | null
  alter: number
  octave: number | null
  type: string | null
  dots: number
  /** Grupo irregular (tresillo…): `[actual, normal]`, o `null`. */
  tuplet: [number, number] | null
  /** `<divisions>` vigente (unidades por negra). */
  divisions: number
  /** Armadura vigente (`<fifths>`). */
  fifths: number
  /** Largo del pulso según el compás, en redondas (negra = 1/4; en 6/8, negra con puntillo = 3/8). */
  beat: number
  clef: Clef
}

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11]
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B']
const TYPE_WHOLES: Record<string, number> = {
  maxima: 8,
  long: 4,
  breve: 2,
  whole: 1,
  half: 1 / 2,
  quarter: 1 / 4,
  eighth: 1 / 8,
  '16th': 1 / 16,
  '32nd': 1 / 32,
  '64th': 1 / 64,
  '128th': 1 / 128,
}
/** Cantidad de barras (corchea = 1, semicorchea = 2…). */
const TYPE_BEAMS: Record<string, number> = { eighth: 1, '16th': 2, '32nd': 3, '64th': 4, '128th': 5 }

/** Orden de los hijos de `<note>` según la DTD de MusicXML 4. */
const NOTE_ORDER = [
  'grace',
  'cue',
  'chord',
  'pitch',
  'unpitched',
  'rest',
  'duration',
  'tie',
  'instrument',
  'footnote',
  'level',
  'voice',
  'type',
  'dot',
  'accidental',
  'time-modification',
  'stem',
  'notehead',
  'notehead-text',
  'staff',
  'beam',
  'notations',
  'lyric',
  'play',
  'listen',
]

const ELEMENT_NODE = 1
const MAX_MIDI = 108 // do 8, la nota más aguda del piano
const MIN_MIDI = 21 // la 0, la más grave

// ---------- DOM básico ----------

function childElements(el: Element | Document): Element[] {
  const out: Element[] = []
  const nodes = el.childNodes
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (n.nodeType === ELEMENT_NODE) out.push(n as Element)
  }
  return out
}

function child(el: Element, name: string): Element | null {
  return childElements(el).find((c) => c.nodeName === name) ?? null
}

function children(el: Element, name: string): Element[] {
  return childElements(el).filter((c) => c.nodeName === name)
}

function childText(el: Element, name: string): string | null {
  const c = child(el, name)
  return c ? (c.textContent ?? '').trim() : null
}

function childNumber(el: Element, name: string): number | null {
  const t = childText(el, name)
  if (t === null || t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

function removeAll(el: Element, name: string) {
  for (const c of children(el, name)) el.removeChild(c)
}

function newElement(parent: Element, name: string, text?: string): Element {
  const e = parent.ownerDocument!.createElement(name)
  if (text !== undefined) e.textContent = text
  return e
}

/** Inserta `el` en `<note>` respetando el orden de la DTD. */
function insertInNote(note: Element, el: Element) {
  const rank = NOTE_ORDER.indexOf(el.nodeName)
  for (const c of childElements(note)) {
    const r = NOTE_ORDER.indexOf(c.nodeName)
    if (r > rank) {
      note.insertBefore(el, c)
      return
    }
  }
  note.appendChild(el)
}

function setChildText(note: Element, name: string, text: string) {
  const c = child(note, name)
  if (c) c.textContent = text
  else insertInNote(note, newElement(note, name, text))
}

// ---------- Lectura ----------

export function isPartwise(doc: Document): boolean {
  return doc.documentElement?.nodeName === 'score-partwise'
}

function readClef(el: Element): Clef {
  return {
    sign: childText(el, 'sign') ?? 'G',
    line: childNumber(el, 'line') ?? 2,
    octaveChange: childNumber(el, 'clef-octave-change') ?? 0,
  }
}

function pitchToMidi(step: string, alter: number, octave: number): number {
  const i = STEPS.indexOf(step)
  return (octave + 1) * 12 + STEP_SEMITONES[Math.max(0, i)] + Math.round(alter)
}

/**
 * Recorre el documento y devuelve todos los `<note>` en orden, con su lugar en la partitura.
 * El índice de cada uno es su identificador para las ediciones.
 */
export function indexNotes(doc: Document): NoteInfo[] {
  const out: NoteInfo[] = []
  const root = doc.documentElement
  if (!root || root.nodeName !== 'score-partwise') return out
  for (const part of children(root, 'part')) {
    const partId = part.getAttribute('id') ?? ''
    let divisions = 1
    let fifths = 0
    let beat = 1 / 4
    const clefs = new Map<number, Clef>()
    children(part, 'measure').forEach((measure, measureIndex) => {
      let pos = 0
      let lastOnset = 0
      for (const el of childElements(measure)) {
        const name = el.nodeName
        if (name === 'attributes') {
          divisions = childNumber(el, 'divisions') ?? divisions
          const key = child(el, 'key')
          if (key) fifths = childNumber(key, 'fifths') ?? fifths
          const time = child(el, 'time')
          if (time) beat = beatLength(childNumber(time, 'beats'), childNumber(time, 'beat-type'))
          for (const c of children(el, 'clef')) clefs.set(Number(c.getAttribute('number') ?? '1') || 1, readClef(c))
        } else if (name === 'backup') {
          pos -= childNumber(el, 'duration') ?? 0
        } else if (name === 'forward') {
          pos += childNumber(el, 'duration') ?? 0
        } else if (name === 'note') {
          const grace = child(el, 'grace') !== null
          const chord = child(el, 'chord') !== null
          const duration = childNumber(el, 'duration') ?? 0
          let onset: number
          if (chord) onset = lastOnset
          else {
            onset = pos
            if (!grace) {
              lastOnset = pos
              pos += duration
            }
          }
          const pitch = child(el, 'pitch')
          const step = pitch ? childText(pitch, 'step') : null
          const alter = pitch ? (childNumber(pitch, 'alter') ?? 0) : 0
          const octave = pitch ? childNumber(pitch, 'octave') : null
          const tm = child(el, 'time-modification')
          const actual = tm ? childNumber(tm, 'actual-notes') : null
          const normal = tm ? childNumber(tm, 'normal-notes') : null
          const staff = childNumber(el, 'staff') ?? 1
          const voiceNumber = Number.parseInt(childText(el, 'voice') ?? '', 10)
          out.push({
            index: out.length,
            el,
            partId,
            measure: measureIndex,
            staff,
            voice: Number.isFinite(voiceNumber) ? String(voiceNumber) : '1',
            onset: onset / (divisions * 4),
            grace,
            chord,
            rest: child(el, 'rest') !== null,
            midi: step && octave !== null ? pitchToMidi(step, alter, octave) : null,
            step,
            alter,
            octave,
            type: childText(el, 'type'),
            dots: children(el, 'dot').length,
            tuplet: actual && normal ? [actual, normal] : null,
            divisions,
            fifths,
            beat,
            clef: clefs.get(staff) ?? { sign: staff === 2 ? 'F' : 'G', line: staff === 2 ? 4 : 2, octaveChange: 0 },
          })
        }
      }
    })
  }
  return out
}

function beatLength(beats: number | null, beatType: number | null): number {
  if (!beats || !beatType) return 1 / 4
  // Compases compuestos (6/8, 9/8, 12/8…): el pulso es de tres corcheas.
  if (beatType >= 8 && beats % 3 === 0 && beats > 3) return 3 / beatType
  return beatType <= 4 ? 1 / 4 : 1 / beatType
}

/** Las notas que suenan juntas con `info` (el acorde, en orden). Para una nota sola, solo ella. */
export function chordOf(infos: NoteInfo[], info: NoteInfo): NoteInfo[] {
  let start = info.index
  while (start > 0 && infos[start].chord && sameMeasure(infos[start - 1], info)) start--
  const out = [infos[start]]
  for (let i = start + 1; i < infos.length && infos[i].chord && sameMeasure(infos[i], info); i++) out.push(infos[i])
  return out
}

function sameMeasure(a: NoteInfo, b: NoteInfo): boolean {
  return a.partId === b.partId && a.measure === b.measure
}

/** Alteración que la armadura le da a un grado (1 sostenido, -1 bemol, 0 nada). */
function keyAlter(fifths: number, step: string): number {
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(step) ? 1 : 0
  if (fifths < 0) return [...SHARP_ORDER].reverse().slice(0, -fifths).includes(step) ? -1 : 0
  return 0
}

/** Escribe una altura como se escribe en una partitura: cuál grado y qué alteración. */
function spell(midi: number, fifths: number, preferFlats: boolean): { step: string; alter: number; octave: number } {
  const pc = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  const natural = STEP_SEMITONES.indexOf(pc)
  // Si la armadura altera un grado justo a esta altura (Fa♯ en Sol mayor), se usa ese.
  for (let i = 0; i < 7; i++) {
    const a = keyAlter(fifths, STEPS[i])
    if (a !== 0 && (STEP_SEMITONES[i] + a + 12) % 12 === pc) {
      return { step: STEPS[i], alter: a, octave: Math.floor((midi - a) / 12) - 1 }
    }
  }
  if (natural >= 0) return { step: STEPS[natural], alter: 0, octave }
  if (preferFlats) {
    const i = STEP_SEMITONES.indexOf((pc + 1) % 12)
    return { step: STEPS[i], alter: -1, octave: Math.floor((midi + 1) / 12) - 1 }
  }
  const i = STEP_SEMITONES.indexOf((pc + 11) % 12)
  return { step: STEPS[i], alter: 1, octave: Math.floor((midi - 1) / 12) - 1 }
}

/** Línea del medio del pentagrama según la clave (para poner una nota donde había un silencio). */
function middleLine(clef: Clef): { step: string; octave: number } {
  // Posición diatónica (do0 = 0) de la línea de la clave, y la del medio es la línea 3.
  const base: Record<string, number> = { G: 4 + 7 * 4, F: 3 + 7 * 3, C: 0 + 7 * 4 }
  const anchor = base[clef.sign]
  if (anchor === undefined) return { step: 'B', octave: 4 }
  const pos = anchor + (3 - clef.line) * 2 + clef.octaveChange * 7
  return { step: STEPS[((pos % 7) + 7) % 7], octave: Math.floor(pos / 7) }
}

// ---------- Escritura ----------

function setPitch(note: Element, step: string, alter: number, octave: number) {
  removeAll(note, 'rest')
  removeAll(note, 'unpitched')
  let pitch = child(note, 'pitch')
  if (!pitch) {
    pitch = newElement(note, 'pitch')
    insertInNote(note, pitch)
  }
  while (pitch.firstChild) pitch.removeChild(pitch.firstChild)
  pitch.appendChild(newElement(pitch, 'step', step))
  if (alter !== 0) pitch.appendChild(newElement(pitch, 'alter', String(alter)))
  pitch.appendChild(newElement(pitch, 'octave', String(octave)))
  // La alteración que se dibuja la calcula el visor según la armadura y el compás.
  removeAll(note, 'accidental')
}

function removeNotations(note: Element, name: string, type?: string) {
  for (const notations of children(note, 'notations')) {
    for (const c of children(notations, name)) {
      if (!type || c.getAttribute('type') === type) notations.removeChild(c)
    }
    if (childElements(notations).length === 0) note.removeChild(notations)
  }
}

function removeTies(note: Element, type?: string) {
  for (const t of children(note, 'tie')) if (!type || t.getAttribute('type') === type) note.removeChild(t)
  removeNotations(note, 'tied', type)
}

function hasTie(note: Element, type: 'start' | 'stop'): boolean {
  return children(note, 'tie').some((t) => t.getAttribute('type') === type)
}

/**
 * La nota va a cambiar de altura o dejar de sonar: se sacan sus ligaduras de prolongación
 * y las de las notas con las que estaba ligada (si no, quedarían colgando).
 */
function breakTies(infos: NoteInfo[], info: NoteInfo) {
  if (info.midi !== null) {
    const same = (o: NoteInfo) =>
      o.partId === info.partId && o.voice === info.voice && o.staff === info.staff && !o.grace && o.midi === info.midi
    if (hasTie(info.el, 'stop')) {
      for (let i = info.index - 1; i >= 0; i--) {
        const o = infos[i]
        if (same(o) && hasTie(o.el, 'start')) {
          removeTies(o.el, 'start')
          break
        }
        if (o.partId !== info.partId) break
      }
    }
    if (hasTie(info.el, 'start')) {
      for (let i = info.index + 1; i < infos.length; i++) {
        const o = infos[i]
        if (same(o) && hasTie(o.el, 'stop')) {
          removeTies(o.el, 'stop')
          break
        }
        if (o.partId !== info.partId) break
      }
    }
  }
  removeTies(info.el)
}

/** Cuántas unidades (`divisions`) dura una figura, o `null` si no da un número entero. */
function durationFor(divisions: number, type: string, dots: number, tuplet: [number, number] | null): number | null {
  const wholes = TYPE_WHOLES[type]
  if (wholes === undefined) return null
  let value = divisions * 4 * wholes * (2 - 1 / 2 ** dots)
  if (tuplet) value = (value * tuplet[1]) / tuplet[0]
  const rounded = Math.round(value)
  return Math.abs(value - rounded) < 1e-9 ? rounded : null
}

/** Multiplica `divisions` (y todas las duraciones) de la parte, para que entren figuras más cortas. */
function scaleDivisions(part: Element, factor: number) {
  for (const name of ['divisions', 'duration', 'offset']) {
    const list = part.getElementsByTagName(name)
    for (let i = 0; i < list.length; i++) {
      const el = list[i]
      const n = Number((el.textContent ?? '').trim())
      if (Number.isFinite(n)) el.textContent = String(Math.round(n * factor))
    }
  }
}

function partOf(note: Element): Element {
  return note.parentNode!.parentNode as Element
}

/** Corre el `<backup>` que sigue a la nota para que las otras voces no se muevan. */
function compensateBackup(after: Element, delta: number) {
  if (delta === 0) return
  for (let n = after.nextSibling; n; n = n.nextSibling) {
    if (n.nodeType !== ELEMENT_NODE) continue
    const el = n as Element
    if (el.nodeName !== 'backup') continue
    const dur = child(el, 'duration')
    const value = Number((dur?.textContent ?? '0').trim()) + delta
    if (value > 0 && dur) dur.textContent = String(value)
    else if (value === 0) el.parentNode!.removeChild(el)
    else {
      // Más corto que nada: hay que avanzar en vez de retroceder.
      const forward = newElement(el, 'forward')
      forward.appendChild(newElement(forward, 'duration', String(-value)))
      el.parentNode!.replaceChild(forward, el)
    }
    return
  }
}

function beamLevel(note: Element, number: number): string | null {
  const b = children(note, 'beam').find((x) => (x.getAttribute('number') ?? '1') === String(number))
  return b ? (b.textContent ?? '').trim() : null
}

/**
 * Las notas (cabezas de acorde) de la misma voz que estaban unidas por barra con la nota,
 * en orden. Vacío si no tenía barra.
 */
function beamGroup(infos: NoteInfo[], info: NoteInfo): Element[] {
  const head = chordOf(infos, info)[0]
  if (beamLevel(head.el, 1) === null) return []
  const run = infos.filter(
    (o) => sameMeasure(o, head) && o.voice === head.voice && o.staff === head.staff && !o.chord && !o.grace,
  )
  const at = run.findIndex((o) => o.index === head.index)
  let start = at
  while (start > 0 && beamLevel(run[start].el, 1) !== 'begin' && beamLevel(run[start - 1].el, 1) !== null) start--
  let end = at
  while (end < run.length - 1 && beamLevel(run[end].el, 1) !== 'end' && beamLevel(run[end + 1].el, 1) !== null) end++
  return run.slice(start, end + 1).map((o) => o.el)
}

/**
 * Qué notas hay que volver a unir con barra después de editar `info`: su grupo si tenía barra;
 * si no, y la nota pasa a ser corchea o más corta, las notas sin barra de la misma voz que están
 * en el mismo pulso (así una negra que vuelve a ser corchea se une otra vez con sus vecinas).
 */
function beamScope(infos: NoteInfo[], info: NoteInfo, newType: string): Element[] {
  const group = beamGroup(infos, info)
  if (group.length) return group
  if (!TYPE_BEAMS[newType]) return []
  const head = chordOf(infos, info)[0]
  const pulse = (o: NoteInfo) => Math.floor(o.onset / o.beat + 1e-6)
  const run = infos.filter(
    (o) =>
      sameMeasure(o, head) &&
      o.voice === head.voice &&
      o.staff === head.staff &&
      !o.chord &&
      !o.grace &&
      pulse(o) === pulse(head),
  )
  const at = run.findIndex((o) => o.index === head.index)
  if (at < 0) return []
  const free = (o: NoteInfo) => o.index === head.index || beamLevel(o.el, 1) === null
  let start = at
  while (start > 0 && free(run[start - 1])) start--
  let end = at
  while (end < run.length - 1 && free(run[end + 1])) end++
  return run.slice(start, end + 1).map((o) => o.el)
}

/** Vuelve a armar las barras de un grupo después de cambiar una figura o pasar a silencio. */
function rebeam(group: Element[]) {
  for (const el of group) removeAll(el, 'beam')
  const beams = (el: Element) => (child(el, 'rest') ? 0 : (TYPE_BEAMS[childText(el, 'type') ?? ''] ?? 0))
  // Tramos seguidos de notas que llevan barra (corcheas o más cortas, no silencios).
  const runs: Element[][] = []
  let current: Element[] = []
  for (const el of group) {
    if (beams(el) > 0) current.push(el)
    else {
      runs.push(current)
      current = []
    }
  }
  runs.push(current)
  for (const run of runs) {
    if (run.length < 2) continue
    const levels = Math.max(...run.map(beams))
    for (let level = 1; level <= levels; level++) {
      run.forEach((el, i) => {
        if (beams(el) < level) return
        const prev = i > 0 && beams(run[i - 1]) >= level
        const next = i < run.length - 1 && beams(run[i + 1]) >= level
        let value: string
        if (prev && next) value = 'continue'
        else if (prev) value = 'end'
        else if (next) value = 'begin'
        else value = i === run.length - 1 ? 'backward hook' : 'forward hook'
        const b = newElement(el, 'beam', value)
        b.setAttribute('number', String(level))
        insertInNote(el, b)
      })
    }
  }
}

/** Figura que corresponde a una duración (para un silencio de compás que pasa a nota). */
function typeForDuration(divisions: number, duration: number): { type: string; dots: number } {
  for (const type of ['whole', 'half', 'quarter', 'eighth', '16th', '32nd']) {
    for (const dots of [0, 1]) {
      if (durationFor(divisions, type, dots, null) === duration) return { type, dots }
    }
  }
  return { type: 'whole', dots: 0 }
}

function toRest(infos: NoteInfo[], info: NoteInfo): number {
  const chord = chordOf(infos, info)
  const head = chord[0]
  const group = beamGroup(infos, head)
  for (const n of chord) breakTies(infos, n)
  for (const n of chord.slice(1)) n.el.parentNode!.removeChild(n.el)
  const el = head.el
  const pitch = child(el, 'pitch') ?? child(el, 'unpitched')
  const rest = newElement(el, 'rest')
  if (pitch) el.replaceChild(rest, pitch)
  else insertInNote(el, rest)
  for (const name of ['accidental', 'stem', 'notehead', 'notehead-text']) removeAll(el, name)
  if (group.length) rebeam(group)
  else removeAll(el, 'beam')
  return head.index
}

function fromRest(infos: NoteInfo[], info: NoteInfo): number {
  const el = info.el
  const rest = child(el, 'rest')
  let step: string
  let octave: number
  const displayStep = rest ? childText(rest, 'display-step') : null
  const displayOctave = rest ? childNumber(rest, 'display-octave') : null
  if (displayStep && displayOctave !== null) {
    step = displayStep
    octave = displayOctave
  } else {
    ;({ step, octave } = middleLine(info.clef))
  }
  if (!child(el, 'type')) {
    const { type, dots } = typeForDuration(info.divisions, childNumber(el, 'duration') ?? info.divisions * 4)
    setChildText(el, 'type', type)
    for (let i = 0; i < dots; i++) insertInNote(el, newElement(el, 'dot'))
  }
  setPitch(el, step, keyAlter(info.fifths, step), octave)
  const group = beamScope(infos, info, childText(el, 'type') ?? '')
  if (group.length > 1) rebeam(group)
  return info.index
}

function setDuration(infos: NoteInfo[], info: NoteInfo, type: string, dots: number): EditResult {
  const chord = chordOf(infos, info)
  const head = chord[0]
  let divisions = head.divisions
  let duration = 0
  if (!head.grace) {
    let value = durationFor(divisions, type, dots, head.tuplet)
    if (value === null) {
      // Con las `divisions` de la parte no entra esta figura: se agrandan (no cambia ninguna duración).
      let factor = 2
      while (factor <= 64 && durationFor(divisions * factor, type, dots, head.tuplet) === null) factor *= 2
      if (factor > 64) return { ok: false, error: 'No pude cambiar la figura de esa nota.' }
      scaleDivisions(partOf(head.el), factor)
      divisions *= factor
      value = durationFor(divisions, type, dots, head.tuplet)!
    }
    duration = value
  }
  const old = head.grace ? 0 : (childNumber(head.el, 'duration') ?? 0)
  for (const n of chord) {
    const el = n.el
    if (!head.grace) setChildText(el, 'duration', String(duration))
    setChildText(el, 'type', type)
    removeAll(el, 'dot')
    for (let i = 0; i < dots; i++) insertInNote(el, newElement(el, 'dot'))
    const rest = child(el, 'rest')
    if (rest?.getAttribute('measure') === 'yes') rest.removeAttribute('measure')
  }
  if (!head.grace) compensateBackup(chord[chord.length - 1].el, duration - old)
  // Las barras se arman con los tiempos ya cambiados (los índices de las notas no cambian).
  const fresh = indexNotes(head.el.ownerDocument!)
  const group = beamScope(fresh, fresh[head.index], type)
  if (group.length) rebeam(group)
  return { ok: true, selected: info.index }
}

function addToChord(infos: NoteInfo[], info: NoteInfo): EditResult {
  const chord = chordOf(infos, info)
  const head = chord[0]
  const pitched = chord.filter((n) => n.midi !== null)
  if (pitched.length === 0) return { ok: false, error: 'Elegí una nota (no un silencio) para armar el acorde.' }
  const top = pitched.reduce((a, b) => (b.midi! > a.midi! ? b : a))
  // Una tercera arriba de la más aguda.
  const stepIndex = STEPS.indexOf(top.step!) + 2
  const step = STEPS[stepIndex % 7]
  const octave = top.octave! + Math.floor(stepIndex / 7)
  const alter = keyAlter(info.fifths, step)
  if (pitchToMidi(step, alter, octave) > MAX_MIDI) return { ok: false, error: 'No entra otra nota más aguda en el piano.' }

  const el = newElement(head.el, 'note')
  if (head.grace) el.appendChild(child(head.el, 'grace')!.cloneNode(true))
  el.appendChild(newElement(el, 'chord'))
  for (const name of ['duration', 'voice', 'type', 'dot', 'time-modification', 'stem', 'staff']) {
    for (const c of children(head.el, name)) el.appendChild(c.cloneNode(true))
  }
  setPitch(el, step, alter, octave)
  const last = chord[chord.length - 1].el
  last.parentNode!.insertBefore(el, last.nextSibling)
  return { ok: true, selected: chord[chord.length - 1].index + 1 }
}

function removeFromChord(infos: NoteInfo[], info: NoteInfo): EditResult {
  const chord = chordOf(infos, info)
  if (chord.length < 2) return { ok: false, error: 'Esa nota no está en un acorde.' }
  breakTies(infos, info)
  if (!info.chord) {
    // Es la primera del acorde (la que lleva barras, tresillos, etc.): toma la altura de la segunda.
    const second = chord[1]
    const head = info.el
    const pitch = child(second.el, 'pitch')
    const oldPitch = child(head, 'pitch')
    if (pitch && oldPitch) head.replaceChild(pitch.cloneNode(true), oldPitch)
    removeAll(head, 'accidental')
    for (const t of children(second.el, 'tie')) insertInNote(head, t.cloneNode(true) as Element)
    for (const notations of children(second.el, 'notations')) {
      for (const tied of children(notations, 'tied')) {
        let target = child(head, 'notations')
        if (!target) {
          target = newElement(head, 'notations')
          insertInNote(head, target)
        }
        target.appendChild(tied.cloneNode(true))
      }
    }
    second.el.parentNode!.removeChild(second.el)
    return { ok: true, selected: info.index }
  }
  info.el.parentNode!.removeChild(info.el)
  return { ok: true, selected: info.index - 1 }
}

/** Qué ediciones tienen sentido para la nota (para habilitar los botones). */
export function availableOps(infos: NoteInfo[], info: NoteInfo) {
  const pitched = info.midi !== null
  const chordSize = chordOf(infos, info).length
  return {
    pitch: pitched,
    stepUp: pitched && info.midi! < MAX_MIDI,
    stepDown: pitched && info.midi! > MIN_MIDI,
    duration: true,
    rest: pitched || info.rest,
    delete: pitched,
    chordAdd: pitched,
    chordRemove: chordSize > 1,
  }
}

/**
 * Aplica una edición a la nota `index` del documento (lo modifica).
 * Devuelve el índice de la nota que queda elegida, o un error para mostrar.
 */
export function editDocument(doc: Document, index: number, op: EditOp): EditResult {
  if (!isPartwise(doc)) return { ok: false, error: 'Esta partitura no se puede corregir (formato no soportado).' }
  const infos = indexNotes(doc)
  const info = infos[index]
  if (!info) return { ok: false, error: 'No encontré esa nota. Tocala de nuevo en la partitura.' }
  const pitched = info.midi !== null && info.step !== null && info.octave !== null

  switch (op.kind) {
    case 'step': {
      if (!pitched) return { ok: false, error: 'Elegí una nota (no un silencio) para subirla o bajarla.' }
      const i = STEPS.indexOf(info.step!) + op.delta
      const step = STEPS[(i + 7) % 7]
      const octave = info.octave! + Math.floor(i / 7)
      const alter = keyAlter(info.fifths, step)
      const midi = pitchToMidi(step, alter, octave)
      if (midi > MAX_MIDI || midi < MIN_MIDI) return { ok: false, error: 'Esa nota se sale del piano.' }
      breakTies(infos, info)
      setPitch(info.el, step, alter, octave)
      return { ok: true, selected: index }
    }
    case 'semitone': {
      if (!pitched) return { ok: false, error: 'Elegí una nota (no un silencio) para subirla o bajarla.' }
      const midi = info.midi! + op.delta
      if (midi > MAX_MIDI || midi < MIN_MIDI) return { ok: false, error: 'Esa nota se sale del piano.' }
      const { step, alter, octave } = spell(midi, info.fifths, op.delta < 0 ? info.fifths <= 0 : info.fifths < 0)
      breakTies(infos, info)
      setPitch(info.el, step, alter, octave)
      return { ok: true, selected: index }
    }
    case 'alter': {
      if (!pitched) return { ok: false, error: 'Los silencios no llevan alteraciones.' }
      if (info.alter === op.alter) return { ok: true, selected: index }
      const midi = pitchToMidi(info.step!, op.alter, info.octave!)
      if (midi > MAX_MIDI || midi < MIN_MIDI) return { ok: false, error: 'Esa nota se sale del piano.' }
      breakTies(infos, info)
      setPitch(info.el, info.step!, op.alter, info.octave!)
      return { ok: true, selected: index }
    }
    case 'duration':
      return setDuration(infos, info, op.type, info.type === op.type ? info.dots : 0)
    case 'dot': {
      const type = info.type ?? typeForDuration(info.divisions, childNumber(info.el, 'duration') ?? 0).type
      return setDuration(infos, info, type, info.dots > 0 ? 0 : 1)
    }
    case 'rest':
      if (info.rest) return { ok: true, selected: fromRest(infos, info) }
      if (!pitched) return { ok: false, error: 'Esa nota no se puede pasar a silencio.' }
      return { ok: true, selected: toRest(infos, info) }
    case 'delete':
      if (!pitched) return { ok: false, error: 'Ya es un silencio: no hay nada para borrar.' }
      if (chordOf(infos, info).length > 1) return removeFromChord(infos, info)
      return { ok: true, selected: toRest(infos, info) }
    case 'chordAdd':
      return addToChord(infos, info)
    case 'chordRemove':
      return removeFromChord(infos, info)
  }
}

// ---------- Texto ----------

const STEP_NAMES: Record<string, string> = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' }
const TYPE_NAMES: Record<string, string> = {
  breve: 'cuadrada',
  whole: 'redonda',
  half: 'blanca',
  quarter: 'negra',
  eighth: 'corchea',
  '16th': 'semicorchea',
  '32nd': 'fusa',
  '64th': 'semifusa',
}

export function pitchName(info: NoteInfo): string {
  if (!info.step || info.octave === null) return ''
  const accidental = info.alter > 0 ? '♯'.repeat(info.alter) : info.alter < 0 ? '♭'.repeat(-info.alter) : ''
  return `${STEP_NAMES[info.step] ?? info.step}${accidental}${info.octave}`
}

/** "Fa♯4 · negra con puntillo · tresillo", "Silencio de blanca"… */
export function describeNote(info: NoteInfo): string {
  const figure = info.type ? (TYPE_NAMES[info.type] ?? info.type) : info.rest ? 'compás' : ''
  const dotted = info.dots === 1 ? ' con puntillo' : info.dots > 1 ? ' con doble puntillo' : ''
  const parts: string[] = []
  if (info.rest) parts.push(`Silencio${figure ? ` de ${figure}` : ''}${dotted}`)
  else parts.push(pitchName(info) || 'Nota', `${figure}${dotted}`)
  if (info.tuplet) parts.push(info.tuplet[0] === 3 && info.tuplet[1] === 2 ? 'tresillo' : `grupo de ${info.tuplet[0]}`)
  if (info.grace) parts.push('adorno')
  return parts.filter(Boolean).join(' · ')
}

// ---------- Texto ↔ documento ----------

export function parseMusicXml(text: string): Document {
  return new DOMParser().parseFromString(text, 'application/xml')
}

export function serializeMusicXml(doc: Document): string {
  const body = new XMLSerializer().serializeToString(doc)
  return body.startsWith('<?xml') ? body : `<?xml version="1.0" encoding="UTF-8"?>\n${body}`
}

/** Aplica una edición al texto MusicXML. */
export function applyEdit(text: string, index: number, op: EditOp): { ok: true; xml: string; selected: number } | { ok: false; error: string } {
  const doc = parseMusicXml(text)
  const result = editDocument(doc, index, op)
  if (!result.ok) return result
  return { ok: true, xml: serializeMusicXml(doc), selected: result.selected }
}
