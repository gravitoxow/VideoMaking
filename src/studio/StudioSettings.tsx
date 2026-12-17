import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { call, type Settings } from './api'
import { Field, Notice } from './ui'

interface Model {
  id: string
  name: string
  promptPrice: number
  completionPrice: number
}
interface Picks {
  flash: string
  sonnet: string
  opus: string
}

/** Custo aproximado em US$ de uma chamada típica (3 mil tokens de entrada, 4 mil de saída). */
const callCost = (m?: Model) => (m ? (3000 * m.promptPrice + 4000 * m.completionPrice) / 1e6 : null)
const money = (n: number | null) => (n == null ? '' : n < 0.01 ? '< US$ 0,01' : `≈ US$ ${n.toFixed(2).replace('.', ',')}`)
const PRESET_INFO: { id: Settings['directorPreset']; title: string; text: string; fast: keyof Picks; smart: keyof Picks }[] = [
  { id: 'cheap', title: 'Econômico', text: 'Gemini Flash em tudo. Bom para testar ideias e rascunhos; shots menos refinados.', fast: 'flash', smart: 'flash' },
  { id: 'balanced', title: 'Equilibrado (recomendado)', text: 'Gemini Flash para ideias e rascunho; Claude Sonnet para o roteiro final, a bíblia e os shots.', fast: 'flash', smart: 'sonnet' },
  { id: 'max', title: 'Máxima qualidade', text: 'Gemini Flash para ideias; Claude Opus no roteiro final, bíblia e shots. Mais caro.', fast: 'flash', smart: 'opus' },
]

export function StudioSettings({ onClose }: { onClose: () => void }) {
  const toast = useStore((s) => s.toast)
  const [s, setS] = useState<Settings | null>(null)
  const [hasGemini, setHasGemini] = useState(false)
  const [gKey, setGKey] = useState('')
  const [models, setModels] = useState<Model[]>([])
  const [picks, setPicks] = useState<Picks | null>(null)

  useEffect(() => {
    call<{ settings: Settings; hasGeminiKey: boolean }>('GET', '/settings').then((r) => {
      setS(r.settings)
      setHasGemini(r.hasGeminiKey)
    })
    call<{ models: Model[]; picks: Picks }>('GET', '/models')
      .then((r) => {
        setModels(r.models)
        setPicks(r.picks)
      })
      .catch(() => toast('Não consegui listar os modelos da OpenRouter (verifique a chave).', 'error'))
  }, [toast])

  if (!s) return null
  const save = async () => {
    const r = await call<{ settings: Settings; hasGeminiKey: boolean }>('POST', '/settings', { ...s, ...(gKey ? { geminiKey: gKey } : {}) })
    setS(r.settings)
    setHasGemini(r.hasGeminiKey)
    setGKey('')
    toast('Configurações do Estúdio salvas.', 'success')
    onClose()
  }
  const byId = (id?: string) => models.find((m) => m.id === id)
  const nice = (id?: string) => byId(id)?.name ?? id ?? '…'
  const opt = (m: Model) => `${m.name} · ${money(callCost(m))} por rascunho`
  const sorted = [...models].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal st-settings" role="dialog" aria-label="Configurações do Estúdio">
        <header>
          <h2>Configurações do Estúdio</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="st-stack">
          <div className="st-presets" role="radiogroup" aria-label="Perfil do Diretor">
            <strong>Quanto gastar com o cérebro do Diretor?</strong>
            {PRESET_INFO.map((x) => {
              const f = picks?.[x.fast]
              const sm = picks?.[x.smart]
              const on = s.directorPreset === x.id && !s.directorFast && !s.directorSmart
              return (
                <button key={x.id} type="button" role="radio" aria-checked={on} className={`st-preset ${on ? 'on' : ''}`} onClick={() => setS({ ...s, directorPreset: x.id, directorFast: '', directorSmart: '' })}>
                  <b>{x.title}</b>
                  <span>{x.text}</span>
                  <small>
                    Ideias/rascunhos: {nice(f)} · Final/shots: {nice(sm)}
                  </small>
                </button>
              )
            })}
          </div>
          <details className="st-adv">
            <summary>Escolher modelos um por um</summary>
            <Field label="Ideias, rascunho do roteiro, revisões e texto do YouTube" hint="Rápido e barato. Automático = Gemini Flash mais novo.">
              <select value={s.directorFast} onChange={(e) => setS({ ...s, directorFast: e.target.value })}>
                <option value="">Automático ({nice(picks?.flash)})</option>
                {sorted.map((m) => (
                  <option key={m.id} value={m.id}>
                    {opt(m)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Roteiro final, personagens e shots" hint="É onde a qualidade pesa mais. Automático = o do perfil escolhido acima.">
              <select value={s.directorSmart} onChange={(e) => setS({ ...s, directorSmart: e.target.value })}>
                <option value="">Automático (pelo perfil)</option>
                {sorted.map((m) => (
                  <option key={m.id} value={m.id}>
                    {opt(m)}
                  </option>
                ))}
              </select>
            </Field>
          </details>
          <Notice>
            O <b>modelo de vídeo</b> e o <b>editor</b> se escolhem pelos botões "Vídeo" e "Editor" no topo do Estúdio, com preço e selos.
          </Notice>
          <Field label="Imagens geradas por">
            <select value={s.imageProvider} onChange={(e) => setS({ ...s, imageProvider: e.target.value as Settings['imageProvider'] })}>
              <option value="openrouter">OpenRouter (usa a mesma chave, sem configurar nada)</option>
              <option value="gemini">Google AI Studio / Gemini (chave própria, tem cota grátis)</option>
            </select>
          </Field>
          {s.imageProvider === 'openrouter' ? (
            <Field label="Modelo de imagem da OpenRouter" hint="Ex.: google/gemini-2.5-flash-image. Se existir um mais novo, cole o id aqui.">
              <input value={s.imageModelOpenrouter} onChange={(e) => setS({ ...s, imageModelOpenrouter: e.target.value })} />
            </Field>
          ) : (
            <>
              <Field label="Modelo de imagem do Gemini" hint="Ex.: gemini-2.5-flash-image">
                <input value={s.imageModelGemini} onChange={(e) => setS({ ...s, imageModelGemini: e.target.value })} />
              </Field>
              <Field label={`Chave do Google AI Studio ${hasGemini ? '(já salva ✓)' : ''}`}>
                <input type="password" placeholder={hasGemini ? 'deixe vazio para manter a atual' : 'cole a chave aqui'} value={gKey} onChange={(e) => setGKey(e.target.value)} />
              </Field>
              <Notice>
                <b>Como pegar a chave (2 minutos):</b> abra <b>aistudio.google.com/apikey</b>, entre com sua conta Google, clique em <b>Criar chave de API</b>, copie e cole aqui. A chave fica só no seu computador (arquivo .env.local).
              </Notice>
            </>
          )}
          <Field label="Custo estimado por imagem (US$)" hint="Usado para o orçamento; o custo real é registrado quando a API informa.">
            <input type="number" step={0.01} min={0} value={s.imageCostUsd} onChange={(e) => setS({ ...s, imageCostUsd: Number(e.target.value) })} />
          </Field>
        </div>
        <div className="modal-actions end">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn--primary" onClick={save}>
            Salvar
          </button>
        </div>
      </div>
    </div>
  )
}
