import type { GraphicalNote, GraphicalVoiceEntry, OpenSheetMusicDisplay, VexFlowGraphicalNote } from 'opensheetmusicdisplay'
import type { NoteInfo } from './scoreEdit'
import { handForStaff, type Hand, type StaffClef } from './activeKeys'
import { noteName, type NameStyle } from './noteNames'

/** Una nota dibujada y el `<note>` del MusicXML que le corresponde. */
export type MappedNote = {
  /** Índice del `<note>` (ver `indexNotes`). */
  index: number
  gnote: GraphicalNote
  /** Centro de la cabeza de la nota, en unidades de OSMD (1 unidad = 10 unidades del SVG). */
  x: number
  y: number
}

const EPS = 1e-4

type XmlGroup = { onset: number; grace: boolean; notes: NoteInfo[] }
type OsmdEntry = { onset: number; grace: boolean; gve: GraphicalVoiceEntry }

function bucketKey(partId: string, measure: number, staff: number, voice: string | number) {
  return `${partId}|${measure}|${staff}|${voice}`
}

function byOnset<T extends { onset: number; grace: boolean }>(a: T, b: T) {
  if (Math.abs(a.onset - b.onset) > EPS) return a.onset - b.onset
  // Los adornos van antes que la nota principal del mismo momento.
  return Number(b.grace) - Number(a.grace)
}

/**
 * Relaciona cada nota dibujada por OSMD con su `<note>` del MusicXML.
 *
 * OSMD no guarda de qué elemento del XML salió cada nota, así que se aparean por lugar:
 * misma parte (id del `<part>`), mismo compás, mismo pentagrama (`<staff>`) y misma voz (`<voice>`).
 * Dentro de eso, si hay la misma cantidad de momentos (notas o acordes) en el XML y en OSMD y
 * las alturas coinciden, el k-ésimo con el k-ésimo (ordenados por tiempo); si no, por momento dentro del compás
 * (en redondas) y lo que sobra, por orden. Dentro de un acorde, por altura (y si no, por orden).
 */
export function mapNotes(osmd: OpenSheetMusicDisplay, infos: NoteInfo[]): MappedNote[] {
  const xmlBuckets = new Map<string, XmlGroup[]>()
  for (const info of infos) {
    const key = bucketKey(info.partId, info.measure, info.staff, info.voice)
    let list = xmlBuckets.get(key)
    if (!list) xmlBuckets.set(key, (list = []))
    const last = list[list.length - 1]
    if (info.chord && last) last.notes.push(info)
    else list.push({ onset: info.onset, grace: info.grace, notes: [info] })
  }

  const osmdBuckets = new Map<string, OsmdEntry[]>()
  const seen = new Set<GraphicalVoiceEntry>()
  for (const row of osmd.GraphicSheet?.MeasureList ?? []) {
    for (const measure of row) {
      if (!measure) continue
      for (const staffEntry of measure.staffEntries) {
        for (const gve of staffEntry.graphicalVoiceEntries) {
          if (seen.has(gve) || gve.notes.length === 0) continue
          seen.add(gve)
          const source = gve.notes[0].sourceNote
          const ve = gve.parentVoiceEntry
          const staff = source.ParentStaffEntry?.ParentStaff
          const instrument = staff?.ParentInstrument
          if (!staff || !instrument || !source.SourceMeasure) continue
          const staffNumber = instrument.Staves.indexOf(staff) + 1
          const key = bucketKey(
            instrument.IdString,
            source.SourceMeasure.measureListIndex,
            staffNumber,
            ve.ParentVoice.VoiceId,
          )
          let list = osmdBuckets.get(key)
          if (!list) osmdBuckets.set(key, (list = []))
          list.push({ onset: ve.Timestamp.RealValue, grace: ve.IsGrace, gve })
        }
      }
    }
  }

  const out: MappedNote[] = []
  for (const [key, entries] of osmdBuckets) {
    const groups = xmlBuckets.get(key)
    if (!groups) continue
    const sortedGroups = [...groups].sort(byOnset)
    entries.sort(byOnset)
    // Lo más común: la misma cantidad de momentos en el XML y en OSMD, uno a uno en orden.
    if (entries.length === sortedGroups.length && entries.every((e, k) => samePitches(e.gve, sortedGroups[k]))) {
      entries.forEach((entry, k) => matchChord(entry.gve.notes, sortedGroups[k].notes, out))
      continue
    }
    const used = new Set<XmlGroup>()
    const leftover: OsmdEntry[] = []
    for (const entry of entries) {
      // Todos los momentos del XML que empiezan a la vez en esta voz (si el XML trae dos notas
      // juntas sin <chord/>, OSMD las junta en un solo acorde). Los adornos, de a uno y en orden.
      let same = sortedGroups.filter(
        (g) => !used.has(g) && g.grace === entry.grace && Math.abs(g.onset - entry.onset) < EPS,
      )
      if (entry.grace) same = same.slice(0, 1)
      if (same.length === 0) {
        leftover.push(entry)
        continue
      }
      for (const g of same) used.add(g)
      matchChord(
        entry.gve.notes,
        same.flatMap((g) => g.notes),
        out,
      )
    }
    // Si OSMD calculó otro momento (duraciones raras), lo que quedó se aparea por orden.
    const rest = sortedGroups.filter((g) => !used.has(g))
    leftover.forEach((entry, k) => {
      if (rest[k]) matchChord(entry.gve.notes, rest[k].notes, out)
    })
  }
  return out
}

/** Si una nota (o acorde) de OSMD tiene las mismas alturas que un momento del XML. */
function samePitches(gve: GraphicalVoiceEntry, group: XmlGroup): boolean {
  const osmd = gve.notes.map((g) => (g.sourceNote.isRest() ? -1 : g.sourceNote.halfTone + 12)).sort()
  const xml = group.notes.map((n) => (n.rest ? -1 : (n.midi ?? -2))).sort()
  return osmd.length === xml.length && osmd.every((m, i) => m === xml[i])
}

function matchChord(gnotes: GraphicalNote[], notes: NoteInfo[], out: MappedNote[]) {
  const free = [...notes]
  const pending: GraphicalNote[] = []
  for (const g of gnotes) {
    const midi = g.sourceNote.isRest() ? null : g.sourceNote.halfTone + 12
    const i = free.findIndex((n) => (midi === null ? n.rest : n.midi === midi))
    if (i >= 0) out.push(position(g, free.splice(i, 1)[0].index))
    else pending.push(g)
  }
  // Lo que no coincidió por altura (por ejemplo, una clave transpositora), por orden.
  pending.forEach((g, i) => {
    if (free[i]) out.push(position(g, free[i].index))
  })
}

function position(gnote: GraphicalNote, index: number): MappedNote {
  const p = gnote.PositionAndShape.AbsolutePosition
  return { index, gnote, x: p.x, y: p.y }
}

/** El `<svg>` donde está dibujada la nota (OSMD dibuja una página por SVG). */
export function noteSvg(note: MappedNote): SVGSVGElement | null {
  const g = (note.gnote as VexFlowGraphicalNote).getSVGGElement?.()
  return g?.ownerSVGElement ?? null
}

/**
 * Las notas cerca de un toque (coordenadas de la pantalla), de la más cercana a la más lejana.
 * `radius`: hasta qué distancia, en píxeles de pantalla.
 */
export function notesNear(notes: MappedNote[], svg: SVGSVGElement, clientX: number, clientY: number, radius: number) {
  const ctm = svg.getScreenCTM()
  if (!ctm) return []
  const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse())
  // Píxeles de pantalla por unidad de OSMD.
  const scale = Math.hypot(ctm.a, ctm.b) * 10
  const x = pt.x / 10
  const y = pt.y / 10
  return notes
    .filter((n) => noteSvg(n) === svg)
    .map((n) => ({ note: n, dist: Math.hypot((n.x - x) * scale, (n.y - y) * scale) }))
    .filter((c) => c.dist <= radius)
    .sort((a, b) => a.dist - b.dist)
}

const SVG_NS = 'http://www.w3.org/2000/svg'
export const HIGHLIGHT_CLASS = 'note-highlight'

export type Highlight = { rect: SVGRectElement; clear: () => void }

/**
 * Marca la nota elegida: un recuadro detrás y la cabeza pintada.
 * Lo dibujado se pierde con cada `render()`: hay que volver a llamarla. `clear()` lo saca.
 */
export function highlightNote(note: MappedNote, color: string): Highlight | null {
  const svg = noteSvg(note)
  if (!svg) return null
  const g = note.gnote as VexFlowGraphicalNote
  const cx = note.x * 10
  const cy = note.y * 10
  // La cabeza de esta nota (en un acorde hay varias en el mismo grupo): la más cercana al centro.
  const heads = g.getNoteheadSVGs?.() ?? []
  let best: SVGGraphicsElement | null = null
  let bestDist = Infinity
  for (const h of heads) {
    const el = h as unknown as SVGGraphicsElement
    const b = el.getBBox()
    const d = Math.hypot(b.x + b.width / 2 - cx, b.y + b.height / 2 - cy)
    if (d < bestDist) {
      best = el
      bestDist = d
    }
  }
  let box = { x: cx - 9, y: cy - 8, width: 18, height: 16 }
  let painted: SVGGraphicsElement | null = null
  if (best && bestDist < 15) painted = best
  else if (g.sourceNote.isRest()) painted = (g.getSVGGElement?.() as SVGGraphicsElement | undefined) ?? null
  if (painted) {
    const b = painted.getBBox()
    box = { x: b.x - 5, y: b.y - 5, width: b.width + 10, height: b.height + 10 }
    painted.style.fill = color
    painted.style.stroke = color
  }
  const rect = document.createElementNS(SVG_NS, 'rect')
  rect.setAttribute('class', HIGHLIGHT_CLASS)
  rect.setAttribute('x', String(box.x))
  rect.setAttribute('y', String(box.y))
  rect.setAttribute('width', String(box.width))
  rect.setAttribute('height', String(box.height))
  rect.setAttribute('rx', '6')
  rect.setAttribute('fill', color)
  rect.setAttribute('fill-opacity', '0.16')
  rect.setAttribute('stroke', color)
  rect.setAttribute('stroke-width', '2')
  rect.setAttribute('pointer-events', 'none')
  // Detrás de todo lo dibujado.
  svg.insertBefore(rect, svg.firstChild)
  return {
    rect,
    clear: () => {
      rect.remove()
      if (painted) {
        painted.style.fill = ''
        painted.style.stroke = ''
      }
    },
  }
}

export const MEASURE_MARK_CLASS = 'measure-mark'

export type MeasureMarks = {
  /** El recuadro de cada compás marcado (número de compás desde 1 → recuadros, uno por renglón). */
  rects: Map<number, SVGRectElement>
  clear: () => void
}

/**
 * Pinta un fondo detrás de los compases pedidos (números desde 1 = posición del `<measure>` + 1),
 * de todo el sistema (todos los pentagramas). Como la marca de la nota, se pierde con cada
 * `render()`: hay que volver a llamarla.
 */
/** Recuadro de un compás en todo el sistema (todos los pentagramas), en unidades de OSMD. */
type MeasureBox = { index: number; page: number; left: number; right: number; top: number; bottom: number }

/** Los recuadros de los compases dibujados (uno por compás y renglón). */
function measureBoxes(osmd: OpenSheetMusicDisplay): MeasureBox[] {
  const sheet = osmd.GraphicSheet
  const out: MeasureBox[] = []
  if (!sheet) return out
  for (const row of sheet.MeasureList ?? []) {
    const staves = (row ?? []).filter(Boolean)
    if (staves.length === 0) continue
    const index = staves[0].parentSourceMeasure?.measureListIndex
    if (index === undefined) continue
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const m of staves) {
      const box = m.PositionAndShape
      if (!box) continue
      const p = box.AbsolutePosition
      left = Math.min(left, p.x)
      right = Math.max(right, p.x + box.Size.width)
      top = Math.min(top, p.y)
      // Alto de un pentagrama: 4 unidades (las 5 líneas).
      bottom = Math.max(bottom, p.y + 4)
    }
    if (!Number.isFinite(left) || !Number.isFinite(top)) continue
    const page = staves[0].ParentMusicSystem?.Parent
    out.push({ index, page: page ? Math.max(0, sheet.MusicPages.indexOf(page)) : 0, left, right, top, bottom })
  }
  return out
}

/**
 * El compás tocado (0 = el primero; `measureListIndex`), o `null` si el toque no cae en ninguno.
 * Cuenta el ancho del compás y todos los pentagramas del sistema, con aire arriba y abajo
 * (notas con líneas adicionales); si cae entre dos renglones, el más cercano.
 */
export function measureAt(
  osmd: OpenSheetMusicDisplay,
  container: HTMLElement,
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): number | null {
  const ctm = svg.getScreenCTM()
  if (!ctm) return null
  const page = Array.from(container.querySelectorAll('svg')).indexOf(svg)
  const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse())
  const x = pt.x / 10
  const y = pt.y / 10
  const pad = 5
  let best: number | null = null
  let bestDist = Infinity
  for (const b of measureBoxes(osmd)) {
    if (b.page !== Math.max(0, page) || x < b.left || x > b.right) continue
    if (y < b.top - pad || y > b.bottom + pad) continue
    const dist = Math.abs(y - (b.top + b.bottom) / 2)
    if (dist < bestDist) {
      best = b.index
      bestDist = dist
    }
  }
  return best
}

export function markMeasures(
  osmd: OpenSheetMusicDisplay,
  container: HTMLElement,
  measures: number[],
  color: string,
  /**
   * Opacidad del relleno (los dudosos, 0,32; los compases con errores de la práctica, más suave y
   * según cuántos errores: una función del compás, desde 1).
   */
  opacity: number | ((measure: number) => number) = 0.32,
): MeasureMarks {
  const rects = new Map<number, SVGRectElement>()
  const wanted = new Set(measures.map((m) => m - 1))
  const svgs = Array.from(container.querySelectorAll('svg'))
  if (!osmd.GraphicSheet || wanted.size === 0 || svgs.length === 0) return { rects, clear: () => {} }

  for (const { index, page, left, right, top, bottom } of measureBoxes(osmd)) {
    if (!wanted.has(index)) continue
    const svg = svgs[page] ?? svgs[0]
    // Un poco de aire arriba y abajo (plicas, notas con líneas adicionales).
    const pad = 2.5
    const rect = document.createElementNS(SVG_NS, 'rect')
    rect.setAttribute('class', MEASURE_MARK_CLASS)
    rect.setAttribute('x', String(left * 10))
    rect.setAttribute('y', String((top - pad) * 10))
    rect.setAttribute('width', String((right - left) * 10))
    rect.setAttribute('height', String((bottom - top + pad * 2) * 10))
    rect.setAttribute('rx', '4')
    rect.setAttribute('fill', color)
    rect.setAttribute('fill-opacity', String(typeof opacity === 'function' ? opacity(index + 1) : opacity))
    rect.setAttribute('pointer-events', 'none')
    // Detrás de todo (también de la marca de la nota elegida).
    svg.insertBefore(rect, svg.firstChild)
    if (!rects.has(index + 1)) rects.set(index + 1, rect)
  }
  return {
    rects,
    clear: () => {
      for (const r of rects.values()) r.remove()
    },
  }
}

export const NOTE_NAMES_CLASS = 'note-names'

/** Tamaño de los nombres, en unidades de OSMD (1 = un espacio del pentagrama). */
const NAME_SIZE = 1.25
/** Tamaño mínimo en la pantalla (px): con el zoom chico del celular, el texto no queda diminuto. */
const NAME_MIN_PX = 10

/**
 * Escribe el nombre de cada nota abajo de su pentagrama (E3-03): "Fa♯", "Si♭"… con la altura
 * escrita en el MusicXML (grado y `<alter>`). Todos los nombres de un renglón de un pentagrama van
 * a la misma altura (más abajo si alguna nota baja con líneas adicionales). Las notas que suenan
 * juntas en el mismo pentagrama (acordes, dos voces) van una debajo de la otra, la más aguda
 * arriba. Sin adornos ni silencios. El color dice la mano (`colors`). Como las marcas, se pierde
 * con cada `render()`.
 */
export function drawNoteNames(
  notes: MappedNote[],
  infos: NoteInfo[],
  style: NameStyle,
  colors: Record<Hand, string>,
): { clear: () => void } {
  // Mano de cada pentagrama, con la misma regla que el reproductor (`staffHands` en playback.ts):
  // con un solo pentagrama en la parte vale la **primera** clave de ese pentagrama, así un cambio de
  // clave en el medio no cambia el color. (`firstClef` de playback.ts no se exporta y trabaja sobre
  // OSMD; acá sale del MusicXML: la clave de la primera nota o silencio de cada pentagrama.)
  const staffCount = new Map<string, number>()
  const firstClef = new Map<string, StaffClef>()
  for (const info of infos) {
    staffCount.set(info.partId, Math.max(staffCount.get(info.partId) ?? 1, info.staff))
    const staffKey = `${info.partId}|${info.staff}`
    if (!firstClef.has(staffKey)) {
      firstClef.set(staffKey, info.clef.sign === 'F' ? 'F' : info.clef.sign === 'G' ? 'G' : 'other')
    }
  }
  const handOf = (info: NoteInfo): Hand =>
    handForStaff(info.staff - 1, staffCount.get(info.partId) ?? 1, firstClef.get(`${info.partId}|${info.staff}`) ?? null)

  type Group = { svg: SVGSVGElement; row: string; x: number[]; items: NoteInfo[] }
  const groups = new Map<string, Group>()
  // Por renglón de un pentagrama (mismo SVG y misma altura): dónde empieza la primera línea.
  const rows = new Map<string, number>()
  const svgIds = new Map<SVGSVGElement, number>()
  for (const note of notes) {
    const info = infos[note.index]
    if (!info || info.rest || info.grace || !info.step || info.midi === null) continue
    const svg = noteSvg(note)
    const measure = note.gnote.parentVoiceEntry?.parentStaffEntry?.parentMeasure
    const top = measure?.PositionAndShape?.AbsolutePosition?.y
    if (!svg || top === undefined) continue
    if (!svgIds.has(svg)) svgIds.set(svg, svgIds.size)
    const row = `${svgIds.get(svg)}|${top.toFixed(1)}`
    // Abajo del pentagrama (4 = alto de las 5 líneas), o de la nota si está más abajo.
    rows.set(row, Math.max(rows.get(row) ?? -Infinity, top + 4, note.y + 0.5))
    // Mismo pentagrama y mismo lugar (acorde o dos voces a la vez): un solo grupo.
    const key = `${row}|${Math.round(note.x * 2)}`
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { svg, row, x: [], items: [] }))
    group.x.push(note.x)
    group.items.push(info)
  }

  const layers = new Map<SVGSVGElement, { g: SVGGElement; size: number }>()
  for (const group of groups.values()) {
    let layer = layers.get(group.svg)
    if (!layer) {
      // Tamaño en unidades de OSMD: el normal, o más si en la pantalla quedaría muy chico.
      const ctm = group.svg.getScreenCTM()
      const pxPerUnit = ctm ? Math.hypot(ctm.a, ctm.b) * 10 : 10
      const size = Math.max(NAME_SIZE, NAME_MIN_PX / pxPerUnit)
      const g = document.createElementNS(SVG_NS, 'g')
      g.setAttribute('class', NOTE_NAMES_CLASS)
      g.setAttribute('pointer-events', 'none')
      g.setAttribute('font-family', 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif')
      g.setAttribute('font-size', String(size * 10))
      g.setAttribute('font-weight', '600')
      g.setAttribute('text-anchor', 'middle')
      group.svg.appendChild(g)
      layers.set(group.svg, (layer = { g, size }))
    }
    const x = group.x.reduce((a, b) => a + b, 0) / group.x.length
    const first = (rows.get(group.row) ?? 0) + layer.size * 1.6
    // Sin repetir la misma nota escrita (dos voces en la misma cabeza).
    const seen = new Set<string>()
    const items = [...group.items].sort((a, b) => (b.midi ?? 0) - (a.midi ?? 0))
    let line = 0
    for (const info of items) {
      const text = noteName({ step: info.step!, alter: info.alter }, style)
      const hand = handOf(info)
      if (seen.has(`${text}|${hand}`)) continue
      seen.add(`${text}|${hand}`)
      const el = document.createElementNS(SVG_NS, 'text')
      el.setAttribute('x', String(x * 10))
      el.setAttribute('y', String((first + line * layer.size * 1.1) * 10))
      el.setAttribute('fill', colors[hand])
      // Un borde blanco para que se lea aunque pase por encima de una línea o una plica.
      el.setAttribute('stroke', '#ffffff')
      el.setAttribute('stroke-width', String(layer.size * 2.4))
      el.setAttribute('stroke-linejoin', 'round')
      el.setAttribute('paint-order', 'stroke')
      el.textContent = text
      layer.g.appendChild(el)
      line++
    }
  }
  return {
    clear: () => {
      for (const layer of layers.values()) layer.g.remove()
    },
  }
}
