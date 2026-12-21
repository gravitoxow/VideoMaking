import { Megaphone, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { findCliches } from '../../tools/lib/cliches.mjs'
import { formatUsd } from '../lib/hooks'
import { directPrompt, getSpend } from '../lib/localApi'
import { buildPromptText, gatherInputs, refKind } from '../lib/runner'
import { useStore } from '../lib/store'
import type { GenData, MediaData, PromptData } from '../lib/types'

/** Embaixo do prompt: o fiscal de clichês (grátis, na hora) e o Dirigir (reescreve com IA, você aceita ou não). */
export function Direction({ id, data }: { id: string; data: GenData }) {
  const [busy, setBusy] = useState(false)
  const text = buildPromptText(id)
  const cliches = findCliches(text)
  const { prompts } = gatherInputs(id)
  const filled = [...prompts.filter((p) => p.text).map((p) => p.id), ...(data.prompt.trim() ? [id] : [])]
  const undirected = data.undirected
  const locked = data.run.status === 'running'

  const write = (node: string, value: string) => {
    const { updateData } = useStore.getState()
    if (node === id) updateData<GenData>(id, { prompt: value })
    else updateData<PromptData>(node, { text: value })
  }

  async function direct() {
    const st = useStore.getState()
    const inputs = gatherInputs(id)
    const target = filled[0]
    setBusy(true)
    try {
      const r = await directPrompt({
        prompt: text,
        model: data.modelId,
        duration: data.params.duration,
        aspectRatio: data.params.aspectRatio,
        audio: data.params.generateAudio,
        firstFrame: !!inputs.firstFrame,
        lastFrame: !!inputs.lastFrame,
        task: data.params.task,
        references: inputs.refs.map((n) => ({ kind: refKind(n), name: String((n.data as MediaData).label || (n.data as MediaData).name || '') })),
      })
      void getSpend().then((s) => s && st.setSpend(s))
      const ok = await st.dialog({
        title: 'Usar esta direção?',
        message: `Seu texto só muda se você aceitar. Esta consulta custou ${formatUsd(r.cost)}.`,
        detail: r.text,
        confirmLabel: 'Usar este texto',
        cancelLabel: 'Manter o meu',
      })
      if (!ok) return
      const now = useStore.getState().nodes
      if (!now.some((n) => n.id === target) || !now.some((n) => n.id === id)) return
      if (buildPromptText(id) !== text) return st.toast('O prompt mudou enquanto a direção era escrita. Nada foi trocado.', 'error')
      write(target, r.text)
      st.updateData<GenData>(id, { undirected: { node: target, text } })
    } catch (e) {
      st.toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!text && !undirected) return null
  return (
    <div className="direction nodrag">
      <div className="direction__bar">
        <button
          className="btn btn--soft btn--sm"
          disabled={busy || locked || filled.length !== 1}
          onClick={() => void direct()}
          title={
            filled.length > 1
              ? 'O prompt está dividido em mais de um texto. Junte em um só para dirigir.'
              : 'A IA reescreve o texto com luz, câmera e atuação. Você lê antes de aceitar. Usa créditos, em geral menos de US$ 0,01.'
          }
        >
          <Megaphone size={13} /> {busy ? 'Dirigindo…' : 'Dirigir com IA'}
        </button>
        {undirected && (
          <button
            className="btn btn--ghost btn--sm"
            disabled={busy || locked}
            onClick={() => {
              write(undirected.node, undirected.text)
              useStore.getState().updateData<GenData>(id, { undirected: undefined })
            }}
          >
            <Undo2 size={13} /> Voltar ao meu texto
          </button>
        )}
      </div>
      {cliches.length > 0 && (
        <details className="direction__tips">
          <summary>
            {cliches.length === 1 ? '1 clichê de IA' : `${cliches.length} clichês de IA`} no texto
          </summary>
          <ul>
            {cliches.map((c) => (
              <li key={c.code}>
                <b>{c.found.join(', ')}</b> {c.why} {c.fix}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
