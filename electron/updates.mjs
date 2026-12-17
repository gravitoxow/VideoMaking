// Atualização automática (GitHub Releases).
// Ao abrir: a tela de abertura procura uma versão nova e, se tiver, baixa e instala ANTES de abrir a janela
// (startupCheck), sem precisar abrir e reiniciar. Com o app aberto: procura de novo a cada 4 horas, baixa em segundo
// plano e avisa para reiniciar. Em atualizações grandes (muda o 1º ou o 2º número da versão), guarda as notas da
// versão para mostrar a tela "O que há de novo" depois de instalar.
import { app } from 'electron'
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import electronUpdater from 'electron-updater'

const { autoUpdater } = electronUpdater
const STATE_FILE = () => join(app.getPath('userData'), 'update-state.json')
const LOG_FILE = () => join(app.getPath('userData'), 'updates.log')

/** Sem resposta do GitHub nesse tempo, a abertura segue e o app procura de novo depois. */
export const CHECK_TIMEOUT_MS = 10_000
/** Download parado por esse tempo na abertura: abre o app e o download continua em segundo plano. */
export const STALL_MS = 45_000

/** Registro curto (userData/updates.log) para entender um problema de atualização no PC de alguém. */
export function log(...parts) {
  try {
    const file = LOG_FILE()
    if (existsSync(file) && statSync(file).size > 256 * 1024) writeFileSync(file, '')
    appendFileSync(file, `${new Date().toISOString()} ${parts.map((p) => (p instanceof Error ? p.message : typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`)
  } catch {
    /* sem problema */
  }
}

export function isBigUpdate(from, to) {
  const a = String(from).split('.').map(Number)
  const b = String(to).split('.').map(Number)
  return a[0] !== b[0] || a[1] !== b[1]
}

/** Converte as notas (HTML do GitHub) em texto simples com marcadores. */
export function notesToText(notes) {
  const raw = Array.isArray(notes) ? notes.map((n) => n.note ?? '').join('\n\n') : String(notes ?? '')
  return raw
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|h[1-6]|ul|ol|div)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function readState() {
  try {
    return existsSync(STATE_FILE()) ? JSON.parse(readFileSync(STATE_FILE(), 'utf8')) : {}
  } catch {
    return {}
  }
}
function writeState(s) {
  try {
    writeFileSync(STATE_FILE(), JSON.stringify(s, null, 2))
  } catch {
    /* sem problema */
  }
}

export function createUpdater({ onState, beforeInstall }) {
  let state = { status: 'idle', current: app.getVersion() }
  const set = (patch) => {
    state = { ...state, ...patch, current: app.getVersion() }
    onState(state)
  }
  const enabled = app.isPackaged || !!process.env.VM_UPDATER_DEV

  if (enabled) {
    // Para testes: VM_UPDATE_URL aponta para outra pasta de releases (servidor comum com latest.yml).
    if (process.env.VM_UPDATE_URL) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.VM_UPDATE_URL })
    autoUpdater.logger = { info: log, warn: log, error: log, debug() {} }
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true // se você fechar sem reiniciar, instala ao sair
    autoUpdater.on('checking-for-update', () => set({ status: 'checking' }))
    autoUpdater.on('update-not-available', () => set({ status: 'uptodate', checkedAt: Date.now() }))
    autoUpdater.on('update-available', (info) =>
      set({ status: 'downloading', version: info.version, percent: 0, big: isBigUpdate(app.getVersion(), info.version), notes: notesToText(info.releaseNotes) }),
    )
    autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent), transferred: p.transferred, total: p.total }))
    autoUpdater.on('update-downloaded', (info) => {
      const big = isBigUpdate(app.getVersion(), info.version)
      const notes = notesToText(info.releaseNotes)
      writeState({ ...readState(), pending: { version: info.version, notes, big } })
      set({ status: 'ready', version: info.version, big, notes })
    })
    autoUpdater.on('error', (e) => set({ status: 'error', error: e?.message ?? String(e) }))
  }

  const check = async () => {
    if (!enabled) return set({ status: 'uptodate', dev: true })
    try {
      await autoUpdater.checkForUpdates()
    } catch (e) {
      set({ status: 'error', error: e?.message ?? String(e) })
    }
  }

  /**
   * Abertura do app: procura uma versão nova e, se tiver, baixa e manda instalar antes de abrir a janela.
   * `show` recebe as etapas para a tela de abertura; `skip` é uma promessa que resolve quando a pessoa clica em
   * "Abrir agora". Resolve 'install' (o instalador vai rodar e o app fecha) ou 'open' (abrir o app normalmente).
   * Sem internet, sem resposta em 10 s, erro ou download parado: abre o app e tenta de novo depois.
   */
  function startupCheck({ show, skip }) {
    if (!enabled) return Promise.resolve('open')
    return new Promise((resolve) => {
      let settled = false
      let stallTimer = null
      const finish = (result, why) => {
        if (settled) return
        settled = true
        clearTimeout(checkTimer)
        clearTimeout(stallTimer)
        autoUpdater.off('update-available', onAvailable)
        autoUpdater.off('update-not-available', onNone)
        autoUpdater.off('download-progress', onProgress)
        autoUpdater.off('update-downloaded', onDownloaded)
        autoUpdater.off('error', onError)
        log('abertura:', result, why)
        resolve(result)
      }
      const watchStall = () => {
        clearTimeout(stallTimer)
        stallTimer = setTimeout(() => finish('open', 'download parado'), STALL_MS)
      }
      const checkTimer = setTimeout(() => finish('open', 'sem resposta'), CHECK_TIMEOUT_MS)
      const onAvailable = (info) => {
        clearTimeout(checkTimer)
        show({ phase: 'downloading', version: info.version, percent: 0 })
        watchStall()
      }
      const onProgress = (p) => {
        show({ phase: 'downloading', version: state.version, percent: Math.round(p.percent), transferred: p.transferred, total: p.total })
        watchStall()
      }
      const onDownloaded = (info) => {
        show({ phase: 'installing', version: info.version })
        finish('install', info.version)
      }
      const onNone = () => finish('open', 'já está na versão mais nova')
      const onError = (e) => {
        show({ phase: 'offline' })
        finish('open', e?.message ?? String(e))
      }
      autoUpdater.on('update-available', onAvailable)
      autoUpdater.on('update-not-available', onNone)
      autoUpdater.on('download-progress', onProgress)
      autoUpdater.on('update-downloaded', onDownloaded)
      autoUpdater.on('error', onError)
      skip?.then(() => finish('open', 'pessoa clicou em Abrir agora'))
      show({ phase: 'checking' })
      autoUpdater
        .checkForUpdates()
        .then((r) => {
          if (!r) finish('open', 'atualizador desligado')
        })
        .catch(onError)
    })
  }

  return {
    get state() {
      return state
    },
    enabled,
    check,
    startupCheck,
    /** Com o app aberto: procura a cada 4 horas (e logo após abrir, se a abertura não procurou). */
    start({ checkedAtStartup = false } = {}) {
      if (!checkedAtStartup) setTimeout(check, 8000)
      setInterval(check, 4 * 60 * 60 * 1000)
    },
    install() {
      log('instalando', state.version)
      beforeInstall?.()
      // Instalador com a tela própria ("Atualizando o VideoMaking…"), que reabre o app sozinho no fim.
      autoUpdater.quitAndInstall(false, true)
    },
    /** Notas da versão que acabou de ser instalada (só se foi atualização grande e ainda não foi vista). */
    whatsNew() {
      const s = readState()
      if (s.pending && s.pending.version === app.getVersion() && !s.seen?.includes(app.getVersion())) {
        return s.pending.big ? { version: s.pending.version, notes: s.pending.notes } : null
      }
      return null
    },
    dismissWhatsNew() {
      const s = readState()
      writeState({ ...s, seen: [...(s.seen ?? []), app.getVersion()].slice(-20), pending: undefined })
    },
  }
}
