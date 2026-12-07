import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'

const snapshot=document.getElementById('public-catalog')?.textContent;
const content=snapshot?JSON.parse(snapshot):{};
createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <BrowserRouter>
            <App content={content} />
        </BrowserRouter>
    </StrictMode>,
)
