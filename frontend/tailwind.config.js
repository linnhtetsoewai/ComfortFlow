/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        night: {
          950: '#060816',
          900: '#0b1020',
          850: '#10172b',
        },
        aurora: {
          100: '#dcfce7',
          300: '#86efac',
          500: '#22c55e',
          700: '#15803d',
        },
        solar: {
          100: '#fff4d6',
          300: '#ffd36b',
          500: '#ffb703',
          700: '#d97706',
        },
        heat: {
          100: '#ffe4d6',
          300: '#ff9f68',
          500: '#ff5d3a',
          700: '#d43a1c',
        },
        water: {
          100: '#d9f3ff',
          300: '#7dd3fc',
          500: '#38bdf8',
          700: '#0284c7',
        },
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(125, 211, 252, 0.15), 0 24px 80px rgba(2, 132, 199, 0.2)',
      },
      backgroundImage: {
        'grid-radial':
          'radial-gradient(circle at top, rgba(125, 211, 252, 0.16), transparent 35%), linear-gradient(180deg, rgba(6, 8, 22, 0.98), rgba(11, 16, 32, 1))',
      },
    },
  },
  plugins: [],
}

