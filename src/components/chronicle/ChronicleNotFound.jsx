import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { FiArrowLeft } from "react-icons/fi";

const ChronicleNotFound = ({ what = "page" }) => (
  <>
    <Helmet>
      <title>Not found — Chronicle — Lagnajit Moharana</title>
      <meta name="robots" content="noindex" />
    </Helmet>
    <div className="max-w-2xl mx-auto px-5 sm:px-8 pt-32 md:pt-40 pb-32 min-h-screen text-center">
      <span className="eyebrow">404</span>
      <h1 className="font-display font-black text-4xl sm:text-5xl text-fg mt-4">
        Nothing logged here.
      </h1>
      <p className="text-muted mt-4">This Chronicle {what} doesn&apos;t exist — it may have moved.</p>
      <Link
        to="/chronicle"
        className="press mt-8 font-mono text-sm font-semibold uppercase tracking-wider bg-accent text-white border border-border px-5 py-2.5 inline-flex items-center gap-2 shadow-hard-sm"
      >
        <FiArrowLeft size={15} /> Chronicle
      </Link>
    </div>
  </>
);

export default ChronicleNotFound;
