# Chronicle — writing guide

The Chronicle (`/chronicle`) is a running log of what I learn. Entries are written
in Obsidian and rendered by the portfolio at build time.

## Where things live

```
D:/notes/vault/                 ← Obsidian vault (private second brain)
├── .obsidian/                  ← Obsidian settings
├── chronicle/                  ← the ONLY folder that is ever published
│   └── 2026/
│       └── 12/
│           ├── 2026-12.md      ← the month file: every entry for December
│           └── assets/         ← images, PDFs and long write-ups
│               ├── attention.svg
│               └── bpe-notes.md
└── …                           ← everything else stays private
```

- One month file per month, named `YYYY-MM.md`, inside `YYYY/MM/`.
- Files outside `YYYY/MM/` folders, and dot-folders (`.obsidian`, `.trash`), are ignored.

## Writing an entry

Add a `## YYYY-MM-DD · Title` heading to the month file. Everything until the next
dated heading is that entry.

```markdown
## 2026-12-07 · KV caching
#ml #transformers

During generation, keys and values for earlier tokens never change, so cache them…
```

- **Tags:** an optional line of `#tags` directly under the heading. Lower-cased on the site.
- **Same day, twice:** fine — the second entry's link becomes `#2026-12-07-2`.
- **Order:** write in any order; the site always shows newest first.
- **Drafts:** add `#draft` to the tag line. Visible in `npm run dev`, never in a build.
- **Sub-headings:** use `###` inside an entry. A `## YYYY-MM-DD` line always starts a new entry
  (except inside a code block).
- **Month summary:** optional `summary:` in the front matter, shown on the month page.

## What renders

| Write in Obsidian | On the site |
| --- | --- |
| `![[diagram.svg]]` | image |
| `![[diagram.svg\|Caption text]]` | image with a caption |
| `![[photo.png\|400]]` | image 400 px wide |
| `[[bpe-notes]]` | link to the write-up page, labelled with its title |
| `[[bpe-notes\|my notes]]` | same link, custom label |
| `[[2026-11#2026-11-24]]` | link to another day's entry |
| `[[some private note]]` | **plain text** — notes outside `chronicle/` are never linked |
| `![[proof.pdf]]` | link to the PDF (opens in a new tab) |
| `> [!tip] Title` | callout (also `note`, `info`, `warning`, `danger`, `example`, …) |
| `==text==` | highlighted text |
| `%% comment %%` | removed — never rendered |
| code blocks, tables, task lists | as usual |

Pasting or dragging an image into the month file saves it to `assets/` next to it
(set in Obsidian → Settings → Files and links).

## Long write-ups

Any other `.md` file under a month folder (usually in `assets/`) becomes its own page at
`/chronicle/YYYY/MM/<file-name-as-slug>`. Optional front matter:

```markdown
---
title: BPE merges, step by step
description: One-line summary for the page and link previews.
date: 2026-12-05
tags: [nlp, tokenization]
---
```

Without `title`, the first `# Heading` (or the file name) is used.

## Previewing

`.env.local` points the site at the vault (`CHRONICLE_DIR=D:/notes/vault/chronicle`).

```
npm run dev          # live preview from the vault; saving in Obsidian updates the page
npm run build        # full prerendered build from the vault (also lists format warnings)
npm run dev:sample   # preview the sample content in examples/chronicle instead
```

New or deleted files reload the page; edits to existing files update in place.

## The CLI

```
npm run til -- "KV caching" -t ml,transformers     # add an entry for today
npm run til -- "Title" -m "Body text" --open       # with a body; open the file in Obsidian
npm run til -- "Title" --date 2026-12-05 --draft   # another day, as a draft

npm run chronicle -- check                         # validate (-q hides notes)
npm run chronicle -- publish --dry-run             # what would change — writes nothing
npm run chronicle -- publish -m "KV caching"       # create a new release
npm run chronicle -- releases                      # list releases
npm run chronicle -- releases 4                    # one release and its changes
npm run chronicle -- pull                          # latest release → src/content/chronicle
npm run chronicle -- --help
```

> **PowerShell:** `npm` there is `npm.ps1`, and PowerShell drops the `--`, so npm swallows the
> options. Use `npm.cmd run til -- …` (or quote it: `npm run til '--' …`). The CLI detects the
> swallowed options and refuses to run, so nothing lands in the wrong place. Commands without
> options (`npm run chronicle -- check`) work either way. Git Bash and cmd are unaffected.

- **til** appends `## YYYY-MM-DD · Title` (plus tags and body) to that month's file,
  creating `YYYY/MM/YYYY-MM.md` if needed. It refuses if the file has an unclosed code block.
- **check** errors (block publishing): entry dated in another month, impossible date,
  unclosed code block, month file in the wrong folder, file over 25 MB.
  Warnings: broken embeds/links, headings that won't be read as entries, future dates,
  empty entries, large images, links/junctions. Notes: drafts, `[[links]]` to notes outside
  the Chronicle (rendered as plain text), unpublished file types, unlinked assets.
- **publish** runs `check`, hashes every file (SHA-256), and compares with the latest release.
  Nothing changed → nothing happens. Otherwise it uploads only new objects, then creates the
  next `release-NNNNN` and points `latest.json` at it. Removing files asks you to type
  `delete` (or pass `--yes`). Publishing doesn't deploy — that arrives in Phase 6.
- **pull** downloads a release and verifies every checksum. It writes only to a folder inside
  the repo that is empty or a previous pull.

### What the CLI can touch

- **Reads:** only `CHRONICLE_DIR`. Paths with `..`, absolute paths, dot-folders (`.obsidian`,
  `.trash`) and links/junctions are refused; `CHRONICLE_DIR` itself may not be a vault root.
  `[[links]]` are resolved against the list of Chronicle files only — nothing outside is
  ever opened or listed.
- **Writes in the vault:** only month files (`YYYY/MM/YYYY-MM.md`), only by `til`.
- **Writes elsewhere:** only inside the repo — the local store (`.chronicle-store/`, until R2
  in Phase 4) and the `pull` output.

The site build uses the same scanner, so it follows the same rules.

## The store (Cloudflare R2)

Releases live in a private R2 bucket. The CLI reads its settings from `.env.chronicle`
(gitignored, never loaded by Vite) — copy `.env.chronicle.example` and fill it in:

```
CHRONICLE_STORE=r2
CHRONICLE_R2_ACCOUNT_ID=…
CHRONICLE_R2_BUCKET=chronicle
CHRONICLE_R2_ACCESS_KEY_ID=…          ← "Object Read & Write" token
CHRONICLE_R2_SECRET_ACCESS_KEY=…
```

```
npm run chronicle -- store                 # which store, how many releases
npm run chronicle -- store verify          # read, write, create-only (412) check, clean up
```

Bucket layout: `objects/sha256-<hash>.<ext>` (each file stored once), `releases/release-NNNNN.json`
(immutable snapshots, created with `If-None-Match: *` so two publishes can't take the same ID),
`latest.json`. The read-only token is for GitHub Actions (Phase 5) — check one with
`store verify --read-only`. Without `.env.chronicle`, the CLI uses the local store
(`.chronicle-store/`); `CHRONICLE_STORE=local` in the shell also forces it.

## Deploying (GitHub Actions)

`.github/workflows/firebase-hosting-merge.yml` builds and deploys the site. Which Chronicle
release it builds with:

| Trigger | Release |
| --- | --- |
| `repository_dispatch` `chronicle-deploy` (`chronicle deploy`, Phase 6) | the `release_id` sent |
| "Run workflow" button with `release_id` (`4`, `release-00004`, `latest`) | that release |
| push to `master`, or the button with no `release_id` | the release already live (`/chronicle/release.json`) |
| …and nothing deployed yet | none — the site builds without Chronicle content |
| …and the live release can't be read (network, 5xx, bad JSON) | **the run fails** — never guesses |

Every build writes `dist/chronicle/release.json` (`release`, `entries`, `commit`, `built_at`),
served with `Cache-Control: no-cache`, and the workflow checks it names the release it pulled.
Runs share the `production-deploy` concurrency group: one at a time, a running deploy is never
cancelled, and a newer waiting run replaces an older waiting one.

R2 access: the `production` environment (master only) holds `CHRONICLE_R2_ACCESS_KEY_ID` and
`CHRONICLE_R2_SECRET_ACCESS_KEY` (read-only token) as secrets, and `CHRONICLE_R2_ACCOUNT_ID` and
`CHRONICLE_R2_BUCKET` as variables (secrets also work). PR previews have no access and build
without Chronicle content.

## Publishing

`publish` stores releases; `deploy` (Phase 6) will trigger the workflow above. Until then, use
**Actions → Deploy to Firebase Hosting on merge → Run workflow** with a `release_id`. Until then, the live
site has no Chronicle content (CI builds with an empty content folder).
