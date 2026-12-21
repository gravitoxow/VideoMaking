// Conecta o servidor MCP do VideoMaking a apps de IA: Claude Desktop, Codex (app do ChatGPT, CLI e VS Code),
// Cursor, Gemini CLI e VS Code (Copilot). Cada app guarda a lista de servidores MCP num arquivo próprio
// (JSON ou TOML); aqui só mexemos na entrada "videomaking", sempre com backup do arquivo antes.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, platform as osPlatform } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { APP_ROOT, DATA_DIR } from './paths.mjs'

export const SERVER_NAME = 'videomaking'

/**
 * Como iniciar o servidor. No app instalado quem roda o MCP é o próprio VideoMaking.exe em modo Node
 * (ELECTRON_RUN_AS_NODE), com os dados em Documentos\VideoMaking. No código-fonte, o node atual.
 */
export function serverSpec() {
  const args = [join(APP_ROOT, 'tools', 'mcp.mjs')]
  return process.versions.electron
    ? { command: process.execPath, args, env: { ELECTRON_RUN_AS_NODE: '1', VM_DATA_DIR: DATA_DIR } }
    : { command: process.execPath, args }
}

// O generate_video espera até 600 s quando a IA pede (wait_seconds). Com o limite padrão do Codex (60 s)
// a chamada "caía" no meio e a IA podia tentar gerar de novo.
const TOOL_TIMEOUT_SEC = 660
const MARKER = '# VideoMaking: servidor MCP (gravado pelo app VideoMaking; apague este bloco para desconectar)'

/** Os apps que sabemos configurar. `home`, `platform` e `env` existem para os testes. */
export function clientDefs({ home = homedir(), platform = osPlatform(), env = process.env } = {}) {
  const appdata = env.APPDATA || join(home, 'AppData', 'Roaming')
  const codexHome = env.CODEX_HOME || join(home, '.codex')
  const vscodeUser =
    platform === 'win32'
      ? join(appdata, 'Code', 'User')
      : platform === 'darwin'
        ? join(home, 'Library', 'Application Support', 'Code', 'User')
        : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Code', 'User')
  return [
    {
      id: 'claude',
      name: 'Claude Desktop',
      format: 'json',
      key: 'mcpServers',
      files: claudeFiles({ home, platform, env, appdata }),
      next: 'Feche o Claude Desktop por completo (inclusive na bandeja do sistema) e abra de novo. Depois peça, por exemplo: "Gera um vídeo de 8s em 1080p vertical de um gato astronauta na lua".',
    },
    {
      id: 'codex',
      name: 'Codex (app do ChatGPT, CLI e VS Code)',
      format: 'toml',
      files: [join(codexHome, 'config.toml')],
      // o Codex cria ~/.codex só no primeiro uso: gravar antes não atrapalha e já deixa pronto
      always: true,
      next: 'Feche e abra o Codex de novo (no app do ChatGPT, na CLI ou na extensão do VS Code). Na CLI, o comando /mcp mostra o videomaking. Peça, por exemplo: "Usa o videomaking para gerar um vídeo de 8s de um gato astronauta". O Codex pede sua aprovação antes de cada geração paga.',
    },
    {
      id: 'cursor',
      name: 'Cursor',
      format: 'json',
      key: 'mcpServers',
      files: [join(home, '.cursor', 'mcp.json')],
      next: 'Reinicie o Cursor. Em Settings → MCP o videomaking aparece; deixe-o ligado e peça o vídeo no chat (modo Agent).',
    },
    {
      id: 'gemini',
      name: 'Gemini CLI',
      format: 'json',
      key: 'mcpServers',
      extra: { timeout: TOOL_TIMEOUT_SEC * 1000 },
      files: [join(home, '.gemini', 'settings.json')],
      next: 'Abra o Gemini CLI de novo. O comando /mcp mostra o videomaking.',
    },
    {
      id: 'vscode',
      name: 'VS Code (Copilot)',
      format: 'json',
      key: 'servers',
      extra: { type: 'stdio' },
      files: [join(vscodeUser, 'mcp.json')],
      next: 'Recarregue o VS Code. No chat do Copilot (modo Agente), as ferramentas do videomaking aparecem em Ferramentas; se ele pedir, clique em Iniciar/Confiar no servidor.',
    },
  ]
}

function claudeFiles({ home, platform, env, appdata }) {
  const list = []
  if (platform === 'win32') {
    list.push(join(appdata, 'Claude', 'claude_desktop_config.json'))
    // instalação pela Microsoft Store
    const pkgs = join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Packages')
    if (existsSync(pkgs)) {
      for (const d of readdirSync(pkgs)) {
        if (d.startsWith('Claude_')) list.push(join(pkgs, d, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json'))
      }
    }
  } else if (platform === 'darwin') {
    list.push(join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'))
  } else {
    list.push(join(home, '.config', 'Claude', 'claude_desktop_config.json'))
  }
  return list
}

function findClient(id, opts) {
  const c = clientDefs(opts).find((x) => x.id === id)
  if (!c) throw new Error(`App desconhecido: ${id}. Use um destes: ${clientDefs(opts).map((x) => x.id).join(', ')}.`)
  return c
}

/** Arquivos onde gravar: onde a pasta do app já existe. Claude e Codex: se nenhuma existir, a primeira. */
function targetFiles(c) {
  const existing = c.files.filter((f) => existsSync(dirname(f)))
  if (existing.length) return existing
  return c.id === 'claude' || c.always ? c.files.slice(0, 1) : []
}

// ---------------------------------------------------------------- arquivos

/** Guarda só os 3 backups mais novos (cada clique em "Conectar" deixava mais um arquivo para sempre). */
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

function readText(file) {
  return existsSync(file) ? readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : ''
}

/** Backup + gravação atômica (um arquivo pela metade quebraria o outro app). */
function writeWithBackup(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  if (existsSync(file)) {
    copyFileSync(file, `${file}.backup-${Date.now()}`)
    pruneBackups(file)
  }
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, text)
  renameSync(tmp, file)
}

// ---------------------------------------------------------------- JSON (Claude, Cursor, Gemini, VS Code)

function parseJsonConfig(file) {
  const raw = readText(file)
  if (!raw.trim()) return {}
  let cfg
  try {
    cfg = JSON.parse(raw)
  } catch {
    throw new Error(`não consegui ler ${file} (JSON inválido ou com comentários). Nada foi alterado; use "Copiar configuração" e cole à mão.`)
  }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`${file} não tem o formato esperado. Nada foi alterado.`)
  return cfg
}

export function jsonEntry(c, spec = serverSpec()) {
  return { ...(c.extra ?? {}), command: spec.command, args: spec.args, ...(spec.env ? { env: spec.env } : {}) }
}

// ---------------------------------------------------------------- TOML (Codex)

const q = (v) => JSON.stringify(String(v)) // string JSON = string básica válida em TOML (aspas e \ escapados)

/** Bloco do videomaking no config.toml do Codex. */
export function tomlBlock(spec = serverSpec(), name = SERVER_NAME) {
  const lines = [
    MARKER,
    `[mcp_servers.${name}]`,
    `command = ${q(spec.command)}`,
    `args = [${spec.args.map(q).join(', ')}]`,
    // o Codex repassa só algumas variáveis do sistema; estas o Node precisa no Windows (rede, pastas)
    `env_vars = ["PATH", "HOME", "USERPROFILE", "SystemRoot", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]`,
    'startup_timeout_sec = 30',
    `tool_timeout_sec = ${TOOL_TIMEOUT_SEC}`,
  ]
  if (spec.env && Object.keys(spec.env).length) {
    lines.push('', `[mcp_servers.${name}.env]`, ...Object.entries(spec.env).map(([k, v]) => `${k} = ${q(v)}`))
  }
  lines.push(
    '',
    '# gerar vídeo custa dinheiro: o Codex sempre pede sua aprovação antes',
    `[mcp_servers.${name}.tools.generate_video]`,
    'approval_mode = "prompt"',
  )
  return lines.join('\n')
}

/** Divide uma chave pontuada do TOML (mcp_servers."video making".env) em partes, sem as aspas. */
function splitDotted(s) {
  const out = []
  let cur = ''
  let quote = null
  for (const ch of s) {
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '.') {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  out.push(cur.trim())
  return out
}

function tableHeader(line) {
  const m = /^\s*\[\[?\s*([^[\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line)
  return m ? splitDotted(m[1]) : null
}

/** Acompanha strings de várias linhas ("""…""" ou '''…'''), onde um "[x]" não é cabeçalho de tabela. */
function multilineState(state, line) {
  let i = 0
  let st = state
  for (;;) {
    if (st) {
      const j = line.indexOf(st, i)
      if (j < 0) return st
      i = j + 3
      st = null
    } else {
      const a = line.indexOf('"""', i)
      const b = line.indexOf("'''", i)
      const k = a < 0 ? b : b < 0 ? a : Math.min(a, b)
      if (k < 0) return null
      st = line.slice(k, k + 3)
      i = k + 3
    }
  }
}

/**
 * Tira do config.toml as tabelas [mcp_servers.videomaking] e [mcp_servers.videomaking.*] (e a nossa linha de aviso).
 * `conflict` = o videomaking aparece de um jeito que não dá para editar com segurança (tabela inline ou chave pontuada).
 */
export function removeTomlServer(text, name = SERVER_NAME) {
  const lines = text.split(/\r?\n/)
  const out = []
  let table = []
  let skipping = false
  let ml = null
  let found = false
  let conflict = false
  for (const line of lines) {
    const inString = ml
    ml = multilineState(ml, line)
    if (!inString) {
      const header = tableHeader(line)
      if (header) {
        table = header
        skipping = header[0] === 'mcp_servers' && header[1] === name
        if (skipping) {
          found = true
          while (out.length && (out[out.length - 1].trim() === MARKER || out[out.length - 1].trim() === '')) out.pop()
          continue
        }
      } else if (!skipping) {
        const k = /^\s*([A-Za-z0-9_\-."' ]+?)\s*=/.exec(line)
        if (k) {
          const path = [...table, ...splitDotted(k[1])]
          // mcp_servers = { ... } (tabela inline) não aceita [mcp_servers.videomaking] depois
          if (path[0] === 'mcp_servers' && (path[1] === name || path.length === 1)) conflict = true
        }
      }
    }
    if (!skipping) out.push(line)
  }
  while (out.length && out[out.length - 1].trim() === MARKER) out.pop()
  return { text: out.join('\n'), found, conflict }
}

/** Põe (ou troca) o bloco do videomaking no fim do config.toml, sem mexer no resto. */
export function upsertTomlServer(text, spec = serverSpec(), name = SERVER_NAME) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const removed = removeTomlServer(text, name)
  if (removed.conflict) {
    throw new Error(
      `o config.toml do Codex já define o "${name}" num formato que não dá para editar com segurança. Nada foi alterado; apague essa definição ou use "Copiar configuração".`,
    )
  }
  const head = removed.text.replace(/\s+$/, '')
  const body = (head ? `${head}\n\n` : '') + tomlBlock(spec, name) + '\n'
  return eol === '\n' ? body : body.replace(/\n/g, '\r\n')
}

/** Lê o comando gravado no bloco do videomaking (para saber se aponta para este app). */
function tomlCommand(text, name = SERVER_NAME) {
  let table = []
  let ml = null
  for (const line of text.split(/\r?\n/)) {
    const inString = ml
    ml = multilineState(ml, line)
    if (inString) continue
    const header = tableHeader(line)
    if (header) {
      table = header
      continue
    }
    if (table.length === 2 && table[0] === 'mcp_servers' && table[1] === name) {
      const m = /^\s*command\s*=\s*(".*"|'.*')\s*(?:#.*)?$/.exec(line)
      if (m) {
        if (m[1].startsWith("'")) return m[1].slice(1, -1)
        try {
          return JSON.parse(m[1])
        } catch {
          return m[1].slice(1, -1)
        }
      }
    }
  }
  return removeTomlServer(text, name).found ? '' : null
}

// ---------------------------------------------------------------- ações

/**
 * Situação de cada app: instalado (a pasta existe), conectado (tem a entrada videomaking) e
 * se a entrada aponta para este VideoMaking (current). Nunca altera nada.
 */
export function listClients(opts = {}) {
  const spec = opts.spec ?? serverSpec()
  return clientDefs(opts).map((c) => {
    const files = c.files.filter((f) => existsSync(dirname(f)))
    let connected = false
    let current = false
    let error
    for (const f of files) {
      try {
        if (c.format === 'toml') {
          const cmd = tomlCommand(readText(f))
          if (cmd !== null) {
            connected = true
            current ||= cmd === spec.command
          }
        } else {
          const entry = parseJsonConfig(f)[c.key]?.[SERVER_NAME]
          if (entry) {
            connected = true
            current ||= entry.command === spec.command && entry.args?.[0] === spec.args[0]
          }
        }
      } catch (e) {
        error = e.message
      }
    }
    return { id: c.id, name: c.name, installed: files.length > 0, canConnect: files.length > 0 || c.id === 'claude' || !!c.always, connected, current, error }
  })
}

/** Grava o videomaking no app escolhido. Devolve { ok, files, lines, next }. */
export function connectClient(id, opts = {}) {
  const c = findClient(id, opts)
  const spec = opts.spec ?? serverSpec()
  const files = targetFiles(c)
  const lines = []
  const written = []
  if (!files.length) {
    return { ok: false, name: c.name, files: [], lines: [`Não encontrei o ${c.name} neste computador. Instale e abra o app uma vez, depois conecte de novo.`], next: '' }
  }
  for (const file of files) {
    try {
      if (c.format === 'toml') {
        writeWithBackup(file, upsertTomlServer(readText(file), spec))
      } else {
        const cfg = parseJsonConfig(file)
        const group = cfg[c.key] && typeof cfg[c.key] === 'object' && !Array.isArray(cfg[c.key]) ? cfg[c.key] : {}
        cfg[c.key] = { ...group, [SERVER_NAME]: jsonEntry(c, spec) }
        writeWithBackup(file, JSON.stringify(cfg, null, 2) + '\n')
      }
      written.push(file)
      lines.push(`✅ ${c.name} configurado: ${file}`)
    } catch (e) {
      lines.push(`⚠️  ${c.name}: ${e.message}`)
    }
  }
  return { ok: written.length > 0, name: c.name, files: written, lines, next: written.length ? c.next : '' }
}

/** Tira o videomaking do app escolhido (com backup). */
export function disconnectClient(id, opts = {}) {
  const c = findClient(id, opts)
  const lines = []
  const changed = []
  for (const file of c.files.filter((f) => existsSync(f))) {
    try {
      if (c.format === 'toml') {
        const text = readText(file)
        const r = removeTomlServer(text)
        if (r.conflict) throw new Error('o videomaking está num formato que não dá para remover com segurança; apague à mão.')
        if (!r.found) continue
        writeWithBackup(file, r.text.replace(/\s+$/, '') + (text.includes('\r\n') ? '\r\n' : '\n'))
      } else {
        const cfg = parseJsonConfig(file)
        if (!cfg[c.key]?.[SERVER_NAME]) continue
        delete cfg[c.key][SERVER_NAME]
        writeWithBackup(file, JSON.stringify(cfg, null, 2) + '\n')
      }
      changed.push(file)
      lines.push(`🗑️  ${c.name}: videomaking removido de ${file}`)
    } catch (e) {
      lines.push(`⚠️  ${c.name}: ${e.message}`)
    }
  }
  if (!changed.length && !lines.length) lines.push(`${c.name} não tinha o videomaking configurado.`)
  return { ok: changed.length > 0, name: c.name, files: changed, lines }
}

/** Configuração pronta para colar em qualquer outro app com MCP (JSON "mcpServers") e no Codex (TOML). */
export function snippets(spec = serverSpec()) {
  return {
    json: JSON.stringify({ mcpServers: { [SERVER_NAME]: { command: spec.command, args: spec.args, ...(spec.env ? { env: spec.env } : {}) } } }, null, 2),
    toml: tomlBlock(spec),
  }
}
