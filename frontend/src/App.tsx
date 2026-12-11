import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ReactNode,
} from 'react'
import DoubtText from './components/DoubtText'
import EditBar from './components/EditBar'
import ExplainPanel, { type MeasureTap } from './components/ExplainPanel'
import Discover, { CreditLinks } from './components/Discover'
import EasyDialog, { type EasyLevel } from './components/EasyDialog'
import HandPicker from './components/HandPicker'
import HeroScore from './components/HeroScore'
import Keyboard from './components/Keyboard'
import Player, { PianoCredits, type StartRequest } from './components/Player'
import PracticeBar from './components/PracticeBar'
import type { CatalogCredit, CatalogPiece } from './lib/catalog'
import { getHealth, readScore, requestFingering, requestSimplify, type JobStatus } from './lib/api'
import { countSuggestedFingerings, stripSuggestedFingerings } from './lib/fingering'
import { downloadMusicXml } from './lib/download'
import {
  cleanDoubtful,
  deleteScore,
  getScore,
  listEasyVersions,
  listScores,
  saveEasyVersion,
  newScoreId,
  saveScore,
  type Doubtful,
  type SavedScore,
  type ScoreSummary,
} from './lib/library'
import { unlockAppleAudio } from './lib/audioUnlock'
import { connectMic } from './lib/micInput'
import { connectMidi } from './lib/noteInput'
import { disposePiano, ensureRunning, stopAudio, toneIfLoaded } from './lib/piano'
import { NAME_STYLES } from './lib/noteNames'
import {
  FINGERING_PREF,
  KEYBOARD_PREF,
  NAME_STYLE_PREF,
  PRACTICE_INPUT_PREF,
  readPref,
  SCORE_NAMES_PREF,
  useFlagPref,
  usePref,
} from './lib/prefs'
import {
  applyEdit,
  checkMusicXml,
  chordOf,
  hasParserError,
  indexNotes,
  isPartwise,
  parseMusicXml,
  serializeMusicXml,
  type EditOp,
  type MusicXmlCheck,
  type NoteInfo,
} from './lib/scoreEdit'
import { scoreKey, useScorePrefs } from './lib/scorePrefs'
import { useEditAudio } from './lib/useEditAudio'
import { handsFor } from './lib/activeKeys'
import type { ErrorMeasure, ExplainMarks } from './components/ScoreView'

// OSMD pesa bastante: se baja recién cuando hay una partitura para mostrar.
const ScoreView = lazy(() => import('./components/ScoreView'))

const SAMPLE_URL = '/samples/oda-a-la-alegria.musicxml'
const MAX_UPLOAD_MB = 20
/** Zoom del usuario sobre el automático (ver ScoreView). */
const ZOOM_LEVELS = [0.7, 0.85, 1, 1.2, 1.45, 1.75]
/** Cuántas versiones se guardan para deshacer. */
const UNDO_LIMIT = 100
/** Espera después de una corrección antes de guardar (así no se guarda en cada toque seguido). */
const SAVE_DELAY_MS = 700
/** Cuánto se ve "Guardado" en el encabezado. */
const SAVED_VISIBLE_MS = 2500

// Pantalla táctil (celular, tablet): ahí "Sacar una foto" es la acción principal.
// En la compu la cámara no aplica y se ofrece elegir un archivo.
const COARSE = '(pointer: coarse)'
function subscribeCoarse(onChange: () => void) {
  const mq = window.matchMedia(COARSE)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
function useTouch(): boolean {
  return useSyncExternalStore(subscribeCoarse, () => window.matchMedia(COARSE).matches)
}

type Backend = 'checking' | 'ok' | 'down'

type Screen =
  | { name: 'home' }
  | { name: 'reading'; filename: string; job: JobStatus | null; handwritten?: boolean }
  | ScoreScreen

/**
 * La partitura abierta. `musicxml` es la versión actual, con las correcciones (la que se dibuja
 * y se toca); `original`, la que se leyó. `persist`: se guarda en el dispositivo desde que se abre
 * (las leídas por el servidor y las que ya estaban guardadas); el ejemplo y los MusicXML abiertos
 * directo se guardan recién con la primera corrección.
 */
type ScoreScreen = {
  name: 'score'
  id: string
  musicxml: string
  original: string
  filename: string
  /** Título de repuesto mientras OSMD no dio el suyo (nombre del archivo o el guardado). */
  title: string
  warnings: string[]
  /** Compases dudosos que faltan revisar (E2-06). */
  doubtful: Doubtful[]
  createdAt: number
  persist: boolean
  /** Crédito y licencia si viene del catálogo (E6-03). */
  credit?: CatalogCredit
  /** Versión fácil (E7-02): de qué partitura sale, nivel y si cambió de tonalidad. */
  originalId?: string
  easyLevel?: number
  easyTranspose?: boolean
}

type OpenOptions = {
  musicxml: string
  filename: string
  warnings?: string[]
  doubtful?: Doubtful[]
  persist: boolean
  /** Si viene de "Tus partituras". */
  saved?: SavedScore
  /** De dónde viene (para el mensaje si el MusicXML está roto). */
  source: ScoreSource
  credit?: CatalogCredit
}

type ScoreSource = 'file' | 'server' | 'saved' | 'sample' | 'catalog'
type BrokenReason = Extract<MusicXmlCheck, { ok: false }>['reason']

/** Qué decir si el MusicXML que se quiere abrir está cortado, dañado o vacío (E2-11). */
function brokenMessage(source: ScoreSource, reason: BrokenReason): string {
  switch (source) {
    case 'file':
      if (reason === 'not-score')
        return 'Ese archivo no parece un MusicXML. Elegí un archivo .musicxml o .xml exportado de un editor de partituras.'
      if (reason === 'empty') return 'Ese MusicXML no tiene compases. Exportalo de nuevo con la partitura completa.'
      return 'Ese MusicXML está cortado o dañado y no se puede abrir. Exportalo de nuevo desde el editor de partituras y probá otra vez.'
    case 'server':
      return 'La lectura devolvió una partitura dañada y no la pude abrir. Probá leerla de nuevo; si sigue pasando, probá con una foto o un PDF más nítido.'
    case 'saved':
      return 'Esa partitura guardada está dañada y no se puede abrir. Si tenés el PDF, la foto o el MusicXML, volvé a abrirlo.'
    case 'catalog':
      return 'Esa pieza del catálogo vino dañada y no la pude abrir. Probá de nuevo o elegí otra.'
    case 'sample':
      return 'No pude abrir el ejemplo. Revisá tu conexión y probá de nuevo.'
  }
}

const CLEANED_WARNING =
  'Esta partitura tenía restos de un error de lectura del MusicXML y los saqué. Revisá que esté completa (puede faltar el final).'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** Pedido de digitación (E5-05): pidiendo, falló, o terminó con notas sin dedo (aviso suave). */
type FingeringState =
  | { name: 'idle' }
  | { name: 'loading' }
  | { name: 'error'; message: string }
  | { name: 'missing'; count: number }

/** Una versión de la partitura para deshacer / rehacer, con la nota que estaba elegida. */
type Version = { musicxml: string; selected: number | null }
type History = { past: Version[]; future: Version[] }
const EMPTY_HISTORY: History = { past: [], future: [] }
/** Ediciones después de las que suena la nota cambiada (la altura nueva o la nota agregada al acorde). */
const SOUNDING_EDITS = new Set<EditOp['kind']>(['step', 'semitone', 'alter', 'chordAdd'])

/** Las alturas MIDI que suenan (sin silencios ni notas sin altura). */
function midisOf(list: NoteInfo[]): number[] {
  return list.filter((n) => !n.rest && n.midi !== null).map((n) => n.midi as number)
}

function isMusicXml(text: string): boolean {
  return /<score-(partwise|timewise)[\s>]/.test(text)
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

/** Lo que se compara para saber si hay algo nuevo para guardar. */
function saveKey(s: Pick<SavedScore, 'id' | 'musicxml' | 'title' | 'composer' | 'doubtful'>): string {
  return JSON.stringify([s.id, s.title, s.composer, s.doubtful.map((d) => d.measure)]) + s.musicxml
}

/** "hoy, 14:32", "ayer, 9:05", "12 nov." o "12 nov. 2025". */
function formatSavedDate(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
  const time = d.toLocaleTimeString('es-AR', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
  if (days === 0) return `hoy, ${time}`
  if (days === 1) return `ayer, ${time}`
  return d.toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })
}

function doubtCountText(n: number): string {
  return n === 1 ? '1 compás para revisar' : `${n} compases para revisar`
}

export default function App() {
  const [backend, setBackend] = useState<Backend>('checking')
  const [screen, setScreen] = useState<Screen>({ name: 'home' })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // Instancia de OSMD de la partitura en pantalla; la usa el reproductor.
  const [osmd, setOsmd] = useState<OpenSheetMusicDisplay | null>(null)
  // Título y compositor de la partitura (se guardan para que no parpadeen mientras se redibuja una corrección).
  // `loaded`: OSMD ya dibujó esta partitura (recién ahí se guarda, con su título).
  const [meta, setMeta] = useState({ title: '', composer: '', loaded: false })
  const abortRef = useRef<AbortController | null>(null)
  const [zoom, setZoom] = useState(1)
  const touch = useTouch()

  // Corrección (E2-01 a E2-03). Las versiones anteriores quedan en `history` para deshacer;
  // `history.past.length > 0` quiere decir que la partitura tiene correcciones.
  const [editing, setEditing] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const [overlapping, setOverlapping] = useState(0)
  const [history, setHistory] = useState<History>(EMPTY_HISTORY)
  const [editMessage, setEditMessage] = useState<string | null>(null)
  // Sonido al corregir y "Tocar desde acá" (E2-04): solo con la partitura dibujada en modo Corregir.
  const editAudio = useEditAudio(editing ? osmd : null)
  // Después de una edición que cambia la altura, la nota que tiene que sonar (cuando se lean las notas nuevas).
  const previewRef = useRef<number | null>(null)
  // Fuera de Corregir: se tocó un compás para que el reproductor empiece desde ahí.
  const [startAt, setStartAt] = useState<StartRequest | null>(null)
  // Desde qué compás empieza ahora el reproductor (lo avisa `Player`); la práctica arranca ahí.
  const [playerStart, setPlayerStart] = useState<number | null>(null)
  // Práctica (E4-03): un modo como Corregir. La barra de abajo es la de práctica.
  const [practicing, setPracticing] = useState(false)
  const [practiceFrom, setPracticeFrom] = useState(0)
  const [practiceErrors, setPracticeErrors] = useState<readonly ErrorMeasure[]>([])
  // Entender (E5-04): otro modo. Compás tocado en la partitura y compases resaltados.
  const [explaining, setExplaining] = useState(false)
  const [explainTap, setExplainTap] = useState<MeasureTap | null>(null)
  const [explainMarks, setExplainMarks] = useState<ExplainMarks | null>(null)
  // "Escuchar esta parte": el mismo sonido de "Tocar desde el compás N" del editor, con un final.
  const explainAudio = useEditAudio(explaining ? osmd : null)
  // Digitación (E5-05): interruptor recordado; los dedos sugeridos se piden al backend y quedan
  // en el MusicXML como una versión más (sobreviven a recargar).
  const [fingeringOn, setFingeringOn] = useFlagPref(FINGERING_PREF, false)
  const [fingering, setFingering] = useState<FingeringState>({ name: 'idle' })
  // Se corrigieron notas que tenían dedo sugerido: se ofrece "Actualizar digitación".
  const [fingeringStale, setFingeringStale] = useState(false)
  // Versiones (hash del MusicXML) para las que ya se pidió sola: no se vuelve a pedir en bucle.
  const fingeringAskedRef = useRef(new Set<string>())
  const fingeringRunRef = useRef(0)

  const scoreXml = screen.name === 'score' ? screen.musicxml : null
  const editDoc = useMemo(() => (editing && scoreXml ? parseMusicXml(scoreXml) : null), [editing, scoreXml])
  const editable = editDoc ? isPartwise(editDoc) && !hasParserError(editDoc) : false
  const notes: NoteInfo[] = useMemo(() => (editDoc ? indexNotes(editDoc) : []), [editDoc])
  const selectedNote = selected !== null ? (notes[selected] ?? null) : null
  // Teclado animado (E3-02) y nombres de notas (E3-03). Las notas de la pieza dan el rango del
  // teclado y cómo se escribe cada altura (Fa♯ o Sol♭). Solo fuera de Corregir.
  const [keyboardOn, setKeyboardOn] = useFlagPref(KEYBOARD_PREF, true)
  // Arranca apagado en cada visita (E8-05): no se recuerda. Borra la clave de la versión anterior.
  const [handwritten, setHandwritten] = useState(false)
  useEffect(() => {
    try {
      localStorage.removeItem('partituras.escritaAMano')
    } catch {
      /* sin localStorage */
    }
  }, [])
  const [nameStyle, setNameStyle] = usePref(NAME_STYLE_PREF, NAME_STYLES)
  const [scoreNames, setScoreNames] = useFlagPref(SCORE_NAMES_PREF, false)
  // Manos separadas (E3-04) y velocidad (E3-05): se recuerdan por partitura, con una clave
  // sacada de su MusicXML original (no cambia al corregir; ver lib/scorePrefs).
  const scoreOriginal = screen.name === 'score' ? screen.original : null
  const prefsKey = useMemo(() => (scoreOriginal === null ? null : scoreKey(scoreOriginal)), [scoreOriginal])
  const [scorePrefs, updateScorePrefs] = useScorePrefs(prefsKey)
  const piece = useMemo(() => {
    if (editing || !scoreXml) return { notes: [], fifths: 0 }
    const all = indexNotes(parseMusicXml(scoreXml)).filter((n) => !n.rest && n.midi !== null)
    return { notes: all, fifths: all[0]?.fifths ?? 0 }
  }, [editing, scoreXml])
  const suggestedFingers = useMemo(() => (scoreXml ? countSuggestedFingerings(scoreXml) : 0), [scoreXml])
  // Lo de ahora, para las respuestas que llegan después (la digitación).
  const latestRef = useRef({ xml: scoreXml, practicing: false })
  const doubtfulList = screen.name === 'score' ? screen.doubtful : null
  const doubtfulMeasures = useMemo(() => (doubtfulList ?? []).map((d) => d.measure), [doubtfulList])

  // Guardado en el dispositivo (E2-05).
  const [library, setLibrary] = useState<ScoreSummary[]>([])
  const [libraryVersion, setLibraryVersion] = useState(0)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const pendingSaveRef = useRef<SavedScore | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastSaveKeyRef = useRef('')
  // Las partituras que ya se guardaron alguna vez (se siguen guardando aunque se deshaga todo).
  const persistedRef = useRef(new Set<string>())
  const [menuOpen, setMenuOpen] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getHealth()
      .then(() => alive && setBackend('ok'))
      .catch(() => alive && setBackend('down'))
    return () => {
      alive = false
    }
  }, [])

  // Si la app se cierra en medio de una lectura, cortar la espera.
  useEffect(() => () => abortRef.current?.abort(), [])

  // Al salir de la pantalla de la partitura se frena todo y se liberan los samples del piano.
  const onScoreScreen = screen.name === 'score'
  useEffect(() => {
    if (!onScoreScreen) return
    return () => disposePiano()
  }, [onScoreScreen])

  // La nota cambiada suena apenas se leen las notas nuevas (antes de que OSMD termine de dibujar).
  useEffect(() => {
    const index = previewRef.current
    if (index === null) return
    previewRef.current = null
    const note = notes[index]
    if (note) editAudio.preview(midisOf([note]))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambian las notas
  }, [notes])

  function resetMessages() {
    setError(null)
    setNotice(null)
  }

  function handleOsmdChange(instance: OpenSheetMusicDisplay | null) {
    setOsmd(instance)
    if (instance) {
      setMeta({
        title: instance.Sheet?.TitleString?.trim() ?? '',
        composer: instance.Sheet?.ComposerString?.trim() ?? '',
        loaded: true,
      })
    }
  }

  /**
   * Muestra una partitura (nueva o guardada), sin historial de deshacer. Si el MusicXML está
   * cortado o dañado no la abre: muestra el error en el inicio y devuelve `false`.
   */
  function openScore({ musicxml, filename, warnings = [], doubtful = [], persist, saved, source, credit }: OpenOptions): boolean {
    const current = checkMusicXml(saved?.musicxml ?? musicxml)
    if (!current.ok) {
      setError(brokenMessage(source, current.reason))
      setScreen({ name: 'home' })
      return false
    }
    // La original (sin correcciones): si está rota (guardadas de antes de E2-11), queda la actual.
    const original = saved ? checkMusicXml(saved.originalXml) : current
    const originalXml = original.ok ? original.xml : current.xml
    const baseWarnings = saved?.warnings ?? warnings
    const cleaned = current.cleaned || (original.ok && original.cleaned) || !original.ok
    setMeta({ title: '', composer: '', loaded: false })
    setEditing(false)
    setPracticing(false)
    setPracticeErrors([])
    stopExplaining()
    resetFingering()
    setStartAt(null)
    setSelected(null)
    setHistory(EMPTY_HISTORY)
    setEditMessage(null)
    setMenuOpen(false)
    setSaveState('idle')
    if (saved) {
      persistedRef.current.add(saved.id)
      lastSaveKeyRef.current = saveKey(saved)
    }
    setScreen({
      name: 'score',
      id: saved?.id ?? newScoreId(),
      musicxml: current.xml,
      original: originalXml,
      filename: saved?.filename ?? filename,
      title: saved?.title || stripExtension(filename) || 'Partitura sin título',
      warnings: cleaned && !baseWarnings.includes(CLEANED_WARNING) ? [...baseWarnings, CLEANED_WARNING] : baseWarnings,
      // Solo los compases que existen (así el conteo y "siguiente" dan bien).
      doubtful: cleanDoubtful(saved?.doubtful ?? doubtful, current.measures),
      createdAt: saved?.createdAt ?? Date.now(),
      persist,
      credit: saved?.credit ?? credit,
      originalId: saved?.originalId,
      easyLevel: saved?.easyLevel,
      easyTranspose: saved?.easyTranspose,
    })
    return true
  }

  // ---------- Guardado ----------

  /** Guarda ya lo que esté esperando (al volver al inicio o al cerrar la app). */
  function flushSave(): Promise<void> {
    clearTimeout(saveTimerRef.current)
    const record = pendingSaveRef.current
    pendingSaveRef.current = null
    if (!record) return Promise.resolve()
    setSaveState('saving')
    return saveScore(record).then(
      () => {
        if (!persistedRef.current.has(record.id)) {
          persistedRef.current.add(record.id)
          // Pedirle al navegador que no borre lo guardado si se queda sin espacio (Safari, Chrome).
          navigator.storage?.persist?.().catch(() => {})
        }
        setSaveState('saved')
        clearTimeout(savedTimerRef.current)
        savedTimerRef.current = setTimeout(
          () => setSaveState((st) => (st === 'saved' ? 'idle' : st)),
          SAVED_VISIBLE_MS,
        )
      },
      (err: unknown) => {
        console.error('No se pudo guardar la partitura', err)
        // Que el próximo cambio lo intente de nuevo.
        lastSaveKeyRef.current = ''
        setSaveState('error')
      },
    )
  }

  /** El registro guardable de la partitura abierta. */
  function recordOf(s: ScoreScreen): SavedScore {
    return {
      id: s.id,
      title: meta.title || s.title,
      composer: meta.composer,
      filename: s.filename,
      createdAt: s.createdAt,
      updatedAt: Date.now(),
      originalXml: s.original,
      musicxml: s.musicxml,
      doubtful: s.doubtful,
      warnings: s.warnings,
      credit: s.credit,
      originalId: s.originalId,
      easyLevel: s.easyLevel,
      easyTranspose: s.easyTranspose,
    }
  }

  // Se guarda sola: al abrir una partitura leída y después de cada cambio (con una pequeña espera).
  useEffect(() => {
    if (screen.name !== 'score' || !meta.loaded) return
    const changed = screen.musicxml !== screen.original
    if (!screen.persist && !changed && !persistedRef.current.has(screen.id)) return
    const record = recordOf(screen)
    const key = saveKey(record)
    if (key === lastSaveKeyRef.current) return
    lastSaveKeyRef.current = key
    pendingSaveRef.current = record
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => void flushSave(), SAVE_DELAY_MS)
  })

  // Si se cierra la app o se pasa a otra, guardar lo que estaba esperando.
  const flushRef = useRef(flushSave)
  useEffect(() => {
    flushRef.current = flushSave
  })
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flushRef.current()
    }
    const onPageHide = () => void flushRef.current()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [])

  // "Tus partituras" en el inicio.
  useEffect(() => {
    if (screen.name !== 'home') return
    let alive = true
    listScores()
      .then((list) => alive && setLibrary(list))
      .catch((err: unknown) => {
        // Sin IndexedDB (por ejemplo, algunos modos privados): no se muestra la lista.
        console.warn('No se pudo leer lo guardado', err)
        if (alive) setLibrary([])
      })
    return () => {
      alive = false
    }
  }, [screen.name, libraryVersion])

  // ---------- Versión fácil (E7-02) ----------

  const [easyOpen, setEasyOpen] = useState(false)
  const [versions, setVersions] = useState<{ id: string; level: number; transpose: boolean }[]>([])
  const [versionsTick, setVersionsTick] = useState(0)
  const scoreId = screen.name === 'score' ? screen.id : null
  const isEasyVersion = screen.name === 'score' && !!screen.originalId
  useEffect(() => {
    if (!scoreId || isEasyVersion) {
      setVersions([])
      return
    }
    let alive = true
    listEasyVersions(scoreId)
      .then((list) => alive && setVersions(list))
      .catch(() => alive && setVersions([]))
    return () => {
      alive = false
    }
  }, [scoreId, isEasyVersion, versionsTick])

  /** Arma la versión fácil de `base`, la guarda (y la original, si hacía falta) y la abre. */
  async function makeEasy(base: SavedScore, xml: string, level: EasyLevel, transpose: boolean, signal: AbortSignal, credit?: CatalogCredit) {
    const simplified = await requestSimplify(xml, level, transpose, signal)
    if (signal.aborted) return
    const check = checkMusicXml(simplified)
    if (!check.ok) throw new Error('La versión fácil volvió dañada y no la pude abrir. Probá con otro nivel.')
    let version: SavedScore
    try {
      version = await saveEasyVersion(base, check.xml, level, transpose)
    } catch {
      throw new Error('No pude guardar la versión fácil en este dispositivo (puede que esté lleno o en modo privado). Probá de nuevo.')
    }
    persistedRef.current.add(base.originalId ?? base.id)
    setEasyOpen(false)
    setVersionsTick((v) => v + 1)
    openScore({ musicxml: version.musicxml, filename: version.filename, persist: true, saved: version, source: 'saved', credit })
  }

  async function easyFromScore(level: EasyLevel, transpose: boolean, signal: AbortSignal) {
    if (screen.name !== 'score') return
    // Lo pendiente de guardar va primero, así la original queda como se ve ahora.
    await flushSave()
    await makeEasy(recordOf(screen), screen.musicxml, level, transpose, signal)
  }

  async function easyFromCatalog(piece: CatalogPiece, xml: string, level: EasyLevel, transpose: boolean, signal: AbortSignal) {
    if (!isMusicXml(xml)) throw new Error('Esa pieza del catálogo vino dañada y no la pude abrir. Probá de nuevo o elegí otra.')
    const { composer, license, license_url, source, source_url } = piece
    const now = Date.now()
    const base: SavedScore = {
      id: newScoreId(),
      title: piece.title,
      composer,
      filename: piece.title,
      createdAt: now,
      updatedAt: now,
      originalXml: xml,
      musicxml: xml,
      doubtful: [],
      warnings: [],
      credit: { composer, license, license_url, source, source_url },
    }
    await makeEasy(base, xml, level, transpose, signal, base.credit)
  }

  async function openLinked(id: string) {
    setDownloadError(null)
    try {
      await flushSave()
      const saved = await getScore(id)
      if (!saved) {
        setDownloadError('Esa partitura ya no está guardada en este dispositivo.')
        setVersionsTick((v) => v + 1)
        return
      }
      openScore({ musicxml: saved.musicxml, filename: saved.filename, persist: true, saved, source: 'saved' })
    } catch {
      setDownloadError('No pude abrir esa partitura guardada. Probá de nuevo.')
    }
  }

  async function openSaved(id: string) {
    resetMessages()
    try {
      const saved = await getScore(id)
      if (!saved) {
        setError('Esa partitura ya no está guardada en este dispositivo.')
        setLibraryVersion((v) => v + 1)
        return
      }
      openScore({ musicxml: saved.musicxml, filename: saved.filename, persist: true, saved, source: 'saved' })
    } catch {
      setError('No pude abrir esa partitura guardada. Probá de nuevo; si sigue fallando, recargá la página.')
    }
  }

  async function removeSaved(item: ScoreSummary) {
    if (!window.confirm(`¿Borrar «${item.title}» de este dispositivo? No se puede deshacer.`)) return
    resetMessages()
    try {
      await deleteScore(item.id)
      persistedRef.current.delete(item.id)
      setLibrary((list) => list.filter((s) => s.id !== item.id))
    } catch {
      setError('No pude borrar la partitura. Probá de nuevo.')
    }
  }

  async function handleDownload() {
    if (screen.name !== 'score') return
    setMenuOpen(false)
    setDownloadError(null)
    try {
      await downloadMusicXml(screen.musicxml, meta.title || screen.title)
    } catch {
      setDownloadError('No pude descargar el MusicXML. Probá de nuevo.')
    }
  }

  async function handleScan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // para poder elegir el mismo archivo otra vez
    if (!file) return
    resetMessages()

    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`El archivo pesa más de ${MAX_UPLOAD_MB} MB. Probá con uno más liviano o con menos páginas.`)
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    setScreen({ name: 'reading', filename: file.name, job: null, handwritten })
    try {
      const result = await readScore(
        file,
        (job) => {
          if (!controller.signal.aborted) setScreen({ name: 'reading', filename: file.name, job, handwritten })
        },
        controller.signal,
        handwritten,
      )
      openScore({
        musicxml: result.musicxml,
        filename: file.name,
        warnings: result.warnings,
        doubtful: result.doubtful,
        persist: true,
        source: 'server',
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setNotice('Cancelaste la lectura.')
      } else {
        setError(err instanceof Error ? err.message : 'No se pudo leer la partitura. Probá de nuevo.')
      }
      setScreen({ name: 'home' })
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  async function handleMusicXml(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    resetMessages()

    if (/\.mxl$/i.test(file.name)) {
      setError('Los MusicXML comprimidos (.mxl) todavía no se pueden abrir. Exportalo como .musicxml sin comprimir.')
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      setError('No pude leer el archivo. Probá elegirlo de nuevo.')
      return
    }
    if (!isMusicXml(text)) {
      setError('Ese archivo no parece un MusicXML. Elegí un archivo .musicxml o .xml exportado de un editor de partituras.')
      return
    }
    openScore({ musicxml: text, filename: file.name, persist: false, source: 'file' })
  }

  async function handleSample() {
    resetMessages()
    try {
      const res = await fetch(SAMPLE_URL)
      if (!res.ok) throw new Error()
      const text = await res.text()
      if (!isMusicXml(text)) throw new Error()
      openScore({ musicxml: text, filename: 'Oda a la alegría', persist: false, source: 'sample' })
    } catch {
      setError('No pude abrir el ejemplo. Revisá tu conexión y probá de nuevo.')
    }
  }

  function handleCatalogOpen(piece: CatalogPiece, text: string) {
    resetMessages()
    if (!isMusicXml(text)) {
      setError('Esa pieza del catálogo vino dañada y no la pude abrir. Probá de nuevo o elegí otra.')
      return
    }
    const { composer, license, license_url, source, source_url } = piece
    openScore({
      musicxml: text,
      filename: piece.title,
      persist: false,
      source: 'catalog',
      credit: { composer, license, license_url, source, source_url },
    })
  }

  function handleCancel() {
    abortRef.current?.abort()
  }

  function handleShowError(message: string) {
    // Si falla el dibujo después de una corrección, se vuelve a la versión anterior.
    if (editing && history.past.length > 0) {
      const prev = history.past[history.past.length - 1]
      setHistory({ past: history.past.slice(0, -1), future: history.future })
      setScoreXml(prev.musicxml)
      setSelected(prev.selected)
      setEditMessage(message)
      return
    }
    setError(message)
    setScreen({ name: 'home' })
  }

  function goHome() {
    // Las correcciones ya están guardadas (o se terminan de guardar ahora): no hace falta preguntar.
    void flushSave().finally(() => setLibraryVersion((v) => v + 1))
    resetMessages()
    setMenuOpen(false)
    setSaveState('idle')
    setDownloadError(null)
    setZoom(1)
    setEditing(false)
    setPracticing(false)
    setPracticeErrors([])
    stopExplaining()
    resetFingering()
    setStartAt(null)
    setSelected(null)
    setHistory(EMPTY_HISTORY)
    setScreen({ name: 'home' })
  }

  function setScoreXml(musicxml: string) {
    setScreen((s) => (s.name === 'score' ? { ...s, musicxml } : s))
  }

  // ---------- Corrección ----------

  function startEditing() {
    setEditMessage(null)
    setSelected(null)
    setStartAt(null)
    setEditing(true)
  }

  function stopEditing() {
    setEditing(false)
    setSelected(null)
    setEditMessage(null)
  }

  /** Elegir una nota (tocándola o con ← →). Suena la nota, o el acorde entero; los silencios no. */
  function handleSelect(index: number | null, overlap: number) {
    // Dentro del toque: el primero arranca el audio (iPhone) y empieza a bajar el piano.
    editAudio.prime()
    if (editAudio.playState !== 'idle') editAudio.stop()
    setEditMessage(null)
    setSelected(index)
    setOverlapping(overlap)
    const note = index !== null ? notes[index] : undefined
    if (note && !note.rest) editAudio.preview(midisOf(chordOf(notes, note)))
  }

  /** "Tocar desde el compás N": el de la nota elegida (o el dudoso que se está revisando), o el primero. */
  function handlePlayFrom() {
    editAudio.playFrom(selectedNote ? selectedNote.measure : 0)
  }

  /**
   * Fuera de Corregir: tocar un compás pone el cursor ahí y el reproductor empieza desde ese compás.
   * Practicando, se practica desde ese compás.
   */
  function handleMeasureTap(measure: number) {
    if (explaining) {
      setExplainTap((t) => ({ measure, seq: (t?.seq ?? 0) + 1 }))
      return
    }
    if (practicing) {
      // Practicando, la sesión vuelve a empezar desde ahí (en un efecto, ya fuera del toque): el
      // AudioContext se retoma acá, dentro del toque, por si el celular lo frenó (E4-13).
      const tone = toneIfLoaded()
      if (tone && tone.getContext().state !== 'running') {
        ensureRunning(tone).catch(() => {
          /* la sesión lo vuelve a intentar y avisa si no anda */
        })
      }
      setPracticeFrom(measure)
      return
    }
    setStartAt((s) => ({ measure, seq: (s?.seq ?? 0) + 1 }))
  }

  // ---------- Práctica (E4-03) ----------

  /** "Practicar": frena el reproductor y cambia la barra de abajo. Desde el compás elegido para reproducir. */
  function startPracticing() {
    const tone = toneIfLoaded()
    if (tone) stopAudio(tone)
    // Con el teclado MIDI o el micrófono recordado, el permiso se pide en este clic (el micrófono
    // entra por el AudioContext: se arranca acá también, así el medidor anda en las opciones).
    const remembered = readPref(PRACTICE_INPUT_PREF)
    if (remembered === 'midi') void connectMidi()
    if (remembered === 'mic') {
      if (tone) {
        unlockAppleAudio()
        ensureRunning(tone).catch(() => {
          /* "Empezar" lo vuelve a intentar y avisa */
        })
      }
      void connectMic()
    }
    setMenuOpen(false)
    setPracticeFrom(playerStart ?? 0)
    setPracticeErrors([])
    setStartAt(null)
    setPracticing(true)
  }

  function stopPracticing() {
    setPracticing(false)
    setPracticeErrors([])
  }

  // ---------- Digitación (E5-05) ----------

  useEffect(() => {
    latestRef.current = { xml: scoreXml, practicing }
  })

  function resetFingering() {
    fingeringRunRef.current++
    setFingering({ name: 'idle' })
    setFingeringStale(false)
  }

  /** Cambia la partitura por una versión nueva (se puede deshacer al corregir) y se guarda sola. */
  function replaceVersion(musicxml: string) {
    if (scoreXml === null || musicxml === scoreXml) return
    setHistory((h) => ({ past: [...h.past, { musicxml: scoreXml, selected }].slice(-UNDO_LIMIT), future: [] }))
    setScoreXml(musicxml)
  }

  /**
   * Pide la digitación sugerida de la versión actual y la guarda como una versión nueva. Los dedos
   * que ya están (escritos a mano o sugeridos antes) el backend los respeta y los usa de ancla.
   */
  function askFingering() {
    const xml = latestRef.current.xml
    if (xml === null) return
    fingeringAskedRef.current.add(scoreKey(xml))
    const run = ++fingeringRunRef.current
    setFingering({ name: 'loading' })
    requestFingering(xml, 'both').then(
      (res) => {
        if (run !== fingeringRunRef.current) return
        const checked = checkMusicXml(res.musicxml)
        if (!checked.ok) {
          setFingering({ name: 'error', message: 'La digitación llegó dañada y no la usé. Probá pedirla de nuevo.' })
          return
        }
        const now = latestRef.current
        // Si mientras tanto se corrigió o se está practicando, no se pisa: se vuelve a pedir después.
        if (now.xml !== xml || now.practicing) {
          fingeringAskedRef.current.delete(scoreKey(xml))
          setFingering({ name: 'idle' })
          return
        }
        setFingeringStale(false)
        setFingering(res.missing > 0 ? { name: 'missing', count: res.missing } : { name: 'idle' })
        replaceVersion(checked.xml)
      },
      (err: unknown) => {
        if (run !== fingeringRunRef.current) return
        setFingering({
          name: 'error',
          message: err instanceof Error ? err.message : 'No pude pedir la digitación. Probá de nuevo.',
        })
      },
    )
  }

  // Con "Digitación" prendida, si la partitura no tiene dedos sugeridos se piden solos (una vez por
  // versión; no mientras se corrige o se practica).
  const scoreHash = useMemo(() => (scoreXml === null ? null : scoreKey(scoreXml)), [scoreXml])
  useEffect(() => {
    if (!fingeringOn || !osmd || editing || practicing || scoreHash === null) return
    if (suggestedFingers > 0 || fingering.name === 'loading' || fingeringAskedRef.current.has(scoreHash)) return
    askFingering()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- askFingering lee lo de ahora con refs
  }, [fingeringOn, osmd, editing, practicing, scoreHash, suggestedFingers, fingering.name])

  function toggleFingering() {
    const on = !fingeringOn
    setFingeringOn(on)
    // Al prender, se puede volver a pedir para cualquier versión.
    if (on) fingeringAskedRef.current.clear()
    if (!on) {
      // Apagar solo esconde (los dedos quedan en la partitura); un pedido en curso se descarta.
      fingeringRunRef.current++
      setFingering({ name: 'idle' })
    }
  }

  function updateFingering() {
    setMenuOpen(false)
    askFingering()
  }

  /** Saca los dedos sugeridos (los `<technical id="sug-…">`); los escritos a mano quedan. */
  function removeFingering() {
    setMenuOpen(false)
    if (scoreXml === null) return
    const doc = parseMusicXml(scoreXml)
    if (hasParserError(doc) || stripSuggestedFingerings(doc) === 0) return
    fingeringRunRef.current++
    setFingeringOn(false)
    setFingering({ name: 'idle' })
    setFingeringStale(false)
    try {
      replaceVersion(serializeMusicXml(doc))
    } catch {
      /* no se guarda un MusicXML roto */
    }
  }

  // ---------- Entender (E5-04) ----------

  /** "Entender": frena el reproductor y la barra de abajo pasa a ser el panel de la explicación. */
  function startExplaining() {
    const tone = toneIfLoaded()
    if (tone) stopAudio(tone)
    setMenuOpen(false)
    setStartAt(null)
    setExplainTap(null)
    setExplainMarks(null)
    setExplaining(true)
  }

  function stopExplaining() {
    setExplaining(false)
    setExplainTap(null)
    setExplainMarks(null)
  }

  /** "Escuchar esta parte" (dentro del toque): de un compás a otro (desde 0), con la velocidad y la mano elegidas. */
  function playExplainPart(from: number, to: number) {
    explainAudio.playFrom(from, { to, speed: scorePrefs.speed, hands: handsFor(scorePrefs.hands) })
  }

  function handleEdit(op: EditOp) {
    if (scoreXml === null || selected === null) return
    editAudio.prime()
    const result = applyEdit(scoreXml, selected, op)
    if (!result.ok) {
      setEditMessage(result.error)
      return
    }
    setEditMessage(null)
    if (result.xml === scoreXml) return
    setHistory((h) => ({ past: [...h.past, { musicxml: scoreXml, selected }].slice(-UNDO_LIMIT), future: [] }))
    // La corrección le sacó el dedo sugerido a esa nota (E5-05): ofrecer actualizar la digitación.
    if (countSuggestedFingerings(result.xml) < countSuggestedFingerings(scoreXml)) setFingeringStale(true)
    // Corregir una nota de un compás dudoso cuenta como revisarlo.
    if (selectedNote) removeDoubt(selectedNote.measure + 1)
    if (SOUNDING_EDITS.has(op.kind)) previewRef.current = result.selected
    setScoreXml(result.xml)
    setSelected(result.selected)
    setOverlapping(0)
  }

  function handleUndo() {
    if (scoreXml === null || history.past.length === 0) return
    const prev = history.past[history.past.length - 1]
    setHistory({ past: history.past.slice(0, -1), future: [{ musicxml: scoreXml, selected }, ...history.future] })
    setScoreXml(prev.musicxml)
    setSelected(prev.selected)
    setOverlapping(0)
    setEditMessage(null)
  }

  function handleRedo() {
    if (scoreXml === null || history.future.length === 0) return
    const next = history.future[0]
    setHistory({ past: [...history.past, { musicxml: scoreXml, selected }], future: history.future.slice(1) })
    setScoreXml(next.musicxml)
    setSelected(next.selected)
    setOverlapping(0)
    setEditMessage(null)
  }

  // ---------- Compases dudosos (E2-06) ----------

  function removeDoubt(measure: number) {
    setScreen((s) =>
      s.name === 'score' && s.doubtful.some((d) => d.measure === measure)
        ? { ...s, doubtful: s.doubtful.filter((d) => d.measure !== measure) }
        : s,
    )
  }

  /** Pasa a corregir y elige la primera nota del compás (así se ve dónde está y se puede corregir). */
  function selectMeasure(measure: number) {
    if (scoreXml === null) return
    const infos = notes.length > 0 ? notes : indexNotes(parseMusicXml(scoreXml))
    const first = infos.find((n) => n.measure === measure - 1 && !n.chord && !n.grace) ?? infos.find((n) => n.measure === measure - 1)
    if (editAudio.playState !== 'idle') editAudio.stop()
    setStartAt(null)
    setEditing(true)
    setOverlapping(0)
    setSelected(first ? first.index : null)
    setEditMessage(first ? null : `No encontré las notas del compás ${measure}. Buscalo marcado en amarillo.`)
  }

  /** El compás dudoso siguiente (1) o anterior (-1) al de la nota elegida (da la vuelta). */
  function goToDoubt(delta: 1 | -1, list = screen.name === 'score' ? screen.doubtful : [], from = selectedNote) {
    if (list.length === 0) return
    const current = from ? from.measure + 1 : delta > 0 ? 0 : Infinity
    const target =
      delta > 0
        ? (list.find((d) => d.measure > current) ?? list[0])
        : ([...list].reverse().find((d) => d.measure < current) ?? list[list.length - 1])
    selectMeasure(target.measure)
  }

  /** "Revisado": deja de marcarlo y pasa al siguiente que quede. */
  function markReviewed(measure: number) {
    if (screen.name !== 'score') return
    const rest = screen.doubtful.filter((d) => d.measure !== measure)
    removeDoubt(measure)
    if (rest.length > 0) goToDoubt(1, rest)
  }

  /** La nota siguiente (o anterior) de la misma voz, saltando las otras notas del acorde. */
  function moveSelection(delta: 1 | -1) {
    if (!selectedNote) return
    for (let i = selectedNote.index + delta; i >= 0 && i < notes.length; i += delta) {
      const n = notes[i]
      if (n.partId !== selectedNote.partId) break
      if (n.voice === selectedNote.voice && n.staff === selectedNote.staff && !n.chord) {
        handleSelect(i, 0)
        return
      }
    }
  }

  // Atajos de teclado en la compu mientras se corrige.
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    keyHandlerRef.current = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select')) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) handleRedo()
        else handleUndo()
        return
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        handleRedo()
        return
      }
      if (mod || e.altKey || selected === null) return
      const actions: Record<string, () => void> = {
        ArrowUp: () => handleEdit(e.shiftKey ? { kind: 'semitone', delta: 1 } : { kind: 'step', delta: 1 }),
        ArrowDown: () => handleEdit(e.shiftKey ? { kind: 'semitone', delta: -1 } : { kind: 'step', delta: -1 }),
        ArrowLeft: () => moveSelection(-1),
        ArrowRight: () => moveSelection(1),
        Delete: () => handleEdit({ kind: 'delete' }),
        Backspace: () => handleEdit({ kind: 'delete' }),
        Escape: () => handleSelect(null, 0),
      }
      const action = actions[e.key]
      if (action) {
        e.preventDefault()
        action()
      }
    }
  })
  useEffect(() => {
    if (!editing) return
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing])

  function changeZoom(step: number) {
    setZoom((z) => {
      const i = ZOOM_LEVELS.indexOf(z)
      return ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, Math.max(0, i + step))] ?? 1
    })
  }

  if (screen.name === 'reading') {
    return <Progress filename={screen.filename} job={screen.job} handwritten={screen.handwritten ?? false} onCancel={handleCancel} />
  }

  if (screen.name === 'score') {
    const title = meta.title || screen.title
    const composer = meta.composer
    const zoomIndex = ZOOM_LEVELS.indexOf(zoom)
    const doubtful = screen.doubtful
    const currentDoubt = selectedNote ? (doubtful.find((d) => d.measure === selectedNote.measure + 1) ?? null) : null
    const subtitle =
      saveState === 'saving' ? 'Guardando…' : saveState === 'saved' ? 'Guardado' : composer
    const zoomButtons = (
      <>
        <button
          type="button"
          className="icon-btn"
          onClick={() => changeZoom(-1)}
          disabled={zoomIndex <= 0}
          aria-label="Achicar la partitura"
        >
          <ZoomOutIcon />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => changeZoom(1)}
          disabled={zoomIndex >= ZOOM_LEVELS.length - 1}
          aria-label="Agrandar la partitura"
        >
          <ZoomInIcon />
        </button>
      </>
    )
    return (
      <div
        className={`score-screen${editing ? ' is-editing' : ''}${practicing ? ' is-practicing' : ''}${explaining ? ' is-explaining' : ''}`}
      >
        <header className={`topbar${!editing && !practicing && !explaining ? ' has-modes' : ''}`}>
          <div className="topbar-inner">
            <button type="button" className="icon-btn" onClick={goHome} aria-label="Volver y abrir otra partitura">
              <BackIcon />
            </button>
            <div className="topbar-title">
              <h1>{title}</h1>
              {subtitle && (
                <p className={saveState === 'saved' || saveState === 'saving' ? 'topbar-saved' : undefined}>
                  {subtitle}
                </p>
              )}
            </div>
            {!editing && !practicing && !explaining && (
              <>
                <button
                  type="button"
                  className="btn btn-quiet topbar-mode"
                  onClick={startExplaining}
                  disabled={!osmd || !prefsKey}
                >
                  <ExplainIcon />
                  <span>Entender</span>
                </button>
                <button
                  type="button"
                  className="btn btn-quiet topbar-mode"
                  onClick={startPracticing}
                  disabled={!osmd}
                >
                  <PracticeIcon />
                  <span>Practicar</span>
                </button>
                <button
                  type="button"
                  className="btn btn-quiet topbar-mode topbar-edit"
                  onClick={startEditing}
                  disabled={!osmd}
                >
                  <PencilIcon />
                  <span>Corregir</span>
                </button>
              </>
            )}
            <div className="zoom zoom-inline" role="group" aria-label="Tamaño de la partitura">
              {zoomButtons}
            </div>
            <ScoreMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <div className="menu-zoom" role="group" aria-label="Tamaño de la partitura">
                <span>Tamaño</span>
                <div className="zoom">{zoomButtons}</div>
              </div>
              <button
                type="button"
                className="menu-item"
                role="menuitemcheckbox"
                aria-checked={scoreNames}
                onClick={() => setScoreNames(!scoreNames)}
              >
                <span className={`menu-check${scoreNames ? ' is-on' : ''}`} aria-hidden="true">
                  <CheckIcon />
                </span>
                Nombres en la partitura
              </button>
              <button
                type="button"
                className="menu-item"
                role="menuitemcheckbox"
                aria-checked={fingeringOn}
                onClick={toggleFingering}
              >
                <span className={`menu-check${fingeringOn ? ' is-on' : ''}`} aria-hidden="true">
                  <CheckIcon />
                </span>
                Digitación
              </button>
              {fingeringOn && suggestedFingers > 0 && (
                <button
                  type="button"
                  className="menu-item menu-sub"
                  role="menuitem"
                  onClick={updateFingering}
                  disabled={fingering.name === 'loading'}
                >
                  Actualizar digitación
                </button>
              )}
              {suggestedFingers > 0 && (
                <button type="button" className="menu-item menu-sub" role="menuitem" onClick={removeFingering}>
                  Quitar digitación sugerida
                </button>
              )}
              <div className="menu-names" role="group" aria-label="Cómo nombrar las notas">
                <span>Notas</span>
                <div className="segmented">
                  <button type="button" aria-pressed={nameStyle === 'es'} onClick={() => setNameStyle('es')}>
                    Do Re Mi
                  </button>
                  <button type="button" aria-pressed={nameStyle === 'en'} onClick={() => setNameStyle('en')}>
                    C D E
                  </button>
                </div>
              </div>
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  setEasyOpen(true)
                }}
              >
                Versión fácil…
              </button>
              <button type="button" className="menu-item" role="menuitem" onClick={handleDownload}>
                <DownloadIcon />
                Descargar MusicXML
              </button>
            </ScoreMenu>
          </div>
        </header>

        <main className="score-main">
          {/* En el celular, con Entender / Practicar / Corregir arriba, el título no entra en la barra:
              va acá, grande, y se va con el scroll (D-02). */}
          {!editing && !practicing && !explaining && (
            <div className="score-heading">
              <h2>{title}</h2>
              {subtitle && (
                <p className={saveState === 'saved' || saveState === 'saving' ? 'topbar-saved' : undefined}>
                  {subtitle}
                </p>
              )}
            </div>
          )}
          {screen.credit && (
            <p className="score-credit">
              {screen.credit.composer && `${screen.credit.composer} · `}
              <CreditLinks piece={screen.credit} />
            </p>
          )}
          {screen.originalId && (
            <p className="score-versions">
              <span>Versión fácil {screen.easyLevel}</span>
              <span aria-hidden="true">·</span>
              <button type="button" className="link-btn" onClick={() => openLinked(screen.originalId as string)}>
                Ver la original
              </button>
            </p>
          )}
          {!screen.originalId && versions.length > 0 && (
            <p className="score-versions">
              <span>Versiones fáciles:</span>
              {versions.map((v) => (
                <button key={v.id} type="button" className="link-btn" onClick={() => openLinked(v.id)}>
                  {v.level}
                  {v.transpose ? ' (otra tonalidad)' : ''}
                </button>
              ))}
            </p>
          )}
          {easyOpen && (
            <EasyDialog title={meta.title || screen.title} onRun={easyFromScore} onClose={() => setEasyOpen(false)} />
          )}
          {saveState === 'error' && (
            <p className="alert alert-error" role="alert">
              No pude guardar los cambios en este dispositivo (puede que esté lleno o en modo privado). Descargá el
              MusicXML desde el menú ⋯ para no perderlos.
            </p>
          )}
          {downloadError && (
            <p className="alert alert-error" role="alert">
              {downloadError}
            </p>
          )}
          {!editing && !practicing && !explaining && doubtful.length > 0 && (
            <div className="alert alert-doubt" role="status">
              <p>
                <strong>
                  {doubtful.length === 1
                    ? 'La lectura no está segura de 1 compás.'
                    : `La lectura no está segura de ${doubtful.length} compases.`}
                </strong>{' '}
                {doubtful.length === 1
                  ? 'Revisalo: está marcado en amarillo.'
                  : doubtful.length > 8
                    ? `Revisá ${doubtful.length} compases marcados en amarillo, de a uno.`
                    : 'Revisalos: están marcados en amarillo.'}
              </p>
              <div className="doubt-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => goToDoubt(-1)}
                  aria-label="Ir al compás dudoso anterior"
                >
                  <PrevIcon />
                </button>
                <button type="button" className="btn btn-secondary doubt-review" onClick={() => goToDoubt(1)}>
                  Revisar
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => goToDoubt(1)}
                  aria-label="Ir al compás dudoso siguiente"
                >
                  <NextIcon />
                </button>
              </div>
            </div>
          )}
          {fingeringOn && !editing && fingering.name === 'loading' && (
            <p className="alert fingering-note" role="status">
              <span className="spinner" aria-hidden="true" />
              Pidiendo la digitación…
            </p>
          )}
          {fingeringOn && !editing && fingering.name === 'error' && (
            <div className="alert alert-error fingering-note" role="alert">
              <p>{fingering.message}</p>
              <button type="button" className="btn btn-secondary" onClick={askFingering}>
                Probar de nuevo
              </button>
            </div>
          )}
          {fingeringOn && !editing && fingering.name === 'missing' && (
            <div className="alert fingering-note" role="status">
              <p>
                {fingering.count === 1
                  ? 'Quedó 1 nota sin dedo sugerido (pasa en acordes o pasajes muy apretados).'
                  : `Quedaron ${fingering.count} notas sin dedo sugerido (pasa en acordes o pasajes muy apretados).`}
              </p>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setFingering({ name: 'idle' })}
                aria-label="Cerrar el aviso"
              >
                <CloseIcon />
              </button>
            </div>
          )}
          {fingeringOn && !editing && fingeringStale && fingering.name !== 'loading' && (
            <div className="alert fingering-note" role="status">
              <p>Corregiste notas que tenían dedo sugerido: ahora no lo tienen.</p>
              <button type="button" className="btn btn-secondary" onClick={updateFingering}>
                Actualizar digitación
              </button>
            </div>
          )}
          {screen.warnings.length > 0 && (
            <details className="alert alert-warn warnings">
              <summary>Revisala: la lectura puede tener errores ({screen.warnings.length})</summary>
              <ul>
                {screen.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}

          <Suspense
            fallback={
              <p className="score-loading" role="status">
                <span className="spinner" aria-hidden="true" />
                Preparando el visor…
              </p>
            }
          >
            <ScoreView
              musicxml={screen.musicxml}
              zoom={zoom}
              onOsmdChange={handleOsmdChange}
              onError={handleShowError}
              editing={editing}
              selected={selected}
              onSelect={handleSelect}
              doubtful={doubtfulMeasures}
              errorMeasures={practicing ? practiceErrors : undefined}
              onMeasureTap={editing ? undefined : handleMeasureTap}
              noteNames={scoreNames ? nameStyle : null}
              explainMarks={explaining ? explainMarks : null}
              fingerings={fingeringOn}
            />
          </Suspense>

          {!editing && osmd && (
            <p className="score-hint">
              {explaining
                ? 'Tocá un compás para ver qué pasa ahí.'
                : practicing
                  ? 'Tocá un compás para practicar desde ahí.'
                  : 'Tocá un compás para que el reproductor empiece desde ahí.'}
            </p>
          )}
          <PianoCredits />
        </main>

        {editing ? (
          <EditBar
            note={selectedNote}
            notes={notes}
            editable={editable}
            overlapping={overlapping}
            message={editMessage}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            onEdit={handleEdit}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onDone={stopEditing}
            sound={{
              enabled: editAudio.enabled,
              onToggle: () => editAudio.setEnabled(!editAudio.enabled),
              state: editAudio.playState,
              measure: editAudio.playState !== 'idle' && editAudio.playMeasure !== null
                ? editAudio.playMeasure + 1
                : selectedNote ? selectedNote.measure + 1 : 1,
              onPlay: handlePlayFrom,
              onStop: editAudio.stop,
              status:
                editAudio.error ??
                (editAudio.enabled && editAudio.loadingPiano ? 'Cargando el sonido del piano…' : null),
            }}
            top={
              doubtful.length > 0 && (
                <div className="doubt-strip">
                  <span className="doubt-dot" aria-hidden="true" />
                  <DoubtText
                    text={
                      currentDoubt
                        ? `${currentDoubt.measure}|${currentDoubt.reason}`
                        : doubtCountText(doubtful.length)
                    }
                  >
                    {currentDoubt ? (
                      <>
                        <strong>Compás {currentDoubt.measure}:</strong>{' '}
                        {currentDoubt.reason || 'la lectura no está segura.'}
                      </>
                    ) : (
                      doubtCountText(doubtful.length)
                    )}
                  </DoubtText>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => goToDoubt(-1)}
                    aria-label="Ir al compás dudoso anterior"
                  >
                    <PrevIcon />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => goToDoubt(1)}
                    aria-label="Ir al compás dudoso siguiente"
                  >
                    <NextIcon />
                  </button>
                  {currentDoubt && (
                    <button
                      type="button"
                      className="btn btn-secondary doubt-done"
                      onClick={() => markReviewed(currentDoubt.measure)}
                    >
                      Revisado
                    </button>
                  )}
                </div>
              )
            }
          />
        ) : explaining && prefsKey ? (
          <ExplainPanel
            storageKey={prefsKey}
            musicxml={screen.musicxml}
            tap={explainTap}
            onMarks={setExplainMarks}
            audio={{
              state: explainAudio.playState,
              error: explainAudio.error,
              onPlay: playExplainPart,
              onStop: explainAudio.stop,
            }}
            onClose={stopExplaining}
          />
        ) : practicing ? (
          <PlayerBar className="practice-bar" label="Práctica">
            <PracticeBar
              osmd={osmd}
              notes={piece.notes}
              fifths={piece.fifths}
              nameStyle={nameStyle}
              initialHands={scorePrefs.hands}
              speed={scorePrefs.speed}
              fromMeasure={practiceFrom}
              onFromMeasureChange={setPracticeFrom}
              onErrorMeasures={setPracticeErrors}
              scoreKey={prefsKey}
              touch={touch}
              onDone={stopPracticing}
              fingers={fingeringOn}
            />
          </PlayerBar>
        ) : (
          <PlayerBar>
            <div className="player-tools">
              <button
                type="button"
                className="btn btn-quiet kb-toggle"
                aria-pressed={keyboardOn}
                onClick={() => setKeyboardOn(!keyboardOn)}
              >
                <KeyboardIcon />
                Teclado
              </button>
              <HandPicker value={scorePrefs.hands} onChange={(hands) => updateScorePrefs({ hands })} />
            </div>
            {keyboardOn && (
              <Keyboard notes={piece.notes} fifths={piece.fifths} nameStyle={nameStyle} fingers={fingeringOn} />
            )}
            <Player
              osmd={osmd}
              startAt={startAt}
              hands={scorePrefs.hands}
              speed={scorePrefs.speed}
              onSpeedChange={(speed) => updateScorePrefs({ speed })}
              onStartChange={setPlayerStart}
            />
          </PlayerBar>
        )}
      </div>
    )
  }

  return (
    <main className={`home${library.length > 0 ? ' has-library' : ''}`}>
      <header className="home-brand">
        <img src="/favicon.svg" alt="" width={32} height={32} />
        {/* Nombre provisional (D-01): ver docs/diseno.md. */}
        <span>Pauta</span>
      </header>

      <div className="home-stage">
        <HeroScore />
      </div>

      <section className="home-hero">
        <h1>
          Sacale una foto a la partitura y{' '}
          <span className="pencil">
            escuchala
            <svg className="pencil-line" viewBox="0 0 120 12" preserveAspectRatio="none" aria-hidden="true">
              <path pathLength={1} d="M2 8.5C22 4.5 46 3.2 70 4.6c16 .9 31 2.6 48 1.2" />
            </svg>
          </span>
        </h1>
        <p>La leemos, te la mostramos y la tocamos con sonido de piano.</p>
      </section>

      <section className="home-actions" aria-label="Abrir una partitura">
        {error && (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="alert" role="status">
            {notice}
          </p>
        )}
        {backend === 'down' && (
          <p className="alert alert-warn" role="status">
            Ahora no se pueden leer fotos ni PDF: el servidor no responde. Probá más tarde, o abrí el ejemplo.
          </p>
        )}

        {touch && (
          <label className="btn btn-primary btn-xl">
            <input
              type="file"
              className="visually-hidden"
              accept="image/*"
              capture="environment"
              onChange={handleScan}
            />
            <CameraIcon />
            Sacar una foto
          </label>
        )}
        <label className={touch ? 'btn btn-secondary btn-lg' : 'btn btn-primary btn-xl'}>
          <input
            type="file"
            className="visually-hidden"
            accept="application/pdf,.pdf,image/png,image/jpeg,image/webp"
            onChange={handleScan}
          />
          <FileIcon />
          {touch ? 'Elegir foto o PDF' : 'Elegir una foto o un PDF'}
        </label>
        <p className="home-fineprint">Hasta {MAX_UPLOAD_MB} MB y 10 páginas.</p>
        <label className="hand-switch">
          <input
            type="checkbox"
            role="switch"
            checked={handwritten}
            onChange={(e) => setHandwritten(e.target.checked)}
          />
          <span className="hand-switch-text">
            <strong>Está escrita a mano</strong>
            <small>
              {handwritten
                ? 'Tarda más (varios minutos por página) y se equivoca más: revisá los compases marcados como dudosos.'
                : 'Prendelo si no es una partitura impresa.'}
            </small>
          </span>
        </label>

        <div className="home-more">
          <label className="link-btn">
            <input
              type="file"
              className="visually-hidden"
              accept=".musicxml,.xml,application/vnd.recordare.musicxml+xml,application/xml,text/xml"
              onChange={handleMusicXml}
            />
            Abrir MusicXML
          </label>
          <span aria-hidden="true">·</span>
          <button type="button" className="link-btn" onClick={handleSample}>
            Probar un ejemplo
          </button>
        </div>
      </section>

      <Discover onOpen={handleCatalogOpen} onOpenError={setError} onEasy={easyFromCatalog} />

      {library.length > 0 && (
        <section className="library" aria-labelledby="library-title">
          <h2 id="library-title">Tus partituras</h2>
          <ul>
            {library.map((item) => (
              <li key={item.id} className="library-item">
                <button type="button" className="library-open" onClick={() => openSaved(item.id)}>
                  <span className="library-title">{item.title}</span>
                  <span className="library-meta">
                    {[item.composer, formatSavedDate(item.updatedAt)].filter(Boolean).join(' · ')}
                    {item.doubtfulCount > 0 && (
                      <span className="library-doubt"> · {doubtCountText(item.doubtfulCount)}</span>
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn library-delete"
                  onClick={() => removeSaved(item)}
                  aria-label={`Borrar ${item.title}`}
                >
                  <TrashIcon />
                </button>
              </li>
            ))}
          </ul>
          <p className="library-note">Se guardan solo en este dispositivo y navegador.</p>
        </section>
      )}
    </main>
  )
}

/**
 * Barra fija de abajo con el teclado y el reproductor (o la de práctica, E4-03). Mide su alto y lo
 * pone en `--bar-h` (la partitura deja ese lugar abajo; el teclado y la velocidad la agrandan).
 */
function PlayerBar({
  children,
  className = '',
  label = 'Reproducción',
}: {
  children: ReactNode
  className?: string
  label?: string
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--bar-h')
    }
  }, [])
  return (
    <section className={`player-bar ${className}`.trim()} aria-label={label} ref={ref}>
      {children}
    </section>
  )
}

/** Menú "⋯" del encabezado de la partitura. Se cierra tocando afuera o con Esc. */
function ScoreMenu({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onOpenChange(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Que Esc cierre solo el menú (y no saque además la nota elegida en el editor).
      e.stopPropagation()
      onOpenChange(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onOpenChange])
  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className="icon-btn"
        aria-label="Más opciones"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <DotsIcon />
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          {children}
        </div>
      )}
    </div>
  )
}

function Progress({
  filename,
  job,
  handwritten,
  onCancel,
}: {
  filename: string
  job: JobStatus | null
  handwritten: boolean
  onCancel: () => void
}) {
  const known = job !== null && job.pages > 1
  // Mientras lee la página N, cuenta las N-1 anteriores como hechas.
  const percent = known ? Math.round((Math.max(job.page - 1, 0) / job.pages) * 100) : null
  const step = !job
    ? 'Subiendo el archivo…'
    : job.status === 'queued'
      ? 'Esperando turno…'
      : known
        ? `Página ${Math.max(job.page, 1)} de ${job.pages}`
        : job.message || 'Leyendo…'

  return (
    <main className="reading" aria-live="polite">
      <div className="reading-card">
        <div className="reading-stage">
          <HeroScore reading />
        </div>
        <h1>Leyendo la partitura…</h1>
        <p className="reading-sub">
          {handwritten
            ? 'Leyendo escritura a mano: puede tardar varios minutos por página.'
            : 'Suele tardar uno o dos minutos (más si hay que usar el lector de respaldo).'}
        </p>
        <div
          className={`bar${percent === null ? ' bar-indeterminate' : ''}`}
          role="progressbar"
          aria-label="Progreso de la lectura"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
        >
          <span style={percent === null ? undefined : { width: `${Math.max(percent, 4)}%` }} />
        </div>
        <p className="reading-step">{step}</p>
        <p className="reading-file">{filename}</p>
        <button type="button" className="btn btn-secondary btn-lg reading-cancel" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </main>
  )
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

function CameraIcon() {
  return (
    <Icon>
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.2-1.8a1.5 1.5 0 0 1 1.2-.7h3a1.5 1.5 0 0 1 1.2.7L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5Z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </Icon>
  )
}

function FileIcon() {
  return (
    <Icon>
      <path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3.5V8h4.5" />
    </Icon>
  )
}

function BackIcon() {
  return (
    <Icon>
      <path d="M15 5l-7 7 7 7" />
    </Icon>
  )
}

function ZoomOutIcon() {
  return (
    <Icon>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M8 11h6M16 16l4 4" />
    </Icon>
  )
}

function PencilIcon() {
  return (
    <Icon>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z" />
      <path d="M13.5 6.5l4 4" />
    </Icon>
  )
}

function ExplainIcon() {
  return (
    <Icon>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" />
    </Icon>
  )
}

function PracticeIcon() {
  return (
    <Icon>
      <path d="M9 17.5V5.5l10-2v12" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </Icon>
  )
}

function DotsIcon() {
  return (
    <Icon>
      <circle cx="5.5" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.3" fill="currentColor" />
    </Icon>
  )
}

function DownloadIcon() {
  return (
    <Icon>
      <path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" />
    </Icon>
  )
}

function CloseIcon() {
  return (
    <Icon>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  )
}

function CheckIcon() {
  return (
    <Icon>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  )
}

function KeyboardIcon() {
  return (
    <Icon>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M8 5.5v13M12 5.5v13M16 5.5v13" />
      <path d="M8 5.5v7M12 5.5v7M16 5.5v7" strokeWidth="3.2" />
    </Icon>
  )
}

function TrashIcon() {
  return (
    <Icon>
      <path d="M4.5 7h15M10 4h4M6.5 7l.8 11.5a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7M10 11v5.5M14 11v5.5" />
    </Icon>
  )
}

function PrevIcon() {
  return (
    <Icon>
      <path d="M14.5 6l-6 6 6 6" />
    </Icon>
  )
}

function NextIcon() {
  return (
    <Icon>
      <path d="M9.5 6l6 6-6 6" />
    </Icon>
  )
}

function ZoomInIcon() {
  return (
    <Icon>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M8 11h6M11 8v6M16 16l4 4" />
    </Icon>
  )
}
