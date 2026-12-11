// Atualização automática (GitHub Releases). Procura ao abrir e a cada 4 horas, baixa em segundo
// plano e avisa para reiniciar. Em atualizações grandes (muda o 1º ou o 2º número da versão),
// guarda as notas da versão para mostrar a tela "O que há de novo" depois de reiniciar.
import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import electronUpdater from 'electron-updater'

const { autoUpdater } = electronUpdater
const STATE_FILE = () => join(app.getPath('userData'), 'update-state.json')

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
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true // se você fechar sem reiniciar, instala ao sair
    autoUpdater.on('checking-for-update', () => set({ status: 'checking' }))
    autoUpdater.on('update-not-available', () => set({ status: 'uptodate', checkedAt: Date.now() }))
    autoUpdater.on('update-available', (info) =>
      set({ status: 'downloading', version: info.version, percent: 0, big: isBigUpdate(app.getVersion(), info.version), notes: notesToText(info.releaseNotes) }),
    )
    autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }))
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

  return {
    get state() {
      return state
    },
    check,
    start() {
      setTimeout(check, 8000)
      setInterval(check, 4 * 60 * 60 * 1000)
    },
    install() {
      beforeInstall?.()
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
