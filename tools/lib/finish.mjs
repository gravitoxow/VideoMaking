// Acabamento de cinema num vídeo pronto: cria uma cópia em outputs/ (aparece na Galeria). Local e sem custo.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { OUTPUTS, outputName } from './core.mjs'
import { finishVideo } from '../studio/edit.mjs'

/** Um de cada vez: o ffmpeg já usa todos os núcleos. */
let queue = Promise.resolve()

export function finishToOutputs(src, { title = 'video' } = {}) {
  const job = queue.then(async () => {
    const label = `${title.slice(0, 80)} (acabamento)`
    const id = `${outputName(`acabamento ${title}`)}-${Math.random().toString(36).slice(2, 6)}`
    const file = `${id}.mp4`
    const r = await finishVideo(src, join(OUTPUTS, file))
    const record = {
      id, job_id: id, file, path: join(OUTPUTS, file), created_at: new Date().toISOString(), title: label, prompt: '',
      model: 'Acabamento de cinema', duration: Math.round(r.duration * 10) / 10, resolution: `${Math.min(r.width, r.height)}p`, cost: null, source: 'finish',
    }
    writeFileSync(join(OUTPUTS, `${id}.json`), JSON.stringify(record, null, 2))
    return record
  })
  queue = job.catch(() => {})
  return job
}
