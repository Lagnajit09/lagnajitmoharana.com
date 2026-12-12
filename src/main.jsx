import React from 'react'
import { hydrateRoot, createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import App from './App.jsx'
import './index.css'

const container = document.getElementById('root')
const app = (
  <React.StrictMode>
    <HelmetProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </HelmetProvider>
  </React.StrictMode>
)

// Hydrate only prerendered HTML that was rendered for this URL:
// - in dev, the root holds just the <!--ssr-body--> placeholder comment, which
//   hasChildNodes() counts, so React used to "hydrate" an empty page and fail;
// - in production, Firebase serves the home page's HTML for any path that
//   wasn't prerendered (an unknown slug, a typo), which can't hydrate as that
//   route. Both cases render fresh on the client instead.
const normalize = (path) => {
  let p = path
  try {
    p = decodeURI(p)
  } catch {
    // keep the raw path if it isn't valid percent-encoding
  }
  return p.length > 1 ? p.replace(/\/+$/, '') : p
}
const ssrPath = container.dataset.ssrPath

if (
  container.firstElementChild &&
  ssrPath !== undefined &&
  normalize(ssrPath) === normalize(window.location.pathname)
) {
  hydrateRoot(container, app)
} else {
  container.textContent = ''
  createRoot(container).render(app)
}
