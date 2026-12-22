import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const legalRoutes = new Set(['/privacy', '/terms', '/delete-account', '/support'])

function legalRouteAlias(
  request: { url?: string },
  _response: unknown,
  next: () => void,
) {
  const [pathname, query] = (request.url || '').split('?', 2)
  if (legalRoutes.has(pathname)) {
    request.url = `${pathname}/index.html${query ? `?${query}` : ''}`
  }
  next()
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiPort = env.SCANVIORA_API_PORT || process.env.SCANVIORA_API_PORT || '3001'
  const apiTarget = env.VITE_API_PROXY_TARGET
    || process.env.VITE_API_PROXY_TARGET
    || `http://127.0.0.1:${apiPort}`

  return {
    plugins: [
      react(),
      {
        name: 'scanviora-legal-route-alias',
        configureServer(server) {
          server.middlewares.use((request, response, next) => legalRouteAlias(request, response, next))
        },
        configurePreviewServer(server) {
          server.middlewares.use((request, response, next) => legalRouteAlias(request, response, next))
        },
      },
    ],
    server: {
      proxy: {
        // Same-origin avoids Better Auth cookie and CSRF cross-origin failures.
        '/api': { target: apiTarget, changeOrigin: false },
        '/health': { target: apiTarget, changeOrigin: false },
      },
    },
  }
})
