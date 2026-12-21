// Configurações do Estúdio (valem para todos os projetos): studio/settings.json
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readEnvFile } from '../lib/core.mjs'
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
  musicModel: 'google/lyria-4',
  musicCostUsd: 0.1,
  voiceModel: 'google/gemini-2.5-pro-tts',
  narratorVoice: 'Kore',
  voiceCostUsd: 0.03,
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
  if (['imageCostUsd', 'frameCostUsd', 'musicCostUsd', 'voiceCostUsd'].includes(k)) {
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
  for (const k of ['videoModel', 'musicModel', 'voiceModel', 'narratorVoice']) if (!next[k]) next[k] = DEFAULTS[k]
  mkdirSync(STUDIO, { recursive: true })
  // grava ao lado e troca de uma vez: uma queda no meio não deixa o arquivo cortado
  writeFileSync(`${FILE}.tmp`, JSON.stringify(next, null, 1))
  renameSync(`${FILE}.tmp`, FILE)
  return next
}

export const hasGeminiKey = () => !!(readEnvFile().GEMINI_API_KEY || process.env.GEMINI_API_KEY)
export const geminiKey = () => readEnvFile().GEMINI_API_KEY || process.env.GEMINI_API_KEY || ''
export const settingsFileExists = () => existsSync(FILE)
