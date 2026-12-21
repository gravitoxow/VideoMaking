import { bindDialog } from '../lib/dialog'
import { useEffect, useState } from 'react'
import { AudioLines, Bot, Check, Image as ImageIcon, Settings2, X } from 'lucide-react'
import { useStore } from '../lib/store'
import { call, useStudio, type Settings } from './api'
import { Field, Notice, Spin, usd } from './ui'

interface Picks {
  flash: string
  sonnet: string
  opus: string
}

export function StudioSettings({ onClose, manual = false }: { onClose: () => void; manual?: boolean }) {
  const toast = useStore((x) => x.toast)
  const { settings, voices, hasGeminiKey, models, busy, project } = useStudio()
  const [form, setForm] = useState(settings)
  const [picks, setPicks] = useState<Picks>()
  const [google, setGoogle] = useState('')
  const [tab, show] = useState<'director' | 'images' | 'sound'>(manual ? 'images' : 'director')
  const images = tab === 'images'
  const [waiting, wait] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    if (!settings)
      call<{ settings: Settings; hasGeminiKey: boolean }>('GET', '/settings')
        .then((r) => {
          if (live) {
            setForm(r.settings)
            useStudio.setState({ hasGeminiKey: r.hasGeminiKey })
          }
        })
        .catch(() => {
          if (live) setError('Não foi possível carregar as preferências.')
        })
    call<{ picks: Picks }>('GET', '/models')
      .then((r) => {
        if (live) setPicks(r.picks)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [settings])
  const sorted = [...models].sort((a, b) => a.name.localeCompare(b.name))
  const name = (id?: string) => models.find((m) => m.id === id)?.name || id || 'Automático'
  const update = (patch: Partial<Settings>) => {
    if (form) setForm({ ...form, ...patch })
  }
  const selected = form?.imageProvider === 'gemini' ? 'imageModelGemini' : 'imageModelOpenrouter'
  const valid = !!form && !!form[selected]?.trim() && form.imageCostUsd >= 0.01 && form.imageCostUsd <= 2
  async function save() {
    if (!form || !valid) return
    setError('')
    wait(true)
    try {
      const patch = Object.fromEntries(Object.entries(form).filter(([key, v]) => v !== settings?.[key as keyof Settings]))
      const response = await call<{ settings: Settings; hasGeminiKey: boolean }>('POST', '/settings', {
        ...patch,
        ...(google.trim() ? { geminiKey: google.trim() } : {}),
      })
      useStudio.setState({ settings: response.settings, hasGeminiKey: response.hasGeminiKey })
      toast('Ajustes do Estúdio salvos.', 'success')
      onClose()
    } catch {
      setError('Falha ao salvar. Confira os campos e tente novamente.')
    } finally {
      wait(false)
    }
  }
  const close = () => {
    if (!waiting) onClose()
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal st-settings" ref={bindDialog} role="dialog" aria-modal="true" aria-label="Ajustes do Estúdio">
        <header>
          <h2>
            <Settings2 size={18} />
            Ajustes do Estúdio
          </h2>
          <button className="icon-btn" data-dialog-close aria-label="Fechar" disabled={waiting} onClick={close}>
            <X size={17} />
          </button>
        </header>
        <div className="catalog-tabs">
          <button aria-pressed={tab === 'director'} onClick={() => show('director')}>
            <Bot size={15} />
            Diretor
          </button>
          <button aria-pressed={images} onClick={() => show('images')}>
            <ImageIcon size={15} />
            Imagens e chave Google
          </button>
          <button aria-pressed={tab === 'sound'} onClick={() => show('sound')}>
            <AudioLines size={15} />
            Som
          </button>
        </div>
        {!form && !error && <Spin on />}
        {error && <Notice tone="bad">{error}</Notice>}
        {form &&
          (tab === 'sound' ? (
            <div className="st-stack">
              <Field label="Narrador padrão">
                <select value={form.narratorVoice} onChange={(e) => update({ narratorVoice: e.target.value })}>
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} · {v.hint}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="st-grid">
                <Field label="Modelo de voz (OpenRouter)">
                  <input value={form.voiceModel} onChange={(e) => update({ voiceModel: e.target.value })} />
                </Field>
                <Field label="Estimativa por fala (US$)">
                  <input type="number" min={0.001} max={2} step={0.01} value={form.voiceCostUsd} onChange={(e) => update({ voiceCostUsd: Number(e.target.value) })} />
                </Field>
                <Field label="Modelo de trilha (OpenRouter)">
                  <input value={form.musicModel} onChange={(e) => update({ musicModel: e.target.value })} />
                </Field>
                <Field label="Estimativa por trilha (US$)">
                  <input type="number" min={0.01} max={2} step={0.01} value={form.musicCostUsd} onChange={(e) => update({ musicCostUsd: Number(e.target.value) })} />
                </Field>
              </div>
              <small className="st-sub">Usa a mesma chave da OpenRouter. O gasto registrado é o valor cobrado, quando a OpenRouter informa.</small>
            </div>
          ) : images ? (
            <div className="st-stack">
              <Field label="Provedor de imagens dos elementos">
                <select value={form.imageProvider} onChange={(e) => update({ imageProvider: e.target.value as Settings['imageProvider'] })}>
                  <option value="openrouter">OpenRouter</option>
                  <option value="gemini">Google AI Studio</option>
                </select>
              </Field>
              <Field label="ID do modelo de imagem" hint="Para comparar modelos, use o seletor Elementos no painel de produção.">
                <input value={form[selected]} onChange={(e) => update({ [selected]: e.target.value })} />
              </Field>
              <Field
                label="Estimativa por imagem (US$)"
                hint="Entre US$ 0,01 e US$ 2,00. A geração registra o valor informado pelo provedor quando disponível."
              >
                <input
                  type="number"
                  value={form.imageCostUsd}
                  min={0.01}
                  max={2}
                  step={0.01}
                  onChange={(e) => update({ imageCostUsd: Number(e.target.value) })}
                />
              </Field>
              <Field
                label={'Chave Google AI Studio' + (hasGeminiKey ? ' · salva' : '')}
                hint="Usada apenas pelo Google, inclusive em quadros iniciais. Fica no arquivo .env.local deste PC, em texto simples."
              >
                <input
                  type="password"
                  autoComplete="off"
                  value={google}
                  placeholder={hasGeminiKey ? 'Deixe em branco para manter a chave' : 'Cole sua chave do Google'}
                  onChange={(e) => setGoogle(e.target.value)}
                />
              </Field>
              <small className="st-sub">
                Obtenha a chave em aistudio.google.com/apikey. Para usar um modelo diferente no início dos planos, abra Quadros iniciais.
              </small>
            </div>
          ) : (
            <div className="st-stack">
              <p className="st-sub">
                O perfil define os modelos de texto automáticos. Selecionar um perfil também remove escolhas manuais do Diretor.
              </p>
              <div className="st-presets" role="group" aria-label="Perfil do Diretor">
                {(['balanced', 'max'] as const).map((id) => {
                  const on = id === form.directorPreset && !form.directorFast && !form.directorSmart
                  return (
                    <button
                      key={id}
                      className={'st-preset ' + (on ? 'on' : '')}
                      aria-pressed={on}
                      onClick={() => update({ directorPreset: id, directorFast: '', directorSmart: '' })}
                    >
                      <b>
                        {id === 'balanced' ? 'Equilibrado' : 'Máxima qualidade'} {on && <Check size={14} />}
                      </b>
                      <span>
                        {id === 'balanced' ? 'Sonnet no roteiro, na Bíblia e nos planos.' : 'Opus para a escrita final. O custo pode ser maior.'}
                      </span>
                      <small>
                        Ideias · {name(picks?.flash)} &nbsp; Direção · {name(id === 'balanced' ? picks?.sonnet : picks?.opus)}
                      </small>
                    </button>
                  )
                })}
              </div>
              {(['directorSmart', 'directorFast'] as const).map((f) => (
                <Field key={f} label={f === 'directorSmart' ? 'Roteiro, Bíblia e planos' : 'Ideias, revisões e publicação'}>
                  <select value={form[f]} onChange={(e) => update({ [f]: e.target.value })}>
                    <option value="">Automático pelo perfil</option>
                    {form[f] && !models.some((m) => m.id === form[f]) && <option value={form[f]}>{form[f]}</option>}
                    {sorted.map((m) => (
                      <option value={m.id} key={m.id}>
                        {m.name} · ≈ {usd((3000 * m.promptPrice + 4000 * m.completionPrice) / 1e6)}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
              <p className="st-sub">Estimativas para 3 mil tokens de entrada e 4 mil de saída. Compare os modelos no painel lateral do projeto.</p>
            </div>
          ))}
        <div className="modal-actions end">
          <button className="btn btn--ghost" disabled={waiting} onClick={close}>
            Cancelar
          </button>
          <button className="btn btn--primary" disabled={waiting || !!busy || !!project?.busy || !valid} onClick={save}>
            <Spin on={waiting} />
            Salvar ajustes
          </button>
        </div>
      </div>
    </div>
  )
}
