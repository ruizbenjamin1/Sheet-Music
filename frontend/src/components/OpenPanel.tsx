import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { CameraIcon, CloseIcon, CodeFileIcon, FileIcon, PlayIcon, PlusIcon } from './icons'

export const MAX_UPLOAD_MB = 20
const SCAN_ACCEPT = 'application/pdf,.pdf,image/png,image/jpeg,image/webp'
const XML_ACCEPT = '.musicxml,.xml,application/vnd.recordare.musicxml+xml,application/xml,text/xml'

export type OpenActions = {
  /** Foto o PDF para leer (con la lectura del servidor). */
  onScan: (file: File) => void
  /** MusicXML para abrir directo. */
  onMusicXml: (file: File) => void
  onSample: () => void
  handwritten: boolean
  onHandwrittenChange: (on: boolean) => void
  /** Pantalla táctil: "Sacar una foto" es lo principal. */
  touch: boolean
  /** El servidor de lectura no responde. */
  backendDown: boolean
}

/** Si un archivo soltado es un MusicXML (por la extensión) y no una foto o un PDF. */
function isXmlFile(file: File): boolean {
  return /\.(musicxml|xml|mxl)$/i.test(file.name)
}

/**
 * "Abrir una partitura" (D-06): todas las formas de traer una, ordenadas. Lo principal arriba
 * (sacar una foto en el celular; elegir o soltar un archivo en la compu), el interruptor de
 * manuscrita justo abajo (porque cambia cómo se lee), y después MusicXML y el ejemplo.
 */
export default function OpenPanel({
  onScan,
  onMusicXml,
  onSample,
  handwritten,
  onHandwrittenChange,
  touch,
  backendDown,
  titleId = 'open-title',
  heading = true,
  className = '',
}: OpenActions & { titleId?: string; heading?: boolean; className?: string }) {
  const [dragging, setDragging] = useState(false)
  const pick = (handler: (file: File) => void) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // para poder elegir el mismo archivo otra vez
    if (file) handler(file)
  }
  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    if (isXmlFile(file)) onMusicXml(file)
    else onScan(file)
  }
  return (
    <section
      className={`open-panel${dragging ? ' is-dragging' : ''}${className ? ` ${className}` : ''}`}
      aria-labelledby={heading ? titleId : undefined}
      aria-label={heading ? undefined : 'Abrir una partitura'}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={onDrop}
    >
      {heading && (
        <header className="open-head">
          <h2 id={titleId}>Abrir una partitura</h2>
          <p>De una foto, un PDF o un MusicXML.</p>
        </header>
      )}
      {backendDown && (
        <p className="alert alert-warn" role="status">
          Ahora no se pueden leer fotos ni PDF: el servidor no responde. Probá más tarde, o abrí un MusicXML o el ejemplo.
        </p>
      )}
      <div className="open-main">
        {touch && (
          <label className="btn btn-primary btn-xl">
            <input type="file" className="visually-hidden" accept="image/*" capture="environment" onChange={pick(onScan)} />
            <CameraIcon />
            Sacar una foto
          </label>
        )}
        <label className={touch ? 'btn btn-secondary btn-lg' : 'open-drop'}>
          <input type="file" className="visually-hidden" accept={SCAN_ACCEPT} onChange={pick(onScan)} />
          {touch ? (
            <>
              <FileIcon />
              Elegir foto o PDF
            </>
          ) : (
            <>
              <span className="open-drop-icon" aria-hidden="true">
                <FileIcon />
              </span>
              <span className="open-drop-text">
                <strong>{dragging ? 'Soltala acá' : 'Elegir una foto o un PDF'}</strong>
                <small>o arrastralo hasta acá · hasta {MAX_UPLOAD_MB} MB y 10 páginas</small>
              </span>
            </>
          )}
        </label>
        {touch && <p className="open-fineprint">Hasta {MAX_UPLOAD_MB} MB y 10 páginas.</p>}
      </div>
      <label className="hand-switch">
        <input type="checkbox" role="switch" checked={handwritten} onChange={(e) => onHandwrittenChange(e.target.checked)} />
        <span className="hand-switch-text">
          <strong>Está escrita a mano</strong>
          <small>
            {handwritten
              ? 'Tarda más (varios minutos por página) y se equivoca más: revisá los compases marcados como dudosos.'
              : 'Prendelo si no es una partitura impresa.'}
          </small>
        </span>
      </label>
      <div className="open-more">
        <label className="open-tile">
          <input type="file" className="visually-hidden" accept={XML_ACCEPT} onChange={pick(onMusicXml)} />
          <span className="open-tile-icon" aria-hidden="true">
            <CodeFileIcon />
          </span>
          <span className="open-tile-text">
            <strong>Abrir MusicXML</strong>
            <small>De MuseScore u otro editor</small>
          </span>
        </label>
        <button type="button" className="open-tile" onClick={onSample}>
          <span className="open-tile-icon" aria-hidden="true">
            <PlayIcon />
          </span>
          <span className="open-tile-text">
            <strong>Probar un ejemplo</strong>
            <small>Oda a la alegría</small>
          </span>
        </button>
      </div>
    </section>
  )
}

/** El mismo panel en una hoja (desde la barra lateral o Mis partituras). Se cierra con Esc o tocando afuera. */
/**
 * "Abrir una partitura" compacto, para el tablero del inicio en el celular (D-06): un botón que
 * abre la hoja con todas las formas y, en pantallas táctiles, la cámara directo.
 */
export function OpenQuick({
  onScan,
  touch,
  backendDown,
  onOpenSheet,
  className = '',
}: Pick<OpenActions, 'onScan' | 'touch' | 'backendDown'> & { onOpenSheet: () => void; className?: string }) {
  const camera = touch && !backendDown
  return (
    <section className={`open-quick${className ? ` ${className}` : ''}`} aria-label="Abrir una partitura">
      <div className="open-quick-row">
        <button type="button" className="btn btn-primary btn-lg open-quick-main" onClick={onOpenSheet} aria-haspopup="dialog">
          <PlusIcon />
          Abrir partitura
        </button>
        {camera && (
          <label className="btn btn-secondary btn-lg open-quick-camera" aria-label="Sacar una foto">
            <input
              type="file"
              className="visually-hidden"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) onScan(file)
              }}
            />
            <CameraIcon />
          </label>
        )}
      </div>
      {backendDown && (
        <p className="open-quick-note" role="status">
          El servidor de lectura no responde: por ahora podés abrir un MusicXML o el ejemplo.
        </p>
      )}
    </section>
  )
}

export function OpenSheet({ onClose, ...actions }: OpenActions & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [onClose])
  return (
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-open-title" tabIndex={-1} ref={ref}>
        <div className="sheet-head">
          <h2 id="sheet-open-title">Abrir una partitura</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
            <CloseIcon />
          </button>
        </div>
        <OpenPanel {...actions} heading={false} />
      </div>
    </div>
  )
}
