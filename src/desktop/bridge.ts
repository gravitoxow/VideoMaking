// Ponte com o app desktop (Electron). No navegador comum (npm run dev) não existe e tudo some.
export interface UpdateState {
  status: 'idle' | 'checking' | 'uptodate' | 'downloading' | 'ready' | 'error'
  current: string
  version?: string
  percent?: number
  big?: boolean
  notes?: string
  error?: string
  dev?: boolean
  checkedAt?: number
}

/** Um app de IA que pode usar o MCP do VideoMaking (Claude Desktop, Codex, Cursor...). */
export interface AiClient {
  id: string
  name: string
  /** a pasta do app existe neste computador */
  installed: boolean
  canConnect: boolean
  connected: boolean
  /** a entrada aponta para este VideoMaking (false = caminho antigo, conectar de novo) */
  current: boolean
  error?: string
}

export interface AiConnectResult {
  ok: boolean
  name: string
  files: string[]
  lines: string[]
  next?: string
}

export interface VmDesktop {
  isDesktop: true
  getInfo(): Promise<{ version: string; dataDir: string; update: UpdateState }>
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  getWhatsNew(): Promise<{ version: string; notes: string } | null>
  dismissWhatsNew(): Promise<void>
  saveKey(key: string): Promise<void>
  shareKey(enabled: boolean): Promise<void>
  getSavedKey(): Promise<string | null>
  openDataFolder(): Promise<void>
  connectClaude(): Promise<void>
  listAiClients?(): Promise<AiClient[]>
  connectAi?(id: string): Promise<AiConnectResult>
  disconnectAi?(id: string): Promise<AiConnectResult>
  getMcpSnippets?(): Promise<{ json: string; toml: string }>
  onUpdate(cb: (s: UpdateState) => void): () => void
}

declare global {
  interface Window {
    vmDesktop?: VmDesktop
  }
}

export const isDesktop = typeof window !== 'undefined' && !!window.vmDesktop
// Só use `desktop` quando isDesktop for verdadeiro.
export const desktop = (typeof window !== 'undefined' ? window.vmDesktop : undefined) as VmDesktop
