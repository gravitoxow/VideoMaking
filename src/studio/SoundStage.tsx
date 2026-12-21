import { Mic, Music, Trash2, Upload, Volume2, Wand2 } from 'lucide-react'
import { useRef } from 'react'
import { fileUrl, narrationMissing, readFileAsDataUrl, useStudio, type Project, type Ref } from './api'
import { Field, Notice, Spin, StageFooter, TextField, usd, useApi } from './ui'
import './produce.css'

/** Botão de enviar áudio do computador. */
function AudioUpload({ label, send, disabled }: { label: string; send: (dataUrl: string) => Promise<unknown>; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const { act } = useApi()
  return (
    <>
      <button type="button" className="btn btn--sm" disabled={disabled} onClick={() => input.current?.click()}>
        <Upload size={13} /> {label}
      </button>
      <input
        hidden
        ref={input}
        type="file"
        accept="audio/*"
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void act('Enviando áudio', async () => send(await readFileAsDataUrl(file)))
        }}
      />
    </>
  )
}

function VoiceSelect({ value, onChange, auto }: { value: string; onChange: (v: string) => void; auto: string }) {
  const voices = useStudio((s) => s.voices)
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{auto}</option>
      {voices.map((v) => (
        <option key={v.id} value={v.id}>
          {v.id} · {v.hint}
        </option>
      ))}
    </select>
  )
}

/** Voz fixa do personagem (na Bíblia): a amostra acompanha todo plano em que ele fala. */
export function VoiceBox({ p, r }: { p: Project; r: Ref }) {
  const { busy, run } = useApi()
  const cost = useStudio((s) => s.settings?.voiceCostUsd)
  const path = '/refs/' + r.code
  const label = 'Criando a voz de ' + r.code
  return (
    <div className="voice-box">
      <div className="st-grid">
        <Field label="Voz · inglês" hint="Idade, timbre e jeito de falar. Vai no prompt dos planos em que ele fala.">
          <TextField value={r.voice ?? ''} placeholder="Ex.: low, hoarse, tired male voice in his 50s" onSave={(voice) => run('Salvando', 'PUT', path, { voice })} />
        </Field>
        <Field label="Voz base da amostra">
          <VoiceSelect value={r.voiceName ?? ''} auto="Escolher automaticamente" onChange={(voiceName) => run('Salvando', 'PUT', path, { voiceName })} />
        </Field>
      </div>
      <div className="st-actions">
        <Volume2 size={15} />
        {r.voiceSample ? <audio controls preload="metadata" src={fileUrl(p, r.voiceSample, 1)} aria-label={'Voz de ' + r.name} /> : <small>Sem amostra: o modelo inventa a voz em cada plano.</small>}
        <button className="btn btn--sm btn--soft" disabled={!!busy || !p.budget.approvedAt} onClick={() => run(label, 'POST', path + '/voice', {})}>
          <Spin on={busy === label} />
          <Mic size={13} /> {r.voiceSample ? 'Gerar outra' : 'Gerar amostra'} · ≈ {usd(cost)}
        </button>
        <AudioUpload label="Enviar áudio" disabled={!!busy} send={(dataUrl) => run('Enviando áudio', 'POST', path + '/voice', { dataUrl })} />
        {r.voiceSample && (
          <button className="icon-btn" title="Tirar a amostra" aria-label="Tirar a amostra de voz" disabled={!!busy} onClick={() => run('Salvando', 'POST', path + '/voice', { clear: true })}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {!p.budget.approvedAt && <small className="stage-note">Aprove o orçamento para gerar. Enviar um áudio de 2 a 45 segundos é grátis.</small>}
    </div>
  )
}

export function SoundStage({ p }: { p: Project }) {
  const { busy, run } = useApi()
  const { settings, setStage } = useStudio()
  const paid = !!p.budget.approvedAt
  const missing = narrationMissing(p)
  const speakers = p.refs.filter((r) => r.kind === 'character')
  const sound = (patch: Partial<Project['sound']>) => run('Salvando', 'PUT', '/fields', { sound: patch })
  const narrated = p.idea.voiceover || p.shots.some((s) => s.narration?.trim())
  return (
    <div className="st-stack">
      {!paid && <Notice>Aprove o orçamento para gerar trilha e narração. Enviar seus próprios arquivos é grátis.</Notice>}
      <section className="st-card">
        <h3>
          <Music size={16} /> Trilha original
        </h3>
        <Field label="Como a música deve ser" hint="Em branco, o Estúdio descreve a trilha a partir da história, do tom e da duração. Sem voz cantada.">
          <TextField
            area
            rows={2}
            value={p.sound.musicPrompt}
            placeholder="Ex.: piano lento e cordas graves, cresce no final e termina em silêncio"
            onSave={(musicPrompt) => sound({ musicPrompt })}
          />
        </Field>
        {p.outputs.music && <audio controls preload="metadata" src={fileUrl(p, p.outputs.music, 1)} aria-label="Trilha do filme" />}
        <div className="st-actions">
          <button className="btn btn--soft" disabled={!!busy || !paid || !p.shots.length} onClick={() => run('Compondo a trilha', 'POST', '/music/generate')}>
            {busy === 'Compondo a trilha' ? <Spin on /> : <Wand2 size={15} />}
            {p.outputs.music ? 'Compor outra' : 'Compor trilha'} · ≈ {usd(settings?.musicCostUsd)}
          </button>
          <AudioUpload label={p.outputs.music ? 'Trocar por um arquivo' : 'Enviar música'} disabled={!!busy} send={(dataUrl) => run('Enviando áudio', 'POST', '/music', { dataUrl })} />
          {p.outputs.music && (
            <button className="btn btn--sm btn--ghost" disabled={!!busy} onClick={() => run('Salvando', 'POST', '/music/clear')}>
              <Trash2 size={13} /> Sem trilha
            </button>
          )}
        </div>
      </section>
      <section className="st-card">
        <div className="st-banner">
          <h3>
            <Mic size={16} /> Narração
          </h3>
          <label className="st-check">
            <input type="checkbox" checked={!!p.idea.voiceover} onChange={(e) => run('Salvando', 'PUT', '/fields', { idea: { voiceover: e.target.checked } })} />O filme tem
            narrador
          </label>
        </div>
        {narrated ? (
          <>
            <div className="st-grid">
              <Field label="Voz do narrador">
                <VoiceSelect value={p.sound.narratorVoice} auto={'Padrão dos Ajustes · ' + (settings?.narratorVoice ?? 'Kore')} onChange={(narratorVoice) => sound({ narratorVoice })} />
              </Field>
              <Field label="Interpretação">
                <TextField value={p.sound.narratorStyle} placeholder="Ex.: íntimo, sem pressa, quase um sussurro" onSave={(narratorStyle) => sound({ narratorStyle })} />
              </Field>
            </div>
            <div className="narration-list">
              {p.shots.map((s, i) => {
                const fresh = s.narrationAudio && s.narrationAudio.text === s.narration?.trim()
                return (
                  <div className="narration-row" key={s.id}>
                    <b>
                      {i + 1}. {s.title}
                      <small>{s.duration}s de plano</small>
                    </b>
                    <div>
                      <TextField area rows={2} value={s.narration ?? ''} placeholder="Sem narração neste plano" onSave={(narration) => run('Salvando', 'PUT', '/shots/' + s.id, { narration })} />
                      {s.narrationAudio && (
                        <div className="st-actions">
                          <audio controls preload="none" src={fileUrl(p, s.narrationAudio.file, 1)} aria-label={'Narração do plano ' + (i + 1)} />
                          <small className={fresh ? '' : 'bad'}>{fresh ? s.narrationAudio.seconds.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 's' : 'O texto mudou depois da gravação'}</small>
                          {fresh && (
                            <button className="btn btn--sm btn--ghost" disabled={!!busy || !paid} onClick={() => run('Gravando a narração', 'POST', '/narration', { shotId: s.id, force: true })}>
                              Regravar
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="st-actions">
              <button className="btn btn--soft" disabled={!!busy || !paid || !missing.length} onClick={() => run('Gravando a narração', 'POST', '/narration', {})}>
                {busy === 'Gravando a narração' ? <Spin on /> : <Mic size={15} />}
                {missing.length ? `Gravar ${missing.length} ${missing.length === 1 ? 'trecho' : 'trechos'} · ≈ ${usd(missing.length * (settings?.voiceCostUsd ?? 0))}` : 'Narração gravada'}
              </button>
              <small>Na montagem, a trilha abaixa sozinha quando alguém fala.</small>
            </div>
          </>
        ) : (
          <p className="stage-note">Este curta conta a história só com imagem, falas e som ambiente. Ligue o narrador para escrever textos em off.</p>
        )}
      </section>
      {speakers.length > 0 && (
        <section className="st-card">
          <h3>
            <Volume2 size={16} /> Vozes dos personagens
          </h3>
          <div className="st-actions">
            {speakers.map((r) =>
              r.voiceSample ? (
                <label className="st-check" key={r.code}>
                  {r.name}
                  <audio controls preload="none" src={fileUrl(p, r.voiceSample, 1)} aria-label={'Voz de ' + r.name} />
                </label>
              ) : (
                <small key={r.code}>{r.name} · sem amostra</small>
              ),
            )}
            <button className="btn btn--sm" onClick={() => setStage('bible')}>
              Editar vozes na Bíblia
            </button>
          </div>
          <small className="stage-note">As falas são geradas junto com o vídeo. Trocar uma voz só vale para planos gerados depois.</small>
        </section>
      )}
      <StageFooter
        stage={p.outputs.music ? 'Trilha pronta' : 'A trilha é opcional'}
        next="Edição"
        label="Ir para a edição"
        onApprove={async () => {
          if (await run('Salvando', 'PUT', '/fields', { approved: { sound: true } })) setStage('edit')
        }}
      />
    </div>
  )
}
