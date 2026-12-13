// Ajuda dos testes: cada arquivo de teste roda num processo próprio, com uma pasta de dados temporária.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Cria uma pasta de dados vazia e aponta VM_DATA_DIR para ela (antes de importar os módulos do app). */
export function freshDataDir() {
  const dir = mkdtempSync(join(tmpdir(), 'vm-test-'))
  process.env.VM_DATA_DIR = dir
  // nunca fala com a OpenRouter de verdade nos testes
  process.env.OPENROUTER_BASE_URL ??= 'http://127.0.0.1:9/api/v1'
  process.env.OPENROUTER_API_KEY ??= 'teste'
  for (const k of ['VM_DAILY_LIMIT_USD', 'VM_MAX_PER_VIDEO_USD', 'VM_CONFIRM_ABOVE_USD']) delete process.env[k]
  return dir
}
