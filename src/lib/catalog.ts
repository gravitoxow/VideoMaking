// Catálogo de modelos do Canvas: busca a lista da OpenRouter sozinho e avisa dos lançamentos.
import { BUILTIN_MODELS, specFromApi } from './models'
import { OpenRouterClient } from './openrouter'
import { fitToCatalog, useStore } from './store'

const HOUR = 60 * 60_000

let running: Promise<boolean> | null = null

/**
 * Atualiza modelos, preços, limites e ranking. A lista é pública (não usa a chave nem créditos).
 * Se a OpenRouter não responder, fica tudo como estava.
 */
export function syncCatalog(force = false): Promise<boolean> {
  running ??= doSync(force).finally(() => {
    running = null
  })
  return running
}

async function doSync(force: boolean): Promise<boolean> {
  const { baseUrl } = useStore.getState()
  const [list, ranking] = await Promise.all([
    new OpenRouterClient('', baseUrl).listVideoModels().catch(() => null),
    fetch(`/local-api/video-ranking${force ? '?refresh' : ''}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ ids?: string[]; at?: number }>) : null))
      .catch(() => null),
  ])
  const st = useStore.getState()
  if (ranking?.ids?.length) useStore.setState({ ranking: { ids: ranking.ids, at: ranking.at ?? Date.now() } })
  const raw = (Array.isArray(list?.data) ? list.data : []).filter((m) => typeof m?.id === 'string')
  if (!raw.length) return false

  const specs = raw.map((m) => specFromApi(m, BUILTIN_MODELS.find((b) => b.id === m.id)))
  const ids = specs.map((m) => m.id)
  // na primeira vez tudo seria "novo": só guarda a lista
  const arrived = st.knownModels.length ? specs.filter((m) => !st.knownModels.includes(m.id)) : []
  useStore.setState({
    syncedModels: specs,
    syncedAt: Date.now(),
    knownModels: [...new Set([...st.knownModels, ...ids])],
    freshModels: [...new Set([...st.freshModels.filter((id) => ids.includes(id)), ...arrived.map((m) => m.id)])],
  })
  fitToCatalog()
  if (arrived.length)
    st.toast(
      arrived.length === 1 ? `Lançamento na OpenRouter: ${arrived[0].name}. Já dá para usar no Canvas.` : `${arrived.length} modelos novos na OpenRouter: ${arrived.slice(0, 3).map((m) => m.name).join(', ')}${arrived.length > 3 ? '…' : ''}.`,
      'info',
    )
  return true
}

/** Atualiza se a última vez foi há mais de `maxAge`. */
export function refreshIfOld(maxAge = HOUR) {
  if (Date.now() - useStore.getState().syncedAt > maxAge) void syncCatalog()
}

/** Ao abrir o app, a cada hora e ao voltar para a janela. */
export function keepCatalogFresh() {
  const check = () => {
    if (document.visibilityState === 'visible') refreshIfOld()
  }
  void syncCatalog()
  const t = setInterval(check, 10 * 60_000)
  window.addEventListener('focus', check)
  window.addEventListener('online', check)
  return () => {
    clearInterval(t)
    window.removeEventListener('focus', check)
    window.removeEventListener('online', check)
  }
}

