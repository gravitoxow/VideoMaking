import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { call, type Settings } from './api'
import { Field, Notice } from './ui'

interface Model {
  id: string
  name: string
}

export function StudioSettings({ onClose }: { onClose: () => void }) {
  const toast = useStore((s) => s.toast)
  const [s, setS] = useState<Settings | null>(null)
  const [hasGemini, setHasGemini] = useState(false)
  const [gKey, setGKey] = useState('')
  const [models, setModels] = useState<Model[]>([])
  const [suggested, setSuggested] = useState('')

  useEffect(() => {
    call<{ settings: Settings; hasGeminiKey: boolean }>('GET', '/settings').then((r) => {
      setS(r.settings)
      setHasGemini(r.hasGeminiKey)
    })
    call<{ models: Model[]; suggested: string }>('GET', '/models')
      .then((r) => {
        setModels(r.models)
        setSuggested(r.suggested)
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
  const dirId = s.directorModel || suggested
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
          <Field label="Modelo do Diretor (escreve roteiro e planeja shots)" hint="Escolhemos o Claude Opus mais novo disponível na sua OpenRouter. Troque se quiser economizar (Sonnet) ou testar outro.">
            <select value={dirId} onChange={(e) => setS({ ...s, directorModel: e.target.value })}>
              {!models.some((m) => m.id === dirId) && <option value={dirId}>{dirId}</option>}
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.id})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Modelo de vídeo">
            <input value={s.videoModel} onChange={(e) => setS({ ...s, videoModel: e.target.value })} />
          </Field>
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
