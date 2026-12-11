import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiMaximize2, FiX } from "react-icons/fi";

/**
 * An image that opens a full-screen view when clicked.
 *
 * The thumbnail is a real <button> (keyboard and screen-reader friendly). The
 * large view is a native modal <dialog> — Esc, focus trapping and the top
 * layer come for free — mounted into <body> only after a click, so the
 * prerendered HTML is exactly what hydrates (no mismatch).
 */
const MARGIN_Y = 128; // room for the close button and caption

/** Largest size that fits the viewport, keeping the thumbnail's aspect ratio. */
function fitSize(thumb, src) {
  const ratio = thumb.clientWidth && thumb.clientHeight ? thumb.clientWidth / thumb.clientHeight : 16 / 9;
  // SVGs scale cleanly; never blow a raster image up past its real pixels.
  const isSvg = /\.svg($|[?#])/i.test(src);
  const natural = !isSvg && thumb.naturalWidth ? Math.max(thumb.naturalWidth, thumb.clientWidth) : Infinity;
  const width = Math.min(window.innerWidth * 0.92, 1400, (window.innerHeight - MARGIN_Y) * ratio, natural);
  return { width: Math.round(width), height: Math.round(width / ratio) };
}

/** Client-only: rendered after a click, opened before the first paint. */
function ZoomDialog({ src, alt, thumb, onClosed }) {
  const ref = useRef(null);
  const [size, setSize] = useState(() => fitSize(thumb, src));

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    const onResize = () => setSize(fitSize(thumb, src));
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      root.style.overflow = overflow;
    };
  }, [thumb, src]);

  const close = () => ref.current?.close();

  return createPortal(
    <dialog
      ref={ref}
      className="zoom-dialog"
      aria-label={alt || "Image"}
      onClose={onClosed}
      // Any click that isn't on the image itself closes the view.
      onClick={(e) => e.target.tagName !== "IMG" && close()}
    >
      <button type="button" className="zoom-dialog-close" onClick={close} aria-label="Close">
        <FiX size={20} />
      </button>
      <figure className="zoom-dialog-figure">
        <img src={src} alt={alt} style={{ width: size.width, height: size.height }} />
        {alt ? <figcaption>{alt}</figcaption> : null}
      </figure>
    </dialog>,
    document.body
  );
}

const ZoomImage = ({ src, alt = "", title, ...props }) => {
  const [open, setOpen] = useState(false);
  const thumbRef = useRef(null);
  const buttonRef = useRef(null);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="zoom-image"
        onClick={() => setOpen(true)}
        aria-label={alt ? `Enlarge image: ${alt}` : "Enlarge image"}
        aria-haspopup="dialog"
      >
        <img ref={thumbRef} src={src} alt={alt} title={title} loading="lazy" {...props} />
        <span className="zoom-image-hint" aria-hidden="true">
          <FiMaximize2 size={13} />
        </span>
      </button>

      {open ? (
        <ZoomDialog
          src={src}
          alt={alt}
          thumb={thumbRef.current}
          onClosed={() => {
            setOpen(false);
            buttonRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
};

export default ZoomImage;
