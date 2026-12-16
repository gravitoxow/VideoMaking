// VideoMaking · app desktop (Electron). Abre uma janela própria, sobe o servidor embutido
// (site + API local + proxy da OpenRouter) e cuida das atualizações automáticas.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP_DIR = join(HERE, '..')
const PORT = Number(process.env.VM_PORT) || 47831 // fixa: o endereço guarda seus fluxos e a chave dentro do app
const ICON = join(APP_DIR, 'build', 'icon.png')
const ORIGIN = `http://127.0.0.1:${PORT}`

/**
 * true só para páginas do próprio app. Antes era `url.startsWith('http://127.0.0.1:47831')`, que também aceitava
 * endereços como http://127.0.0.1:47831@site-qualquer.com (o "127.0.0.1:47831" vira usuário:senha e o site é outro),
 * e esse site teria acesso à ponte do app (inclusive à chave salva).
 */
function isAppUrl(url) {
  try {
    return new URL(url).origin === ORIGIN
  } catch {
    return false
  }
}

const isWebUrl = (url) => /^https?:\/\//i.test(String(url))

// Permissões do navegador interno: só o que o app usa (copiar texto e tela cheia do vídeo).
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen'])

/** IPC só responde a páginas do próprio app. */
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isAppUrl(event.senderFrame?.url ?? '')) throw new Error('origem não permitida')
    return fn(...args)
  })
}

app.setAppUserModelId('com.videomaking.app')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let win = null
  let tray = null
  let server = null
  let updater = null
  let quitting = false

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  // ---- pasta de dados (fora do programa, sobrevive às atualizações) ----
  const dataDir = process.env.VM_DATA_DIR || join(app.getPath('documents'), 'VideoMaking')
  process.env.VM_DATA_DIR = dataDir
  mkdirSync(dataDir, { recursive: true })

  async function offerLegacyImport() {
    const legacy = join(app.getPath('documents'), 'Claude', 'VideoMaking')
    const marker = join(app.getPath('userData'), 'legacy-import.json')
    if (existsSync(marker) || existsSync(join(dataDir, '.env.local')) || !existsSync(join(legacy, '.env.local'))) return
    const r = await dialog.showMessageBox({
      type: 'question',
      title: 'VideoMaking',
      message: 'Encontrei seus dados da versão antiga.',
      detail: `Quer copiar sua chave, vídeos, projetos do Estúdio, referências e prompts de\n${legacy}\npara a nova pasta ${dataDir}?\n\nA pasta antiga não é alterada.`,
      buttons: ['Copiar agora', 'Agora não'],
      defaultId: 0,
    })
    writeFileSync(marker, JSON.stringify({ asked: Date.now(), copied: r.response === 0 }))
    if (r.response !== 0) return
    for (const item of ['.env.local', 'outputs', 'studio', 'referencias', 'prompts']) {
      const from = join(legacy, item)
      if (existsSync(from)) cpSync(from, join(dataDir, item), { recursive: true, force: false, errorOnExist: false })
    }
  }

  // ---- janela ----
  function boundsFile() {
    return join(app.getPath('userData'), 'window.json')
  }
  function loadBounds() {
    try {
      return JSON.parse(readFileSync(boundsFile(), 'utf8'))
    } catch {
      return { width: 1440, height: 900 }
    }
  }

  function createWindow() {
    const b = loadBounds()
    win = new BrowserWindow({
      ...b,
      minWidth: 980,
      minHeight: 640,
      title: 'VideoMaking',
      icon: ICON,
      backgroundColor: '#0b0b0f',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: join(HERE, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    if (b.maximized) win.maximize()
    win.once('ready-to-show', () => win.show())
    win.loadURL(`${ORIGIN}/`)
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url) && !isAppUrl(url)) shell.openExternal(url)
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (e, url) => {
      if (!isAppUrl(url)) {
        e.preventDefault()
        if (isWebUrl(url)) shell.openExternal(url)
      }
    })
    win.webContents.on('will-redirect', (e, url) => {
      if (!isAppUrl(url)) e.preventDefault()
    })
    win.webContents.on('will-attach-webview', (e) => e.preventDefault())
    win.on('close', () => {
      try {
        writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }))
      } catch {
        /* ignora */
      }
    })
    win.on('closed', () => {
      win = null
      app.quit()
    })
  }

  // ---- ações (menu, bandeja e site) ----
  const openData = () => shell.openPath(dataDir)
  async function connectClaude() {
    const { connect, NEXT_STEPS } = await import(pathToFileURL(join(APP_DIR, 'tools', 'conectar-claude.mjs')).href)
    const lines = []
    const n = connect((l) => lines.push(l))
    await dialog.showMessageBox(win ?? undefined, {
      type: n ? 'info' : 'warning',
      title: 'Conectar ao Claude',
      message: n ? 'Pronto! O Claude Desktop agora conhece o VideoMaking.' : 'Não encontrei o Claude Desktop para configurar.',
      detail: `${lines.join('\n')}\n${n ? NEXT_STEPS.split('Claude Code')[0] : ''}`.trim(),
    })
  }
  const checkNow = () => updater.check()

  function buildMenus() {
    const items = [
      { label: 'Abrir VideoMaking', click: () => (win ? win.show() : createWindow()) },
      { label: 'Procurar atualizações', click: checkNow },
      { label: 'Abrir pasta dos meus dados', click: openData },
      { label: 'Conectar ao Claude Desktop', click: connectClaude },
      { type: 'separator' },
      { label: 'Sair', click: () => app.quit() },
    ]
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 }))
    tray.setToolTip(`VideoMaking ${app.getVersion()}`)
    tray.setContextMenu(Menu.buildFromTemplate(items))
    tray.on('click', () => win?.show())
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { label: 'Arquivo', submenu: items.slice(1) },
        { label: 'Editar', submenu: [{ role: 'undo', label: 'Desfazer' }, { role: 'redo', label: 'Refazer' }, { type: 'separator' }, { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' }] },
        { label: 'Exibir', submenu: [{ role: 'reload', label: 'Recarregar' }, { role: 'togglefullscreen', label: 'Tela cheia' }, { role: 'zoomIn', label: 'Aumentar' }, { role: 'zoomOut', label: 'Diminuir' }, { role: 'resetZoom', label: 'Tamanho normal' }, { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' }] },
      ]),
    )
  }

  app.whenReady().then(async () => {
    try {
      await offerLegacyImport()
      const { startServer } = await import(pathToFileURL(join(APP_DIR, 'server', 'server.mjs')).href)
      server = await startServer({ distDir: join(APP_DIR, 'dist'), port: PORT })
    } catch (e) {
      const busy = e?.code === 'EADDRINUSE'
      dialog.showErrorBox('VideoMaking', busy ? `A porta ${PORT} já está em uso (talvez outro VideoMaking ou o modo desenvolvimento aberto). Feche e tente de novo.` : String(e?.stack ?? e))
      app.exit(1)
      return
    }

    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission) && isAppUrl(wc.getURL()))
    })
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => ALLOWED_PERMISSIONS.has(permission) && isAppUrl(origin ?? ''))

    const { createUpdater } = await import('./updates.mjs')
    updater = createUpdater({
      onState: (s) => win?.webContents.send('vm:update-state', s),
      beforeInstall: () => {
        quitting = true
        server?.close()
      },
    })
    handle('vm:info', () => ({ version: app.getVersion(), dataDir, update: updater.state }))
    handle('vm:check-update', () => updater.check())
    handle('vm:install-update', () => updater.install())
    handle('vm:whats-new', () => updater.whatsNew())
    handle('vm:dismiss-whats-new', () => updater.dismissWhatsNew())
    // A chave salva em .env.local (feita pelo app antigo ou pela CLI) volta para a tela sozinha.
    handle('vm:get-key', async () => {
      const { readEnvFile } = await import(pathToFileURL(join(APP_DIR, 'tools', 'core.mjs')).href)
      return readEnvFile().OPENROUTER_API_KEY ?? null
    })
    handle('vm:open-data', openData)
    handle('vm:connect-claude', connectClaude)

    buildMenus()
    createWindow()
    updater.start()
  })

  app.on('before-quit', () => {
    quitting = true
  })
  app.on('window-all-closed', () => {
    if (!quitting) app.quit()
  })
}
