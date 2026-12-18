import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import PasswordGate from '@/components/PasswordGate'
import { StoreProvider } from '@/lib/store'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <StoreProvider>
        <PasswordGate>
          <App />
        </PasswordGate>
      </StoreProvider>
    </HashRouter>
  </StrictMode>,
)
