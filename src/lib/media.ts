// Armazena arquivos (imagens, vídeos, áudios e resultados) no IndexedDB do navegador,
// para que nada se perca ao recarregar a página.
import { createStore, del, get, set } from 'idb-keyval'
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
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}
