import type { Config } from "tailwindcss";

// Every colour is a token from index.css, as RGB channels, so opacity modifiers work
// (bg-risk/12) and both themes switch in one place. Do not add raw colours here.
const t = (name: string) => `rgb(var(--${name}-rgb) / <alpha-value>)`;

const TOKEN_NAMES = [
  "canvas", "surface", "elevated", "raised", "line", "line-strong",
  "ink", "ink-2", "muted",
  "brand", "brand-deep", "brand-dark", "brand-soft", "brand-pale", "brand-ink",
  "coral", "lavender", "sky", "amber", "green", "red", "teal",
  "done", "risk", "blocked", "needs", "progress", "today",
] as const;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: Object.fromEntries(TOKEN_NAMES.map((n) => [n, t(n)])),
      fontFamily: {
        sans: ["Inter Variable", "Inter", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
      },
      // Type scale from the design spec: 11 metadata, 12 small, 13 body/table, 14 emphasis,
      // 16 card heading, 18 section heading, 28 page heading and KPIs.
      fontSize: {
        "2xs": ["11px", "15px"],
        xs: ["12px", "16px"],
        sm: ["13px", "20px"],
        base: ["14px", "22px"],
        md: ["16px", "24px"],
        section: ["18px", "26px"],
        lg: ["20px", "28px"],
        xl: ["28px", "34px"],
        kpi: ["32px", "38px"],
        display: ["40px", "46px"],
      },
      // Radii: 6 small, 8 controls, 12 cards, 14 dialogs, pills fully rounded.
      borderRadius: {
        small: "6px",
        input: "8px",
        card: "12px",
        dialog: "14px",
      },
      boxShadow: {
        elevated: "var(--shadow-elevated)",
        menu: "var(--shadow-menu)",
      },
      backgroundImage: {
        "brand-gradient": "var(--gradient-brand)",
      },
      transitionDuration: {
        DEFAULT: "150ms",
      },
    },
  },
  plugins: [],
} satisfies Config;
