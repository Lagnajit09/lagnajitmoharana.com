import { FiSun, FiMoon } from "react-icons/fi";
import { useTheme } from "../context/ThemeContext";

/**
 * Renders both icons and lets CSS pick one from the `dark` class on <html>, so
 * prerendered HTML and the first client render are identical whatever the
 * visitor's theme, with no icon flicker.
 */
const ThemeToggle = () => {
  const { toggleTheme } = useTheme();
  return (
    <button
      type="button"
      aria-label="Toggle theme"
      onClick={toggleTheme}
      className="p-2 border border-border-soft hover:border-border text-muted hover:text-fg transition-colors"
    >
      <FiSun size={17} className="hidden dark:block" />
      <FiMoon size={17} className="block dark:hidden" />
    </button>
  );
};

export default ThemeToggle;
