#!/usr/bin/env node
// Registra o servidor MCP do VideoMaking no Claude Desktop (Windows/macOS/Linux)
// e mostra o comando para o Claude Code. Faz backup do arquivo de configuração antes.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT } from './core.mjs'
import { DATA_DIR } from './paths.mjs'

// No app instalado, quem executa o MCP é o próprio VideoMaking.exe em modo Node.
const packaged = !!process.versions.electron
const server = packaged
  ? { command: process.execPath, args: [join(ROOT, 'tools', 'mcp.mjs')], env: { ELECTRON_RUN_AS_NODE: '1', VM_DATA_DIR: DATA_DIR } }
  : { command: process.execPath, args: [join(ROOT, 'tools', 'mcp.mjs')] }

function candidates() {
  const home = homedir()
  const list = []
  if (platform() === 'win32') {
    const appdata = process.env.APPDATA ?? join(home, 'AppData', 'Roaming')
    list.push(join(appdata, 'Claude', 'claude_desktop_config.json'))
    // instalação pela Microsoft Store
    const pkgs = join(process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Packages')
    if (existsSync(pkgs)) {
      for (const d of readdirSync(pkgs)) {
        if (d.startsWith('Claude_')) list.push(join(pkgs, d, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json'))
      }
    }
  } else if (platform() === 'darwin') {
    list.push(join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'))
  } else {
    list.push(join(home, '.config', 'Claude', 'claude_desktop_config.json'))
  }
  // grava onde a pasta do Claude já existe; se nenhuma existir, usa a primeira
  const existing = list.filter((p) => existsSync(dirname(p)))
  return existing.length ? existing : list.slice(0, 1)
}

/** Guarda só os 3 backups mais novos (antes cada clique em "Conectar" deixava mais um arquivo para sempre). */
function pruneBackups(file, keep = 3) {
  try {
    const prefix = `${basename(file)}.backup-`
    const old = readdirSync(dirname(file))
      .filter((f) => f.startsWith(prefix))
      .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)))
      .slice(keep)
    for (const f of old) rmSync(join(dirname(file), f), { force: true })
  } catch {
    /* não é importante */
  }
}

export function connect(log = console.log) {
  let ok = 0
  for (const file of candidates()) {
    mkdirSync(dirname(file), { recursive: true })
    let cfg = {}
    if (existsSync(file)) {
      copyFileSync(file, `${file}.backup-${Date.now()}`)
      pruneBackups(file)
      try {
        cfg = JSON.parse(readFileSync(file, 'utf8') || '{}')
      } catch {
        log(`⚠️  Não consegui ler ${file} (JSON inválido). Corrija e rode de novo.`)
        continue
      }
    }
    cfg.mcpServers = { ...(cfg.mcpServers ?? {}), videomaking: server }
    writeFileSync(file, JSON.stringify(cfg, null, 2))
    ok++
    log(`✅ Claude Desktop configurado: ${file}`)
  }

  return ok
}

export const NEXT_STEPS = `
Agora:
  1. Feche o Claude Desktop por completo (inclusive na bandeja do sistema) e abra de novo.
  2. Numa conversa, peça por exemplo:
     "Gera um vídeo de 8s em 1080p vertical de um gato astronauta na lua"
     O Claude vai escrever o prompt ideal, mostrar o custo e gerar.

Claude Code (terminal): ao abrir o Claude Code nesta pasta ele já encontra o servidor (.mcp.json).
Para usar em qualquer pasta:
  claude mcp add videomaking --scope user -- "${server.command}" "${server.args[0]}"
`

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  connect()
  console.log(NEXT_STEPS)
}
