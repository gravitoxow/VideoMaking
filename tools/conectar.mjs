#!/usr/bin/env node
// Conecta o servidor MCP do VideoMaking a um app de IA.
//   npm run conectar                 mostra a situação de cada app
//   npm run conectar -- codex        conecta ao Codex (app do ChatGPT, CLI e VS Code)
//   npm run conectar -- cursor gemini vscode claude
//   npm run conectar -- --remover codex
//   npm run conectar -- --mostrar    imprime a configuração para colar em outro app
import { clientDefs, connectClient, disconnectClient, listClients, snippets } from './lib/mcp-clients.mjs'

const args = process.argv.slice(2)
const remove = args.includes('--remover')
const show = args.includes('--mostrar')
const ids = args.filter((a) => !a.startsWith('--'))
const known = clientDefs().map((c) => c.id)

if (show) {
  const s = snippets()
  console.log('Para apps que usam JSON (mcpServers):\n')
  console.log(s.json)
  console.log('\nPara o Codex (~/.codex/config.toml):\n')
  console.log(s.toml)
  process.exit(0)
}

if (!ids.length) {
  console.log('Situação do VideoMaking em cada app:\n')
  for (const c of listClients()) {
    const state = c.connected ? (c.current ? '✅ conectado' : '⚠️  conectado a outro caminho (conecte de novo)') : c.installed ? '— não conectado' : '— app não encontrado'
    console.log(`  ${c.id.padEnd(7)} ${c.name.padEnd(40)} ${state}`)
  }
  console.log(`\nPara conectar: npm run conectar -- <${known.join('|')}>`)
  process.exit(0)
}

let failed = false
for (const id of ids) {
  if (!known.includes(id)) {
    console.log(`App desconhecido: ${id}. Use: ${known.join(', ')}.`)
    failed = true
    continue
  }
  const r = remove ? disconnectClient(id) : connectClient(id)
  for (const l of r.lines) console.log(l)
  if (!remove && r.next) console.log(`   Agora: ${r.next}\n`)
  if (!r.ok && !remove) failed = true
}
process.exit(failed ? 1 : 0)
