// Ações do Diretor: cada uma lê o projeto, chama o LLM e devolve dados estruturados.
import { CRAFT } from './craft.mjs'
import { chat, chatJson } from './llm.mjs'

const refLine = (r) => `- [[${r.code}]] (${r.kind}) ${r.name}: ${r.description}\n  LOCK (EN, copy verbatim): ${r.lock}`

function ctx(p) {
  const i = p.idea
  const parts = [
    `PROJETO: ${p.title}`,
    `Formato: ${i.aspect}; duração-alvo: ~${i.targetSeconds}s; tom/gênero: ${i.tone || '(livre)'}; idioma das falas: ${i.language}`,
    i.logline ? `Logline: ${i.logline}` : '',
    i.text ? `Ideia do Gabriel:\n${i.text}` : '',
  ]
  if (p.script) parts.push(`ROTEIRO APROVADO:\n${p.script}`)
  if (p.style.look) parts.push(`ESTILO VISUAL (EN): ${p.style.look}\nNEGATIVO: ${p.style.negative}`)
  if (p.refs.length) parts.push(`REFERÊNCIAS DA BÍBLIA:\n${p.refs.map(refLine).join('\n')}`)
  return parts.filter(Boolean).join('\n\n')
}

// Cada ação usa um papel: "fast" (barato: ideias, rascunhos, textos) ou "smart" (roteiro final, bíblia, shots).
export const ROLE_OF = { ideas: 'fast', develop: 'fast', script: 'fast', scriptFinal: 'smart', scriptReview: 'fast', bible: 'smart', shots: 'smart', shotsReview: 'smart', publish: 'fast', editPlan: 'editor' }
const model = (p, s) => s.model || 'openrouter/auto'

export async function ideas(p, s, { seed } = {}) {
  const r = await chatJson({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: propor 3 ideias de curta, MUITO diferentes entre si, que funcionem bem em IA (poucos personagens, closes, um conceito forte, final marcante). Responda SOMENTE JSON: {"ideas":[{"title":"","logline":"uma frase","why":"por que funciona em IA, 1 frase"}]}`,
    user: `${ctx(p)}\n\n${seed ? `Gabriel quer algo nesta direção: ${seed}` : 'Surpreenda.'}`,
  })
  return { data: r.data.ideas ?? [], cost: r.cost }
}

export async function develop(p, s) {
  const r = await chatJson({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: transformar a ideia bruta em título + logline + premissa curta e decidir tom. Responda SOMENTE JSON: {"title":"","logline":"","premise":"3-5 frases com começo, virada e final","tone":"","suggestedSeconds":60,"warnings":["riscos para fazer isso em IA, se houver"]}`,
    user: ctx(p),
  })
  return { data: r.data, cost: r.cost }
}

export async function script(p, s, { feedback } = {}) {
  const r = await chat({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: escrever o ROTEIRO em português, pensado para ser filmado em blocos de ≤15 s por IA. Formato: título; depois cenas numeradas (CENA 1 — LOCAL — hora) com ação visual no presente e falas curtas (poucas; o filme é sobretudo visual). Respeite a duração-alvo, no máximo ~3 personagens no total, poucos cenários. Cada cena termina num quadro/gesto claro. Sem texto legível em cena (se a história precisa de um texto, diga "inserir em pós"). Entregue só o roteiro, sem comentários.`,
    user: `${ctx(p)}${feedback ? `\n\nNOTAS PARA ESTA VERSÃO (aplique):\n${feedback}` : ''}`,
    maxTokens: 8000,
  })
  return { data: r.text, cost: r.cost }
}

export async function scriptReview(p, s) {
  const r = await chat({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: fazer uma revisão de script doctor, em português simples, em tópicos curtos: (1) o que está forte, (2) problemas de história/ritmo, (3) problemas específicos para produzir em IA (personagens demais, texto legível, ações difíceis, cenários demais) e (4) as 3 mudanças que mais melhorariam. Seja honesto e prático.`,
    user: ctx(p),
    maxTokens: 3000,
  })
  return { data: r.text, cost: r.cost }
}

export async function bible(p, s) {
  const r = await chatJson({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: criar a BÍBLIA de personagens e cenários a partir do roteiro. Só inclua o que aparece em mais de um plano ou que precisa de rosto/aparência fixos. Poucos itens (3–10). Responda SOMENTE JSON:
{"style":{"look":"uma linha EN com estilo, lente, paleta e luz que valem para o filme todo","negative":"Avoid: ... (EN)"},
 "refs":[{"code":"TEO","kind":"character|location|prop","name":"","description":"PT: quem/o que é e função na história","lock":"EN canonical description: age, face, hair, fixed clothing, colors — reusable verbatim","imagePrompt":"EN prompt to generate ONE clean reference image of it"}]}
Regras: code em MAIÚSCULAS sem espaço (A-Z, 0-9, hífen). Personagem: adulto, rosto bem visível, enquadramento busto/meio corpo, fundo neutro, roupa fixa. Local: vista sem pessoas. Objeto: isolado. Nada de texto na imagem.`,
    user: ctx(p),
  })
  return { data: r.data, cost: r.cost }
}

const SHOT_SCHEMA = `{"shots":[{"title":"curto","summary":"PT: o que acontece","scene":"nome do local/cena","duration":12,"refs":["TEO","QUARTO"],"frameMode":"start_image|prev_last|none","startImage":{"prompt":"EN: o quadro inicial exato (só se start_image)","refs":["TEO","QUARTO"]},"continuityNote":"PT: por que esse frameMode e o que precisa casar","prompt":"EN: prompt completo do bloco com [[CODES]]","audio":false,"dialogue":"","postNotes":"PT: texto, legendas, sons ou música para entrar na edição"}],"notes":"PT: observações de produção"}`

export async function shots(p, s, { feedback, keep = [] } = {}) {
  const r = await chatJson({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: montar a SHOT LIST completa: o roteiro dividido em blocos de ≤15 s na ordem, cobrindo o roteiro todo e a duração-alvo. Para CADA bloco decida frameMode, refs, duração, áudio e escreva o prompt final de vídeo em inglês. Use somente códigos que existem na bíblia. Responda SOMENTE JSON neste formato:\n${SHOT_SCHEMA}\nO primeiro bloco quase sempre é "start_image". Marque audio=true apenas se houver fala ou som-chave.`,
    user: `${ctx(p)}${keep.length ? `\n\nBLOCOS JÁ GERADOS (não altere; devolva APENAS os blocos RESTANTES, a partir do próximo):\n${JSON.stringify(keep)}` : ''}${feedback ? `\n\nCORREÇÕES A APLICAR:\n${feedback}` : ''}`,
    maxTokens: 16000,
  })
  return { data: r.data, cost: r.cost }
}

export async function shotsReview(p, s) {
  const list = p.shots.map((x, i) => ({ n: i + 1, title: x.title, scene: x.scene, duration: x.duration, refs: x.refs, frameMode: x.frameMode, prompt: x.prompt, continuityNote: x.continuityNote }))
  const r = await chatJson({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: auditar a shot list como supervisor de continuidade. Procure: prev_last usado depois de corte/mudança de local; mais de 3 encadeamentos seguidos; personagem visível sem a ref do rosto; códigos inexistentes; blocos >15 s; texto legível exigido; roupa/lock diferente entre blocos; saltos de lugar sem start_image; prompts sem timing; excesso de personagens. Responda SOMENTE JSON: {"ok":true,"issues":[{"shot":3,"severity":"alta|media|baixa","problem":"PT","fix":"PT, ação concreta"}],"summary":"PT 1-2 frases"}`,
    user: `${ctx(p)}\n\nSHOT LIST:\n${JSON.stringify(list, null, 1)}`,
    temperature: 0.2,
  })
  return { data: r.data, cost: r.cost }
}

export async function publish(p, s) {
  const list = p.shots.map((x, i) => ({ n: i + 1, title: x.title, duration: x.duration, summary: x.summary }))
  const r = await chatJson({
    model: model(p, s),
    system: `${CRAFT}\n\nTAREFA: pacote de lançamento no YouTube. Responda SOMENTE JSON: {"youtubeTitle":"≤70 caracteres, chamativo e honesto","description":"PT: gancho nas 2 primeiras linhas, sinopse sem spoiler, aviso de que foi feito com IA, créditos","tags":["..."],"hashtags":"#a #b #c","thumbPrompt":"EN: prompt de thumbnail 16:9 cinematográfico, rosto/objeto grande, alto contraste, SEM texto","thumbRefs":["CODES das refs a usar"],"trailerPlan":[{"shot":1,"from":0,"to":3.5}],"pinnedComment":"PT"}
trailerPlan: 6–10 cortes curtos (1–4 s) escolhidos entre os blocos (use números de bloco e segundos dentro do bloco, respeitando a duração de cada um), total entre 20 e 35 s, crescendo em tensão e SEM revelar o final.`,
    user: `${ctx(p)}\n\nBLOCOS (duração em s):\n${JSON.stringify(list)}`,
  })
  return { data: r.data, cost: r.cost }
}

/** O "editor": decide ordem, cortes, transições e cartelas. Um plano em JSON que o ffmpeg executa. */
export async function editPlan(p, s) {
  const list = p.shots.map((x, i) => ({ shot: i + 1, title: x.title, scene: x.scene, seconds: x.duration, frameMode: x.frameMode, summary: x.summary, dialogue: x.dialogue, postNotes: x.postNotes }))
  const r = await chatJson({
    model: model(p, s),
    system: `${CRAFT}

TAREFA: você agora é o EDITOR do filme. Os blocos já estão gerados; decida a montagem final que o ffmpeg vai executar. Você não vê os vídeos, só a shot list; seja conservador. Responda SOMENTE JSON:
{"clips":[{"shot":1,"from":0,"to":null,"transition":"cut|fade|dissolve","transitionSec":0.6}],"titleCard":{"text":"","sub":"","seconds":3}|null,"endCard":{"text":"","sub":"","seconds":3}|null,"fade":0.6,"music":{"mood":"descrição curta da trilha ideal em PT","volume":0.25},"notes":"PT: explicação em 2-4 frases"}
Regras: (1) "clips" na ordem final, cada bloco uma vez; "to": null = até o fim; só apare o final (to = duração - 0.3) se o bloco tende a terminar mal; nunca corte fala. (2) "transition" é como o clipe ENTRA depois do anterior: blocos com frameMode "prev_last" são continuação direta, use SEMPRE "cut"; "dissolve" ou "fade" (0.5-1.2 s) só em mudança de cena, de lugar ou salto de tempo; no máximo 1 transição suave a cada 3 blocos. (3) titleCard curto com o título do filme (sem cartela se for um filme de poucos blocos/Shorts); endCard opcional ("Feito com IA" + créditos). Textos no idioma do filme. (4) "fade" = fade de entrada e saída do filme todo. (5) Sugira o clima da trilha.`,
    user: `${ctx(p)}\n\nBLOCOS GERADOS:\n${JSON.stringify(list, null, 1)}`,
    temperature: 0.3,
  })
  return { data: r.data, cost: r.cost }
}
