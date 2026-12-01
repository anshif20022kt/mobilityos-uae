/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#060A13",
          900: "#0B1120",
          850: "#10182B",
          800: "#152038",
          700: "#1E2D4D",
        },
        charcoal: {
          900: "#111622",
          800: "#1A2233",
          700: "#273248",
        },
        gold: {
          400: "#E5B94C",
          500: "#D4A338",
          600: "#B88924",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
