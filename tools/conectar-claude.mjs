#!/usr/bin/env node
// Registra o servidor MCP do VideoMaking no Claude Desktop (Windows/macOS/Linux) e mostra o comando
// para o Claude Code. Faz backup do arquivo de configuração antes. Outros apps: tools/conectar.mjs.
import { fileURLToPath } from 'node:url'
import { connectClient, serverSpec } from './lib/mcp-clients.mjs'

/** Mantido para quem já chamava connect(): devolve quantos arquivos foram gravados. */
export function connect(log = console.log) {
  const r = connectClient('claude')
  for (const l of r.lines) log(l)
  return r.files.length
}

const server = serverSpec()

export const NEXT_STEPS = `
Agora:
  1. Feche o Claude Desktop por completo (inclusive na bandeja do sistema) e abra de novo.
  2. Numa conversa, peça por exemplo:
     "Gera um vídeo de 8s em 1080p vertical de um gato astronauta na lua"
     O Claude vai escrever o prompt ideal, mostrar o custo e gerar.

Claude Code (terminal): ao abrir o Claude Code nesta pasta ele já encontra o servidor (.mcp.json).
Para usar em qualquer pasta:
  claude mcp add videomaking --scope user -- "${server.command}" "${server.args[0]}"

Codex, Cursor, Gemini CLI e VS Code: npm run conectar -- codex (ou cursor, gemini, vscode).
`

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  connect()
  console.log(NEXT_STEPS)
}
