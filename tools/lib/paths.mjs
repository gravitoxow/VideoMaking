// Onde ficam as coisas. APP_ROOT = código do app (somente leitura quando instalado).
// DATA_DIR = seus dados (chaves, vídeos, projetos). No app instalado vem de VM_DATA_DIR
// (Documentos\VideoMaking), fora da pasta do programa, então sobrevive às atualizações.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const DATA_DIR = process.env.VM_DATA_DIR ? resolve(process.env.VM_DATA_DIR) : APP_ROOT
export const OUTPUTS_DIR = join(DATA_DIR, 'outputs')
export const ENV_PATH = join(DATA_DIR, '.env.local')
export const STUDIO_DIR = join(DATA_DIR, 'studio')
