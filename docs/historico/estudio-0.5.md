# Estúdio de curtas · versão 0.5.0

Data: 13/12/2026 · Pedido do Gabriel: *"agora analise e teste o modo estudio, simule criação de curtas, bugs, segurança,
design, ui, ux, profissionalismo, qualidade, analise tudo, implemente todas as mudanças que vc considerar, documento tudo
oq mudou, pq mudou, e vantagens da mudança, nao tenha medo de mudar radicalmente algo se for necessário, o foco é q o
resultado final seja um curta impecavel, de forma intuitiva bonita, boa, segura"*.

**Coordenou:** Claude Opus 5.5 · **Executou:** Claude Opus 5.5

## Resumo

Criei curtas do zero no Estúdio, clicando na interface como você faria (Playwright, app real, OpenRouter de mentira:
nada foi cobrado), e li todo o código do Estúdio (`tools/studio/*`, `src/studio/*`). O Estúdio já funcionava, mas o
curta final tinha defeitos que apareciam **depois de pagar os vídeos**, e alguns caminhos de erro podiam cobrar duas vezes.

O que mais pesava no resultado final:

1. **Emenda com "pulo" entre blocos encadeados.** O último quadro era tirado de ~0,2 s antes do fim do clipe, e a
   montagem usava o clipe inteiro. No filme, o bloco seguinte começava de um quadro que já tinha passado: um pequeno
   pulo para trás (e às vezes um quadro borrado) em toda emenda "continua do bloco anterior".
2. **Rosto, roupa e look dependiam do Diretor lembrar.** A descrição fixa de cada personagem e o estilo do filme só iam
   para o vídeo se o LLM copiasse em cada bloco. Quando esquecia, o rosto mudava de um bloco para o outro.
3. **Durações que o modelo não faz.** O Diretor pedia blocos de 8 s ou 12 s; o envio ajustava a duração, mas os tempos
   escritos no prompt ("Shot 2 [6-12s]") ficavam errados e a IA cortava ou esticava a ação.
4. **Plano de edição pelo número do bloco.** Reordenar, apagar ou criar um bloco depois do plano trocava um clipe por
   outro no filme, e blocos novos ficavam de fora sem aviso. O trailer tinha o mesmo problema.
5. **Transições trocadas e som baixo.** "Dissolver" usava um efeito de pixels granulado (não uma fusão), "Fade" era uma
   fusão (não fade para preto), e a trilha entrava por um mix que abaixava a fala pela metade. Sem volume padrão.

E nos caminhos de erro (dinheiro):

6. **Possível cobrança dupla.** Se a internet caísse durante o envio, ou o app fechasse naquele instante, o bloco ficava
   sem número de job. "Refazer" (que ignora a trava de duplicados) ou o piloto ao reabrir podiam enviar de novo um vídeo
   que talvez já tivesse sido criado e cobrado.
7. **Clique duplo cobrava duas vezes.** Duas ações pagas do Diretor ou duas imagens no mesmo projeto podiam rodar juntas.
8. **Vídeo que falhou no provedor travava o "Continuar"**: ele tentava acompanhar o job morto de novo e de novo.

Tudo isso foi corrigido. Além disso o Estúdio ganhou **checagem automática de continuidade (grátis, antes de gastar)**,
**prévia do prompt exato** de cada bloco, **legendas .srt**, **volume padrão do YouTube (-14 LUFS) com trilha que
abaixa sozinha na fala**, **thumbnail grátis a partir de um quadro do filme com título escrito**, trailer editável,
botão **"Próximo passo"** e um checklist de publicação. E **20 testes automáticos novos** (57 no total).

Nenhuma trava de gasto foi afrouxada: confirmação, limite por dia e por vídeo, orçamento por projeto aprovado por você,
bloqueio de pedido duplicado e nunca reenviar sozinho continuam iguais. Algumas ficaram mais rígidas (veja abaixo).

## Como a análise foi feita

- Leitura completa do Estúdio: API e piloto (`tools/studio/api.mjs`, `runner.mjs`), Diretor (`director.mjs`,
  `craft.mjs`, `llm.mjs`), montagem (`edit.mjs`), imagens, modelos e a interface (`src/studio/*`).
- Simulação pela interface: um script do Playwright cria um curta do zero no app real (o mesmo servidor do app
  instalado), passando por todas as 8 etapas até filme, thumbnail, trailer e texto do YouTube, tirando prints de cada
  tela. Rodado antes e depois das mudanças; no fim, **nenhum erro no console** e o filme conferido quadro a quadro
  (cartela, transições, emendas, cartela final) e no volume (-13,9 LUFS).
- Simulação dos erros: provedor recusando o 2º vídeo, continuar sem refazer, refazer, refazer um bloco anterior,
  app fechado no meio do envio. Tudo pela mesma API que a interface usa.
- A "OpenRouter de mentira" (`tools/studio/mock-openrouter.mjs`) agora devolve clipes com a duração pedida, movimento
  e som, para que último quadro, emendas e mixagem possam ser testados de verdade.

## O que foi encontrado

| # | Área | Problema | Gravidade | Situação |
|---|---|---|---|---|
| 1 | Qualidade do curta | Emenda com pulo/quadro borrado entre blocos encadeados | Alta | Corrigido |
| 2 | Qualidade do curta | Descrição fixa e estilo dependiam do LLM copiar em cada bloco | Alta | Corrigido |
| 3 | Qualidade do curta | Durações fora do que o modelo faz; tempos do prompt errados | Média | Corrigido |
| 4 | Edição | Plano de edição e trailer por número do bloco (clipe errado após reordenar; blocos novos sumiam) | Alta | Corrigido |
| 5 | Edição | "Dissolver" granulado, "Fade" não era fade, fala abaixada pela trilha, sem volume padrão | Média | Corrigido |
| 6 | Edição | Corte "de X s até o fim" ignorado (só funcionava com início e fim) | Baixa | Corrigido |
| 7 | Gastos | Envio interrompido (internet/app fechado) podia ser reenviado e cobrado de novo | Alta | Corrigido |
| 8 | Gastos | Duas ações pagas ao mesmo tempo no mesmo projeto (clique duplo) | Média | Corrigido |
| 9 | Gastos | Erro antes do envio (nada cobrado) só saía com "Refazer", que diz que cobra de novo | Baixa | Corrigido |
| 10 | Gastos | Shot list de filmes longos num pedido só: resposta cortada = pago e perdido | Média | Corrigido |
| 11 | Confiabilidade | Job que falhou no provedor travava o "Continuar" | Média | Corrigido |
| 12 | Confiabilidade | Blocos "gerando" para sempre depois de fechar o app | Média | Corrigido |
| 13 | Confiabilidade | Refazer um bloco não avisava que o próximo (que continua dele) ficou desatualizado | Média | Corrigido |
| 14 | Confiabilidade | Refazer reaproveitava o mesmo nome de arquivo (clipe e último quadro) | Baixa | Corrigido |
| 15 | Segurança | Upload aceitava qualquer tipo de arquivo (virava `.bin` e falhava lá na frente) | Baixa | Corrigido |
| 16 | Segurança | Campos do projeto e do plano de edição salvos sem validação | Baixa | Corrigido |
| 17 | UX | Mudar o roteiro não avisava que bíblia e shots ficaram para trás | Média | Corrigido |
| 18 | UX | Sem prévia do que vai de verdade para a IA | Média | Novo |
| 19 | UX | Problemas de continuidade só apareciam pagando a revisão do Diretor ou o vídeo | Alta | Novo (checagem grátis) |
| 20 | Publicação | Sem legendas, sem aviso de conteúdo sintético, thumbnail só paga, nome de arquivo "filme.mp4" | Média | Corrigido |

## O que mudou, por que, e a vantagem

### 1. Continuidade perfeita entre blocos (o coração do curta)

**O que mudou.** Novo módulo `tools/studio/continuity.mjs` (determinístico, sem IA e sem custo):

- **Último quadro mais nítido** (`extractBestLastFrame` em `edit.mjs`): mede a nitidez dos últimos 0,6 s e escolhe o
  quadro mais nítido (preferindo o mais perto do fim). Guarda o segundo exato desse quadro (`lastFrameAt`).
- **Emenda no quadro exato** (`continuityCuts`): na montagem, o bloco anterior termina exatamente no quadro que virou o
  primeiro quadro do próximo, e o próximo pula o próprio primeiro quadro (que é igual). Corte manual seu sempre vence.
- **Prompt final montado pelo app** (`buildVideoPrompt`): `[[CÓDIGO]]` vira "Image N" na ordem das imagens enviadas;
  a descrição fixa de cada referência entra numa legenda ("Image 1 is Téo: …") se o Diretor não a copiou; referências
  citadas sem imagem também levam a descrição; o estilo do filme e a linha "Avoid:" entram se faltarem;
  "Continue from the first frame." quando há quadro inicial.
- **Durações do modelo** (`snapDuration`, `rescaleTimings`): cada bloco usa a duração que o modelo aceita mais próxima
  (até 15 s), e os tempos escritos no prompt são reescalados junto (ex.: `[6-12s]` → `[5-10s]`).
- **Bloco desatualizado**: refazer um bloco marca o seguinte (que continua dele) como "desatualizado", com aviso e
  sugestão de refazer; a emenda perfeita não é aplicada a um bloco desatualizado.

**Por quê.** O último quadro de vídeo de IA costuma vir borrado de movimento, e ele vira o primeiro quadro do bloco
seguinte (o borrão se propaga). E tirar o quadro de antes do fim, mas usar o clipe inteiro, gera um pulo visível em
toda emenda. A consistência de rosto/estilo não pode depender de um LLM lembrar de copiar texto em 20 blocos.

**Vantagem.** Emendas invisíveis, rosto e look iguais do primeiro ao último bloco, ação no tempo certo. Tudo isso sem
nenhuma chamada paga a mais.

### 2. Checagem automática antes de gastar

**O que mudou.** `lintShots` roda a cada mudança e aparece na etapa Shots ("Checagem automática") e num selo em cada
bloco. Aponta, com gravidade e como resolver: primeiro bloco "continuando" do nada; bloco que muda de cena mas continua
o último quadro (deveria ser corte); cadeias longas (mais de 3 encadeados, o rosto deriva); código `[[X]]` inexistente
ou citado sem a imagem ir junto; mais de 3 personagens no bloco; referências demais para o modelo; duração que o
modelo não faz; tempos do prompt que não batem com a duração; prompt curto ou longo demais; texto escrito na cena
(placas, telas: IA quase nunca escreve certo); fala com áudio desligado; modelo sem áudio, sem quadro inicial ou sem o
formato do filme; imagem de referência desatualizada; filme muito mais curto/longo que o alvo. A etapa Vídeos **não
deixa gerar** com problema grave pendente. O botão "Ajustar durações ao modelo" corrige as durações de uma vez.

**Por quê.** Antes, esses erros só apareciam pagando a "revisão de continuidade" do Diretor ou, pior, no vídeo pronto.

**Vantagem.** Erros de continuidade pegos de graça, na hora, antes de qualquer centavo. A revisão do Diretor (IA)
continua existindo para o que é subjetivo.

### 3. Diretor melhor (roteiro → blocos)

**O que mudou.**
- Guia de linguagem de cinema no `craft.mjs`: gancho nos primeiros 3–5 s, gramática de cena (plano de situação →
  médio → close), regra dos 180°, corte na ação, luz consistente por cena, nome de cena idêntico entre blocos da mesma
  cena, som descrito em "Para a edição".
- O Diretor recebe as durações que o modelo aceita, o limite de referências, se há quadro inicial e áudio, a premissa e
  **o idioma das falas** (novo campo "Falas": português, inglês, espanhol ou sem falas).
- Shot list em **lotes de até 12 blocos** (o Diretor avisa se tem mais), em vez de um pedido gigante.
- Resposta cortada por limite de tamanho é detectada e explicada (sem nova tentativa paga às cegas); o custo de uma
  chamada que falhou também é registrado no projeto.
- Pacote do YouTube: título até 60 caracteres, texto curto para a thumbnail, aviso de conteúdo gerado por IA,
  créditos; o trailer não usa o último bloco (não entrega o final).
- Editor recebe a duração real dos clipes e quais blocos continuam o anterior.

**Por quê.** Blocos com durações impossíveis, falas no idioma errado e shot lists cortadas em filmes longos eram as
principais fontes de retrabalho (e de gasto).

**Vantagem.** Shot lists coerentes com o modelo escolhido, filmes de vários minutos sem resposta cortada, e um curta
com ritmo de cinema já no planejamento.

### 4. Edição e som profissionais

**O que mudou** (`edit.mjs`, `api.mjs`):
- Transições corretas: **Corte seco**, **Dissolver (fusão)** = fusão suave de verdade, **Fade para preto** = escurece e
  volta. Continuações diretas são sempre corte seco (com o indicador "emenda contínua no quadro exato").
- A cartela de abertura entra no primeiro bloco com fade; cartela final também.
- **Trilha com ducking**: a música abaixa sozinha quando há fala ou som nos blocos, e a mixagem não reduz mais a fala
  pela metade.
- **Volume padrão do YouTube**: o filme final sai normalizado em -14 LUFS (pico -1,5 dB), em duas passadas.
- Corte "de 2 s até o fim" ou "do início até 8 s" funciona (antes só com os dois preenchidos).
- Qualidade: redimensionamento lanczos, CRF 16 nos intermediários, áudio 192 kbps.
- **Legendas .srt** geradas das falas dos blocos, no tempo de cada bloco no filme montado, com linhas de até 42
  caracteres e tempo de leitura confortável. Baixe na etapa Edição; suba no YouTube como legenda.
- Downloads com o nome do filme (`A-Ultima-Luz.mp4`, `A-Ultima-Luz-legendas.srt`) em vez de `filme.mp4`.
- O player do filme mostra a thumbnail (ou o primeiro quadro) em vez de uma tela preta.

**Por quê.** A montagem era onde o curta "parecia amador": transições com nome trocado, som baixo e desigual entre
blocos, e música brigando com a fala.

**Vantagem.** Um filme que soa e corta como um curta de verdade, pronto para subir, com acessibilidade (legendas).

### 5. Plano de edição e trailer que não trocam clipes

**O que mudou.** Clipes do plano de edição e cortes do trailer apontam para o bloco pelo **id**, não pela posição
(`normalizeEditPlan`). Planos antigos (por número) são convertidos. Blocos novos entram no fim (com aviso "N bloco(s)
novo(s) entraram no fim do plano"), blocos apagados saem, valores são validados.

**Por quê.** Reordenar um bloco depois de planejar a edição colocava o clipe errado no filme, sem aviso.

**Vantagem.** Você pode mexer nos blocos à vontade; o filme sempre monta o que você vê.

### 6. Gastos: nenhum caminho de cobrança dupla

**O que mudou** (`runner.mjs`, `core.mjs`):
- **Envio incerto**: se a conexão cai durante o envio (sem resposta do servidor), o bloco fica marcado "não sei se foi
  cobrado", com link para conferir em openrouter.ai/activity antes de refazer. Nada é reenviado sozinho.
- **App fechado no meio**: ao reabrir, blocos que já tinham job voltam para a fila e **são retomados sem pagar de
  novo**; blocos que estavam no meio do envio ficam como "envio incerto" (nunca reenviados às cegas).
- **Uma ação por vez em cada projeto** (`runOp`): Diretor, imagens, montagem e piloto não rodam ao mesmo tempo no mesmo
  projeto. O cabeçalho mostra o que está rodando ("Diretor: shot list…").
- **Erro antes do envio** (nada foi cobrado: ex. falta uma imagem): o botão é **"Tentar de novo"** (grátis) e o
  Continuar tenta outra vez. "Refazer (cobra de novo)" fica só para vídeo pronto ou job que falhou no provedor.
- **Job que falhou no provedor**: o piloto para com explicação e não tenta acompanhar o job morto de novo.
- **Sem orçamento aprovado o piloto nem liga** (antes ligava e parava no primeiro item).
- Um vídeo que falhou no provedor continua contado pela estimativa (o lado seguro) até a OpenRouter informar o custo real.

**Por quê.** Você pediu desde o começo para não desperdiçar créditos. Esses eram os últimos caminhos em que um clique
ou uma queda de internet podiam pagar duas vezes o mesmo bloco.

**Vantagem.** Mesmo com internet ruim, app fechado ou clique duplo, cada bloco é cobrado uma vez.

### 7. Orçamento claro

**O que mudou.** O cartão de orçamento mostra o total do projeto (já gasto + vídeos que faltam + imagens), dividido por
tipo, um **limite sugerido** (com 15% de folga para refazer um bloco ou outro) e avisa se o orçamento não cobre o que
falta. Antes de gerar os vídeos, um **checklist de pré-voo** confere orçamento, preço do modelo, imagens e checagem de
continuidade. O gasto do projeto (no topo do Estúdio) mostra a divisão Diretor / imagens / vídeos ao passar o mouse.

**Vantagem.** Você sabe quanto o curta vai custar antes de começar, e onde o dinheiro foi.

### 8. Interface mais intuitiva

- Botão **"Próximo passo"** no topo do projeto: diz o que fazer agora e leva para a etapa certa.
- **Prévia do prompt final** em cada bloco: exatamente o texto e as imagens que vão para a IA (e quais referências
  ainda estão sem imagem).
- Blocos prontos podem ser editados (com aviso "mudou depois de gerar: clique em Refazer para aplicar") e há
  **"Ajustar prompt" + "Salvar e refazer"** direto no vídeo, sem voltar à etapa Shots.
- Avisos quando o roteiro muda depois da bíblia/shots, e selo "imagem desatualizada" quando a descrição fixa muda
  depois da imagem.
- Etapa Ideia: duração sugerida pelo Diretor com botão "Usar a sugestão", e o campo "Falas" (idioma).
- Revisão do Diretor renomeada para "Revisão do Diretor (IA)" para não confundir com a checagem grátis.
- Remover um bloco já gerado pede confirmação.
- Medidor de gasto mostra `$0.00` (antes `$0.0000`).

### 9. Publicação

- **Checklist de publicação** na última etapa (filme, thumbnail, título, descrição, legendas, aviso de IA).
- **Thumbnail em duas abas**: "Gerar com IA" (paga, como antes) ou **"Usar um quadro do filme (grátis)"**, com título
  escrito por cima (fonte forte, contorno, posição esquerda/centro/embaixo) e prévia no tamanho do celular.
- **Trailer editável**: escolher os blocos e os trechos, adicionar/remover cortes, cartela final "em breve".
- O texto do YouTube (`youtube.txt`) traz o checklist de publicação, incluindo marcar **"Conteúdo alterado ou
  sintético"** no YouTube Studio (exigência do YouTube para vídeo realista feito com IA).
- Contador de caracteres no título.

### 10. Segurança e validação

- Uploads aceitam só **PNG, JPG ou WEBP** (imagens) e **MP3, WAV, M4A, AAC ou OGG** (trilha), com mensagem clara
  (antes uma foto HEIC do celular virava `.bin` e falhava depois).
- Campos do projeto validados: formato só 16:9 ou 9:16, duração-alvo 10–900 s, idioma da lista, textos com tamanho
  máximo, plano de edição e trailer normalizados.
- Edição de um bloco que está gerando é recusada; apagar, reordenar ou ajustar durações espera a ação em andamento.
- Continua valendo tudo da 0.4.0: a API do Estúdio só responde ao próprio app (Host/Origin), arquivos só de dentro da
  pasta do projeto, orçamento máximo de US$ 200 por projeto.

## Travas de gasto (resumo)

| Trava | Antes | Agora |
|---|---|---|
| Orçamento do projeto aprovado por você | Sim | Sim, e o piloto nem liga sem ele |
| Limite diário e por vídeo (global, app + CLI + Claude) | Sim | Sim (igual) |
| Reserva do valor antes de enviar | Sim | Sim (igual) |
| Bloqueio de pedido duplicado (15 min) | Sim, mas "Refazer" depois de envio incerto podia furar | Envio incerto nunca é reenviado sem você conferir |
| Nunca reenviar sozinho | Quase (ao reabrir, envio interrompido sem job era reenviado) | Sim, em todos os casos |
| Uma ação paga por vez no projeto | Não | Sim |
| Checagem antes de gastar | Só paga (revisão do Diretor) | Grátis e automática, e bloqueia o envio com erro grave |

## Como foi testado

- `npm run check` (lint + build + testes): **57 testes passando** (37 de antes + 20 novos).
  - `tests/studio-continuity.test.mjs`: durações, reescala de tempos, prompt final, checagem, plano de edição,
    emendas, legendas, nomes de arquivo.
  - `tests/studio-api.test.mjs`: API real do Estúdio: validações, uploads, arquivos fora da pasta, nome do download,
    orçamento obrigatório, plano de edição, app fechado no meio (retoma sem pagar; envio incerto não é reenviado).
  - `tests/studio-edit.test.mjs`: montagem com ffmpeg de verdade (último quadro nítido, cartela, fade, fusão, corte,
    clipe mudo, trilha, -14 LUFS).
- Simulação completa pela interface (8 etapas, 6 blocos, filme de 62 s em 1280×720, -13,9 LUFS) sem erros no console.
- Simulação dos erros (provedor recusando um vídeo, continuar sem refazer, refazer, bloco desatualizado): cada bloco
  cobrado uma vez, nenhum reenvio automático.

## O que ainda precisa de validação real

A rede da nuvem onde trabalho bloqueia openrouter.ai, então tudo foi testado com a OpenRouter de mentira. No seu PC,
no primeiro curta, vale conferir:

- Se o HappyWan respeita bem "Image N" + quadro inicial juntos (o formato já era usado antes, agora com legenda fixa).
- A emenda no quadro exato num vídeo real (deve ficar invisível; se notar algo, ajuste o "até" do bloco na Edição).
- A montagem no Windows (ffmpeg embutido 6.1; os filtros usados existem nessa versão, e o último quadro nítido cai no
  método antigo se o filtro faltar).

## Arquivos

- Novo: `tools/studio/continuity.mjs`, `tests/studio-continuity.test.mjs`, `tests/studio-api.test.mjs`,
  `tests/studio-edit.test.mjs`, este documento.
- Alterados: `tools/studio/{api,runner,edit,director,craft,llm,project,mock-openrouter}.mjs`, `tools/core.mjs`,
  `tools/http.mjs`, `src/studio/{api.ts,ui.tsx,StudioView.tsx,Stages1.tsx,Stages2.tsx,Stages3.tsx,studio.css}`,
  `src/lib/hooks.ts`, `CHANGELOG.md`, `README.md`, `package.json`.
