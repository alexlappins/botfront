import path from 'path'
import { readFileSync, unlinkSync, writeFileSync } from 'fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Fills %VITE_SITE_URL% in index.html AND in public/robots.txt + sitemap.xml.
 * Vite only substitutes env placeholders in HTML; files under public/ are
 * copied verbatim, so without this the sitemap would ship a literal
 * "%VITE_SITE_URL%". When the variable is unset: index.html falls back to
 * relative URLs (the runtime SEO hook fixes canonical from window.origin),
 * the Sitemap line is dropped from robots.txt and sitemap.xml is removed —
 * a sitemap with relative <loc> is worse than none.
 */
function siteUrlPlugin(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), '')
  const site = (env.VITE_SITE_URL ?? '').replace(/\/$/, '')
  let outDir = 'dist'
  return {
    name: 'site-url-placeholders',
    configResolved(cfg) {
      outDir = cfg.build.outDir
    },
    transformIndexHtml(html) {
      return html.replace(/%VITE_SITE_URL%/g, site)
    },
    closeBundle() {
      if (!site) {
        console.warn('[seo] VITE_SITE_URL is not set — sitemap.xml skipped, canonical URLs are relative')
      }
      for (const name of ['robots.txt', 'sitemap.xml']) {
        const file = path.join(outDir, name)
        try {
          let text = readFileSync(file, 'utf8')
          if (!site) {
            if (name === 'sitemap.xml') {
              unlinkSync(file)
              continue
            }
            text = text.replace(/^Sitemap:.*$/m, '').replace(/\n{3,}/g, '\n\n')
          } else {
            text = text.replace(/%VITE_SITE_URL%/g, site)
          }
          writeFileSync(file, text)
        } catch {
          /* file not present in this build — nothing to rewrite */
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), siteUrlPlugin(mode)],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    proxy: {
      '/api': {
        // Только для dev: в прод-сборке привязки к localhost нет
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            const setCookie = proxyRes.headers['set-cookie']
            if (setCookie) {
              const list = Array.isArray(setCookie) ? setCookie : [setCookie]
              proxyRes.headers['set-cookie'] = list.map((c: string) =>
                c.replace(/;\s*Domain=[^;]+/i, '')
              )
            }
          })
        },
      },
    },
  },
}))
