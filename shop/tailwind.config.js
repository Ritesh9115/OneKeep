/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        brand: {
          orange: '#FF5A1F',
          secondary: '#FF9A1F',
          yellow: '#FFC83D',
        },
        // Semantic theme tokens mapped to CSS variables
        surface: {
          bg: 'var(--bg)',
          bg2: 'var(--bg2)',
          card: 'var(--card)',
          ink: 'var(--ink)',
          muted: 'var(--mute)',
          line: 'var(--line)',
        },
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'sans-serif'],
        body: ['"Instrument Sans"', 'sans-serif'],
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(120deg, #FF5A1F 0%, #FF9A1F 52%, #FFC83D 100%)',
        'brand-gradient-hover': 'linear-gradient(120deg, #FF4500 0%, #FF8800 52%, #FFB700 100%)',
      },
      boxShadow: {
        'brand-soft': '0 8px 30px -4px rgba(255, 90, 31, 0.15)',
        'card-glow': '0 20px 40px -15px rgba(28, 22, 18, 0.07)',
      },
    },
  },
  plugins: [],
}

