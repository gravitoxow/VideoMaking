# VideoMaking · estúdio de vídeo com IA em nós

Um canvas de nós (estilo ComfyUI) para gerar vídeos com IA usando a sua chave da **OpenRouter**.
O primeiro modelo suportado é o **HappyWan** (`alibaba/happywan`), com tudo que ele oferece:

| Entrada | Como usar no app |
| --- | --- |
| Texto | Nó **Texto** → entrada *Prompt* (ou escreva direto no nó de geração) |
| Imagem → vídeo | Nó **Imagem** → *Primeiro quadro* e/ou *Último quadro* |
| Referências | Até **50 imagens, 10 vídeos e 10 áudios** → entrada *Referências* |
| Edição / extensão | Saída de um **Gerar vídeo** → entrada *Vídeo base* de outro, com modo *Editar* ou *Estender* |
| Parâmetros | Duração (1–45 s, 24 fps), resolução (480p/720p/1080p), proporção, áudio on/off, seed travável, JSON extra do provedor |

## Como rodar (Windows)

1. Instale o [Node.js 20+](https://nodejs.org).
2. Dê dois cliques em **`iniciar.bat`** (na primeira vez ele instala as dependências).
   Ou, no terminal: `npm install` e depois `npm run dev`.
3. O navegador abre em `http://localhost:5173`. Clique em **Adicionar chave** e cole sua chave da OpenRouter
   (crie em <https://openrouter.ai/settings/keys>).

> A chave fica salva **só no seu navegador** (localStorage) e é enviada apenas para a OpenRouter, através do
> proxy local do Vite (`/openrouter` → `https://openrouter.ai`). Ela nunca é gravada em arquivos do projeto.

### Atualizar para a versão mais nova
Dê dois cliques em **`atualizar.bat`** (baixa o código do GitHub e instala o que faltar) e depois abra o `iniciar.bat` de novo.

### O que fica só no seu computador (não vai para o GitHub)
`.env.local` (chaves), `outputs/` (vídeos do Claude/CLI), `studio/` (projetos do Estúdio), `referencias/`, `prompts/` e seus `gerar-*.bat`.

## 🖥️ App instalável para Windows (recomendado)

Baixe o `VideoMaking-Setup-x.y.z.exe` na página de [Releases](https://github.com/gravitoxow/VideoMaking/releases/latest) e dê dois cliques.
Ele instala sem pedir administrador, cria o atalho no Menu Iniciar e na Área de Trabalho e abre o app numa janela própria.

- **Atualização automática:** o app procura versões novas ao abrir e a cada 4 horas, baixa em segundo plano e mostra um aviso
  "Reiniciar e atualizar". Se você fechar sem reiniciar, ele instala ao sair. Em atualizações grandes aparece a tela **O que há de novo**
  (o texto vem do `CHANGELOG.md`). Também dá para forçar em *Configurações → App → Procurar atualizações*.
- **Seus dados** ficam em `Documentos\VideoMaking` (`.env.local`, `outputs/`, `studio/`, `referencias/`, `prompts/`), fora do programa:
  atualizar, desinstalar e reinstalar não apagam nada. Na primeira abertura, se existir a pasta antiga `Documentos\Claude\VideoMaking`,
  o app oferece copiar tudo para lá.
- **Aviso do Windows (SmartScreen):** como o app ainda não tem assinatura digital paga, na primeira instalação o Windows pode mostrar
  "O Windows protegeu seu computador". Clique em **Mais informações → Executar assim mesmo**. Depois disso não aparece mais para as atualizações
  automáticas. (Remover o aviso de vez exige um certificado de assinatura, que custa dinheiro por ano.)
- **Claude Desktop / MCP:** menu *Arquivo → Conectar ao Claude Desktop* (ou *Configurações → App*) registra o servidor apontando para o app instalado.
- **Fluxos do canvas** ficam no armazenamento do app, separado do navegador: para levar um fluxo do navegador, use *Exportar* lá e *Importar* no app.
- As travas de gasto (limite por dia/vídeo, confirmação, bloqueio de duplicados) são as mesmas do modo antigo.
- O app usa a porta fixa 47831 só no seu computador (127.0.0.1).

### Como publicar uma versão nova (para quem mantém o projeto)
1. Escreva a seção `## X.Y.Z` no `CHANGELOG.md` e ajuste `version` no `package.json` (mude o 2º número para uma atualização "grande").
   Confira com `npm run check` (o GitHub também roda isso em cada pull request).
2. Depois do merge, crie a tag: `git tag vX.Y.Z && git push origin vX.Y.Z`. O GitHub Actions (`.github/workflows/release.yml`) gera o instalador
   no Windows e publica a release; os apps instalados se atualizam sozinhos.
3. Para testar localmente sem instalar: `npm run desktop`. Para gerar o instalador no seu PC: `npm run dist` (pasta `release/`).

## 🤖 Pedir vídeos para o Claude

Você pode simplesmente conversar com o Claude: *"gera um vídeo de 8s em 1080p vertical da minha personagem (eu.png)
dançando na praia com essa música (musica.mp3)"*. O Claude reescreve o pedido num prompt profissional seguindo o guia
do HappyWan ([tools/prompt-guide.md](tools/prompt-guide.md)), escolhe os parâmetros, informa o custo, gera o vídeo e
acompanha até ficar pronto. O vídeo é salvo em `outputs/` e aparece na **Galeria → Claude / CLI** do app, de onde dá
para abrir no canvas e estender/editar.

**Configurar (uma vez):**
1. No app, abra **Configurações**, salve sua chave e deixe marcado *"Deixar o Claude e a CLI usarem esta chave"*.
2. No terminal desta pasta, rode `npm run conectar-claude`.
3. Feche e abra o Claude Desktop. Pronto: o Claude passa a ter as ferramentas `generate_video`, `check_video`,
   `list_videos`, `list_models` e `get_prompt_guide`.

No **Claude Code**, basta abrir o Claude Code nesta pasta (o arquivo `.mcp.json` já registra o servidor).

### CLI

```bash
npm run vm -- gerar "um gato astronauta na lua" -d 8 -r 1080p -p 9:16 --aprimorar
npm run vm -- gerar "a pessoa da Image 1 dançando" --ref eu.png --ref musica.mp3 -d 10
npm run vm -- gerar -f prompt.txt -d 8        # prompt longo ou com falas entre aspas, lido de um arquivo
npm run vm -- gerar "ele olha para o céu" --estender gen-vid-...     # continua um vídeo
npm run vm -- listar | status <job_id> | modelos | chave sk-or-v1-...
```

`--aprimorar` reescreve o prompt com um modelo de texto da OpenRouter (padrão `openrouter/auto`, troque com
`VM_PROMPT_MODEL=...` no `.env.local`).

## 🛡️ Proteção de créditos

- **Toda geração pede confirmação com o custo estimado** (no app) ou mostra o custo antes de enviar (CLI). O Claude
  precisa da sua confirmação quando o vídeo passa de US$ 2 (ajustável).
- **Limite diário** (padrão US$ 10) e **limite por vídeo** (padrão US$ 5), somando app + CLI + Claude.
  Ajuste em *Configurações → Proteção de créditos* (ou `VM_DAILY_LIMIT_USD`, `VM_MAX_PER_VIDEO_USD`,
  `VM_CONFIRM_ABOVE_USD` no `.env.local`). `npm run vm -- gastos` mostra o gasto do dia.
- **Nada é reenviado automaticamente.** Se a conexão cair, a página recarregar ou você clicar em *Parar de acompanhar*,
  o app guarda o job e oferece **Retomar**, que busca o mesmo vídeo sem cobrar de novo. (A OpenRouter não permite
  cancelar um vídeo já enviado.)
- **Pedido repetido é bloqueado**: se o Claude ou a CLI enviarem exatamente o mesmo pedido em menos de 15 min, eles
  acompanham o job original em vez de pagar outro (use `--novo` / `force_new` para forçar uma variação).
- **Gerar pendentes** só gera os nós que ainda não têm vídeo; refazer um vídeo pronto é sempre uma ação explícita no nó.
- **O valor é reservado antes de enviar** (app, CLI, Claude e Estúdio usam a mesma trava, mesmo em processos diferentes):
  dois envios ao mesmo tempo não furam o limite. Se a OpenRouter recusar o pedido, a reserva é devolvida.
- **Custo real:** quando o vídeo termina, a estimativa é trocada pelo valor que a OpenRouter cobrou, e o medidor do dia mostra o real.
- **Todos os modelos têm preço:** o Claude e a CLI usam a tabela ao vivo da OpenRouter (antes só o HappyWan tinha preço).
  O Diretor do Estúdio também confere o limite diário antes de cada chamada.
- Se o app não conseguir conferir os limites, **ele não envia** (antes liberava).

## 🔒 Segurança

- A API local (`/local-api`) e o proxy só atendem o próprio app: pedidos de outros sites abertos no navegador são recusados
  (proteção contra CSRF e DNS rebinding, em `tools/security.mjs`).
- O app desktop só navega nas próprias páginas, a ponte com o Windows só responde ao próprio app e as permissões do navegador
  interno (câmera, microfone, notificações) ficam negadas.
- O `.env.local` é gravado sem quebras de linha nos valores (uma chave colada errada não cria outras variáveis).

## 💾 Arquivos e espaço

Imagens, vídeos e áudios do canvas ficam no armazenamento do app (IndexedDB). Em *Configurações → Arquivos* você vê quanto
ocupam, libera os que nenhum nó/galeria usa mais e protege tudo contra limpeza automática do navegador. Remover um vídeo da
Galeria pede confirmação e apaga o arquivo.

## Evitar recusas da moderação

O Claude (e o `--aprimorar` da CLI) escrevem os prompts em linguagem neutra e descritiva, sem nomes de pessoas
famosas, marcas ou personagens protegidos, e avisam **antes de gerar** quando um pedido provavelmente seria recusado
pelas regras do provedor, sugerindo uma alternativa. As regras estão em [tools/prompt-guide.md](tools/prompt-guide.md).
Isso evita recusas por engano em conteúdo legítimo; não serve para contornar os filtros de segurança.

## Como usar

- **Adicione nós** pela barra de ferramentas à esquerda (clique, ou arraste para o canvas). Arraste arquivos do computador direto no canvas.
- **Conecte** as bolinhas coloridas: cada cor é um tipo de dado (roxo = texto, azul = imagem, rosa = vídeo, verde = áudio).
  Conexões inválidas são recusadas automaticamente. A tecla **?** abre a ajuda com as cores e os atalhos.
- Clique em **Gerar** no nó, ou em **Gerar pendentes** (Ctrl+Enter) no topo, que já mostra quantos nós faltam e o custo estimado.
  A janela de confirmação mostra o custo por vídeo e quanto do limite diário será usado.
- O medidor **Hoje $X / $Y** no topo mostra o gasto do dia (app + CLI + Claude); clique nele para ajustar os limites.
- Cada nó tem um **selo de estado** (Rascunho, Incompleto, Gerando, Pronto, Erro, Parado) e pode ser **recolhido** (seta no cabeçalho).
- **Desfazer / refazer** (Ctrl+Z / Ctrl+Y) valem para criar, mover, apagar e ligar nós. Textos e vídeos já gerados nunca são desfeitos.
- A **Galeria** é um painel grande em grade: busque pelo prompt, ordene por data ou custo, filtre Claude/CLI, clique num vídeo para ver
  ampliado e use **Baixar** em qualquer cartão.
- Os vídeos ficam salvos no navegador (IndexedDB) e na Galeria, mesmo após recarregar. Jobs em andamento são retomados.
- **Fluxo → Começar de um modelo** traz pontos de partida prontos: texto→vídeo, imagem→vídeo, primeiro+último quadro, referências
  (personagem + voz) e gerar+estender. Ali também ficam Exportar, Importar e Limpar canvas.

## Estúdio de curtas (nova aba "Estúdio de curtas")

Um estúdio completo dentro do app: da ideia ao YouTube, com um **Diretor** (LLM via OpenRouter, mesma chave) que escreve o
roteiro e planeja os blocos de vídeo usando o guia de prompts e o que aprendemos nos curtas (closes e poucos personagens,
sem texto legível, blocos de ≤15 s, rosto fixo por referência).

Etapas, cada uma com status visível na barra do topo:

1. **Ideia**: sua ideia + sugestões do Diretor, logline e premissa.
2. **Roteiro**: escrito para blocos de ≤15 s; revisão "script doctor"; reescrita com notas.
3. **Personagens e cenários**: bíblia com códigos (TEO, QUARTO...), descrição fixa em inglês e foto-base opcional para manter o rosto.
4. **Shots**: blocos de ≤15 s com o *modo de primeiro quadro* de cada um: **último quadro do bloco anterior** (continuação direta),
   **imagem de partida** (quadro composto com as referências) ou **só referências**. A **checagem automática** (grátis, a cada
   mudança) aponta erros de continuidade antes de gastar; a revisão do Diretor (IA) cuida do que é subjetivo. Cada bloco tem a
   **prévia do prompt final** (o app garante descrição fixa, estilo e "Avoid:" em todos).
5. **Imagens**: referências e quadros de partida gerados por API (OpenRouter ou Google AI Studio/Gemini) ou enviados por você.
6. **Vídeos**: piloto automático em ordem; extrai o quadro mais nítido do fim de cada bloco (ffmpeg) e encadeia sozinho.
7. **Edição**: junta os blocos emendando no quadro exato, com corte/fusão/fade para preto, cartelas, trilha com ducking,
   volume padrão do YouTube (-14 LUFS) e legendas `.srt` das falas.
8. **Thumb e YouTube**: título, descrição, tags, thumbnail 1280x720 (IA ou grátis a partir de um quadro do filme, com título
   escrito), trailer editável e checklist de publicação (inclui o aviso de conteúdo sintético do YouTube).

**Modelos do Diretor por etapa.** Ideias, rascunho do roteiro, revisões e texto do YouTube usam o Gemini Flash mais novo (barato); o roteiro final, a bíblia e os shots usam o Claude Sonnet mais novo. Em *Configurações do Estúdio* há três perfis (Barato, Equilibrado, Máxima qualidade com Opus) e, em "Escolher modelos um por um", dá para trocar cada papel vendo o preço aproximado.

**Escolha de modelos (faixa no topo do Estúdio).** *Vídeo*: lista ao vivo de `/api/v1/videos/models` com preço por segundo, preço do curta inteiro, resoluções, duração, o que cada um aceita (quadro inicial, referências, áudio) e selos (**★ Top** = o mais novo das famílias de ponta; **✦ Novo**; **Mais barato**; **Testado no Estúdio** = HappyWan). O Estúdio ajusta duração e resolução aos limites do modelo escolhido, avisa quando faltam recursos e **não gera se o preço for desconhecido**. *Editor*: um modelo de texto lê a shot list e devolve um plano (ordem, cortes, transições, cartelas, clima da trilha) que o ffmpeg executa; ele não "vê" os vídeos, por isso você ajusta na linha do tempo. Os selos de Top/Novo são heurísticas sobre a lista da OpenRouter, não um ranking oficial.

**Autonomia com segurança.** O Estúdio só gera depois que você aprova **um orçamento do projeto** (etapas Imagens/Vídeos). Aí ele
gera sozinho até o limite. Continuam valendo: limite diário e por vídeo (`tools/spend.mjs`), bloqueio de pedido duplicado (15 min),
**nunca reenvia sozinho** (se um bloco falha ele para; "Refazer" é clique seu e cobra de novo; "Tentar de novo" é grátis quando
nada foi cobrado) e, por padrão, **pausa depois do 1º bloco** para você aprovar o visual. Se o app fechar no meio de um vídeo, ao
continuar ele acompanha o MESMO job (não paga de novo); se fechar bem no envio, o bloco fica como "envio incerto" para você
conferir em openrouter.ai/activity antes de refazer. Só uma ação paga roda por vez em cada projeto. Detalhes em
[docs/estudio-0.5.md](docs/estudio-0.5.md).

**Onde ficam os arquivos:** `studio/<projeto>/` (roteiro, imagens, clipes, `final/`), ignorado pelo git. A chave do Gemini (opcional)
fica em `.env.local`. **Como pegar a chave do Gemini:** aistudio.google.com/apikey → *Criar chave de API* → colar em
*Configurações do Estúdio*. Sem ela, as imagens saem pela OpenRouter com a chave que você já tem.

**Testar sem gastar nada:** `node tools/studio/mock-openrouter.mjs` e, em outro terminal,
`VM_OPENROUTER_ORIGIN=http://localhost:4010 OPENROUTER_BASE_URL=http://localhost:4010 OPENROUTER_API_KEY=teste VM_POLL_MS=500 npm run dev`
(OpenRouter de mentira para o Estúdio, o Claude/CLI e, desde a 0.4.0, também o canvas). Os testes automáticos: `npm test`.

Arquivos novos: `tools/studio/` (api, director, craft, runner, images, edit, project, settings) e `src/studio/` (interface).

### Registro de modelos por atualização
| Atualização | Coordenou | Executou |
|---|---|---|
| Estúdio de curtas, parte A (projetos, Diretor, imagens, piloto automático, edição, thumb/trailer/YouTube) | Claude Opus 5.5 | Claude Sonnet 5.5 |
| Modelo de vídeo escolhível (lista ao vivo da OpenRouter com preço e selos), Editor LLM (plano de montagem com transições e cartelas), visual novo do Estúdio | Claude Opus 5.5 | Claude Sonnet 5.5 |
| Diretor com modelos por etapa (Gemini Flash para ideias/rascunhos; Sonnet para roteiro final, bíblia e shots; perfis Barato/Equilibrado/Máximo) | Claude Opus 5.5 | Claude Sonnet 5.5 |
| App desktop instalável para Windows com atualização automática (Electron + electron-updater, servidor embutido, GitHub Releases, "O que há de novo") | Claude Opus 5.5 | Claude Sonnet 5.5 |
| 0.4.0 · Análise completa e melhorias: segurança da API local e do app desktop, reserva de gastos com trava entre processos, custo real, preço ao vivo para CLI/Claude, vídeo pago nunca se perde, aba Arquivos, Estúdio sob demanda, 37 testes + CI ([detalhes](docs/analise-e-melhorias-0.4.md)) | Claude Opus 5.5 | Claude Opus 5.5 |
| 0.5.0 · Estúdio de curtas caprichado: continuidade no quadro exato, prompt final com descrição fixa e estilo, checagem grátis antes de gastar, edição com ducking e -14 LUFS, legendas, thumbnail grátis, trailer editável, nenhum caminho de cobrança dupla, 57 testes ([detalhes](docs/estudio-0.5.md)) | Claude Opus 5.5 | Claude Opus 5.5 |

## Arquitetura

```
src/
  lib/models.ts     registro de modelos (capacidades, limites, preços) + conversão do /videos/models
  lib/openrouter.ts cliente da API de vídeo (submit, poll, download, modelos, chave)
  lib/runner.ts     junta as entradas do grafo, monta o pedido, acompanha o job e salva o resultado
  lib/store.ts      estado (zustand, persistido), regras de conexão
  lib/media.ts      arquivos no IndexedDB
  nodes/            nós do canvas (Texto, Imagem, Vídeo, Áudio, Gerar vídeo)
  components/       barra superior, dock de nós, galeria, configurações, janelas, toasts
  styles/           tokens (cores, tamanhos), base, componentes, nós, galeria
tools/
  core.mjs          núcleo Node compartilhado (chave em .env.local, referências locais, job, download)
  mcp.mjs           servidor MCP para o Claude
  cli.mjs           CLI (npm run vm)
  conectar-claude.mjs  registra o servidor no Claude Desktop
  prompt-guide.md   guia de prompts do HappyWan
vite.config.ts      proxy da OpenRouter no modo dev
tools/localApi.mjs  API local (/local-api), usada pelo Vite e pelo app instalado
tools/spend.mjs     controle de gastos (limites, reserva antes de enviar, custo real, trava entre processos)
tools/security.mjs  só deixa o próprio app usar a API local e o proxy
tools/env.mjs       leitura/gravação segura do .env.local
tools/http.mjs      JSON com limite de tamanho e envio de arquivos com Range
tests/              testes automáticos (npm test), com OpenRouter de mentira
tools/paths.mjs     onde ficam o código (APP_ROOT) e os seus dados (DATA_DIR / VM_DATA_DIR)
server/server.mjs   servidor embutido do app instalado (site + /local-api + proxy)
electron/           janela, bandeja, menu e atualizador automático do app desktop
src/desktop/        avisos de atualização e tela "O que há de novo"
.github/workflows/release.yml  gera e publica o instalador a cada tag vX.Y.Z
.github/workflows/ci.yml       lint + build + testes em cada pull request
docs/               análises e registros de mudanças grandes
```

**Adicionar modelos:** em *Configurações → Sincronizar modelos* o app importa todos os modelos de vídeo da OpenRouter
(`GET /api/v1/videos/models`) com seus limites e preços, e o nó de geração se adapta sozinho (mostra só as entradas e
parâmetros que cada modelo aceita). Para fixar um modelo com valores próprios, adicione um objeto em `BUILTIN_MODELS`
(`src/lib/models.ts`).

## Scripts

- `npm run dev` — modo desenvolvimento
- `npm run desktop` — abre o app desktop (Electron) a partir do código
- `npm run dist` — gera o instalador do Windows em `release/`
- `npm run build` — build de produção em `dist/`
- `npm run preview` — serve o build (com o mesmo proxy para a OpenRouter)
- `npm test` — testes automáticos (não gastam nada)
- `npm run check` — lint + build + testes (o mesmo que o GitHub confere em cada pull request)
