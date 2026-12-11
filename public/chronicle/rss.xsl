<?xml version="1.0" encoding="UTF-8"?>
<!--
  Chronicle feed stylesheet: turns /chronicle/rss.xml into a readable page when
  someone opens the feed in a browser. Feed readers ignore it.

  Browsers without native XSLT (Chrome 158+) run it through the xslt-polyfill
  <script> at the top of rss.xml. Kept to plain XSLT 1.0, and entry bodies come
  from the plain-text <chronicle:excerpt> rather than the HTML <description>,
  because Firefox can't emit unescaped HTML from XSLT.
-->
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:atom="http://www.w3.org/2005/Atom"
  xmlns:chronicle="https://lagnajitmoharana.web.app/chronicle/ns"
  exclude-result-prefixes="atom chronicle">

  <xsl:output method="html" encoding="UTF-8" indent="yes" doctype-system="about:legacy-compat" />

  <xsl:template match="/">
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>RSS feed · <xsl:value-of select="/rss/channel/title" /></title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&amp;family=JetBrains+Mono:wght@500;600&amp;family=Playfair+Display:ital,wght@0,700;0,900;1,700&amp;display=swap" />
        <style>
          :root {
            --bg: #fcf9f8; --surface: #ffffff; --fg: #141313; --muted: #4a4644; --subtle: #7a736f;
            --border: #141313; --border-soft: #d6d0cc; --accent: #ff6b35; --accent-deep: #c84216; --shadow: #141313;
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --bg: #121110; --surface: #1c1a19; --fg: #f5f0ec; --muted: #b0a8a2; --subtle: #807872;
              --border: #f5f0ec; --border-soft: #3a3633; --accent: #ff7a47; --accent-deep: #ff8a5c; --shadow: #f5f0ec;
            }
          }
          * { box-sizing: border-box; }
          html { color-scheme: light dark; }
          body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 "Inter", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
          a { color: inherit; }
          .wrap { max-width: 46rem; margin: 0 auto; padding: 3.5rem 1rem 4rem; }
          @media (min-width: 640px) { .wrap { padding: 5rem 2rem 5rem; } }
          .mono { font-family: "JetBrains Mono", ui-monospace, monospace; }
          .eyebrow { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: .7rem; font-weight: 600; letter-spacing: .22em; text-transform: uppercase; color: var(--accent-deep); margin: 0; }
          h1 { font: 900 clamp(2.4rem, 7vw, 3.6rem)/1.02 "Playfair Display", Georgia, serif; letter-spacing: -.02em; margin: .9rem 0 0; }
          h1 em { font-weight: 700; color: var(--accent-deep); }
          .lede { color: var(--muted); font-size: 1.08rem; margin: 1rem 0 0; max-width: 36rem; }
          .howto { margin: 2.25rem 0 0; padding: 1.1rem 1.25rem; background: var(--surface); border: 1px solid var(--border); box-shadow: 4px 4px 0 0 var(--shadow); }
          .howto h2 { font: 600 .72rem/1.4 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .14em; text-transform: uppercase; margin: 0; color: var(--fg); }
          .howto p { margin: .5rem 0 0; color: var(--muted); font-size: .95rem; }
          .url { display: block; margin-top: .85rem; padding: .6rem .75rem; border: 1px solid var(--border-soft); background: var(--bg); font: 500 .82rem/1.4 "JetBrains Mono", ui-monospace, monospace; color: var(--accent-deep); overflow-wrap: anywhere; user-select: all; }
          .links { display: flex; flex-wrap: wrap; gap: .75rem 1.75rem; margin: 1.5rem 0 0; }
          .back { display: inline-flex; gap: .4rem; font: 600 .78rem/1 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .1em; text-transform: uppercase; text-decoration: none; color: var(--muted); }
          .back:hover { color: var(--fg); }
          .section { display: flex; align-items: center; gap: 1rem; margin: 3.5rem 0 1.5rem; }
          .section h2 { margin: 0; font: 600 .72rem/1 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .18em; text-transform: uppercase; white-space: nowrap; }
          .section .rule { flex: 1; height: 1px; background: var(--border-soft); }
          .section .count { font: 500 .7rem/1 "JetBrains Mono", ui-monospace, monospace; color: var(--subtle); letter-spacing: .1em; text-transform: uppercase; }
          ol { list-style: none; margin: 0; padding: 0; }
          li { display: grid; gap: .35rem; padding: 1.4rem 0; border-top: 1px solid var(--border-soft); }
          li:last-child { border-bottom: 1px solid var(--border-soft); }
          @media (min-width: 640px) { li { grid-template-columns: 7rem 1fr; gap: 1.5rem; } }
          time { font: 500 .72rem/1.9 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .12em; text-transform: uppercase; color: var(--subtle); }
          li h3 { margin: 0; font: 700 1.3rem/1.3 "Playfair Display", Georgia, serif; }
          li h3 a { text-decoration: none; }
          li h3 a:hover { color: var(--accent-deep); }
          .excerpt { margin: .45rem 0 0; color: var(--muted); font-size: .95rem; }
          .tags { margin: .55rem 0 0; display: flex; flex-wrap: wrap; gap: .2rem .8rem; font: 500 .68rem/1.6 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .08em; text-transform: uppercase; color: var(--subtle); }
          .empty { color: var(--muted); padding: 1.5rem 0; border-top: 1px solid var(--border-soft); }
          footer { margin-top: 3rem; font: 500 .72rem/1.6 "JetBrains Mono", ui-monospace, monospace; color: var(--subtle); }
          footer a { color: var(--muted); }
          a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        </style>
      </head>
      <body>
        <main class="wrap">
          <p class="eyebrow">RSS feed</p>
          <h1>Chronicle<em>.</em></h1>
          <p class="lede"><xsl:value-of select="/rss/channel/description" /></p>

          <section class="howto" aria-labelledby="howto-title">
            <h2 id="howto-title">This page is a feed</h2>
            <p>Copy this address into a feed reader — Feedly, Inoreader or NetNewsWire — to get new entries as soon as they're posted.</p>
            <code class="url"><xsl:value-of select="/rss/channel/atom:link[@rel='self']/@href" /></code>
          </section>

          <p class="links">
            <a class="back" href="{/rss/channel/link}/feed">How to subscribe →</a>
            <a class="back" href="{/rss/channel/link}">Read the Chronicle on the site →</a>
          </p>

          <div class="section">
            <h2>Latest entries</h2>
            <span class="rule"></span>
            <span class="count"><xsl:value-of select="count(/rss/channel/item)" /> shown</span>
          </div>

          <xsl:choose>
            <xsl:when test="/rss/channel/item">
              <ol>
                <xsl:apply-templates select="/rss/channel/item" />
              </ol>
            </xsl:when>
            <xsl:otherwise>
              <p class="empty">No entries yet — the first one is on its way.</p>
            </xsl:otherwise>
          </xsl:choose>

          <footer>
            © Lagnajit Moharana · <a href="https://lagnajitmoharana.web.app/">lagnajitmoharana.web.app</a>
          </footer>
        </main>
      </body>
    </html>
  </xsl:template>

  <xsl:template match="item">
    <li>
      <!-- pubDate is RFC 822: "Sun, 06 Dec 2026 00:00:00 GMT" → "06 Dec 2026" -->
      <time datetime="{pubDate}"><xsl:value-of select="substring(pubDate, 6, 11)" /></time>
      <div>
        <h3><a href="{link}"><xsl:value-of select="title" /></a></h3>
        <xsl:if test="chronicle:excerpt != ''">
          <p class="excerpt"><xsl:value-of select="chronicle:excerpt" /></p>
        </xsl:if>
        <xsl:if test="category">
          <p class="tags">
            <xsl:for-each select="category">
              <span>#<xsl:value-of select="." /></span>
            </xsl:for-each>
          </p>
        </xsl:if>
      </div>
    </li>
  </xsl:template>
</xsl:stylesheet>
