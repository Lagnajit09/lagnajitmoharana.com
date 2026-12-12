/**
 * prerender.mjs
 *
 * Runs after `vite build` (client) + `vite build --ssr src/entry-server.jsx`
 * (server). Reads dist/index.html as the shell template and renders each
 * route to its own static HTML file so every crawler that visits /projects
 * or /blogs gets full HTML — correct title, meta, OG tags, JSON-LD, and
 * server-rendered React content — without executing JavaScript.
 *
 * Output:
 *   dist/index.html            ← overwritten with / HTML
 *   dist/projects/index.html   ← /projects HTML
 *   dist/blogs/index.html      ← /blogs HTML
 *   dist/<slug>/index.html     ← each blog post
 *   dist/chronicle/…           ← Chronicle index, month pages, write-ups, rss.xml
 *   dist/chronicle/release.json ← which Chronicle release this build contains
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, copyFileSync } from 'fs'
import { resolve, dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SITE = 'https://lagnajitmoharana.web.app'

/**
 * Read intrinsic dimensions straight from an image file's header bytes
 * (PNG / JPEG / WebP). Used to emit og:image:width/height so social crawlers —
 * LinkedIn and Facebook especially — render the preview on the first scrape.
 */
function readImageSize(file) {
  const buf = readFileSync(file)
  // PNG: 8-byte signature, then IHDR with width/height as big-endian uint32
  if (buf.length >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), type: 'image/png' }
  }
  // JPEG: scan for a Start-Of-Frame marker
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let off = 2
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) { off++; continue }
      const marker = buf[off + 1]
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7), type: 'image/jpeg' }
      }
      off += 2 + buf.readUInt16BE(off + 2)
    }
  }
  // WebP (VP8 / VP8L / VP8X)
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const fmt = buf.toString('ascii', 12, 16)
    if (fmt === 'VP8 ') {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, type: 'image/webp' }
    }
    if (fmt === 'VP8L') {
      const b = buf.subarray(21)
      return {
        width: 1 + (((b[1] & 0x3f) << 8) | b[0]),
        height: 1 + (((b[3] & 0x0f) << 10) | (b[2] << 2) | ((b[1] & 0xc0) >> 6)),
        type: 'image/webp',
      }
    }
    if (fmt === 'VP8X') {
      return {
        width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
        type: 'image/webp',
      }
    }
  }
  return null
}

// Dimensions of the og:image a given route advertises: a post's cover, or the
// site-wide og-image.png for everything else.
function ogImageSizeForRoute(url) {
  try {
    const slug = url.replace(/^\//, '')
    const postDir = resolve(__dirname, 'src/content/posts', slug)
    if (slug && existsSync(join(postDir, 'index.md'))) {
      const md = readFileSync(join(postDir, 'index.md'), 'utf-8')
      const frontmatter = md.split(/^---\s*$/m)[1] || ''
      const cover = /^\s*cover:\s*(.+)\s*$/m.exec(frontmatter)?.[1]?.trim().replace(/^['"]|['"]$/g, '')
      if (cover && existsSync(join(postDir, cover))) return readImageSize(join(postDir, cover))
      return null
    }
    const og = resolve(__dirname, 'public/og-image.png')
    return existsSync(og) ? readImageSize(og) : null
  } catch {
    return null
  }
}

// Discover self-hosted blog posts: each folder in src/content/posts/ is a
// route at /<folder-name>, so every post gets its own static HTML file.
function discoverPostRoutes() {
  try {
    const dir = resolve(__dirname, 'src/content/posts')
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => `/${e.name}`)
  } catch {
    return []
  }
}

async function prerender() {
  const template = readFileSync(resolve(__dirname, 'dist/index.html'), 'utf-8')

  // The SSR build outputs to dist/server/ to avoid clearing dist/index.html
  const { render, getChronicleRoutes, getChronicleFeed, getChronicleWarnings, getChronicleRelease, getChronicleStats } =
    await import('./dist/server/entry-server.js')

  // Chronicle routes come from the SSR bundle, which already holds the parsed
  // content (wherever CHRONICLE_DIR pointed at build time).
  const chronicleRoutes = getChronicleRoutes()
  const routes = ['/', '/projects', '/blogs', ...discoverPostRoutes(), ...chronicleRoutes.map((r) => r.url)]

  for (const w of getChronicleWarnings()) {
    console.warn(`  ⚠ Chronicle ${w.file}${w.line ? `:${w.line}` : ''} — ${w.message}`)
  }

  for (const url of routes) {
    const { html: appHtml, helmet } = render(url)

    // Collect head tags from react-helmet-async
    let headTags = ''
    if (helmet) {
      headTags = [
        helmet.title?.toString() ?? '',
        helmet.priority?.toString() ?? '',
        helmet.meta?.toString() ?? '',
        helmet.link?.toString() ?? '',
        helmet.script?.toString() ?? '',
      ]
        .filter(Boolean)
        .join('\n    ')
    }

    // Emit og:image:width/height from the actual image so previews render on
    // the first scrape. (secure_url/type/alt are already set via react-helmet.)
    const size = ogImageSizeForRoute(url)
    if (size && !headTags.includes('og:image:width')) {
      headTags += `\n    <meta property="og:image:width" content="${size.width}" />` +
        `\n    <meta property="og:image:height" content="${size.height}" />`
    }

    // data-ssr-path records which route this HTML was rendered for. Firebase's
    // catch-all rewrite serves the home page's HTML for any path that wasn't
    // prerendered, and main.jsx only hydrates when the path matches.
    const ssrPath = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
    const html = template
      .replace('<!--ssr-head-->', headTags)
      .replace('<div id="root">', `<div id="root" data-ssr-path="${ssrPath}">`)
      .replace('<!--ssr-body-->', appHtml)

    let outPath
    if (url === '/') {
      outPath = resolve(__dirname, 'dist/index.html')
    } else {
      const dir = resolve(__dirname, `dist${url}`)
      mkdirSync(dir, { recursive: true })
      outPath = resolve(dir, 'index.html')
    }

    writeFileSync(outPath, html)
    console.log(`  Prerendered ${url.padEnd(12)} → ${outPath.replace(__dirname, '.').replace(/\\/g, '/')}`)
  }

  const feed = getChronicleFeed()
  writeChronicleFeed(feed)
  writeChronicleRelease(getChronicleRelease(), getChronicleStats())
  writeSitemap(routes, chronicleRoutes, feed.length > 0)
  console.log('\nPrerender complete.')
}

/**
 * dist/chronicle/release.json — which Chronicle release this build contains.
 * Written on every build (release: null when there is none), so the live site
 * always says what it serves. CI reads it on code pushes to keep the same
 * release, and `chronicle deploy` reads it to confirm a deploy went live.
 * firebase.json serves it with Cache-Control: no-cache.
 */
function writeChronicleRelease(release, stats) {
  mkdirSync(resolve(__dirname, 'dist/chronicle'), { recursive: true })
  const info = {
    schema: 1,
    release: release?.release ?? null,
    // Entries built without a published release (a local vault build) — CI
    // refuses to treat such a site as "nothing deployed".
    source: release ? 'release' : stats.entries > 0 ? 'local' : 'none',
    content_hash: release?.content_hash ?? null,
    release_created_at: release?.created_at ?? null,
    entries: stats.entries,
    last_entry: stats.last,
    commit: process.env.GITHUB_SHA || null,
    run_id: process.env.GITHUB_RUN_ID || null,
    built_at: new Date().toISOString(),
  }
  writeFileSync(resolve(__dirname, 'dist/chronicle/release.json'), `${JSON.stringify(info, null, 2)}\n`)
  console.log(`  Release     → ./dist/chronicle/release.json (${info.release ?? `no release, ${info.source}`})`)
}

/**
 * Generate dist/sitemap.xml from the same route list we just rendered, plus any
 * PDFs in public/. Generated rather than hand-maintained so it cannot go stale
 * when a post is added or renamed.
 */
function writeSitemap(routes, chronicleRoutes, hasChronicle) {
  const today = new Date().toISOString().slice(0, 10)
  const chronicleByUrl = new Map(chronicleRoutes.map((r) => [r.url, r]))

  const entries = routes.flatMap((url) => {
    const chronicle = chronicleByUrl.get(url)
    if (chronicle) {
      // An empty Chronicle is a thin page — keep it out of the index until it has entries.
      if (!hasChronicle) return []
      return [{
        loc: `${SITE}${url}`,
        lastmod: chronicle.lastmod,
        changefreq: chronicle.kind === 'index' ? 'weekly' : chronicle.kind === 'note' ? 'yearly' : 'monthly',
        priority: chronicle.kind === 'index' ? '0.8' : chronicle.kind === 'feed' ? '0.5' : '0.6',
      }]
    }

    const slug = url.replace(/^\//, '')
    const isPost = slug && existsSync(resolve(__dirname, 'src/content/posts', slug, 'index.md'))
    let lastmod = today
    if (isPost) {
      const md = readFileSync(resolve(__dirname, 'src/content/posts', slug, 'index.md'), 'utf-8')
      const frontmatter = md.split(/^---\s*$/m)[1] || ''
      const date = /^\s*date:\s*(\d{4}-\d{2}-\d{2})/m.exec(frontmatter)?.[1]
      if (date) lastmod = date
    }
    return [{
      loc: `${SITE}${url}`,
      lastmod,
      changefreq: isPost ? 'yearly' : 'monthly',
      priority: url === '/' ? '1.0' : isPost ? '0.7' : '0.8',
    }]
  })

  // Downloadable documents are indexable too.
  try {
    for (const f of readdirSync(resolve(__dirname, 'public'))) {
      if (f.toLowerCase().endsWith('.pdf')) {
        entries.push({ loc: `${SITE}/${f}`, lastmod: today, changefreq: 'yearly', priority: '0.5' })
      }
    }
  } catch {
    /* no public dir */
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (e) =>
        `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n` +
        `    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
    ),
    '</urlset>',
    '',
  ].join('\n')

  writeFileSync(resolve(__dirname, 'dist/sitemap.xml'), xml)
  console.log(`  Sitemap     → ./dist/sitemap.xml (${entries.length} urls)`)
}

/**
 * dist/chronicle/rss.xml — RSS 2.0 feed of the latest Chronicle entries, with
 * each entry's full HTML. Root-relative links/images are made absolute so feed
 * readers can load them.
 *
 * Opened in a browser, public/chronicle/rss.xsl renders it as a page. Chrome
 * 158+ has no native XSLT, so the feed also carries Google's xslt-polyfill
 * (copied next to it: it must be same-origin). The script element has to be a
 * direct child of <rss> in the XHTML namespace; feed readers ignore it.
 */
function writeChronicleFeed(items) {
  mkdirSync(resolve(__dirname, 'dist/chronicle'), { recursive: true })
  const polyfillSrc = resolve(__dirname, 'node_modules/xslt-polyfill/xslt-polyfill.min.js')
  const hasPolyfill = existsSync(polyfillSrc)
  if (hasPolyfill) copyFileSync(polyfillSrc, resolve(__dirname, 'dist/chronicle/xslt-polyfill.min.js'))
  else console.warn('  ⚠ xslt-polyfill not installed — rss.xml will only be styled in browsers with native XSLT')

  const esc = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const cdata = (s) => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`
  const absolute = (html) => html.replace(/(src|href)="\/(?!\/)/g, `$1="${SITE}/`)
  const pubDate = (d) => new Date(`${d}T00:00:00Z`).toUTCString()

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?xml-stylesheet href="/chronicle/rss.xsl" type="text/xsl"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:chronicle="https://lagnajitmoharana.web.app/chronicle/ns">',
    hasPolyfill
      ? '  <script src="/chronicle/xslt-polyfill.min.js" xmlns="http://www.w3.org/1999/xhtml"></script>'
      : '',
    '  <channel>',
    '    <title>Chronicle — Lagnajit Moharana</title>',
    `    <link>${SITE}/chronicle</link>`,
    '    <description>A running log of what Lagnajit Moharana is learning — short notes on ML, LLMs, systems and infrastructure.</description>',
    '    <language>en</language>',
    `    <atom:link href="${SITE}/chronicle/rss.xml" rel="self" type="application/rss+xml" />`,
    items.length ? `    <lastBuildDate>${pubDate(items[0].date)}</lastBuildDate>` : '',
    ...items.map((item) =>
      [
        '    <item>',
        `      <title>${esc(item.title)}</title>`,
        `      <link>${SITE}${esc(item.url)}</link>`,
        `      <guid isPermaLink="true">${SITE}${esc(item.url)}</guid>`,
        `      <pubDate>${pubDate(item.date)}</pubDate>`,
        ...item.tags.map((t) => `      <category>${esc(t)}</category>`),
        `      <chronicle:excerpt>${esc(item.excerpt || '')}</chronicle:excerpt>`,
        `      <description>${cdata(absolute(item.html))}</description>`,
        '    </item>',
      ].join('\n')
    ),
    '  </channel>',
    '</rss>',
    '',
  ]
    .filter((line) => line !== '')
    .join('\n')

  writeFileSync(resolve(__dirname, 'dist/chronicle/rss.xml'), `${xml}\n`)
  console.log(`  RSS         → ./dist/chronicle/rss.xml (${items.length} entries)`)
}

prerender().catch((err) => {
  console.error('Prerender failed:', err)
  process.exit(1)
})
