import React, { useEffect } from "react";
import { useThemeStore } from "../../store/useThemeStore";

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isDarkMode, primaryColor, accentColor, sidebarColor } = useThemeStore();

  useEffect(() => {
    const root = document.documentElement;

    // Update data-theme or class for dark mode
    if (isDarkMode) {
      root.classList.add("dark");
      root.style.setProperty("color-scheme", "dark");
    } else {
      root.classList.remove("dark");
      root.style.setProperty("color-scheme", "light");
    }

    // Inject CSS variables for primary, accent and sidebar colors
    root.style.setProperty("--primary-color", primaryColor);
    root.style.setProperty("--accent-color", accentColor);

    if (sidebarColor) {
      root.style.setProperty("--sidebar-bg", sidebarColor);
    } else {
      root.style.removeProperty("--sidebar-bg");
    }
  }, [isDarkMode, primaryColor, accentColor, sidebarColor]);

  return <>{children}</>;
};
