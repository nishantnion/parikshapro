import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import seo from './scripts/vite-seo.mjs'

// KaTeX's CSS lists woff2, woff and ttf for each of its 20 fonts, and Vite would emit all three (about 1.5 MB more in dist and in the
// Android APK). Every browser and Android WebView this app supports reads woff2, so keep only that.
const katexWoff2Only = () => ({
  name: 'katex-woff2-only',
  enforce: 'pre',
  transform: (code, id) => (/katex[\\/]dist[\\/].*\.css(\?|$)/.test(id) ? code.replace(/,url\([^)]*\.woff\) format\("woff"\),url\([^)]*\.ttf\) format\("truetype"\)/g, '') : null),
})

export default defineConfig({
  plugins: [react(), katexWoff2Only(), seo()],
  server: {
    port: 3000,
    proxy: { '/api': { target: 'http://localhost:5000', changeOrigin: true } }
  },
  build: { outDir: 'dist', sourcemap: false }
})
