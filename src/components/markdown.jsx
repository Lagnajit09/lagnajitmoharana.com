/**
 * Shared react-markdown element overrides for blog posts and the Chronicle.
 * `resolveSrc` / `resolveHref` map markdown-relative paths to built asset URLs.
 */
const identity = (s) => s;

export function makeMarkdownComponents({ resolveSrc = identity, resolveHref = identity } = {}) {
  return {
    // Plain styled image (inline-safe); relative srcs resolve to bundled assets.
    // eslint-disable-next-line no-unused-vars
    img({ node, src, alt, title, ...props }) {
      return <img src={resolveSrc(src)} alt={alt || ""} title={title} loading="lazy" {...props} />;
    },
    // Turn an image-only paragraph into a captioned <figure> (valid block markup).
    p({ node, children, ...props }) {
      const only = node?.children?.length === 1 ? node.children[0] : null;
      if (only && only.type === "element" && only.tagName === "img") {
        const caption = only.properties?.alt;
        return (
          <figure className="blog-figure">
            {children}
            {caption ? <figcaption>{caption}</figcaption> : null}
          </figure>
        );
      }
      return <p {...props}>{children}</p>;
    },
    // External links and downloadable documents open in a new tab, so the reader
    // doesn't lose the article; in-site links behave normally.
    // eslint-disable-next-line no-unused-vars
    a({ node, href, children, ...props }) {
      const url = resolveHref(href);
      const newTab = url && (/^https?:\/\//.test(url) || /\.pdf($|[?#])/i.test(url));
      return (
        <a href={url} {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})} {...props}>
          {children}
        </a>
      );
    },
    // Wrap tables so they can scroll horizontally on small screens.
    // eslint-disable-next-line no-unused-vars
    table({ node, children, ...props }) {
      return (
        <div className="blog-table-wrap">
          <table {...props}>{children}</table>
        </div>
      );
    },
  };
}
