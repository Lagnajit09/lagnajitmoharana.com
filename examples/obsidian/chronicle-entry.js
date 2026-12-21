/**
 * QuickAdd user script — "New Chronicle entry". Does what `npm run til` does,
 * from inside Obsidian, on the desktop and on Obsidian mobile.
 *
 *   1. asks for a title and (optionally) tags
 *   2. appends `## YYYY-MM-DD · Title` and the tags to this month's file,
 *      chronicle/YYYY/MM/YYYY-MM.md, creating it (with front matter) if needed
 *   3. opens the file with the cursor under the new heading
 *
 * Uses only Obsidian's API (no Node), so it works on a phone. It writes only
 * that one month file. Set it up as described in docs/chronicle.md
 * ("Writing from Obsidian").
 *
 * Tags: type them separated by spaces or commas, with or without #.
 * Add "draft" to keep the entry off the site.
 */

// Where the Chronicle lives inside the vault (vault-relative).
const CHRONICLE_FOLDER = "chronicle";

const TAG_RE = /^[\p{L}\p{N}_/-]+$/u;
const pad = (n) => String(n).padStart(2, "0");

/** Today in the device's time zone — the day you're writing on. */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseTags(input) {
  const tags = String(input ?? "")
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#/, "").trim().toLowerCase())
    .filter(Boolean);
  const bad = tags.find((t) => !TAG_RE.test(t));
  if (bad) throw new Error(`Tag "${bad}" can only use letters, digits, -, _ and /.`);
  return [...new Set(tags)];
}

/** True when the text ends inside an unclosed ``` or ~~~ code block. */
function hasOpenFence(text) {
  let open = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!m) continue;
    if (!open) open = m[1];
    else if (m[1][0] === open[0] && m[1].length >= open.length && !line.trim().slice(m[1].length).trim()) open = null;
  }
  return open !== null;
}

/** The text to append (or the whole new file), and the line the heading lands on. */
function buildEntry({ existing, date, title, tags }) {
  const [year, month] = date.split("-");
  let eol = "\n";
  let prefix;
  if (existing === null) {
    prefix = ["---", `month: ${year}-${month}`, "summary:", "---", "", ""].join(eol);
  } else {
    if (existing.includes("\r\n")) eol = "\r\n";
    // Exactly one blank line between the existing text and the new heading.
    prefix = !existing.trim() ? "" : existing.endsWith(eol + eol) ? "" : existing.endsWith(eol) ? eol : eol + eol;
  }
  const lines = [`## ${date} · ${title}`];
  if (tags.length) lines.push(tags.map((t) => `#${t}`).join(" "));
  lines.push("", "");
  const text = prefix + lines.join(eol);
  const before = (existing ?? "") + text;
  const lastLine = before.split("\n").length - 1; // the empty line under the heading, ready to type on
  return { text, lastLine };
}

async function ensureFolder(app, folder) {
  let path = "";
  for (const part of folder.split("/")) {
    path = path ? `${path}/${part}` : part;
    if (!app.vault.getAbstractFileByPath(path)) await app.vault.createFolder(path);
  }
}

module.exports = async function chronicleEntry(params) {
  const { app, quickAddApi, obsidian } = params;
  const notify = (msg) => (obsidian?.Notice ? new obsidian.Notice(msg, 6000) : console.log(msg));

  try {
    const title = (await quickAddApi.inputPrompt("Chronicle entry — title"))?.trim();
    if (!title) return notify("No title — nothing was added.");
    if (/[\r\n]/.test(title)) throw new Error("The title must be a single line.");
    const tags = parseTags(await quickAddApi.inputPrompt("Tags (optional)", "ml, nlp"));

    const date = today();
    const [year, month] = date.split("-");
    const path = `${CHRONICLE_FOLDER}/${year}/${month}/${year}-${month}.md`;
    let file = app.vault.getAbstractFileByPath(path);

    if (file) {
      const existing = await app.vault.read(file);
      if (hasOpenFence(existing)) throw new Error(`${path} has a code block that is never closed — close it first, or the new entry would be swallowed.`);
      const { text, lastLine } = buildEntry({ existing, date, title, tags });
      await app.vault.append(file, text);
      await openAt(app, file, lastLine);
    } else {
      await ensureFolder(app, `${CHRONICLE_FOLDER}/${year}/${month}`);
      const { text, lastLine } = buildEntry({ existing: null, date, title, tags });
      file = await app.vault.create(path, text);
      await openAt(app, file, lastLine);
    }
    notify(`Added "${title}" to ${path}${tags.includes("draft") ? " (draft — kept off the site)" : ""}.`);
  } catch (err) {
    notify(`Chronicle: ${err.message}`);
  }
};

async function openAt(app, file, line) {
  const leaf = app.workspace.getLeaf(false);
  await leaf.openFile(file, { active: true });
  const editor = app.workspace.activeEditor?.editor;
  if (editor) {
    editor.setCursor({ line: Math.min(line, editor.lastLine()), ch: 0 });
    editor.focus();
  }
}

// For tests (ignored by QuickAdd).
module.exports.buildEntry = buildEntry;
module.exports.parseTags = parseTags;
module.exports.hasOpenFence = hasOpenFence;
