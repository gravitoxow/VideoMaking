import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { freshDataDir } from './helpers.mjs'

freshDataDir()
const { clientDefs, connectClient, disconnectClient, listClients, removeTomlServer, snippets, tomlBlock, upsertTomlServer } = await import('../tools/lib/mcp-clients.mjs')

// como no app instalado no Windows: o exe em modo Node + pasta de dados
const spec = {
  command: 'C:\\Users\\gabri\\AppData\\Local\\Programs\\VideoMaking\\VideoMaking.exe',
  args: ['C:\\Users\\gabri\\AppData\\Local\\Programs\\VideoMaking\\resources\\app\\tools\\mcp.mjs'],
  env: { ELECTRON_RUN_AS_NODE: '1', VM_DATA_DIR: 'C:\\Users\\gabri\\Documents\\VideoMaking' },
}

function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'vm-home-'))
  return { home, platform: 'linux', env: {}, spec }
}

/** Lê o TOML gerado de volta com um parser simples o suficiente para o nosso bloco. */
function parseOurBlock(text) {
  const out = {}
  let table = null
  for (const line of text.split(/\r?\n/)) {
    const h = /^\[(.+)\]$/.exec(line.trim())
    if (h) {
      table = h[1]
      out[table] = {}
      continue
    }
    const kv = /^([A-Za-z_]+)\s*=\s*(.+)$/.exec(line.trim())
    if (kv && table) out[table][kv[1]] = JSON.parse(kv[2])
  }
  return out
}

test('bloco TOML do Codex: caminhos do Windows escapados, env, tempo e aprovação do generate_video', () => {
  const t = parseOurBlock(tomlBlock(spec))
  assert.equal(t['mcp_servers.videomaking'].command, spec.command)
  assert.deepEqual(t['mcp_servers.videomaking'].args, spec.args)
  assert.equal(t['mcp_servers.videomaking'].tool_timeout_sec, 660)
  assert.ok(t['mcp_servers.videomaking'].env_vars.includes('SystemRoot'))
  assert.deepEqual(t['mcp_servers.videomaking.env'], spec.env)
  assert.equal(t['mcp_servers.videomaking.tools.generate_video'].approval_mode, 'prompt')
  assert.match(tomlBlock(spec), /command = "C:\\\\Users\\\\gabri/)
})

test('upsert no TOML mantém o resto do arquivo e troca um videomaking antigo', () => {
  const before = [
    'model = "gpt-5.5"',
    '',
    '[mcp_servers.context7]',
    'command = "npx"',
    'args = ["-y", "@upstash/context7-mcp"]',
    '',
    '[mcp_servers.videomaking]',
    'command = "node"',
    'args = ["tools/mcp.mjs"]',
    '',
    '[mcp_servers.videomaking.env]',
    'X = "1"',
    '',
    '[profiles.rapido]',
    'model = "gpt-5.5-mini"',
    '',
  ].join('\n')
  const after = upsertTomlServer(before, spec)
  assert.match(after, /^model = "gpt-5.5"/)
  assert.match(after, /\[mcp_servers\.context7\]\ncommand = "npx"/)
  assert.match(after, /\[profiles\.rapido\]\nmodel = "gpt-5.5-mini"/)
  assert.equal((after.match(/^\[mcp_servers\.videomaking\]$/gm) ?? []).length, 1)
  assert.ok(!after.includes('X = "1"'), 'o env antigo some junto com a tabela antiga')
  assert.ok(!after.includes('command = "node"'))
  // rodar de novo não duplica nada
  assert.equal(upsertTomlServer(after, spec), after)
})

test('upsert no TOML preserva CRLF e ignora "[x]" dentro de string de várias linhas', () => {
  const before = 'instructions = """\n[mcp_servers.videomaking]\nisso é texto\n"""\n'.replace(/\n/g, '\r\n')
  const after = upsertTomlServer(before, spec)
  assert.ok(after.includes('[mcp_servers.videomaking]\r\nisso é texto'), 'o texto da string continua lá')
  assert.ok(!/[^\r]\n/.test(after), 'tudo em CRLF')
})

test('videomaking em tabela inline ou chave pontuada: recusa sem mexer', () => {
  assert.equal(removeTomlServer('[mcp_servers]\nvideomaking = { command = "node" }\n').conflict, true)
  assert.equal(removeTomlServer('mcp_servers.videomaking.command = "node"\n').conflict, true)
  assert.equal(removeTomlServer('mcp_servers = { outro = { command = "x" } }\n').conflict, true)
  assert.equal(removeTomlServer('[mcp_servers]\noutro = { command = "x" }\n').conflict, false)
  assert.throws(() => upsertTomlServer('[mcp_servers]\nvideomaking = { command = "node" }\n', spec), /formato/)
})

test('connectClient("codex") cria ~/.codex/config.toml, faz backup e desconecta', () => {
  const o = fakeHome()
  const file = join(o.home, '.codex', 'config.toml')
  let r = connectClient('codex', o)
  assert.equal(r.ok, true)
  assert.deepEqual(r.files, [file])
  assert.ok(existsSync(file))
  assert.equal(listClients(o).find((c) => c.id === 'codex').current, true)

  writeFileSync(file, `model = "gpt-5.5"\n\n${readFileSync(file, 'utf8')}`)
  r = connectClient('codex', o)
  assert.equal(r.ok, true)
  assert.ok(readdirSync(join(o.home, '.codex')).some((f) => f.startsWith('config.toml.backup-')))
  assert.match(readFileSync(file, 'utf8'), /^model = "gpt-5.5"/)

  r = disconnectClient('codex', o)
  assert.equal(r.ok, true)
  assert.equal(readFileSync(file, 'utf8'), 'model = "gpt-5.5"\n')
  assert.equal(listClients(o).find((c) => c.id === 'codex').connected, false)
})

test('CODEX_HOME muda a pasta do Codex', () => {
  const o = fakeHome()
  o.env = { CODEX_HOME: join(o.home, 'codex-custom') }
  assert.deepEqual(connectClient('codex', o).files, [join(o.home, 'codex-custom', 'config.toml')])
})

test('Cursor, Gemini e VS Code: só conecta quando o app existe, e mantém o resto do JSON', () => {
  const o = fakeHome()
  assert.equal(connectClient('cursor', o).ok, false)
  assert.equal(listClients(o).find((c) => c.id === 'cursor').canConnect, false)

  mkdirSync(join(o.home, '.cursor'))
  writeFileSync(join(o.home, '.cursor', 'mcp.json'), '\uFEFF{"mcpServers":{"outro":{"command":"x"}}}')
  assert.equal(connectClient('cursor', o).ok, true)
  const cursor = JSON.parse(readFileSync(join(o.home, '.cursor', 'mcp.json'), 'utf8'))
  assert.deepEqual(cursor.mcpServers.outro, { command: 'x' })
  assert.deepEqual(cursor.mcpServers.videomaking, { command: spec.command, args: spec.args, env: spec.env })

  mkdirSync(join(o.home, '.gemini'))
  writeFileSync(join(o.home, '.gemini', 'settings.json'), '{"theme":"Dracula"}')
  assert.equal(connectClient('gemini', o).ok, true)
  const gemini = JSON.parse(readFileSync(join(o.home, '.gemini', 'settings.json'), 'utf8'))
  assert.equal(gemini.theme, 'Dracula')
  assert.equal(gemini.mcpServers.videomaking.timeout, 660_000)

  mkdirSync(join(o.home, '.config', 'Code', 'User'), { recursive: true })
  assert.equal(connectClient('vscode', o).ok, true)
  const vscode = JSON.parse(readFileSync(join(o.home, '.config', 'Code', 'User', 'mcp.json'), 'utf8'))
  assert.equal(vscode.servers.videomaking.type, 'stdio')
})

test('JSON com comentários não é sobrescrito', () => {
  const o = fakeHome()
  mkdirSync(join(o.home, '.cursor'))
  const file = join(o.home, '.cursor', 'mcp.json')
  const original = '{\n  // meus servidores\n  "mcpServers": {}\n}\n'
  writeFileSync(file, original)
  const r = connectClient('cursor', o)
  assert.equal(r.ok, false)
  assert.match(r.lines[0], /JSON inválido ou com comentários/)
  assert.equal(readFileSync(file, 'utf8'), original)
})

test('Claude Desktop no Windows grava em %APPDATA%\\Claude mesmo sem a pasta', () => {
  const o = { ...fakeHome(), platform: 'win32' }
  o.env = { APPDATA: join(o.home, 'Roaming'), LOCALAPPDATA: join(o.home, 'Local') }
  const r = connectClient('claude', o)
  assert.deepEqual(r.files, [join(o.home, 'Roaming', 'Claude', 'claude_desktop_config.json')])
  assert.equal(clientDefs(o).find((c) => c.id === 'vscode').files[0], join(o.home, 'Roaming', 'Code', 'User', 'mcp.json'))
})

test('app desconhecido dá erro claro e snippets saem prontos para colar', () => {
  assert.throws(() => connectClient('chatgpt-web', fakeHome()), /desconhecido/)
  const s = snippets(spec)
  assert.deepEqual(JSON.parse(s.json).mcpServers.videomaking.env, spec.env)
  assert.match(s.toml, /\[mcp_servers\.videomaking\]/)
})
