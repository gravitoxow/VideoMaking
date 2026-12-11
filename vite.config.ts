import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Todas as chamadas à API passam por /openrouter -> https://openrouter.ai
// (evita problemas de CORS e mantém a chave só entre seu navegador e a OpenRouter).
const proxy = {
  '/openrouter': {
    target: 'https://openrouter.ai',
    changeOrigin: true,
    secure: true,
    rewrite: (p: string) => p.replace(/^\/openrouter/, ''),
  },
}

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, open: true, proxy },
  preview: { port: 4173, proxy },
})
