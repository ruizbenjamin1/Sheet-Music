/**
 * Digitación (E5-05): los dedos de cada nota en el MusicXML.
 *
 * Los dedos **sugeridos** los escribe el backend (`POST /api/fingering`, pianoplayer), cada uno en
 * su propio `<technical id="sug-N"><fingering placement="above|below">N</fingering></technical>`
 * (E5-09: el `id` de `<technical>` es estándar; `<fingering>` no tiene `id`). Los escritos a mano
 * (de la partitura original o de un editor como MuseScore) pueden traer `placement` pero no ese
 * `id`: al quitar o actualizar la digitación **solo se tocan los `<technical id="sug-…">`**.
 *
 * Solo DOM básico (como `scoreEdit`): anda en el navegador y en las pruebas con @xmldom/xmldom.
 */

const ELEMENT_NODE = 1

function childElements(el: Element): Element[] {
  const out: Element[] = []
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === ELEMENT_NODE) out.push(n as Element)
  return out
}

function children(el: Element, name: string): Element[] {
  return childElements(el).filter((c) => c.nodeName === name)
}

/** Un dedo válido (1 a 5) de un texto como "3" o "2-1" (sustitución: vale el primero). */
export function parseFinger(value: unknown): number | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const match = /^\s*([1-5])(?!\d)/.exec(String(value))
  return match ? Number(match[1]) : undefined
}

/** Los `<fingering>` de un `<note>` (dentro de `<notations><technical>`). */
function fingeringsOf(note: Element): Element[] {
  return children(note, 'notations').flatMap((n) => children(n, 'technical').flatMap((t) => children(t, 'fingering')))
}

/** Prefijo del `id` del `<technical>` donde el backend pone cada dedo sugerido. */
export const SUGGESTED_ID_PREFIX = 'sug-'

/** Si un `<technical>` es uno de los que agregó el backend con un dedo sugerido. */
export function isSuggestedTechnical(technical: Element): boolean {
  return (technical.getAttribute('id') ?? '').startsWith(SUGGESTED_ID_PREFIX)
}

/** El dedo de un `<note>` (el primero que tenga), o `undefined`. */
export function fingerOfNote(note: Element): number | undefined {
  for (const f of fingeringsOf(note)) {
    const finger = parseFinger(f.textContent ?? '')
    if (finger !== undefined) return finger
  }
  return undefined
}

/**
 * Saca los dedos sugeridos de un `<note>` (sus `<technical id="sug-…">` enteros y los `<notations>`
 * que queden vacíos). Devuelve cuántos dedos sacó.
 */
export function removeSuggestedFingering(note: Element): number {
  let removed = 0
  for (const notations of children(note, 'notations')) {
    for (const technical of children(notations, 'technical')) {
      if (!isSuggestedTechnical(technical)) continue
      removed += children(technical, 'fingering').length
      notations.removeChild(technical)
    }
    if (childElements(notations).length === 0) note.removeChild(notations)
  }
  return removed
}

const SUGGESTED_RE = /<technical\b[^>]*\bid\s*=\s*["']sug-/g

/** Cuántos dedos sugeridos tiene el MusicXML (rápido, sobre el texto). */
export function countSuggestedFingerings(xml: string): number {
  return xml.match(SUGGESTED_RE)?.length ?? 0
}

const ANY_FINGERING_RE = /<fingering\b[^>]*\/>|<fingering\b[^>]*>[^<]*<\/fingering\s*>/g

/**
 * Copia del MusicXML sin ningún `<fingering>` (para dibujar con la digitación apagada; el guardado
 * no cambia). Los `<technical>` que queden vacíos no molestan.
 */
export function withoutFingerings(xml: string): string {
  return xml.replace(ANY_FINGERING_RE, '')
}

/** Saca todos los dedos sugeridos del documento (los escritos a mano quedan). Devuelve cuántos sacó. */
export function stripSuggestedFingerings(doc: Document): number {
  let removed = 0
  for (const note of Array.from(doc.getElementsByTagName('note'))) removed += removeSuggestedFingering(note)
  return removed
}
