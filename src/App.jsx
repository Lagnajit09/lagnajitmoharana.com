import { useEffect } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import Projects from "./Pages/Projects";
import Home from "./Pages/Home";
import Blogs from "./Pages/Blogs";
import BlogPost from "./Pages/BlogPost";
import Chronicle from "./Pages/Chronicle";
import ChronicleMonth from "./Pages/ChronicleMonth";
import ChronicleNote from "./Pages/ChronicleNote";
import ChronicleFeed from "./Pages/ChronicleFeed";
import Navbar from "./components/Navbar";
import { ThemeProvider } from "./context/ThemeContext";

// Scroll to the #anchor when there is one (Chronicle entry permalinks such as
// /chronicle/2026/12#2026-12-04), otherwise to the top on every page change.
const ScrollToTop = () => {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hash) {
      const id = decodeURIComponent(hash.slice(1));
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView();
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
};

// Routes that show the global navbar. Standalone article pages (/:slug and
// Chronicle write-ups) hide it and render only the signature, so the reading
// view stays clean.
const CHROME_ROUTES = new Set(["/", "/projects", "/blogs"]);
const CHRONICLE_CHROME_RE = /^\/chronicle(\/\d{4}\/\d{2}|\/feed)?\/?$/;

const Chrome = () => {
  const { pathname } = useLocation();
  // Firebase serves prerendered pages at both /projects and /projects/, while
  // the prerender always uses the slash-less path — normalise so the server
  // HTML and the first client render agree.
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return CHROME_ROUTES.has(path) || CHRONICLE_CHROME_RE.test(path) ? <Navbar /> : null;
};

function App() {
  return (
    <ThemeProvider>
      <ScrollToTop />
      <Chrome />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/blogs" element={<Blogs />} />
        <Route path="/chronicle" element={<Chronicle />} />
        <Route path="/chronicle/feed" element={<ChronicleFeed />} />
        <Route path="/chronicle/:year/:month" element={<ChronicleMonth />} />
        <Route path="/chronicle/:year/:month/:slug" element={<ChronicleNote />} />
        {/* Self-hosted markdown posts at BASE_URL/<slug>. Static routes above
            still win via React Router's ranking; unknown slugs render a 404. */}
        <Route path="/:slug" element={<BlogPost />} />
      </Routes>
    </ThemeProvider>
  );
}

export default App;
