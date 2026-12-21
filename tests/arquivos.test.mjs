// Caminhos montados em tempo de execução não quebram o build quando um arquivo muda de lugar. Este teste quebra.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

test('os módulos que o app instalado e os assistentes abrem estão no lugar', () => {
  const paths = [...read('electron/main.mjs').matchAll(/join\(APP_DIR,\s*([^)]+)\)/g)]
    .map((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).join('/'))
    .filter((p) => /\.(mjs|cjs|html)$/.test(p))
  assert.ok(paths.length >= 3, 'nenhum caminho encontrado em electron/main.mjs')
  // endereços gravados na configuração do Claude, do Codex e de outros apps já conectados
  for (const path of [...paths, 'tools/mcp.mjs', 'tools/cli.mjs']) assert.ok(existsSync(join(root, path)), path)
})

test('o Diretor recebe o guia de prompts', async () => {
  const { CRAFT } = await import('../tools/studio/craft.mjs')
  const guide = read('tools/assets/prompt-guide.md').trim()
  assert.ok(guide.length > 1000 && CRAFT.includes(guide.slice(0, 200)))
})

test('os links da documentação apontam para arquivos que existem', () => {
  const files = ['README.md', 'docs/README.md', 'docs/guia.md', 'docs/estudio.md', 'docs/canvas.md', 'docs/integracoes.md', 'docs/desenvolvimento.md', 'docs/identidade.md', 'docs/historico/README.md']
  for (const file of files)
    for (const m of read(file).matchAll(/\]\(([^)]+)\)|(?:src|href)="([^"]+)"/g)) {
      const link = (m[1] ?? m[2]).split('#')[0]
      if (link && !link.startsWith('http')) assert.ok(existsSync(join(root, dirname(file), link)), file + ' aponta para ' + link)
    }
})
