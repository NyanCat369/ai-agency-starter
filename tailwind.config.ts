import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        obsidian: "#09090b",
      },
      keyframes: {
        // Entrance: rises out of a soft blur instead of a flat opacity fade.
        "fade-up": {
          from: { opacity: "0", transform: "translateY(16px) scale(0.98)", filter: "blur(8px)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)", filter: "blur(0)" },
        },
        // Slow drift in place (translate-y-2 = 0.5rem).
        float: {
          "0%, 100%": { transform: "translateY(0) rotate(0deg)" },
          "50%": { transform: "translateY(-0.5rem) rotate(-0.4deg)" },
        },
        "border-glow": {
          "0%, 100%": { boxShadow: "0 0 30px -5px rgba(20,184,166,0.3)" },
          "50%": { boxShadow: "0 0 45px -5px rgba(6,182,212,0.45)" },
        },
        glow: {
          "0%, 100%": { opacity: "0.55", transform: "scale(1)" },
          "50%": { opacity: "0.9", transform: "scale(1.04)" },
        },
        grow: {
          from: { transform: "scaleX(0)" },
          to: { transform: "scaleX(1)" },
        },
        "gradient-pan": {
          "0%, 100%": { backgroundPosition: "0% 50%" },
          "50%": { backgroundPosition: "100% 50%" },
        },
        shimmer: {
          from: { transform: "translateX(-100%)" },
          to: { transform: "translateX(100%)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.6s cubic-bezier(0.22, 1, 0.36, 1) both",
        float: "float 7s ease-in-out infinite",
        "border-glow": "border-glow 4s ease-in-out infinite",
        glow: "glow 5s ease-in-out infinite",
        grow: "grow 1.2s cubic-bezier(0.22, 1, 0.36, 1) 0.6s both",
        "gradient-pan": "gradient-pan 8s ease infinite",
        shimmer: "shimmer 2.8s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
export default config;
