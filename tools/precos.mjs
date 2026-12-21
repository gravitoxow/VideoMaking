// Mostra os preços BRUTOS que a OpenRouter informa para cada modelo de vídeo (só consulta, não gasta nada).
import { listModels } from './lib/core.mjs'
const filtro = (process.argv[2] ?? '').toLowerCase()
const lista = await listModels()
for (const m of lista) {
  if (filtro && !m.id.toLowerCase().includes(filtro)) continue
  console.log(`\n${m.id}  (${m.name})`)
  console.log('  duracoes:', JSON.stringify(m.durations), ' resolucoes:', JSON.stringify(m.resolutions))
  console.log('  precos (como a API informa):', JSON.stringify(m.pricing))
}
