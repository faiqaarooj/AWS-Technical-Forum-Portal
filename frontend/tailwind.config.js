/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        hub: {
          bg: '#F7FAF8',
          card: '#FFFFFF',
          primary: '#2F8052',
          surface: '#E2F2E8',
          hover: '#276B45',
          text: '#172B24',
          secondary: '#64756B',
          border: '#E5EBE7',
          disabled: '#A7B2AA',
        },
        gold: {
          400: '#2F8052',
          500: '#276B45',
        },
      },
    },
  },
  plugins: [],
}

