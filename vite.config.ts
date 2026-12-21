import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { localApi } from './tools/lib/localApi.mjs'
import { OUTPUTS_DIR, STUDIO_DIR } from './tools/lib/paths.mjs'

// Todas as chamadas à API passam por /openrouter -> https://openrouter.ai
// (evita problemas de CORS e mantém a chave só entre seu navegador e a OpenRouter).
// VM_OPENROUTER_ORIGIN=http://localhost:4010 aponta o canvas para a OpenRouter de mentira (tools/studio/mock-openrouter.mjs).
const proxy = {
  '/openrouter': {
    target: process.env.VM_OPENROUTER_ORIGIN || 'https://openrouter.ai',
    changeOrigin: true,
    secure: true,
    rewrite: (p: string) => p.replace(/^\/openrouter/, ''),
  },
}

// A API local fica em tools/lib/localApi.mjs (compartilhada com o app instalado).
const localApiPlugin: Plugin = {
  name: 'videomaking-local-api',
  configureServer: (s) => void s.middlewares.use(localApi),
  configurePreviewServer: (s) => void s.middlewares.use(localApi),
}

export default defineConfig({
  plugins: [react(), localApiPlugin],
  build: { assetsInlineLimit: (name) => name.endsWith('.woff2') ? false : undefined },
  server: { port: 5173, open: true, proxy, watch: { ignored: [`${OUTPUTS_DIR}/**`, `${STUDIO_DIR}/**`] } },
  preview: { port: 4173, proxy },
})
