import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import rehypeHighlight from "rehype-highlight";
import remarkCallouts from "../../lib/chronicle/remarkCallouts";
import { makeChronicleResolvers } from "../../lib/chronicle";
import { makeMarkdownComponents } from "../markdown";

/**
 * Renders Chronicle markdown (already converted from Obsidian syntax by the
 * loader). Hook-free so it also works with renderToStaticMarkup for RSS.
 *
 * `slugs` adds heading ids — on for full write-ups, off for entry lists where
 * several entries on one page could repeat a heading like "Summary".
 * `zoom` lets readers click an image to see it full-screen (off for RSS).
 */
const ChronicleMarkdown = ({ source, dir, slugs = false, zoom = true, className = "" }) => (
  <div className={`blog-prose chronicle-prose ${className}`}>
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkCallouts]}
      rehypePlugins={slugs ? [rehypeRaw, rehypeSlug, rehypeHighlight] : [rehypeRaw, rehypeHighlight]}
      components={makeMarkdownComponents({ ...makeChronicleResolvers(dir), zoom })}
    >
      {source}
    </ReactMarkdown>
  </div>
);

export default ChronicleMarkdown;
