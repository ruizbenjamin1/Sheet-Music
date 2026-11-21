// Descargar el MusicXML corregido (E2-05).
import { musicXmlFilename } from './library'

const MIME = 'application/vnd.recordare.musicxml+xml'

export type DownloadResult = 'shared' | 'downloaded' | 'cancelled'

/**
 * En el celular (pantalla táctil) abre la hoja de compartir con el archivo, si el navegador
 * deja compartir archivos (iPhone: "Guardar en Archivos", mandarlo por WhatsApp, etc.).
 * Si no, o en la compu (ahí compartir abriría un diálogo en vez de bajarlo), lo descarga con un link.
 */
export async function downloadMusicXml(xml: string, title: string): Promise<DownloadResult> {
  const name = musicXmlFilename(title)
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  if (coarse && typeof navigator.share === 'function' && typeof File === 'function') {
    const file = new File([xml], name, { type: MIME })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title })
        return 'shared'
      } catch (e) {
        // Cerró la hoja de compartir: no hacer nada más.
        if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
        // Otro error (por ejemplo, permiso): probar con la descarga común.
      }
    }
  }
  const url = URL.createObjectURL(new Blob([xml], { type: MIME }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Darle tiempo al navegador a empezar la descarga antes de liberar el archivo.
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return 'downloaded'
}
