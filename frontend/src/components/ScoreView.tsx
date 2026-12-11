import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { withoutFingerings } from '../lib/fingering'
import {
  drawNoteNames,
  highlightNote,
  mapNotes,
  markMeasures,
  measureAt,
  notesNear,
  type Highlight,
  type MappedNote,
  type MeasureMarks,
} from '../lib/noteMap'
import type { NameStyle } from '../lib/noteNames'
import { indexNotes, parseMusicXml, type NoteInfo } from '../lib/scoreEdit'

export type ScoreViewProps = {
  /** MusicXML (sin comprimir) como texto. */
  musicxml: string
  /**
   * Zoom elegido por el usuario (1 = normal). Se multiplica por el zoom automático
   * según el ancho de la pantalla (ver `autoZoom`).
   */
  zoom?: number
  /**
   * Avisa cuándo la instancia de OSMD está lista para usar (cargada y dibujada)
   * y cuándo deja de servir (`null`: se desmontó, cambió la partitura o se está volviendo a cargar
   * después de una corrección). El reproductor (E1-08) usa esta instancia para el cursor.
   */
  onOsmdChange?: (osmd: OpenSheetMusicDisplay | null) => void
  /** Si OSMD no puede dibujar la partitura. Recibe un mensaje para mostrar. */
  onError?: (message: string) => void
  /** Modo corrección: tocar una nota la elige. */
  editing?: boolean
  /** Índice del `<note>` elegido (ver `indexNotes` en `lib/scoreEdit`), o `null`. */
  selected?: number | null
  /**
   * Se tocó una nota (o un lugar sin notas: `null`). `overlapping`: cuántas notas hay en ese
   * mismo lugar (por ejemplo dos voces en la misma cabeza); tocando de nuevo se pasa a la otra.
   */
  onSelect?: (index: number | null, overlapping: number) => void
  /** Compases dudosos (números desde 1) para marcar con fondo amarillo (E2-06). */
  doubtful?: number[]
  /**
   * Compases con errores al practicar (E4-03; números desde 1): tinte rojo, distinto del amarillo
   * de los dudosos, más fuerte cuantos más errores (`level` 1, 2 o 3 o más; E4-05).
   */
  errorMeasures?: readonly ErrorMeasure[]
  /** Fuera de Corregir: se tocó un compás (0 = el primero). El reproductor empieza desde ahí. */
  onMeasureTap?: (measure: number) => void
  /**
   * Nombres abajo de cada nota (E3-03): Do Re Mi (`es`) o C D E (`en`); `null` = sin nombres.
   * En modo corrección no se ven, pero queda el lugar (así la partitura no salta al entrar).
   */
  noteNames?: NameStyle | null
  /**
   * Compases que explica la pantalla Entender (E5-04; números desde 1): fondo azul suave, distinto
   * del amarillo de los dudosos y del rojo de la práctica. Con `scroll`, cada `seq` nuevo lleva el
   * primero a la vista.
   */
  explainMarks?: ExplainMarks | null
  /**
   * Dibujar la digitación (`<fingering>`; E5-05). Apagado, se dibuja una copia sin los
   * `<fingering>` (el MusicXML guardado no cambia).
   */
  fingerings?: boolean
}

/** Compases resaltados por Entender. `seq` cambia con cada elección (aunque sean los mismos). */
export type ExplainMarks = { measures: readonly number[]; seq: number; scroll: boolean }

type Phase = 'loading' | 'ready' | 'error'

/** Ancho (en px de CSS) a partir del cual OSMD dibuja a tamaño normal. */
const FULL_SIZE_WIDTH = 640
const MIN_AUTO_ZOOM = 0.55
/** Hasta qué distancia (px de pantalla) de la cabeza de una nota cuenta un toque. */
const TAP_RADIUS = 28
/** Color de la nota elegida (la partitura siempre va sobre papel blanco). */
const HIGHLIGHT_COLOR = '#3b4cca'
/** Fondo de los compases dudosos (amarillo suave sobre el papel blanco). */
const DOUBT_COLOR = '#ffc93c'
/** Fondo de los compases con errores al practicar (rojo suave: no se confunde con el amarillo). */
const ERROR_COLOR = '#e5484d'
/** Opacidad del tinte según `level` (1 error, 2, 3 o más; E4-05). */
const ERROR_OPACITY: Record<number, number> = { 1: 0.16, 2: 0.3, 3: 0.46 }
/** Fondo de los compases que se están explicando (azul suave; E5-04). */
const EXPLAIN_COLOR = '#3b82f6'
const EXPLAIN_OPACITY = 0.2
const NO_MEASURES: number[] = []
const NO_ERRORS: readonly ErrorMeasure[] = []

/** Un compás con errores al practicar: número desde 1 e intensidad (1, 2 o 3). */
export type ErrorMeasure = { measure: number; level: number }
/** Distancias de OSMD que se agrandan cuando hay nombres de notas (para que entren abajo de cada pentagrama). */
const SPACING_RULES = [
  'BetweenStaffDistance',
  'MinSkyBottomDistBetweenStaves',
  'StaffDistance',
  'MinSkyBottomDistBetweenSystems',
] as const
type SpacingRule = (typeof SPACING_RULES)[number]

/** Color de los nombres de notas según la mano (azul y naranja oscuros, legibles sobre el papel blanco). */
const NAME_COLORS = { right: '#1d4ed8', left: '#b45309' } as const

/** Scroll suave salvo con `prefers-reduced-motion`. */
function smoothScroll(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

/**
 * Zoom automático según el ancho disponible. A zoom 1, en un celular (360–430 px) entra
 * un solo compás por renglón; achicando, entran 2–4 y se sigue leyendo bien.
 */
function autoZoom(width: number): number {
  return Math.min(1, Math.max(MIN_AUTO_ZOOM, width / FULL_SIZE_WIDTH))
}

/** Dibuja una partitura MusicXML con OSMD, adaptada al ancho del contenedor. */
export default function ScoreView({
  musicxml,
  zoom = 1,
  onOsmdChange,
  onError,
  editing = false,
  selected = null,
  onSelect,
  doubtful = NO_MEASURES,
  errorMeasures = NO_ERRORS,
  onMeasureTap,
  noteNames = null,
  explainMarks = null,
  fingerings = true,
}: ScoreViewProps) {
  const paperRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  // La instancia de OSMD (una sola por montaje: las correcciones vuelven a cargar en la misma).
  const instanceRef = useRef<OpenSheetMusicDisplay | null>(null)
  // La instancia lista (cargada y dibujada); la usan el efecto del zoom y el de cambio de ancho.
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null)
  // Cargas en fila: una corrección no empieza a cargar hasta que termine la anterior.
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const zoomRef = useRef(zoom)
  // Ancho y zoom con los que se dibujó por última vez: si no cambian, no se redibuja.
  const lastLayoutRef = useRef({ width: 0, zoom: 0 })

  // Para elegir notas: el MusicXML dibujado, sus notas en el dibujo y la marca de la elegida.
  const drawnXmlRef = useRef<string | null>(null)
  const mappedRef = useRef<MappedNote[] | null>(null)
  const highlightRef = useRef<Highlight | null>(null)
  const editingRef = useRef(editing)
  const selectedRef = useRef(selected)
  // Compases dudosos marcados.
  const doubtfulRef = useRef(doubtful)
  const marksRef = useRef<MeasureMarks | null>(null)
  // Compases con errores al practicar.
  const errorsRef = useRef(errorMeasures)
  const errorMarksRef = useRef<MeasureMarks | null>(null)
  // Compases que explica Entender.
  const explainRef = useRef(explainMarks)
  // Lo que se dibuja: el MusicXML, o una copia sin dedos si la digitación está apagada. Los índices
  // de los `<note>` son los mismos (para elegir notas y los nombres).
  const drawXml = useMemo(() => (fingerings ? musicxml : withoutFingerings(musicxml)), [musicxml, fingerings])
  const explainMarksRef = useRef<MeasureMarks | null>(null)
  // Nombres de notas escritos en el dibujo.
  const infosRef = useRef<NoteInfo[] | null>(null)
  const noteNamesRef = useRef(noteNames)
  const namesRef = useRef<{ clear: () => void } | null>(null)
  // Distancias originales de OSMD (antes de agrandarlas para los nombres).
  const baseSpacingRef = useRef<Record<SpacingRule, number> | null>(null)

  // Guardamos los callbacks en refs para que el efecto dependa solo del MusicXML
  // y no vuelva a dibujar cada vez que el padre crea funciones nuevas.
  const onOsmdChangeRef = useRef(onOsmdChange)
  const onErrorRef = useRef(onError)
  const onSelectRef = useRef(onSelect)
  const onMeasureTapRef = useRef(onMeasureTap)
  useEffect(() => {
    onOsmdChangeRef.current = onOsmdChange
    onErrorRef.current = onError
    onSelectRef.current = onSelect
    onMeasureTapRef.current = onMeasureTap
  })

  /** Las notas del dibujo actual con su `<note>` (se calcula una vez por dibujo). */
  function mapped(): MappedNote[] {
    const osmd = osmdRef.current
    const xml = drawnXmlRef.current
    if (!osmd || xml === null) return []
    if (!mappedRef.current) {
      infosRef.current = indexNotes(parseMusicXml(xml))
      mappedRef.current = mapNotes(osmd, infosRef.current)
    }
    return mappedRef.current
  }

  /**
   * Con nombres de notas, más lugar abajo de cada pentagrama: el alto de una línea de nombres
   * (que en el celular se agranda para no bajar de 10 px; ver `drawNoteNames`) y un poco de aire.
   */
  function applySpacing(osmd: OpenSheetMusicDisplay, zoom: number) {
    const rules = osmd.EngravingRules as unknown as Record<SpacingRule, number>
    if (!baseSpacingRef.current) {
      baseSpacingRef.current = Object.fromEntries(SPACING_RULES.map((r) => [r, rules[r]])) as Record<SpacingRule, number>
    }
    const extra = noteNamesRef.current ? Math.max(1.25, 1 / zoom) * 2.3 : 0
    for (const r of SPACING_RULES) rules[r] = baseSpacingRef.current[r] + extra
  }

  /** Escribe los nombres de las notas (otra vez, después de cada `render()`). */
  function applyNames() {
    namesRef.current?.clear()
    namesRef.current = null
    const style = noteNamesRef.current
    // Mientras se corrige no se muestran (estorban para tocar las notas), pero el lugar queda.
    if (!style || editingRef.current || !osmdRef.current) return
    const notes = mapped()
    if (!infosRef.current) return
    namesRef.current = drawNoteNames(notes, infosRef.current, style, NAME_COLORS)
  }

  /** Marca la nota elegida (otra vez, después de cada `render()`). */
  function applyHighlight(scroll: boolean) {
    highlightRef.current?.clear()
    highlightRef.current = null
    const index = selectedRef.current
    if (!editingRef.current || index === null || !osmdRef.current) return
    const note = mapped().find((n) => n.index === index)
    if (!note) return
    highlightRef.current = highlightNote(note, HIGHLIGHT_COLOR)
    const rect = highlightRef.current?.rect
    if (scroll && rect) {
      // Después de que aparezca la barra de edición (cambia el scroll-padding de abajo).
      requestAnimationFrame(() =>
        requestAnimationFrame(() => rect.scrollIntoView({ block: 'nearest', inline: 'nearest' })),
      )
    }
  }

  /** Marca los compases dudosos (otra vez, después de cada `render()`). */
  function applyMarks() {
    marksRef.current?.clear()
    marksRef.current = null
    const osmd = osmdRef.current
    const container = containerRef.current
    if (!osmd || !container || doubtfulRef.current.length === 0) return
    marksRef.current = markMeasures(osmd, container, doubtfulRef.current, DOUBT_COLOR)
  }

  /** Marca los compases con errores de la práctica (otra vez, después de cada `render()`). */
  function applyErrorMarks() {
    errorMarksRef.current?.clear()
    errorMarksRef.current = null
    const osmd = osmdRef.current
    const container = containerRef.current
    if (!osmd || !container || errorsRef.current.length === 0) return
    const levels = new Map(errorsRef.current.map((e) => [e.measure, e.level]))
    errorMarksRef.current = markMeasures(
      osmd,
      container,
      [...levels.keys()],
      ERROR_COLOR,
      (measure) => ERROR_OPACITY[Math.min(3, Math.max(1, levels.get(measure) ?? 1))],
    )
  }

  /** Marca los compases que explica Entender (otra vez, después de cada `render()`). */
  function applyExplainMarks(scroll: boolean) {
    explainMarksRef.current?.clear()
    explainMarksRef.current = null
    const osmd = osmdRef.current
    const container = containerRef.current
    const marks = explainRef.current
    if (!osmd || !container || !marks || marks.measures.length === 0) return
    explainMarksRef.current = markMeasures(osmd, container, [...marks.measures], EXPLAIN_COLOR, EXPLAIN_OPACITY)
    const first = explainMarksRef.current.rects.get(Math.min(...marks.measures))
    if (scroll && first) {
      requestAnimationFrame(() => first.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smoothScroll() }))
    }
  }

  /** Dibuja con el zoom que corresponde al ancho actual. `force`: aunque no haya cambiado nada. */
  function layout(osmd: OpenSheetMusicDisplay, force: boolean) {
    const width = paperRef.current?.clientWidth ?? 0
    if (width === 0) return
    const target = Math.round(autoZoom(width) * zoomRef.current * 100) / 100
    const last = lastLayoutRef.current
    if (!force && last.width === width && last.zoom === target) return
    lastLayoutRef.current = { width, zoom: target }
    osmd.zoom = target
    applySpacing(osmd, target)
    // render() deja el cursor donde estaba (sigue andando si está sonando).
    osmd.render()
    // El dibujo es nuevo: las posiciones de las notas cambiaron y la marca se borró.
    mappedRef.current = null
    highlightRef.current = null
    marksRef.current = null
    errorMarksRef.current = null
    explainMarksRef.current = null
    namesRef.current = null
    if (osmdRef.current === osmd) {
      applyMarks()
      applyErrorMarks()
      applyExplainMarks(false)
      applyHighlight(false)
      applyNames()
    }
  }

  // Una instancia de OSMD por montaje.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const osmd = new OpenSheetMusicDisplay(container, {
      // El cambio de ancho lo maneja el ResizeObserver de abajo, que además ajusta el zoom.
      autoResize: false,
      backend: 'svg',
      followCursor: true,
      // Título y compositor van en el encabezado de la pantalla, no dentro del dibujo.
      drawTitle: false,
      drawSubtitle: false,
      drawComposer: false,
    })
    instanceRef.current = osmd
    return () => {
      instanceRef.current = null
      osmdRef.current = null
      drawnXmlRef.current = null
      mappedRef.current = null
      highlightRef.current = null
      marksRef.current = null
      errorMarksRef.current = null
      explainMarksRef.current = null
      namesRef.current = null
      infosRef.current = null
      lastLayoutRef.current = { width: 0, zoom: 0 }
      onOsmdChangeRef.current?.(null)
      try {
        osmd.dispose()
        osmd.clear()
      } catch {
        /* si la carga no había terminado, no hay nada que limpiar */
      }
      container.innerHTML = ''
    }
  }, [])

  // Cargar (o volver a cargar, después de una corrección) el MusicXML.
  useEffect(() => {
    const osmd = instanceRef.current
    if (!osmd) return
    // Con StrictMode el efecto se monta, se desmonta y se vuelve a montar:
    // `cancelled` evita que una carga ya descartada toque el estado.
    let cancelled = false
    const reload = drawnXmlRef.current !== null
    const paper = paperRef.current
    if (reload) {
      // Mientras se vuelve a dibujar, que el papel no se achique (si no, la página salta arriba).
      if (paper) paper.style.minHeight = `${paper.offsetHeight}px`
      osmdRef.current = null
      onOsmdChangeRef.current?.(null)
    } else {
      setPhase('loading')
    }

    queueRef.current = queueRef.current.then(async () => {
      if (cancelled) return
      try {
        // Título de repuesto vacío: si el MusicXML no trae título, OSMD pondría "Untitled Score"
        // y la app no usaría el nombre del archivo.
        await osmd.load(drawXml, '')
        if (cancelled) return
        // Con dedos, los números de compás solo al principio de cada renglón (como en las
        // ediciones impresas): en el medio quedaban pegados a los dedos de arriba (D-02).
        osmd.EngravingRules.RenderMeasureNumbersOnlyAtSystemStart = drawXml.includes('<fingering')
        drawnXmlRef.current = drawXml
        osmdRef.current = osmd
        layout(osmd, true)
        if (editingRef.current) osmd.cursor?.hide()
        setPhase('ready')
        onOsmdChangeRef.current?.(osmd)
      } catch (e: unknown) {
        if (cancelled) return
        console.error('OSMD no pudo dibujar la partitura', e)
        if (!reload) setPhase('error')
        onErrorRef.current?.(
          reload
            ? 'No pude dibujar la partitura con ese cambio. Lo deshice: probá con otra corrección.'
            : 'No pude dibujar la partitura: el MusicXML parece estar dañado o incompleto. Probá con otro archivo.',
        )
      } finally {
        if (paper) paper.style.minHeight = ''
      }
    })

    return () => {
      cancelled = true
    }
  }, [drawXml])

  // Zoom del usuario (+ / −).
  useEffect(() => {
    zoomRef.current = zoom
    if (osmdRef.current) layout(osmdRef.current, false)
  }, [zoom])

  // Cambio de ancho (girar el celular, achicar la ventana): redibujar con el zoom que corresponde.
  useEffect(() => {
    const paper = paperRef.current
    if (!paper) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (osmdRef.current) layout(osmdRef.current, false)
      }, 150)
    })
    observer.observe(paper)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [])

  // Modo corrección: sin el cursor del reproductor, y la nota elegida marcada.
  useEffect(() => {
    editingRef.current = editing
    selectedRef.current = selected
    const osmd = osmdRef.current
    // Si se está volviendo a cargar, la marca se pone al terminar de dibujar.
    if (!osmd) return
    if (editing) osmd.cursor?.hide()
    applyHighlight(true)
    applyNames()
  }, [editing, selected])

  // Compases dudosos: volver a marcarlos cuando cambia la lista (por ejemplo, uno revisado).
  const doubtfulKey = doubtful.join(',')
  useEffect(() => {
    doubtfulRef.current = doubtful
    if (osmdRef.current) applyMarks()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alcanza con la lista de números
  }, [doubtfulKey])

  // Compases con errores al practicar: volver a marcarlos cuando cambia la lista.
  const errorsKey = errorMeasures.map((e) => `${e.measure}:${e.level}`).join(',')
  useEffect(() => {
    errorsRef.current = errorMeasures
    if (osmdRef.current) applyErrorMarks()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alcanza con la lista de números
  }, [errorsKey])

  // Compases de Entender: volver a marcarlos con cada elección.
  const explainKey = explainMarks ? `${explainMarks.seq}|${explainMarks.measures.join(',')}` : ''
  useEffect(() => {
    explainRef.current = explainMarks
    if (osmdRef.current) applyExplainMarks(explainMarks?.scroll ?? false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alcanza con la elección
  }, [explainKey])

  // Nombres de notas: prender, apagar o cambiar Do Re Mi / C D E.
  // Prender o apagar cambia el lugar entre pentagramas: se vuelve a dibujar; cambiar el idioma, no.
  const namesOn = noteNames !== null
  const namesOnRef = useRef(namesOn)
  useEffect(() => {
    noteNamesRef.current = noteNames
    // Al prender o apagar, el efecto de abajo vuelve a dibujar todo (y los nombres): no dos veces.
    if (namesOnRef.current !== namesOn) return
    if (osmdRef.current) applyNames()
  }, [noteNames, namesOn])
  useEffect(() => {
    namesOnRef.current = namesOn
    if (osmdRef.current) layout(osmdRef.current, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al prender o apagar
  }, [namesOn])

  function handleTap(e: MouseEvent<HTMLDivElement>) {
    if (!osmdRef.current) return
    const target = e.target as Element
    const svg = target.closest('svg') ?? containerRef.current?.querySelector('svg')
    if (!svg) return
    if (!editingRef.current) {
      // Fuera de Corregir: tocar un compás elige desde dónde reproducir.
      const container = containerRef.current
      const measure = container ? measureAt(osmdRef.current, container, svg, e.clientX, e.clientY) : null
      if (measure !== null) onMeasureTapRef.current?.(measure)
      return
    }
    const near = notesNear(mapped(), svg, e.clientX, e.clientY, TAP_RADIUS)
    if (near.length === 0) {
      onSelectRef.current?.(null, 0)
      return
    }
    // Notas en el mismo lugar (dos voces en la misma cabeza): tocando otra vez se pasa a la siguiente.
    const best = near[0].note
    const same = near
      .map((c) => c.note)
      .filter((n) => Math.abs(n.x - best.x) < 0.3 && Math.abs(n.y - best.y) < 0.3)
      .sort((a, b) => a.index - b.index)
    const current = same.findIndex((n) => n.index === selectedRef.current)
    const next = current >= 0 ? same[(current + 1) % same.length] : best
    onSelectRef.current?.(next.index, same.length)
  }

  return (
    <div className="score" aria-busy={phase === 'loading'}>
      {phase === 'loading' && (
        <p className="score-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          Dibujando la partitura…
        </p>
      )}
      <div
        className={`score-paper${editing ? ' is-editing' : ''}`}
        ref={paperRef}
        hidden={phase === 'error'}
        onClick={editing || onMeasureTap ? handleTap : undefined}
      >
        <div ref={containerRef} />
      </div>
    </div>
  )
}
