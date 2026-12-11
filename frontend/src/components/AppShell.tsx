import type { ReactNode } from 'react'
import { routeHref, type TabName } from '../lib/router'
import { CompassIcon, HomeIcon, PlusIcon, ProgressIcon, ShelfIcon } from './icons'

const ITEMS: { name: TabName; label: string; icon: () => ReactNode }[] = [
  { name: 'inicio', label: 'Inicio', icon: HomeIcon },
  { name: 'descubrir', label: 'Descubrir', icon: CompassIcon },
  { name: 'mis-partituras', label: 'Mis partituras', icon: ShelfIcon },
  { name: 'progreso', label: 'Progreso', icon: ProgressIcon },
]

/**
 * Estructura de la app (D-06): la navegación persistente y el contenido de la sección. En el
 * celular, una barra de pestañas abajo (al alcance del pulgar); desde 1024 px, una barra lateral
 * con la marca y "Abrir partitura". Es el mismo `<nav>`: cambia de forma con CSS.
 */
export default function AppShell({
  tab,
  onNavigate,
  onOpen,
  children,
}: {
  tab: TabName
  onNavigate: (tab: TabName) => void
  /** "Abrir partitura" de la barra lateral. */
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <div className="shell">
      {/* Para teclado y lectores de pantalla: saltea la navegación. Se ve solo con foco. */}
      <a
        className="skip-link"
        href="#contenido"
        onClick={(e) => {
          // Sin cambiar el hash (las rutas viven ahí): el foco va directo al contenido.
          e.preventDefault()
          document.getElementById('contenido')?.focus()
        }}
      >
        Saltar al contenido
      </a>
      <nav className="nav" aria-label="Secciones">
        <a
          className="nav-brand"
          href={routeHref({ name: 'inicio' })}
          onClick={(e) => {
            e.preventDefault()
            onNavigate('inicio')
          }}
        >
          <img src="/favicon.svg" alt="" width={32} height={32} />
          {/* Nombre provisional (D-01): ver docs/diseno.md. */}
          <span>Pauta</span>
        </a>
        <button type="button" className="btn btn-primary nav-open" onClick={onOpen}>
          <PlusIcon />
          Abrir partitura
        </button>
        <ul className="nav-list">
          {ITEMS.map(({ name, label, icon: Icon }) => (
            <li key={name}>
              <a
                href={routeHref({ name })}
                className="nav-item"
                aria-current={tab === name ? 'page' : undefined}
                onClick={(e) => {
                  // Que el navegador no salte solo: la app decide (transición y scroll).
                  e.preventDefault()
                  onNavigate(name)
                }}
              >
                <span className="nav-icon">
                  <Icon />
                </span>
                <span className="nav-label">{label}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="shell-main" id="contenido" tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
