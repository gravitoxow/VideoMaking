# Desenvolvimento

[Início](../README.md) · [Integrações](integracoes.md) · [Histórico técnico](historico.md)

## Rodar o projeto

Use Node.js 22 e npm, como no fluxo de integração contínua.

```bash
npm ci             # instala as versões do package-lock.json
npm run dev        # app no navegador em http://localhost:5173 (dados na própria pasta do código)
npm run desktop    # abre o app desktop (Electron) a partir do código
npm run check      # lint + build + testes, o mesmo que o GitHub confere em cada pull request
```

No desenvolvimento a chave do Canvas fica em memória durante a sessão. O Estúdio e as ferramentas usam `.env.local` quando o compartilhamento está ativo. O Canvas envia a chave para a
OpenRouter através do proxy local do Vite. O que fica só no seu computador (não vai para o GitHub): `.env.local` (chaves),
`outputs/` (vídeos do Claude/CLI), `studio/` (projetos do Estúdio), `referencias/`, `prompts/` e atalhos `.lnk`.

## Simular a OpenRouter no PowerShell

No primeiro terminal, execute `node tools/studio/mock-openrouter.mjs`. No segundo, use uma pasta temporária e uma chave fictícia. Selecione OpenRouter como provedor de imagens e use uma chave fictícia também no Canvas.

```powershell
$env:VM_DATA_DIR = Join-Path $env:TEMP ("vm-test-" + [guid]::NewGuid())
$env:VM_OPENROUTER_ORIGIN = "http://localhost:4010"
$env:OPENROUTER_BASE_URL = "http://localhost:4010"
$env:OPENROUTER_API_KEY = "teste"
$env:VM_POLL_MS = "500"
npm run dev
```

Feche os terminais ao terminar para descartar as variáveis de sessão.

## Como publicar uma versão nova

1. Escreva a seção `## X.Y.Z` no `CHANGELOG.md` e atualize `package.json` e `package-lock.json` (mude o 2º número para uma atualização "grande").
   Confira com `npm run check` (o GitHub também roda isso em cada pull request).
2. Depois do merge, crie a tag: `git tag vX.Y.Z && git push origin vX.Y.Z` (ou use o botão *Run workflow* em *Actions → Release*).
   O GitHub Actions (`.github/workflows/release.yml`) gera o instalador no Windows e publica a release; os apps instalados se atualizam sozinhos.
3. Para gerar o instalador no seu PC sem publicar: `npm run dist` (pasta `release/`).

## Arquitetura

```
src/
  studio/           etapas do Estúdio, storyboard e painel do Diretor
  lib/models.ts     registro de modelos (capacidades, limites, preços) + conversão do /videos/models
  lib/openrouter.ts cliente da API de vídeo (submit, poll, download, modelos, chave)
  lib/runner.ts     junta as entradas do grafo, monta o pedido, acompanha o job e salva o resultado
  lib/store.ts      estado (zustand, persistido), regras de conexão
  lib/media.ts      arquivos no IndexedDB
  nodes/            nós do canvas (Texto, Imagem, Vídeo, Áudio, Gerar vídeo)
  components/       barra superior, dock de nós, galeria, configurações, janelas, toasts
  styles/           tokens (cores, tamanhos), base, componentes, nós, galeria
tools/
  studio/           planejamento, geração, continuidade, custos e montagem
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
