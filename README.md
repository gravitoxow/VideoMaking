# VideoMaking · estúdio de vídeo com IA em nós

Um canvas de nós (estilo ComfyUI) para gerar vídeos com IA usando a sua chave da **OpenRouter**, um **Estúdio de curtas**
que vai da ideia ao YouTube, e ferramentas para o **Claude** gerar vídeos por você.

## Produção econômica na v0.9

1. Escreva uma ideia ou cole o roteiro. O **Rascunho local** divide o texto pela duração sem chamar IA. Ajuste os cortes e as falas no storyboard.
2. Em **Planos**, envie uma foto por plano e escolha **Local · zoom sem voz**. Com todos os planos locais, vá a Vídeos para renderizar sem chave e depois a Edição para montar o MP4. Use a trilha local se desejar.
3. Reserve a IA para ações e diálogos. **Economizar** aparece se houver modelos compatíveis mais baratos na resolução escolhida. Revise antes de gerar.
4. Na opção **Planejar com IA**, cada clique solicita um lote de até quatro planos. Corrija o motivo de eventual falha antes de retomar. Mudanças no projeto podem exigir descartar o lote parcial.
5. **Diretor IA** oferece conversa e análise opcional de três quadros. Cada consulta confirmada envia contexto ao provedor e consome créditos. Aplicar o prompt não regenera o vídeo.

O teto inicial do planejamento é US$ 0,50 por projeto e pode ser zerado. Depois da aprovação, vale o orçamento total. Estimativas dependem do catálogo, tokenização e preço configurado das imagens. Confirme cobranças incertas no provedor. A prévia inicial estima apenas o vídeo. Novos perfis usam o Diretor econômico, mantendo escolhas anteriores.

O desktop protege a chave da OpenRouter com safeStorage. Compartilhar com CLI/MCP cria uma cópia legível em .env.local. Desative o compartilhamento para removê-la. Chaves Gemini continuam no arquivo local.

## 🖥️ Instalar e abrir (Windows)

Baixe o `VideoMaking-Setup-x.y.z.exe` na página de [Releases](https://github.com/gravitoxow/VideoMaking/releases/latest) e dê dois cliques.
O instalador tem tela própria (escura, com a arte do app): clique em **Instalar** e pronto. Ele instala sem pedir administrador,
cria o atalho **VideoMaking** no Menu Iniciar e na Área de Trabalho e abre o app sozinho no fim.
Não precisa de Node.js, terminal nem arquivos `.bat`: daí em diante é só abrir pelo atalho.

| Boas-vindas | Instalando |
|---|---|
| ![Instalador: boas-vindas](docs/instalador/boas-vindas.png) | ![Instalador: instalando](docs/instalador/instalando.png) |

- **Atualiza antes de abrir:** ao abrir, uma tela de abertura procura versão nova. Se tiver, baixa (com a barra de progresso), instala
  e abre o app já atualizado, sem precisar abrir e reiniciar. Se o download demorar, *Abrir agora e atualizar depois* abre na hora.
  Sem internet, ela não trava: abre o app e procura de novo depois.
- **Com o app aberto** ele procura a cada 4 horas, baixa em segundo plano e mostra o aviso "Reiniciar e atualizar" (se você fechar sem
  reiniciar, instala ao sair). Em atualizações grandes aparece a tela **O que há de novo** (o texto vem do `CHANGELOG.md`).
  Também dá para forçar em *Configurações → App → Procurar atualizações*. O registro fica em `%APPDATA%\videomaking\updates.log`.
- **Seus dados** ficam em `Documentos\VideoMaking` (`.env.local`, `outputs/`, `studio/`, `referencias/`, `prompts/`), fora do programa:
  atualizar, desinstalar e reinstalar não apagam nada.
- **Aviso do Windows (SmartScreen):** como o app ainda não tem assinatura digital paga, na primeira instalação o Windows pode mostrar
  "O Windows protegeu seu computador". Clique em **Mais informações → Executar assim mesmo**. Depois disso não aparece mais para as atualizações
  automáticas. (Remover o aviso de vez exige um certificado de assinatura, que custa dinheiro por ano.)
- **IAs / MCP:** menu *Arquivo → Conectar a uma IA* (ou *Configurações → IAs*) registra o servidor no Claude Desktop, no Codex (app do ChatGPT, CLI e VS Code), no Cursor, no Gemini CLI ou no VS Code (Copilot), apontando para o app instalado.
- **Fluxos do canvas** ficam no armazenamento do app, separado do navegador: para levar um fluxo do navegador, use *Exportar* lá e *Importar* no app.
- As travas de gasto (limite por dia/vídeo, confirmação, bloqueio de duplicados) valem em tudo: canvas, Estúdio, CLI e Claude.
- O app usa a porta fixa 47831 só no seu computador (127.0.0.1).

## 🎬 Modelos de vídeo no canvas

O nó **Gerar vídeo** se adapta ao modelo escolhido: mostra só as entradas e os parâmetros que ele aceita e calcula o custo
(segundos gerados + vídeo enviado, quando o modelo cobra por ele). Três modelos vêm prontos; *Configurações → Sincronizar modelos*
importa todos os outros modelos de vídeo da OpenRouter.

| | **HappyWan** (`alibaba/happywan`) | **HappyWan Prime** (`alibaba/happywan-prime`) | **Muse Video 2** (`meta/muse-video-2`) |
| --- | --- | --- | --- |
| Quem faz | Alibaba (padrão do app) | Alibaba, versão rápida | Meta (lançado em 16/12/2026) |
| Duração | 2–45 s, 24 fps | 2–45 s, 24 fps | 4–30 s |
| Resolução | 480p / 720p / 1080p | 480p / 720p / 1080p | só 720p |
| Preço por segundo | US$ 0,05 / 0,10 / 0,20 | US$ 0,068 / 0,14 / 0,28 | US$ 0,08 (+ 0,08 por segundo de vídeo enviado) |
| Primeiro / último quadro | sim | sim | não (use a imagem como referência) |
| Referências | 50 imagens, 10 vídeos, 10 áudios | iguais ao HappyWan | 20 imagens, 5 vídeos, 5 áudios |
| Como citar no prompt | `Image 1`, `Video 1`, `Audio 1` | iguais ao HappyWan | `@Image1`, `@Video1`, `@Audio1` |
| Editar / estender | modo *Editar* / *Estender* com *Vídeo base* | iguais ao HappyWan | vídeo como referência + prompt `Edit @Video1: ...` |
| Áudio | liga/desliga | liga/desliga | sempre incluso |
| Seed | sim (travável) | sim (travável) | não |

| Entrada | Como usar no app |
| --- | --- |
| Texto | Nó **Texto** → entrada *Prompt* (ou escreva direto no nó de geração) |
| Imagem → vídeo | Nó **Imagem** → *Primeiro quadro* e/ou *Último quadro* (HappyWan e Prime) |
| Referências | Nós **Imagem / Vídeo / Áudio** → entrada *Referências*; o nó mostra como citar cada uma (`Image 1` ou `@Image1`) |
| Edição / extensão | HappyWan: saída de um **Gerar vídeo** → *Vídeo base* de outro, modo *Editar* ou *Estender*. Muse: ligue o vídeo em *Referências* e comece o prompt com `Edit @Video1:` |
| Parâmetros | Duração, resolução, proporção, áudio, seed travável e JSON extra do provedor, conforme o modelo |

## 🛠️ Para desenvolvedores

```bash
npm install        # uma vez (e depois de cada git pull)
npm run dev        # canvas no navegador em http://localhost:5173 (dados na própria pasta do código)
npm run desktop    # abre o app desktop (Electron) a partir do código
npm run check      # lint + build + testes, o mesmo que o GitHub confere em cada pull request
```

No desenvolvimento a chave do Canvas fica em memória durante a sessão. O Estúdio e as ferramentas usam `.env.local` quando o compartilhamento está ativo. O Canvas envia a chave para a
OpenRouter através do proxy local do Vite. O que fica só no seu computador (não vai para o GitHub): `.env.local` (chaves),
`outputs/` (vídeos do Claude/CLI), `studio/` (projetos do Estúdio), `referencias/`, `prompts/` e atalhos `.lnk`.

### Como publicar uma versão nova
1. Escreva a seção `## X.Y.Z` no `CHANGELOG.md` e ajuste `version` no `package.json` (mude o 2º número para uma atualização "grande").
   Confira com `npm run check` (o GitHub também roda isso em cada pull request).
2. Depois do merge, crie a tag: `git tag vX.Y.Z && git push origin vX.Y.Z` (ou use o botão *Run workflow* em *Actions → Release*).
   O GitHub Actions (`.github/workflows/release.yml`) gera o instalador no Windows e publica a release; os apps instalados se atualizam sozinhos.
3. Para gerar o instalador no seu PC sem publicar: `npm run dist` (pasta `release/`).
4. Organização do repositório: cada mudança entra por pull request na `main`, a branch é apagada depois do merge e cada versão
   publicada tem a sua tag `vX.Y.Z` e a sua release com o instalador.

## 🤖 Pedir vídeos para o Claude, o Codex (ChatGPT) e outras IAs

Você pode simplesmente conversar com o Claude (ou com o Codex, o Cursor, o Gemini CLI ou o Copilot): *"gera um vídeo de 8s em 1080p vertical da minha personagem (eu.png)
dançando na praia com essa música (musica.mp3)"*. O Claude reescreve o pedido num prompt profissional seguindo o guia
de prompts ([tools/prompt-guide.md](tools/prompt-guide.md), com as regras do HappyWan e do Muse Video 2), escolhe os parâmetros, informa o custo, gera o vídeo e
acompanha até ficar pronto. O vídeo é salvo em `outputs/` e aparece na **Galeria → IAs / CLI** do app, de onde dá
para abrir no canvas e estender/editar.

**Configurar (uma vez):**
1. No app, abra **Configurações**, salve sua chave e deixe marcado *"Deixar as IAs conectadas e a CLI usarem esta chave"*.
2. Em **Configurações → IAs** (ou no menu *Arquivo → Conectar a uma IA*), clique em **Conectar** na IA que você usa.
   A partir do código: `npm run conectar -- codex` (ou `claude`, `cursor`, `gemini`, `vscode`); `npm run conectar` sozinho mostra o que já está conectado.
3. Feche e abra o app da IA. Pronto: ela passa a ter as ferramentas `generate_video`, `check_video`,
   `list_videos`, `list_models` e `get_prompt_guide`.

| IA | Onde o VideoMaking grava | Observações |
|---|---|---|
| Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json` (e a versão da Microsoft Store) | |
| Codex: app do ChatGPT, CLI e extensão do VS Code | `%USERPROFILE%\.codex\config.toml` (ou `CODEX_HOME`) | Os três usam o mesmo arquivo. O Codex pede sua aprovação antes de cada `generate_video` e espera até 11 min por chamada. Na CLI, `/mcp` mostra o servidor. |
| Cursor | `%USERPROFILE%\.cursor\mcp.json` | Só aparece se o Cursor estiver instalado. |
| Gemini CLI | `%USERPROFILE%\.gemini\settings.json` | Só aparece se o Gemini CLI estiver instalado. |
| VS Code (Copilot) | `%APPDATA%\Code\User\mcp.json` | Use o chat em modo Agente. |
| Outro app com MCP | *Copiar JSON (mcpServers)* em Configurações → IAs | Cole no arquivo de servidores MCP dele. |

Antes de gravar, o app faz backup do arquivo (guarda os 3 mais novos) e só mexe na entrada `videomaking`. Arquivo com comentários ou num formato
que não dá para editar com segurança não é alterado: o app avisa e você pode colar a configuração à mão.
O chat comum do ChatGPT no site só aceita servidores MCP publicados na internet; o VideoMaking roda no seu computador, então use o Codex.

No **Claude Code**, basta abrir o Claude Code nesta pasta (o arquivo `.mcp.json` já registra o servidor).

### CLI

```bash
npm run vm -- gerar "um gato astronauta na lua" -d 8 -r 1080p -p 9:16 --aprimorar
npm run vm -- gerar "a pessoa da Image 1 dançando" --ref eu.png --ref musica.mp3 -d 10
npm run vm -- gerar -f prompt.txt -d 8        # prompt longo ou com falas entre aspas, lido de um arquivo
npm run vm -- gerar "ele olha para o céu" --estender gen-vid-...     # continua um vídeo
npm run vm -- gerar "a pessoa de @Image1 andando na chuva" --modelo meta/muse-video-2 --ref eu.png -d 8
npm run vm -- listar | status <job_id> | modelos | chave sk-or-v1-...
npm run precos                                   # tabela de preços dos modelos de vídeo (não gasta nada)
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
- **Parar antes do envio cancela de verdade:** se o nó ainda está preparando os arquivos ou esperando um nó anterior, *Parar* desiste sem enviar nem cobrar.
- **Descartar vídeo pendente (lixeira no nó):** um vídeo que ficou travado, parado ou com erro some do nó sem enviar nada. Antes, o app
  confere de graça como o job está na OpenRouter: se ele já ficou pronto (e pago), oferece buscar em vez de descartar. O valor estimado
  continua no gasto do dia, porque a OpenRouter pode cobrar o job mesmo assim.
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
| 0.6.0 · Muse Video 2 (Meta) no canvas, HappyWan Prime com preço certo por resolução, custo do vídeo enviado na estimativa, repositório sem `.bat` (abre pelo app instalado), 68 testes | Claude Opus 5.5 | Claude Opus 5.5 |
| 0.7.0 · Lixeira para descartar vídeo pendente no nó (confere o job de graça antes), Parar antes do envio sem cobrar, MCP conectável ao Codex (app do ChatGPT, CLI e VS Code), Cursor, Gemini CLI e VS Code, 78 testes | Claude Opus 5.5 | Claude Opus 5.5 |
| 0.8.0 · Instalador com tela própria (NSIS personalizado, arte em 5 escalas), tela de abertura que atualiza antes de abrir, ícone novo em todo lugar, teste de ponta a ponta do instalador e da atualização no Windows | Claude Opus 5.5 | Claude Opus 5.5 |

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
  mcp.mjs           servidor MCP (Claude, Codex, Cursor, Gemini CLI, VS Code)
  cli.mjs           CLI (npm run vm)
  mcp-clients.mjs   registra o servidor MCP em cada app de IA (JSON ou TOML, com backup)
  conectar.mjs      npm run conectar -- <claude|codex|cursor|gemini|vscode>
  conectar-claude.mjs  atalho antigo: registra só no Claude Desktop
  prompt-guide.md   guia de prompts (HappyWan, HappyWan Prime e Muse Video 2)
vite.config.ts      proxy da OpenRouter no modo dev
tools/localApi.mjs  API local (/local-api), usada pelo Vite e pelo app instalado
tools/spend.mjs     controle de gastos (limites, reserva antes de enviar, custo real, trava entre processos)
tools/security.mjs  só deixa o próprio app usar a API local e o proxy
tools/env.mjs       leitura/gravação segura do .env.local
tools/http.mjs      JSON com limite de tamanho e envio de arquivos com Range
tests/              testes automáticos (npm test), com OpenRouter de mentira
tools/paths.mjs     onde ficam o código (APP_ROOT) e os seus dados (DATA_DIR / VM_DATA_DIR)
server/server.mjs   servidor embutido do app instalado (site + /local-api + proxy)
electron/           janela, tela de abertura (splash.html), bandeja, menu e atualizador automático do app desktop
build/installer/    visual do instalador: installer.nsh (NSIS), arte em 5 escalas de tela e gerar-arte.py
tests/windows/      teste de ponta a ponta do instalador e da atualização (roda no GitHub Actions)
src/desktop/        avisos de atualização e tela "O que há de novo"
.github/workflows/release.yml  gera e publica o instalador a cada tag vX.Y.Z
.github/workflows/ci.yml       lint + build + testes em cada pull request
.github/workflows/instalador.yml  instala, atualiza e fotografa o instalador no Windows (pull requests que mexem nele)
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
- `npm run precos` — preços atuais dos modelos de vídeo na OpenRouter (não gasta nada)
- `npm run check` — lint + build + testes (o mesmo que o GitHub confere em cada pull request)
