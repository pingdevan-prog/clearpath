import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { applyTheme, followDevice } from './lib/theme'

applyTheme()
followDevice()

createRoot(document.getElementById('root')).render(<App />)
