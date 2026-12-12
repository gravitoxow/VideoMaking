// Armazena arquivos (imagens, vídeos, áudios e resultados) no IndexedDB do navegador,
// para que nada se perca ao recarregar a página.
import { createStore, del, entries, get, set } from 'idb-keyval'
import { nanoid } from 'nanoid'

const store = createStore('videomaking', 'media')
const urlCache = new Map<string, string>()

export interface StoredMedia {
  blob: Blob
  name: string
  type: string
}

export async function putMedia(blob: Blob, name = 'arquivo'): Promise<string> {
  const id = nanoid()
  await set(id, { blob, name, type: blob.type } satisfies StoredMedia, store)
  return id
}

export async function getMedia(id: string): Promise<StoredMedia | undefined> {
  return get<StoredMedia>(id, store)
}

export async function deleteMedia(id: string) {
  const u = urlCache.get(id)
  if (u) URL.revokeObjectURL(u)
  urlCache.delete(id)
  await del(id, store)
}

export async function mediaObjectUrl(id: string): Promise<string | undefined> {
  const hit = urlCache.get(id)
  if (hit) return hit
  const m = await getMedia(id)
  if (!m) return undefined
  const url = URL.createObjectURL(m.blob)
  urlCache.set(id, url)
  return url
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

export function kindOfMime(mime: string): 'image' | 'video' | 'audio' | null {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  return null
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}

// ---------------- armazenamento ----------------

export interface StorageReport {
  /** arquivos guardados pelo app (imagens, vídeos, áudios e resultados) */
  files: number
  bytes: number
  /** arquivos que nenhum nó, nenhuma entrada da galeria e nenhum passo do desfazer usa mais */
  orphans: { id: string; name: string; bytes: number }[]
  orphanBytes: number
  /** estimativa do navegador para tudo do app (inclui o que não é arquivo) */
  usage?: number
  quota?: number
  /** true = o navegador prometeu não apagar os dados sozinho quando o disco enche */
  persisted?: boolean
}

/** Lê o tamanho de cada arquivo guardado e separa os que não são usados por nada. */
export async function storageReport(referenced: Set<string>): Promise<StorageReport> {
  const all = await entries<string, StoredMedia>(store)
  let bytes = 0
  const orphans: StorageReport['orphans'] = []
  for (const [id, m] of all) {
    const size = m?.blob?.size ?? 0
    bytes += size
    if (!referenced.has(String(id))) orphans.push({ id: String(id), name: m?.name ?? 'arquivo', bytes: size })
  }
  const est = await navigator.storage?.estimate?.().catch(() => undefined)
  const persisted = await navigator.storage?.persisted?.().catch(() => undefined)
  return {
    files: all.length,
    bytes,
    orphans,
    orphanBytes: orphans.reduce((a, o) => a + o.bytes, 0),
    usage: est?.usage,
    quota: est?.quota,
    persisted,
  }
}

/**
 * Pede ao navegador para não apagar os dados do app sozinho quando o disco enche
 * (sem isso, o Chrome/Electron pode limpar o IndexedDB, e com ele os vídeos que você pagou).
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
