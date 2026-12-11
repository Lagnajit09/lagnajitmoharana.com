import { renderToString, renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import { HelmetProvider } from 'react-helmet-async'
import App from './App.jsx'
import {
  getChronicleRoutes,
  getChronicleEntries,
  getChronicleWarnings,
  getChronicleRelease,
  getChronicleStats,
} from './lib/chronicle'
import ChronicleMarkdown from './components/chronicle/ChronicleMarkdown.jsx'

export function render(url) {
  const helmetContext = {}
  const html = renderToString(
    <HelmetProvider context={helmetContext}>
      <StaticRouter location={url}>
        <App />
      </StaticRouter>
    </HelmetProvider>
  )
  const { helmet } = helmetContext
  return { html, helmet }
}

export { getChronicleRoutes, getChronicleWarnings, getChronicleRelease, getChronicleStats }

/** Latest Chronicle entries with their bodies rendered to HTML, for rss.xml. */
export function getChronicleFeed(limit = 50) {
  return getChronicleEntries()
    .slice(0, limit)
    .map((e) => ({
      title: e.title,
      date: e.date,
      url: e.url,
      tags: e.tags,
      excerpt: e.excerpt,
      html: renderToStaticMarkup(<ChronicleMarkdown source={e.body} dir={e.dir} zoom={false} />),
    }))
}
