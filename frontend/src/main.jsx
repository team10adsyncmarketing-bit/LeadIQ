import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { installApiFetchInterceptor } from './lib/api.js'
import App from './App.jsx'

installApiFetchInterceptor();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
