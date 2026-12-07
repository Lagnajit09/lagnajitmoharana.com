/**
 * remark plugin: Obsidian callouts.
 *
 *   > [!tip] Optional title
 *   > Body…
 *
 * becomes `<aside class="callout callout-tip"><p class="callout-title">…</p>…</aside>`.
 * Foldable markers (`[!tip]-`, `[!tip]+`) render as regular, always-open callouts.
 */
const MARKER_RE = /^\[!([A-Za-z0-9_-]+)\]([+-]?)[ \t]*/;

export default function remarkCallouts() {
  return (tree) => walk(tree);
}

function walk(node) {
  if (!node.children) return;
  for (const child of node.children) {
    if (child.type === "blockquote") toCallout(child);
    walk(child);
  }
}

function toCallout(quote) {
  const first = quote.children[0];
  if (!first || first.type !== "paragraph") return;
  const lead = first.children[0];
  if (!lead || lead.type !== "text") return;
  const m = MARKER_RE.exec(lead.value);
  if (!m) return;

  const type = m[1].toLowerCase();
  const inline = [{ ...lead, value: lead.value.slice(m[0].length) }, ...first.children.slice(1)];

  // Title is the rest of the marker line; anything after the first line break
  // is the start of the body.
  const title = [];
  const body = [];
  let inTitle = true;
  for (const n of inline) {
    if (!inTitle) {
      body.push(n);
    } else if (n.type === "break") {
      inTitle = false;
    } else if (n.type === "text" && n.value.includes("\n")) {
      const i = n.value.indexOf("\n");
      if (n.value.slice(0, i)) title.push({ ...n, value: n.value.slice(0, i) });
      if (n.value.slice(i + 1)) body.push({ ...n, value: n.value.slice(i + 1) });
      inTitle = false;
    } else {
      title.push(n);
    }
  }

  const hasTitle = title.some((n) => n.type !== "text" || n.value.trim());
  const titleNode = {
    type: "paragraph",
    data: { hName: "p", hProperties: { className: ["callout-title"] } },
    children: hasTitle ? title : [{ type: "text", value: type[0].toUpperCase() + type.slice(1) }],
  };

  quote.children = [
    titleNode,
    ...(body.length ? [{ ...first, children: body }] : []),
    ...quote.children.slice(1),
  ];
  quote.data = {
    ...(quote.data || {}),
    hName: "aside",
    hProperties: { className: ["callout", `callout-${type}`] },
  };
}
