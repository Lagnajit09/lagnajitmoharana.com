/**
 * Minimal YAML front-matter parser shared by blog posts and the Chronicle.
 * Supports `key: value`, quoted strings, and inline arrays like
 * `tags: [a, b, c]`. Returns `{ data, content }`.
 *
 * Kept dependency-free and environment-agnostic so the Chronicle CLI (Node)
 * can reuse it as-is.
 */
export function parseFrontmatter(raw) {
  const normalized = raw.replace(/^﻿/, "");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(normalized);
  if (!match) return { data: {}, content: normalized };

  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2].trim();

    if (value.startsWith("[") && value.endsWith("]")) {
      value = value
        .slice(1, -1)
        .split(",")
        .map((s) => stripQuotes(s.trim()))
        .filter(Boolean);
    } else {
      value = stripQuotes(value);
    }
    data[key] = value;
  }

  return { data, content: normalized.slice(match[0].length) };
}

function stripQuotes(s) {
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}
