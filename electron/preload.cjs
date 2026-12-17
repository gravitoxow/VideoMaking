// Ponte segura entre a janela (site) e o app desktop.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('vmDesktop', {
  isDesktop: true,
  getInfo: () => ipcRenderer.invoke('vm:info'),
  checkForUpdates: () => ipcRenderer.invoke('vm:check-update'),
  installUpdate: () => ipcRenderer.invoke('vm:install-update'),
  getWhatsNew: () => ipcRenderer.invoke('vm:whats-new'),
  dismissWhatsNew: () => ipcRenderer.invoke('vm:dismiss-whats-new'),
  saveKey: (value) => ipcRenderer.invoke('vm:save-key', value),
  shareKey: (enabled) => ipcRenderer.invoke('vm:share-key',enabled),
  getSavedKey: () => ipcRenderer.invoke('vm:get-key'),
  openDataFolder: () => ipcRenderer.invoke('vm:open-data'),
  connectClaude: () => ipcRenderer.invoke('vm:connect-claude'),
  listAiClients: () => ipcRenderer.invoke('vm:mcp-clients'),
  connectAi: (id) => ipcRenderer.invoke('vm:mcp-connect', id),
  disconnectAi: (id) => ipcRenderer.invoke('vm:mcp-disconnect', id),
  getMcpSnippets: () => ipcRenderer.invoke('vm:mcp-snippets'),
  onUpdate: (cb) => {
    const fn = (_e, state) => cb(state)
    ipcRenderer.on('vm:update-state', fn)
    return () => ipcRenderer.removeListener('vm:update-state', fn)
  },
})
