import ThemeToggle from "./ThemeToggle";

export { ThemeToggle };

// Standalone signature shown in place of the global navbar on article pages.
export const Signature = ({ navigate }) => (
  <a
    href="/"
    onClick={(e) => {
      e.preventDefault();
      navigate("/");
    }}
    className="font-display font-black text-xl sm:text-2xl tracking-tight text-fg hover:text-accent transition-colors"
  >
    LAGNAJIT<span className="font-mono font-bold text-accent">_M</span>
  </a>
);
