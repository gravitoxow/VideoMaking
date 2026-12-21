// Leitura e gravação do .env.local (chaves e limites), num lugar só.
// Antes havia três cópias deste código (core, spend e localApi) com pequenas diferenças:
// uma tirava aspas e as outras não. Agora todos usam esta.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { ENV_PATH } from './paths.mjs'

const KEY_RE = /^[A-Z0-9_]+$/

/** Converte o texto de um .env em objeto. Ignora comentários e linhas estranhas; tira aspas em volta do valor. */
export function parseEnv(text) {
  const out = {}
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2')
  }
  return out
}

export function readEnvFile(file = ENV_PATH) {
  if (!existsSync(file)) return {}
  try {
    return parseEnv(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

/**
 * Limpa um valor antes de gravar: sem quebra de linha nem caractere de controle.
 * Sem isso, uma "chave" colada com uma quebra de linha no meio podia criar outra variável
 * no arquivo (por exemplo VM_DAILY_LIMIT_USD=99999) e desligar as travas de gasto.
 */
export function cleanEnvValue(v) {
  // eslint-disable-next-line no-control-regex
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
}

/** Aplica um patch ({CHAVE: valor}; vazio/undefined apaga) e grava de forma atômica. */
export function writeEnv(patch, file = ENV_PATH) {
  const env = readEnvFile(file)
  for (const [k, v] of Object.entries(patch)) {
    if (!KEY_RE.test(k)) throw new Error(`nome de variável inválido: ${k}`)
    const clean = v == null ? '' : cleanEnvValue(v)
    if (clean) env[k] = clean
    else delete env[k]
  }
  const body = Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
  const tmp = `${file}.tmp`
  writeFileSync(tmp, `# Gerado pelo VideoMaking. Não comite este arquivo.\n${body}\n`)
  renameSync(tmp, file)
  return env
}

export const writeEnvValue = (key, value) => writeEnv({ [key]: value })
