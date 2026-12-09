import { createContext, useContext } from "react";
import ZoomImage from "./ZoomImage";

/**
 * Shared react-markdown element overrides for blog posts and the Chronicle.
 * `resolveSrc` / `resolveHref` map markdown-relative paths to built asset URLs.
 * `zoom` makes images open a full-screen view on click (off for RSS / blog).
 */
const identity = (s) => s;

// Images inside a link stay plain: a button can't live inside an <a>.
const InLink = createContext(false);

// eslint-disable-next-line no-unused-vars
function MarkdownImage({ node, src, alt, title, resolveSrc, zoom, ...props }) {
  const inLink = useContext(InLink);
  const url = resolveSrc(src);
  if (zoom && !inLink) return <ZoomImage src={url} alt={alt || ""} title={title} {...props} />;
  return <img src={url} alt={alt || ""} title={title} loading="lazy" {...props} />;
}

export function makeMarkdownComponents({ resolveSrc = identity, resolveHref = identity, zoom = false } = {}) {
  return {
    // Plain styled image (inline-safe); relative srcs resolve to bundled assets.
    img(props) {
      return <MarkdownImage {...props} resolveSrc={resolveSrc} zoom={zoom} />;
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
          <InLink.Provider value={true}>{children}</InLink.Provider>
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
