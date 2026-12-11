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

export interface VmDesktop {
  isDesktop: true
  getInfo(): Promise<{ version: string; dataDir: string; update: UpdateState }>
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  getWhatsNew(): Promise<{ version: string; notes: string } | null>
  dismissWhatsNew(): Promise<void>
  getSavedKey(): Promise<string | null>
  openDataFolder(): Promise<void>
  connectClaude(): Promise<void>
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
