import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Tipografías propias (OFL, servidas desde la app; solo latín y los pesos que se usan). Ver docs/diseno.md.
import '@fontsource/atkinson-hyperlegible-next/latin-400.css'
import '@fontsource/atkinson-hyperlegible-next/latin-600.css'
import '@fontsource/atkinson-hyperlegible-next/latin-700.css'
import '@fontsource/fraunces/latin-600.css'
import './index.css'
import './shell.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
