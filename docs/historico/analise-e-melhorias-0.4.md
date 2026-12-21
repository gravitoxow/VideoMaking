# Análise e melhorias do VideoMaking · versão 0.4.0

Data: 12/12/2026 · Pedido do Gabriel: *"faça uma análise do nosso VideoMaking e implemente melhorias necessárias em qualquer
aspecto do app; documente as mudanças, o que mudou, por quê, como"*.

**Coordenou:** Claude Opus 5.5 · **Executou:** Claude Opus 5.5

## Resumo

Li o app inteiro (canvas React, servidor embutido, app desktop Electron, Estúdio de curtas, CLI e servidor MCP do Claude)
procurando problemas de segurança, de gasto de créditos, de confiabilidade, de armazenamento e de desempenho.

Os achados mais sérios, todos **reproduzidos na versão atual (0.3.1) e corrigidos nesta**:

1. **Qualquer site aberto no navegador podia mexer no app.** Um pedido vindo de um site malicioso conseguia aumentar os
   limites de gasto para US$ 99.999, trocar a chave ou aprovar orçamento e ligar o piloto automático do Estúdio.
   Reproduzido: um POST com `Origin: https://evil.com` mudou os limites na 0.3.1. Na 0.4.0 é recusado (403).
2. **Vídeo pago sumia** se você apagasse o nó enquanto ele gerava: o vídeo era baixado, mas não ia para a Galeria.
   Reproduzido no navegador (Galeria com 0 vídeos). Na 0.4.0 o vídeo vai para a Galeria.
3. **Parar + Retomar rápido baixava o vídeo duas vezes** (duas cópias no armazenamento e na Galeria).
   Reproduzido (2 entradas para um vídeo só). Na 0.4.0 entra uma só.
4. **O registro de gastos podia "zerar"**: se o arquivo `.spend.json` fosse corrompido (o app, o Claude e a CLI escrevem
   nele ao mesmo tempo), ele era lido como vazio e o limite diário deixava de valer.
5. **Modelos que não são HappyWan não tinham preço na CLI e no Claude**, então os limites por vídeo e diário não
   barravam nada para eles (ex.: um Veo 1080p de 8 s, ~US$ 4,80, passava sem limite por vídeo).

Além disso: reserva do valor antes de enviar (dois envios ao mesmo tempo não furam o limite), custo real no lugar da
estimativa, Diretor do Estúdio respeitando o limite diário, limpeza dos arquivos que ficavam ocupando espaço para sempre,
Estúdio carregado só quando você abre a aba, e **37 testes automáticos** rodando a cada mudança no GitHub.

Nada disso muda o jeito de usar o app. As travas que já existiam continuam iguais (confirmação com custo, limite por
dia e por vídeo, bloqueio de pedido duplicado, nunca reenviar sozinho, Retomar sem pagar de novo).

## Como a análise foi feita

- Leitura completa do código: `src/` (canvas, nós, galeria, configurações, Estúdio), `tools/` (núcleo, gastos, API
  local, MCP, CLI, Estúdio), `server/`, `electron/` e o workflow de release.
- `npm run build` e `npm run lint` para ver o estado de partida (build ok; 15 avisos de lint, 2 deles bugs reais de
  `?.` inseguro).
- Teste de ponta a ponta no navegador (Playwright) com o app real (servidor embutido, o mesmo do app instalado) e uma
  **OpenRouter de mentira** (`tools/studio/mock-openrouter.mjs`): nada foi cobrado. Os bugs 1, 2 e 3 acima foram
  reproduzidos na 0.3.1 antes de corrigir e conferidos de novo na 0.4.0.

## O que foi encontrado

| # | Área | Problema | Gravidade | Situação |
|---|---|---|---|---|
| 1 | Segurança | API local aceitava pedidos de qualquer site (CSRF) e de domínios que apontam para 127.0.0.1 (DNS rebinding) | Crítica | Corrigido |
| 2 | Segurança | App desktop aceitava navegar para `http://127.0.0.1:47831@outro-site.com` com a ponte do app (e a chave) ativa | Alta | Corrigido |
| 3 | Segurança | Uma "chave" com quebra de linha podia criar outras variáveis no `.env.local` (ex.: desligar limites) | Média | Corrigido |
| 4 | Gastos | Registro de gastos sem trava entre processos; arquivo corrompido = gasto do dia volta a $0 | Alta | Corrigido |
| 5 | Gastos | Dois envios ao mesmo tempo (ex.: o Claude chamando duas vezes) passavam juntos pelo limite diário | Média | Corrigido |
| 6 | Gastos | O gasto do dia ficava só na estimativa; o custo real cobrado não era usado | Média | Corrigido |
| 7 | Gastos | CLI e Claude só sabiam o preço do HappyWan; outros modelos passavam sem limite | Alta | Corrigido |
| 8 | Gastos | O Diretor (textos do Estúdio) não respeitava o limite diário | Baixa | Corrigido |
| 9 | Gastos | Se a conferência de limites falhasse, o app liberava o envio ("falha aberta") | Média | Corrigido |
| 10 | Gastos | Custo de imagem do Estúdio podia ser 0 (imagens "de graça" para o orçamento) | Média | Corrigido |
| 11 | Confiabilidade | Apagar o nó durante a geração perdia o vídeo pago | Alta | Corrigido |
| 12 | Confiabilidade | Parar + Retomar rápido baixava o vídeo duas vezes | Média | Corrigido |
| 13 | Confiabilidade | Edições do Estúdio sem validação (bloco de 99 s, modo de quadro inválido) e erro "Cannot set properties of undefined" | Baixa | Corrigido |
| 14 | Confiabilidade | Abrir uma confirmação com outra aberta deixava a primeira pendurada para sempre | Baixa | Corrigido |
| 15 | Armazenamento | Apagar nós ou vídeos da Galeria não apagava o arquivo: o espaço só crescia | Média | Corrigido |
| 16 | Armazenamento | O navegador pode limpar o IndexedDB (e os vídeos pagos) quando o disco enche | Média | Corrigido (pede proteção) |
| 17 | UX | Remover vídeo da Galeria era um clique, sem confirmação e sem desfazer | Média | Corrigido |
| 18 | Desempenho | Todo o código do Estúdio era baixado ao abrir o app, mesmo sem usar | Baixa | Corrigido |
| 19 | Vídeo | Pedido de "pular para o fim" do vídeo (Range `bytes=-N`) era respondido errado | Baixa | Corrigido |
| 20 | CLI | `-d abc` virava duração "NaN" e passava pelas travas | Baixa | Corrigido |
| 21 | Qualidade | Nenhum teste automático nem conferência no GitHub | Média | Corrigido |

## As mudanças, uma por uma

### 1. A API local só atende o próprio app (segurança, crítica)

- **O que mudou:** toda chamada para `/local-api/*` (e para o proxy `/openrouter` do app instalado) passa por três
  conferências: o endereço (`Host`) precisa ser `localhost`, `127.0.0.1` ou `[::1]`; se o navegador informar a origem
  (`Origin`), ela também precisa ser local; pedidos marcados como `cross-site` são recusados. Também há limite de
  tamanho no corpo dos pedidos (1 MB; o Estúdio continua aceitando até 40 MB para imagens).
- **Por quê:** a API só conferia se a conexão vinha do próprio PC (127.0.0.1). Mas qualquer site que você abre no
  navegador também roda no seu PC. Um POST "simples" (sem pré-checagem de CORS) de um site malicioso chegava na API e
  podia: aumentar os limites, trocar a chave, criar projeto, aprovar orçamento de até US$ 200 e ligar o piloto automático.
  Com DNS rebinding (um domínio que passa a apontar para 127.0.0.1) dava até para ler as respostas.
- **Como:** novo `tools/security.mjs` (`denyIfForeign`), usado em `tools/localApi.mjs` e em `server/server.mjs`.
  O app (Vite em `localhost:5173` ou o instalado em `127.0.0.1:47831`) passa em todas as regras; o Claude e a CLI não
  usam essa API (falam direto com os arquivos), então não são afetados.
- **Testes:** `tests/security.test.mjs` e `tests/localApi.test.mjs` (site de fora tentando mudar limites, chave,
  Estúdio e reserva = 403; Host de outro domínio = 403).

### 2. App desktop mais fechado (segurança)

- **O que mudou:** a janela só navega para páginas cuja origem é exatamente `http://127.0.0.1:47831`; links de fora abrem
  no navegador do sistema; redirecionamentos para fora e `<webview>` são bloqueados. A ponte do app (`vmDesktop`, que
  inclui ler a chave salva) só responde a páginas do próprio app. Permissões do navegador interno (câmera, microfone,
  notificações etc.) ficam negadas; só copiar texto e tela cheia do vídeo são liberados.
- **Por quê:** a conferência antiga era `url.startsWith('http://127.0.0.1:47831')`, que também aceita
  `http://127.0.0.1:47831@outro-site.com` (o começo vira usuário:senha e o site é outro). Esse site abriria dentro do app
  com a ponte ativa e poderia pedir a chave.
- **Como:** `electron/main.mjs`: `isAppUrl()` compara a origem com `new URL()`, `handle()` confere quem chama o IPC,
  `setPermissionRequestHandler`/`setPermissionCheckHandler`.

### 3. `.env.local` à prova de quebra de linha (segurança)

- **O que mudou:** a leitura e a gravação do `.env.local` ficam num lugar só (`tools/env.mjs`), que tira quebras de linha
  e caracteres de controle dos valores, só aceita nomes `A-Z0-9_` e grava de forma atômica (arquivo temporário + troca).
- **Por quê:** havia três cópias desse código (núcleo, gastos e API local), com diferenças (uma tirava aspas, outra não).
  E uma chave colada com uma quebra de linha no meio criava outra variável no arquivo, por exemplo
  `VM_DAILY_LIMIT_USD=99999`.
- **Como:** `tools/env.mjs`; `core.mjs`, `spend.mjs` e `localApi.mjs` passaram a usar ele. Teste: `tests/env.test.mjs`.

### 4. Registro de gastos à prova de corrupção e de processos ao mesmo tempo (gastos)

- **O que mudou:** o `outputs/.spend.json` é gravado de forma atômica, com uma trava entre processos (pasta
  `.spend.lock`, que é descartada se ficar velha) e um backup (`.spend.json.bak`). Se o arquivo estiver estragado, o app
  guarda uma cópia (`.spend.json.corrompido-...`) e usa o backup em vez de zerar.
- **Por quê:** o app, o MCP do Claude e a CLI são processos diferentes e escreviam o mesmo arquivo ao mesmo tempo. Um
  arquivo cortado no meio era lido como "nenhum gasto hoje", desligando o limite diário sem aviso.
- **Como:** `withLedgerLock()`, `writeLedger()` e `readLedger()` em `tools/spend.mjs`. Teste: 8 processos reservando ao
  mesmo tempo com limite de US$ 5 → exatamente 5 passam, 3 são barrados e nenhum registro se perde.

### 5. Reserva antes de enviar (gastos)

- **O que mudou:** o valor estimado entra no registro **antes** do envio (`reserve`), dentro da trava, e vira gasto do
  job quando a OpenRouter aceita (`commit`). Se a OpenRouter recusar (nada foi criado), a reserva é devolvida (`release`).
  Se a conexão cair no meio do envio (pode ter sido criado), a reserva continua contando, marcada como incerta.
  O mesmo pedido sendo enviado agora por outro processo é recusado.
- **Por quê:** antes era "confere o limite → envia → registra". Dois envios ao mesmo tempo (o Claude chamando duas vezes,
  ou o app e a CLI juntos) passavam os dois pela conferência e estouravam o limite.
- **Como:** `reserve/commitReservation/releaseReservation/markReservationUncertain` em `tools/spend.mjs`;
  `startGeneration()` em `tools/core.mjs` (CLI, Claude e Estúdio); no app, `/local-api/spend/reserve|commit|release|uncertain`
  e `doRun()` em `src/lib/runner.ts`. As rotas antigas (`check` e `record`) continuam funcionando.

### 6. Custo real no lugar da estimativa (gastos)

- **O que mudou:** quando o vídeo termina e a OpenRouter informa quanto cobrou (`usage.cost`), o registro troca a
  estimativa pelo valor real (a estimativa fica guardada no campo `estimate`). Vale para o app, a CLI, o Claude e o Estúdio.
  O medidor "Hoje $X / $Y" passa a mostrar o gasto real, e a aba Créditos avisa quantos envios de hoje ainda estão sem preço.
- **Por quê:** o gasto do dia era só a soma das estimativas. Com modelos de preço desconhecido o valor ficava como 0.
- **Como:** `settleSpend()` em `tools/spend.mjs`, chamado em `follow()` (`tools/core.mjs`) e no app via `/local-api/spend/settle`.
  Conferido de ponta a ponta: estimativa US$ 0,25 → custo real US$ 0,50 no registro.

### 7. Preço ao vivo para a CLI e o Claude (gastos)

- **O que mudou:** a CLI e o MCP do Claude calculam a estimativa pela tabela de preços **ao vivo** da OpenRouter (a mesma
  que o Estúdio já usava, com cache de 10 min e a tabela embutida como reserva sem internet).
- **Por quê:** antes só HappyWan e HappyWan Prime tinham preço; qualquer outro modelo ia com preço "desconhecido", e aí o
  limite por vídeo e o diário não barravam o envio.
- **Como:** `estimateLive()` em `tools/studio/videoModels.mjs`, usado em `tools/mcp.mjs` e `tools/cli.mjs`.
  Conferido: Claude pedindo um Veo 1080p de 8 s agora recebe "US$ 4,80, precisa de confirmação" e o limite por vídeo vale.

### 8. O Diretor do Estúdio respeita o limite diário (gastos)

- **O que mudou:** antes de cada chamada de texto, o Estúdio calcula o custo **máximo** possível (texto enviado + todos os
  tokens de resposta permitidos, pelo preço do modelo) e confere com o limite diário.
- **Por quê:** as chamadas do Diretor eram registradas só depois; com o dia estourado, ele continuava gastando.
- **Como:** `chatCostCeiling()` e `checkBudget()` em `tools/studio/llm.mjs`.

### 9. O app "falha fechado" (gastos)

- **O que mudou:** se o servidor do app existe mas não conseguiu conferir os limites (erro, sem resposta), o envio é
  bloqueado com uma mensagem clara. Sem servidor do app (site hospedado em outro lugar) continua como antes: só a
  confirmação de custo.
- **Por quê:** qualquer erro na conferência liberava o envio, e o limite diário deixava de valer sem aviso.
- **Como:** `checkSpend()` e `reserveSpend()` em `src/lib/localApi.ts`.

### 10. Configurações do Estúdio validadas (gastos)

- **O que mudou:** o custo de imagem fica entre US$ 0,01 e US$ 2 (vazio ou 0 não valem mais); perfil do Diretor e
  provedor de imagem só aceitam valores conhecidos.
- **Por quê:** com custo de imagem 0 (ou campo vazio), as imagens eram "de graça" para o orçamento do projeto.
- **Como:** `clean()` em `tools/studio/settings.mjs`.

### 11. Vídeo pago nunca se perde ao apagar o nó (confiabilidade)

- **O que mudou:** se você apagar o nó enquanto o vídeo é gerado, o vídeo ainda é baixado e vai para a **Galeria**, com
  um aviso.
- **Por quê:** o vídeo era baixado e guardado, mas não entrava na Galeria (ficava invisível, ocupando espaço). Você
  pagava e perdia o vídeo.
- **Como:** `followLoop()` em `src/lib/runner.ts` guarda modelo, prompt e parâmetros no começo e usa se o nó sumir.

### 12. Parar + Retomar não baixa duas vezes (confiabilidade)

- **O que mudou:** cada acompanhamento de vídeo tem um número; Parar e Retomar trocam o número e o acompanhamento antigo
  desiste sozinho.
- **Por quê:** Parar seguido de Retomar deixava dois acompanhamentos vivos; os dois baixavam o mesmo vídeo.
- **Como:** `followToken`, `follow()` e `track()` em `src/lib/runner.ts`.

### 13. Estúdio valida as edições e explica os erros (confiabilidade)

- **O que mudou:** editar um bloco segue as mesmas regras de um bloco novo (2 a 15 s, modo de quadro conhecido, só
  referências que existem). Se o bloco ou a referência não existe mais, a mensagem diz isso e sugere recarregar
  (antes: "Cannot set properties of undefined"). Reordenar blocos nunca faz sumir um bloco que não veio na lista.
- **Como:** `cleanShotPatch()`, `refOf()` e `shotOf()` em `tools/studio/api.mjs`.

### 14. Confirmações nunca ficam penduradas (confiabilidade)

- **O que mudou:** se uma janela de confirmação nova abrir por cima de outra, a anterior conta como "Cancelar".
- **Como:** `ask()` e `dialog()` em `src/lib/store.ts`.

### 15. Aba "Arquivos" e limpeza de espaço (armazenamento)

- **O que mudou:** nova aba em *Configurações → Arquivos*: mostra quantos arquivos o app guarda e quanto ocupam, e um
  botão **Liberar X MB** apaga só os arquivos que nenhum nó, nenhum vídeo da Galeria e nenhum passo do Desfazer usa.
  Remover um vídeo da Galeria agora **pede confirmação** e apaga o arquivo (se nenhum nó ainda usa). O app também pede ao
  navegador para **não apagar os vídeos sozinho** quando o disco enche (e há um botão "Proteger meus arquivos").
- **Por quê:** apagar nós ou vídeos da Galeria deixava o arquivo no armazenamento do navegador para sempre; com vídeos de
  vários MB, o espaço só crescia. E sem proteção o navegador pode limpar esse armazenamento sem avisar.
- **Como:** `storageReport()` e `requestPersistentStorage()` em `src/lib/media.ts`, `referencedMedia()` em
  `src/lib/store.ts`, `src/components/StorageTab.tsx`.

### 16. O app abre mais rápido (desempenho)

- **O que mudou:** o código do Estúdio (64 KB) só é baixado quando você abre a aba Estúdio de curtas.
- **Como:** `React.lazy` em `src/App.tsx`. Pacote inicial: 581 KB → 526 KB (gzip 180 KB → 167 KB).

### 17. Vídeos da Galeria: "pular no vídeo" correto (vídeo)

- **O que mudou:** os pedidos parciais que o player usa para pular (`Range`, inclusive "os últimos N bytes") são
  respondidos certo, pedidos fora do arquivo recebem 416, e o nome do arquivo baixado aceita acentos.
- **Como:** `parseRange()` e `sendFile()` em `tools/http.mjs`, usados pela Galeria e pelo Estúdio.

### 18. Pequenas correções

- CLI: `-d` e `--seed` inválidos agora dão erro claro (antes `NaN` passava pelas travas).
- "Conectar ao Claude Desktop" guarda só os 3 backups mais novos da configuração (antes acumulava um por clique).
- O servidor MCP informa a versão real do app (antes fixo em 0.2.0).
- `npm run dev` aceita `VM_OPENROUTER_ORIGIN` para testar o canvas com a OpenRouter de mentira (o app instalado já aceitava).
- Dois `?.` inseguros em `src/lib/runner.ts` (podiam quebrar se o nó sumisse no meio da confirmação).
- Limites salvos com campo vazio agora avisam em vez de virar 0.

### 19. Testes automáticos e conferência no GitHub (qualidade)

- **O que mudou:** `npm test` roda **37 testes** (Node, sem dependência nova) e `npm run check` roda lint + build + testes.
  O GitHub roda tudo isso em cada pull request (`.github/workflows/ci.yml`). Os testes usam uma OpenRouter de mentira:
  **nada é cobrado**.
- **O que os testes cobrem:** limites por vídeo e diário, reserva/confirmação/devolução, custo real, envio duplicado,
  registro corrompido, trava entre processos (8 processos ao mesmo tempo), envio aceito/recusado/conexão caída,
  segurança da API local (CSRF, DNS rebinding, corpo gigante), Range de vídeo, validações do Estúdio, preços.
- **Arquivos:** `tests/*.test.mjs`.

## Como testar sem gastar nada

```bash
npm test                     # 37 testes automáticos
npm run check                # lint + build + testes (o mesmo que o GitHub roda)

# app completo (canvas, Claude/CLI e Estúdio) com uma OpenRouter de mentira (vídeos coloridos de 3 s)
node tools/studio/mock-openrouter.mjs
VM_OPENROUTER_ORIGIN=http://localhost:4010 OPENROUTER_BASE_URL=http://localhost:4010 OPENROUTER_API_KEY=teste VM_POLL_MS=500 npm run dev
```

No Windows (PowerShell), troque a segunda linha por:
`$env:VM_OPENROUTER_ORIGIN="http://localhost:4010"; $env:OPENROUTER_BASE_URL="http://localhost:4010"; $env:OPENROUTER_API_KEY="teste"; $env:VM_POLL_MS="500"; npm run dev`.
No canvas, use qualquer texto como chave (ex.: `teste`). `VM_OPENROUTER_ORIGIN` (novo na 0.4.0) faz o proxy do canvas
apontar para a OpenRouter de mentira; antes só o Estúdio e o Claude/CLI podiam ser testados assim.

## O que continua igual (garantias)

- Toda geração paga pede confirmação com o custo; o Claude pede a sua confirmação acima de US$ 2.
- Limite diário (US$ 10) e por vídeo (US$ 5), somando app, CLI, Claude e Estúdio.
- Pedido repetido em menos de 15 min acompanha o job original (não paga de novo).
- Nada é reenviado sozinho; Retomar busca o mesmo vídeo sem cobrar; o Estúdio pausa depois do 1º bloco.
- Seus dados continuam em `Documentos\VideoMaking` e o app se atualiza sozinho como antes.

## Precisa de conferência com a OpenRouter de verdade

Tudo foi testado com a OpenRouter de mentira (a rede do ambiente de desenvolvimento não alcança openrouter.ai). Na
primeira geração real com a 0.4.0, vale olhar *Configurações → Créditos*: depois que o vídeo termina, o "gasto de hoje"
deve bater com o que aparece em openrouter.ai/activity (é o campo `usage.cost` que a OpenRouter devolve).

## Recomendações para depois (não feitas nesta versão)

1. **Guardar a chave no cofre do Windows** (`safeStorage` do Electron) em vez do `localStorage` e do `.env.local` em texto.
   É a melhoria de segurança que falta, mas mexe em como o Claude/CLI leem a chave; vale fazer com calma.
2. **Um ponto único de envio também para o canvas:** hoje o canvas envia direto do navegador (pelo proxy), e a CLI, o Claude e
   o Estúdio pelo `core.mjs`. Passar o envio do canvas pelo servidor local deixaria uma única porta de cobrança.
3. **Assinatura digital do instalador** para acabar com o aviso do SmartScreen (custa por ano).
4. **Separar mais o pacote** (o React Flow sozinho é a maior parte dos 526 KB).
5. **Avisos de lint restantes** (12, todos dicas do React sobre estilo, nenhum bug).

## Registro de modelos

| Atualização | Coordenou | Executou |
|---|---|---|
| 0.4.0 · Análise completa e melhorias (segurança da API local e do app desktop, reserva de gastos com trava entre processos, custo real, preço ao vivo para CLI/Claude, vídeo pago nunca se perde, aba Arquivos, Estúdio sob demanda, 37 testes + CI) | Claude Opus 5.5 | Claude Opus 5.5 |
