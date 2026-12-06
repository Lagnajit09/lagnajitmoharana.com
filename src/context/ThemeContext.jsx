import { createContext, useContext, useEffect, useState } from "react";

const ThemeContext = createContext({ theme: null, toggleTheme: () => {} });

// The inline script in index.html sets the `dark` class on <html> before the
// first paint (from localStorage or the system preference), so the DOM class is
// the source of truth on load.
const readDomTheme = () =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export const ThemeProvider = ({ children }) => {
  // `null` until mounted: prerendered HTML can't know the visitor's theme, so
  // the first client render must not depend on it either (hydration mismatch).
  // Anything theme-dependent should style itself with Tailwind's `dark:` variant.
  const [theme, setTheme] = useState(null);

  useEffect(() => {
    setTheme(readDomTheme());
  }, []);

  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
    localStorage.setItem("theme", theme);
  }, [theme]);

  const toggleTheme = () =>
    setTheme((prev) => ((prev ?? readDomTheme()) === "dark" ? "light" : "dark"));

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext);
