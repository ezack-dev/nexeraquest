/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Space Grotesk"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: '#06070B',
        surface: '#0E1118',
        'surface-hover': '#151A24',
        'surface-inset': '#090B10',
        azure: {
          DEFAULT: '#2D8CFF',
          bright: '#38BDF8',
          deep: '#1B6CD6',
        },
        mint: {
          DEFAULT: '#20E3B2',
          dim: '#059669',
        },
      },
    },
  },
  plugins: [],
};
