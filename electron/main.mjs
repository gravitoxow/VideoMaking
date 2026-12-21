// VideoMaking · app desktop (Electron). Mostra a tela de abertura (que atualiza o app antes de abrir, quando tem
// versão nova), sobe o servidor embutido (site + API local + proxy da OpenRouter) e abre a janela própria.
import { randomUUID } from 'node:crypto'
import { app, safeStorage, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron'
import { renameSync, rmSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP_DIR = join(HERE, '..')
const PORT = Number(process.env.VM_PORT) || 47831 // fixa: o endereço guarda seus fluxos e a chave dentro do app
// Ícones dentro de electron/ (a pasta build/ não vai para o app instalado). No Windows o .ico tem todos os tamanhos.
const ICON = join(HERE, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png')
/** Tempo mínimo da tela de abertura, para ela não piscar quando não há atualização. */
const MIN_SPLASH_MS = 900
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
  let splash = null
  let splashShownAt = 0
  let splashMinMs = MIN_SPLASH_MS
  let splashState = null
  let closingSplash = false
  let tray = null
  let server = null
  let updater = null
  let quitting = false

  app.on('second-instance', () => {
    const w = win ?? splash
    if (w && !w.isDestroyed()) {
      if (w.isMinimized()) w.restore()
      w.focus()
    }
  })

  /** true se esta é a primeira abertura depois de uma atualização (guarda a versão da última abertura). */
  function versionChanged() {
    const file = join(app.getPath('userData'), 'last-version.txt')
    let last = null
    try {
      last = readFileSync(file, 'utf8').trim()
    } catch {
      /* primeira abertura */
    }
    try {
      writeFileSync(file, app.getVersion())
    } catch {
      /* sem problema */
    }
    return !!last && last !== app.getVersion()
  }

  // ---- tela de abertura (procura e instala a atualização antes de abrir a janela) ----
  /** Abre a tela de abertura. Devolve uma promessa que resolve quando a pessoa clica em "Abrir agora". */
  function createSplash(firstPhase) {
    let skip
    const skipped = new Promise((resolve) => (skip = resolve))
    splash = new BrowserWindow({
      width: 440,
      height: 300,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      center: true,
      show: false,
      title: 'VideoMaking',
      icon: ICON,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    // a primeira etapa já vai no endereço, para a tela não começar com outro texto
    splash.loadFile(join(HERE, 'splash.html'), { query: { v: app.getVersion(), fase: firstPhase } })
    splash.once('ready-to-show', () => {
      splashShownAt = Date.now()
      splash?.show()
    })
    splash.webContents.on('did-finish-load', () => splashState && showSplash(splashState))
    splash.webContents.on('will-navigate', (e) => e.preventDefault())
    splash.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    splash.webContents.on('did-navigate-in-page', (_e, url) => {
      if (url.endsWith('#abrir')) skip()
    })
    splash.on('closed', () => {
      splash = null
      // fechada pela pessoa (Alt+F4) antes da janela principal: encerra o app
      if (!closingSplash && !win) {
        quitting = true
        app.quit()
      }
    })
    return skipped
  }
  function showSplash(state) {
    splashState = state
    if (!splash || splash.isDestroyed()) return
    splash.webContents.executeJavaScript(`window.vmSplash && window.vmSplash(${JSON.stringify(state)})`).catch(() => {})
  }
  function closeSplash() {
    closingSplash = true
    if (splash && !splash.isDestroyed()) splash.close()
  }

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
      backgroundColor: '#0f3b40',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: join(HERE, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    if (b.maximized) win.maximize()
    // Mostra a janela só depois que a página carregou (sem o quadro preto do início); a tela de abertura fica um
    // instante mínimo e some quando a janela aparece.
    const painted = new Promise((resolve) => win.once('ready-to-show', resolve))
    const loaded = new Promise((resolve) => {
      win.webContents.once('did-finish-load', resolve)
      win.webContents.once('did-fail-load', resolve)
    })
    Promise.race([Promise.all([painted, loaded]), new Promise((r) => setTimeout(r, 10_000))]).then(() => {
      const wait = splash ? Math.max(250, splashMinMs - (Date.now() - (splashShownAt || Date.now()))) : 0
      setTimeout(() => {
        win?.show()
        closeSplash()
      }, wait)
    })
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
  const mcpClients = () => import(pathToFileURL(join(APP_DIR, 'tools', 'lib', 'mcp-clients.mjs')).href)
  const MCP_IDS = ['claude', 'codex', 'cursor', 'gemini', 'vscode']

  /** Conecta o MCP do VideoMaking a um app de IA. Pelo menu mostra uma janela; pela tela devolve o resultado. */
  async function connectAi(id, { quiet = false } = {}) {
    if (!MCP_IDS.includes(id)) throw new Error('app desconhecido')
    const { connectClient } = await mcpClients()
    const r = connectClient(id)
    if (!quiet) {
      await dialog.showMessageBox(win ?? undefined, {
        type: r.ok ? 'info' : 'warning',
        title: `Conectar ao ${r.name}`,
        message: r.ok ? `Pronto! O ${r.name} agora conhece o VideoMaking.` : `Não consegui conectar ao ${r.name}.`,
        detail: `${r.lines.join('\n')}${r.next ? `\n\nAgora: ${r.next}` : ''}`,
      })
    }
    return r
  }
  async function disconnectAi(id) {
    if (!MCP_IDS.includes(id)) throw new Error('app desconhecido')
    const { disconnectClient } = await mcpClients()
    return disconnectClient(id)
  }
  const connectClaude = () => connectAi('claude')
  async function copyMcpConfig() {
    const { snippets } = await mcpClients()
    clipboard.writeText(snippets().json)
    await dialog.showMessageBox(win ?? undefined, {
      type: 'info',
      title: 'Configuração do MCP copiada',
      message: 'Copiei a configuração do VideoMaking (formato "mcpServers").',
      detail: 'Cole no arquivo de servidores MCP do app de IA que você usa (a maioria aceita esse formato) e reinicie o app.\n\nCodex, Cursor, Gemini CLI, VS Code e Claude Desktop são configurados sozinhos pelo menu Arquivo → Conectar a uma IA.',
    })
  }
  const checkNow = () => updater.check()

  function buildMenus() {
    const items = [
      { label: 'Abrir VideoMaking', click: () => (win ? win.show() : createWindow()) },
      { label: 'Procurar atualizações', click: checkNow },
      { label: 'Abrir pasta dos meus dados', click: openData },
      {
        label: 'Conectar a uma IA',
        submenu: [
          { label: 'Claude Desktop', click: connectClaude },
          { label: 'Codex (app do ChatGPT, CLI e VS Code)', click: () => connectAi('codex') },
          { label: 'Cursor', click: () => connectAi('cursor') },
          { label: 'Gemini CLI', click: () => connectAi('gemini') },
          { label: 'VS Code (Copilot)', click: () => connectAi('vscode') },
          { type: 'separator' },
          { label: 'Copiar configuração para outro app', click: copyMcpConfig },
        ],
      },
      { type: 'separator' },
      { label: 'Sair', click: () => app.quit() },
    ]
    tray = new Tray(process.platform === 'win32' ? ICON : nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 }))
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
    // Primeira abertura depois de uma atualização: o instalador passa --updated, e a versão mudou desde a última
    // abertura (cobre também a atualização instalada ao fechar o app).
    const changed = versionChanged()
    const justUpdated = process.argv.includes('--updated') || changed
    const skipped = createSplash(justUpdated ? 'updated' : app.isPackaged ? 'checking' : 'opening')

    const { createUpdater, log: updateLog } = await import('./updates.mjs')
    updater = createUpdater({
      onState: (s) => win?.webContents.send('vm:update-state', s),
      beforeInstall: () => {
        quitting = true
        server?.close()
      },
    })

    if (justUpdated) {
      updateLog('aberto já atualizado para', app.getVersion())
      showSplash({ phase: 'updated', version: app.getVersion() })
      splashMinMs = 1800
    } else {
      // Tem versão nova? Baixa e instala agora, antes de abrir. O instalador reabre o app já atualizado.
      const next = await updater.startupCheck({ show: showSplash, skip: skipped })
      if (quitting) return
      if (next === 'install') {
        setTimeout(() => updater.install(), 900) // tempo de ler "Instalando a versão X…"
        return
      }
      showSplash({ phase: 'opening' })
    }

    try {
      await offerLegacyImport()
      const { startServer } = await import(pathToFileURL(join(APP_DIR, 'server', 'server.mjs')).href)
      const token = randomUUID()
      server = await startServer({ distDir: join(APP_DIR, 'dist'), port: PORT, token })
      session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
        const headers = details.requestHeaders
        if (isAppUrl(details.url)) headers['X-VM-Session'] = token
        else for (const name of Object.keys(headers)) if (name.toLowerCase()==='x-vm-session') delete headers[name]
        callback({ requestHeaders: headers })
      })
    } catch (e) {
      const busy = e?.code === 'EADDRINUSE'
      closeSplash()
      dialog.showErrorBox('VideoMaking', busy ? `A porta ${PORT} já está em uso (talvez outro VideoMaking ou o modo desenvolvimento aberto). Feche e tente de novo.` : String(e?.stack ?? e))
      app.exit(1)
      return
    }

    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission) && isAppUrl(wc.getURL()))
    })
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => ALLOWED_PERMISSIONS.has(permission) && isAppUrl(origin ?? ''))

    handle('vm:info', () => ({ version: app.getVersion(), dataDir, update: updater.state }))
    handle('vm:check-update', () => updater.check())
    handle('vm:install-update', () => updater.install())
    handle('vm:whats-new', () => updater.whatsNew())
    handle('vm:dismiss-whats-new', () => updater.dismissWhatsNew())
    const core = await import(pathToFileURL(join(APP_DIR,'tools', 'lib', 'core.mjs')).href)
    const vault = join(app.getPath('userData'),'openrouter.enc')
    const storeKey = (value) => {
      if (!value) {
        rmSync(vault,{force:true})
        core.setDesktopKey('')
        return
      }
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Cofre do sistema indisponível.')
      writeFileSync(vault+'.tmp',safeStorage.encryptString(value))
      renameSync(vault+'.tmp',vault)
      core.setDesktopKey(value)
    }
    try {
      if (existsSync(vault)) core.setDesktopKey(safeStorage.decryptString(readFileSync(vault)))
      else if (core.readEnvFile().OPENROUTER_API_KEY) storeKey(core.readEnvFile().OPENROUTER_API_KEY)
    } catch { dialog.showErrorBox('VideoMaking','Não consegui abrir o cofre. Salve a chave novamente.') }
    handle('vm:get-key', () => core.config().apiKey ? 'vm-desktop' : null)
    handle('vm:save-key', (key) => {
      if (typeof key !== 'string' || key==='vm-desktop' || key.length>1024 || /\s/.test(key)) throw new Error('Chave inválida.')
      storeKey(key)
    })
    handle('vm:share-key', (enabled) => {
      core.writeEnvValue('OPENROUTER_API_KEY',enabled===true ? core.config().apiKey : '')
    })
    handle('vm:open-data', openData)
    handle('vm:connect-claude', connectClaude)
    handle('vm:mcp-clients', async () => (await mcpClients()).listClients())
    handle('vm:mcp-connect', (id) => connectAi(String(id), { quiet: true }))
    handle('vm:mcp-disconnect', (id) => disconnectAi(String(id)))
    handle('vm:mcp-snippets', async () => (await mcpClients()).snippets())

    buildMenus()
    createWindow()
    updater.start({ checkedAtStartup: updater.enabled && !justUpdated })
  })

  app.on('before-quit', () => {
    quitting = true
  })
  app.on('window-all-closed', () => {
    if (!quitting) app.quit()
  })
}
