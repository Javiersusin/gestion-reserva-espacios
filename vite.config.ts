import { defineConfig, loadEnv } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

/**
 * Sustituye los marcadores de `index.html` (%MARCA% y %SITE_URL%) por los
 * valores de `.env`, para que el <title>, el OG y el JSON-LD dependan del
 * pueblo configurado en lugar de estar escritos a mano.
 *
 * Al ser `transformIndexHtml` funciona igual en `npm run dev` y en `npm run build`.
 */
function marcaDelPueblo(mode: string) {
  return {
    name: 'marca-del-pueblo',
    transformIndexHtml(html: string) {
      const env = loadEnv(mode, process.cwd(), 'VITE_')
      const nombre = env.VITE_NOMBRE_PUEBLO?.trim() || 'Ansó'
      const marca = `${nombre} espacios`
      const url = (env.VITE_SITE_URL?.trim() || 'https://espacios-anso.vercel.app').replace(/\/+$/, '')
      return html
        .replace(/%MARCA%/g, marca)
        .replace(/%SITE_URL%/g, url)
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    marcaDelPueblo(mode),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
}))
