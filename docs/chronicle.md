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

### Publishing a note from anywhere in the vault (`publish: true`)

A note outside `chronicle/` can be published as a write-up too, without moving it. Set this once
in `.env.local`:

```
CHRONICLE_VAULT_DIR=D:/notes/vault
```

Then give the note `publish: true` and a `date` in its front matter:

```markdown
---
title: What I know about RAG
description: Retrieval, chunking and why it fails.
date: 2026-12-18
tags: [rag, llm]
publish: true
---
```

- **Where it appears:** the month of its `date`, as `/chronicle/2026/12/<file-name-as-slug>`,
  exactly like a write-up in `2026/12/assets/`. Link to it from an entry by name:
  `[[What I know about RAG]]` (or its file name).
- **What goes with it:** the images and files it embeds or links (png, jpg, svg, pdf…). Links to
  other notes stay plain text, unless those notes are published too.
- **What doesn't:** everything else. `.obsidian`, `.trash` and other dot-folders, links and
  junctions are skipped. For every other note, only its front matter is read.
- **Taking it down:** remove `publish: true` (or set it to `false`). The next `publish` lists the
  page as removed and asks you to confirm, just like deleting a file.
- `check` names the note each page came from. It reports a `publish: true` note without a valid
  `date` (a warning, not published) and two files that would land on the same name (an error).

`npm run dev` previews these notes too, and picks up a newly added `publish: true` on save.

## Writing from Obsidian (QuickAdd), and from your phone

[`examples/obsidian/chronicle-entry.js`](../examples/obsidian/chronicle-entry.js) is a
[QuickAdd](https://github.com/chhoumann/quickadd) script that does what `til` does: it asks for a
title and tags, adds `## YYYY-MM-DD · Title` to this month's file (creating it if needed), and
puts the cursor under the heading. It writes exactly what `til` writes.

**Set it up once (desktop):**

1. Settings → Community plugins → Browse → install and enable **QuickAdd**.
2. Copy `chronicle-entry.js` into the vault, outside `chronicle/` (e.g. `scripts/chronicle-entry.js`).
   If your Chronicle folder isn't called `chronicle`, edit `CHRONICLE_FOLDER` at the top.
3. QuickAdd settings → add a choice "New Chronicle entry" of type **Macro** → open its settings
   (⚙) → under **User Scripts** pick `chronicle-entry` → Add. In older QuickAdd versions, make
   the macro first under **Manage Macros**, then pick it in the choice.
4. Click ⚡ next to the choice to put it in the command palette.
5. Settings → Hotkeys → search "New Chronicle entry" → click ⊕ → press e.g. `Ctrl+Alt+N`.
   If Obsidian shows the combination in red, it's taken (`Ctrl+Shift+T` is "Undo close tab");
   pick another.

**Optional: a hotkey that works from anywhere in Windows.** Obsidian's hotkeys only work while
its window is focused. QuickAdd also answers the link
`obsidian://quickadd?choice=New%20Chronicle%20entry&vault=vault` (the choice name must match
exactly), so a Start-menu shortcut with a shortcut key can open it from any app:

```powershell
$s = (New-Object -ComObject WScript.Shell).CreateShortcut("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\New Chronicle entry.lnk")
$s.TargetPath = "$env:WINDIR\explorer.exe"
$s.Arguments  = '"obsidian://quickadd?choice=New%20Chronicle%20entry&vault=vault"'
$s.Hotkey     = "CTRL+ALT+L"
$s.Save()
```

Use a different key from the in-app one. Windows can take a second or two to react to
shortcut keys. Delete the `.lnk` to undo.

**On your phone:** the script only uses Obsidian's own API, so it runs on mobile. Sync the vault
for free with **Remotely Save** and a private R2 bucket (below). The script arrives through the
sync, as a normal vault file, but plugin settings and hotkeys live in `.obsidian/`, which Remotely
Save doesn't sync by default: install QuickAdd on the phone, add the same Macro choice and click
⚡ there too. Phones have no hotkeys, so use one of these instead:

- **Toolbar button:** Settings → Toolbar (called Mobile in some versions) → search "New
  Chronicle entry" → add it, then drag it to the front of the list.
- **Pull-down gesture:** Settings → Interface (or Mobile) → *Configure mobile Quick Action* →
  pick "QuickAdd: New Chronicle entry". Pulling down from the top of a note then runs it. This
  replaces the default (opening the command palette).
- **Bluetooth keyboard:** Settings → Hotkeys works on Android too, as on the desktop.

Pasted photos go to `assets/` next to the month file, as on the desktop.

Publishing still happens on the laptop. Run `publish` yourself, or let the
[daily batch](#publishing-on-a-timer-batch-and-schedule) pick up what synced.

### Syncing the vault with your phone, for free (Remotely Save + R2)

Remotely Save is a free Obsidian plugin that syncs the vault through a storage bucket. You use
Cloudflare R2 already, and its free tier (10 GB) is far more than a notes vault needs. The vault
gets **its own bucket and its own token**, never the Chronicle bucket, and is **encrypted** on
your devices before upload. R2 only ever holds unreadable copies of your private notes.

**1. In Cloudflare (laptop browser)**

1. R2 → **Create bucket** → name it e.g. `vault-sync`, location Automatic. Keep it private: no
   public access, no custom domain.
2. R2 → **Manage API tokens** → **Create API token**:
   - Permissions: **Object Read & Write**
   - **Apply to specific buckets only** → `vault-sync`. So this token can't touch the Chronicle bucket.
3. Copy the **Access Key ID**, the **Secret Access Key** and the **S3 endpoint**
   (`https://<account-id>.r2.cloudflarestorage.com`). The secret is shown only once.

**2. On the laptop first (Obsidian desktop)**

1. Back up the vault folder (copy `D:\notes\vault` somewhere). The plugin's authors recommend
   this before the first sync.
2. Settings → Community plugins → Browse → install and enable **Remotely Save**.
3. Its settings → remote service **S3 or compatible**:
   - Endpoint: the S3 endpoint above · Region: `auto` (if it's refused, `us-east-1`)
   - Access Key ID / Secret Access Key: the new token's
   - Bucket name: `vault-sync`
   - Then **Check connectivity**.
4. Set an **encryption password**, before the first sync. Use a long one and keep it in your
   password manager. The phone needs the same password, and a lost password can't be recovered.
5. Sync settings: **sync on startup** on, **auto sync** every 5 minutes. For conflicts, choose
   **keep newer**.
6. Run the first sync, and wait until it finishes.

**3. On the Android phone**

1. Install **Obsidian** from the Play Store → **Create new vault**, with **exactly the same name**
   as the laptop's (`vault`), stored on the device. Leave it empty. Remotely Save keeps each
   vault in a folder of the bucket named after the vault, so a different name would start an
   empty second copy.
2. Settings → Community plugins → turn on → Browse → install and enable **Remotely Save**.
3. Enter exactly the same settings as on the laptop: endpoint, region, keys, bucket and
   **the same encryption password**. (Or use the plugin's option to export the settings as a
   QR code on the laptop and scan it on the phone, if your version has it.)
4. Sync. The whole vault comes down. Then turn on **sync on startup** and **auto sync** here too.
5. Install **QuickAdd**, add the "New Chronicle entry" Macro choice (as on the desktop, picking
   the synced `chronicle-entry.js`), and put the command on the mobile toolbar.

**Everyday use**

- **Phone:** open Obsidian (it syncs on startup) → toolbar button → title, tags → write → wait
  for the sync (or tap the Remotely Save icon) before closing the app.
- **Laptop:** Obsidian open (auto sync) → the batch at 21:30 publishes what arrived. Or run
  `publish` yourself.
- **Don't edit the same month file on both devices between syncs.** With "keep newer", the older
  edit is replaced, not merged. The Chronicle catches what this would remove from the site: if a
  publish would drop an entry that was published before, it lists it and asks you to type
  `delete`, and the batch refuses outright. Recover the entry from the published release with
  `npm run chronicle -- pull` if you need its text.

**Guards in `check`:** sync conflict copies are never published.
`*.sync-conflict-*` (Syncthing) and `… (… conflicted copy …)` (Dropbox, Nextcloud, Obsidian
Sync) in the Chronicle folder are errors, so nothing publishes until you merge and delete them.
That covers switching sync tools later, too.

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
npm.cmd run chronicle -- gc --dry-run              # old releases gc would remove (see below)
npm run chronicle -- schedule                      # the optional daily batch task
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

- **Reads:** `CHRONICLE_DIR`. Paths with `..`, absolute paths, dot-folders (`.obsidian`,
  `.trash`) and links/junctions are refused; `CHRONICLE_DIR` itself may not be a vault root.
  `[[links]]` are resolved against the list of Chronicle files only.
- **Only if you set `CHRONICLE_VAULT_DIR`:** the vault is listed (names only, same dot-folder and
  link rules). Each note's front matter is read, and only `publish: true` notes and the files
  they embed are read in full. Without that setting, nothing outside `CHRONICLE_DIR` is opened.
- **Writes in the vault:** only month files (`YYYY/MM/YYYY-MM.md`), only by `til`. Notes outside
  the Chronicle folder are never written.
- **Writes elsewhere:** only inside the repo (the local store, the `pull` output, the batch log),
  and the configured store. Only `gc` deletes from the store, and only releases and objects.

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

## Publishing on a timer (batch and schedule)

Optional. Instead of publishing after every entry, let the laptop do it once a day:

```
npm.cmd run chronicle -- schedule install --at 21:30 --deploy   # every day: publish + deploy
npm.cmd run chronicle -- schedule install --at 21:30            # publish only (deploy yourself)
npm run chronicle -- schedule                                   # next run, last run, its output
npm run chronicle -- schedule remove                            # stop it
npm.cmd run chronicle -- batch --dry-run                        # what the job would do right now
```

- `schedule install` adds a Windows Task Scheduler task, **Chronicle batch**. It runs as you,
  only while you're logged in, with no console window. If the laptop was off at that time, it
  runs as soon as it can.
- The task runs `scripts/chronicle/batch.cmd`, i.e. `chronicle batch`:
  `check` → `publish` if anything changed → `deploy latest` (with `--deploy`) if it isn't live.
  Nothing changed means nothing happens.
- **It never deletes.** If files were removed from the vault, the job stops and leaves the publish
  to you in a terminal, so a sync hiccup can't unpublish anything. It never runs `gc`.
- Output is appended to `.chronicle-batch.log` (gitignored). Only one batch runs at a time.

## Cleaning up the store (gc)

Releases share their files, so the store grows slowly. Still, every publish keeps a full snapshot.
`gc` trims old ones. **It only ever runs when you start it by hand on your laptop.** It refuses
in CI and from the batch job, needs an interactive terminal, and asks you to type `gc`. It never
touches the vault.

```
npm.cmd run chronicle -- gc --dry-run          # the plan: what stays, what goes, and why
npm run chronicle -- gc                        # do it (asks you to type "gc")
npm.cmd run chronicle -- gc --keep-days 180    # a shorter full-history window
npm.cmd run chronicle -- gc --no-month-final   # don't keep one release per older month
```

**What stays:**

- **The last year, in full:** every release from the last 365 days (`--keep-days`).
- **One record per older month:** the last release of each calendar month, as that month's
  snapshot. `pull <id>` can still rebuild how the Chronicle looked at the end of any month.
- **Anything in use:** the live release, the one in `latest.json`, the highest release number
  (so IDs are never reused), anything a running deploy or an unexpired preview needs, and what
  `rollback` would go back to.
- **Anything it can't read** is left alone.

Everything else is deleted: releases first, then the objects no remaining release uses. Objects
less than a day old are left alone, in case a publish is in progress. If the store or what's
live changes between the plan and your "gc", nothing is deleted. Each run is recorded in
`gc.jsonl` in the store. `releases <id>` then says when a parent release was removed.
