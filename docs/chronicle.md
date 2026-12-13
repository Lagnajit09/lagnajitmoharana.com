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
npm run chronicle -- deploy                        # put latest live (see "Going live")
npm.cmd run chronicle -- deploy --preview          # or preview it first, then: promote
npm run chronicle -- status                        # what's live, recent deploys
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
  `delete` (or pass `--yes`). Publishing doesn't deploy — `deploy` does (see below).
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
| `repository_dispatch` `chronicle-deploy` (`chronicle deploy`) | the `release_id` sent |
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

## Going live: deploy, status, rollback

`publish` only stores a release. `deploy` puts it on the site:

```
npm run chronicle -- deploy                 # deploy latest
npm run chronicle -- deploy 4               # a specific release
npm.cmd run chronicle -- deploy --no-rollback
npm run chronicle -- status                 # latest, live, last 5 deploys, runs in progress
npm run chronicle -- rollback               # back to the release live before the current one
npm run chronicle -- rollback 2             # or a specific one
```

**deploy** does the following:

1. If the release is already live, it says so and stops. If a run for it is already queued or
   running, it follows that run instead of starting another.
2. Sends `repository_dispatch` (`chronicle-deploy`, with `release_id` and a `request_id`).
3. Finds the run by its name, `Chronicle deploy release-00004 · <request_id>`.
4. Watches the run until it finishes.
5. Waits for `/chronicle/release.json` to name the release, then checks:
   - its `content_hash` and entry count match the release;
   - `/chronicle` links to the newest month;
   - the newest month page has the newest entry's anchor;
   - `rss.xml` is a feed with items.

   Pages are checked for content, not just a 200, because unknown URLs fall back to the home page.
6. If the checks fail, it redeploys the release that was live before. Pass `--no-rollback` to
   skip this.
7. Logs the result.

If the *run* fails (for example, the build breaks), nothing was deployed and the previous
release is still live, so there's nothing to roll back. A rollback is never itself rolled back.

**Ctrl-C** stops watching, not the run. `status` picks the watch back up and finishes the job:
the live check, a rollback if needed, and the log entry.

**rollback** with no ID starts from the deploy that put the current release live and walks back
through the log. It skips releases whose last deploy failed the checks, so repeated rollbacks
keep stepping back. It uses the same path as `deploy`; nothing is uploaded.

**The deploy log** is `deployments.jsonl` in the store, next to the releases, so every machine
sees the same history. It starts with your first `chronicle deploy`; earlier manual runs aren't
in it.

**GitHub token** (`.env.chronicle`, never committed):

```
CHRONICLE_GITHUB_TOKEN=github_pat_…
```

Create it under GitHub → Settings → Developer settings → Fine-grained tokens:

- **Repository access:** only this repo.
- **Permissions:** Contents: Read and write (needed to send `repository_dispatch`) and
  Actions: Read-only (to watch runs).

The token is only ever sent to `api.github.com`. Set `CHRONICLE_GITHUB_REPO` if the repo is
ever renamed.

The **Run workflow** button (Actions → Deploy to Firebase Hosting on merge) still works as a
manual fallback with a `release_id`. It just doesn't do the live checks, the rollback or the log.

### Preview first, then promote

```
npm.cmd run chronicle -- deploy --preview       # latest → a preview channel, prints its URL
npm.cmd run chronicle -- deploy 4 --preview     # a specific release
npm run chronicle -- promote                    # newest checked preview → live
npm run chronicle -- promote 4                  # the preview of release 4
```

**`deploy --preview`** runs `.github/workflows/chronicle-preview.yml`:

- It builds the site with the release and deploys it to the Firebase preview channel
  `chronicle-NNNNN`, which expires after 7 days.
- The live site isn't touched.
- The CLI reads the preview URL from the run's log, runs the same checks as `deploy` against
  it, and prints the URL.
- Previewing the same release again rebuilds its channel.

**`promote`** copies the preview channel's build to live with `firebase hosting:clone`: the exact
files you looked at, not a rebuild. It then runs the live checks, and rolls back if they fail
(`--no-rollback` to skip that). It refuses when:

- the newest preview of that release failed its checks, or hasn't finished;
- the preview has expired, or the channel was rebuilt after it was checked;
- the preview was built from **older code than what's live**. A preview carries the whole site,
  so promoting it would undo later code pushes. Make a fresh preview instead.

Promote shares the `production-deploy` queue with normal deploys. Previews have their own
queue, so a preview never holds up or replaces a live deploy.

`status` lists the previews that haven't expired. `deploy` without `--preview` still builds
straight to live.
