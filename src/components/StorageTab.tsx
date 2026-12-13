import { HardDrive, Loader2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { deleteMedia, formatBytes, requestPersistentStorage, storageReport, type StorageReport } from '../lib/media'
import { referencedMedia, useStore } from '../lib/store'

/**
 * Aba "Armazenamento" das configurações: quanto espaço os arquivos do app ocupam e limpeza dos que não são
 * usados por nada (antes, apagar um nó ou um vídeo da galeria deixava o arquivo guardado para sempre).
 */
export function StorageTab() {
  const toast = useStore((s) => s.toast)
  const [rep, setRep] = useState<StorageReport | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setRep(await storageReport(referencedMedia()))
    } catch (e) {
      toast(`Não consegui ler o armazenamento: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setBusy(false)
    }
  }, [toast])

  useEffect(() => {
    let alive = true
    storageReport(referencedMedia())
      .then((r) => alive && setRep(r))
      .catch(() => alive && setRep(null))
    return () => {
      alive = false
    }
  }, [])

  async function clean() {
    if (!rep?.orphans.length) return
    const ok = await useStore.getState().dialog({
      title: `Apagar ${rep.orphans.length} arquivo(s) sem uso?`,
      message: `Libera ${formatBytes(rep.orphanBytes)}. São arquivos que nenhum nó do canvas, nenhum vídeo da galeria e nenhum passo do Desfazer usa mais. Não dá para recuperar depois.`,
      confirmLabel: 'Apagar arquivos sem uso',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    // confere de novo na hora de apagar: algo pode ter passado a usar o arquivo enquanto a janela estava aberta
    const still = referencedMedia()
    let n = 0
    for (const o of rep.orphans) {
      if (still.has(o.id)) continue
      await deleteMedia(o.id)
      n++
    }
    toast(`${n} arquivo(s) apagado(s).`, 'success')
    await load()
  }

  async function protect() {
    const ok = await requestPersistentStorage()
    toast(ok ? 'Pronto: o navegador não vai apagar seus vídeos sozinho.' : 'O navegador não aceitou agora. Seus dados continuam lá; tente de novo depois.', ok ? 'success' : 'info')
    await load()
  }

  return (
    <section>
      <label className="field__label">
        <HardDrive size={12} /> Arquivos guardados no app
      </label>
      {!rep ? (
        <p className="hint">
          <Loader2 className="spin" size={13} /> Calculando…
        </p>
      ) : (
        <>
          <p>
            <b>{rep.files}</b> arquivo(s) · <b>{formatBytes(rep.bytes)}</b>
            {rep.usage != null && rep.quota ? (
              <span className="hint">
                {' '}
                (o app usa {formatBytes(rep.usage)} de {formatBytes(rep.quota)} disponíveis)
              </span>
            ) : null}
          </p>
          <p className="hint">
            Imagens, vídeos e áudios que você envia e os vídeos gerados no canvas ficam neste armazenamento. Os vídeos do Claude/CLI e do
            Estúdio ficam na sua pasta de dados e não entram nesta conta.
          </p>
          <p className={`hint ${rep.persisted ? 'ok' : ''}`}>
            {rep.persisted
              ? '✓ Protegido: o navegador não apaga estes arquivos sozinho quando o disco fica cheio.'
              : 'Sem proteção contra limpeza automática: se o disco encher, o navegador pode apagar estes arquivos.'}
          </p>
          <div className="modal-actions">
            <button className="btn btn--soft" disabled={busy || !rep.orphans.length} onClick={clean}>
              <Trash2 size={14} /> {rep.orphans.length ? `Liberar ${formatBytes(rep.orphanBytes)} (${rep.orphans.length} sem uso)` : 'Nenhum arquivo sem uso'}
            </button>
            {!rep.persisted && (
              <button className="btn btn--ghost" disabled={busy} onClick={protect}>
                <ShieldCheck size={14} /> Proteger meus arquivos
              </button>
            )}
            <button className="btn btn--ghost" disabled={busy} onClick={load}>
              {busy ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />} Atualizar
            </button>
          </div>
        </>
      )}
    </section>
  )
}
