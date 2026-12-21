#!/usr/bin/env node
// Imprime a seção do CHANGELOG.md da versão pedida (vira o texto "O que há de novo" no app).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_ROOT } from './lib/paths.mjs'

const version = process.argv[2]
const text = readFileSync(join(APP_ROOT, 'CHANGELOG.md'), 'utf8')
const parts = text.split(/^## /m).slice(1)
const hit = parts.find((p) => p.startsWith(`${version} `) || p.startsWith(`${version}\n`) || p.startsWith(`[${version}]`))
if (!hit) {
  console.error(`Sem seção para ${version} no CHANGELOG.md`)
  process.exit(1)
}
console.log(hit.split('\n').slice(1).join('\n').trim())
