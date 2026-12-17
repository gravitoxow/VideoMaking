// Configurações do Estúdio (valem para todos os projetos): studio/settings.json
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readEnvFile } from '../core.mjs'
import { STUDIO } from './project.mjs'

const FILE = join(STUDIO, 'settings.json')

export const DEFAULTS = {
  directorPreset: 'balanced', // balanced | max
  directorFast: '', // vazio = automático (Gemini Flash mais novo)
  directorSmart: '', // vazio = automático (Sonnet mais novo)
  editorModel: '', // vazio = o mesmo do roteiro final/shots
  videoModel: 'alibaba/happywan',
  imageProvider: 'openrouter', // 'openrouter' | 'gemini'
  imageModelOpenrouter: 'google/gemini-2.5-flash-image',
  imageModelGemini: 'gemini-2.5-flash-image',
  imageCostUsd: 0.04,
  frameProvider: '',
  frameModel: '',
  frameCostUsd: 0.04,
}

export function frameSettings(s) {
  if(!s.frameProvider || !s.frameModel) return s
  const field=s.frameProvider==='gemini'?'imageModelGemini':'imageModelOpenrouter'
  return {...s,imageProvider:s.frameProvider,[field]:s.frameModel,imageCostUsd:s.frameCostUsd}
}

export function getSettings() {
  let s = {}
  try {
    s = JSON.parse(readFileSync(FILE, 'utf8'))
  } catch {
    /* padrão */
  }
  const out = { ...DEFAULTS, ...s }
  if (out.directorPreset==='cheap') out.directorPreset='balanced'
  out.imageCostUsd = clean('imageCostUsd', out.imageCostUsd, DEFAULTS.imageCostUsd)
  return out
}

const PRESET_IDS = ['balanced', 'max']

/** Valida cada campo: um custo de imagem 0 (ou vazio) fazia as imagens parecerem de graça para o orçamento. */
function clean(k, v, cur) {
  if(k==='frameProvider') return ['','openrouter','gemini'].includes(v)?v:cur
  if (k === 'imageCostUsd'||k==='frameCostUsd') {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(2, Math.max(0.01, n)) : cur
  }
  if (k === 'directorPreset') return PRESET_IDS.includes(v) ? v : cur
  if (k === 'imageProvider') return v === 'gemini' || v === 'openrouter' ? v : cur
  return typeof v === 'string' ? v.trim().slice(0, 200) : cur
}

export function saveSettings(patch) {
  const next = { ...getSettings() }
  for (const k of Object.keys(DEFAULTS)) if (patch[k] !== undefined) next[k] = clean(k, patch[k], next[k])
  if (!next.videoModel) next.videoModel = DEFAULTS.videoModel
  mkdirSync(STUDIO, { recursive: true })
  writeFileSync(FILE, JSON.stringify(next, null, 1))
  return next
}

export const hasGeminiKey = () => !!(readEnvFile().GEMINI_API_KEY || process.env.GEMINI_API_KEY)
export const geminiKey = () => readEnvFile().GEMINI_API_KEY || process.env.GEMINI_API_KEY || ''
export const settingsFileExists = () => existsSync(FILE)
