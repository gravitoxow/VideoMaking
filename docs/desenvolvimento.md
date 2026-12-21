# Desenvolvimento

[Início](../README.md) · [Integrações](integracoes.md) · [Histórico técnico](historico/README.md)

## Ambiente local

Use Node.js 22 e npm. Na raiz do repositório, execute `npm ci` e escolha como abrir o app.

| Comando | Resultado |
| --- | --- |
| `npm run dev` | Vite em `http://localhost:5173` |
| `npm run desktop` | Aplicativo Electron |
| `npm run build` | Versão de produção em `dist/` |
| `npm run dist` | Instalador do Windows em `release/`, sem publicar |

No desenvolvimento, os dados ficam por padrão na pasta do código. Mantenha `.env.local`, `studio/`, `outputs/`, `referencias/` e `prompts/` fora do Git. Use `VM_DATA_DIR` para isolar os dados de teste.

## Testes

`npm run check` executa lint, build e testes automatizados do Node. Para testar a interface, instale o **Google Chrome** e execute os comandos abaixo na ordem indicada.

```bash
npm run build
npm run test:ui
```

Se o build já foi feito por `npm run check`, basta rodar `npm run test:ui`. Para indicar outro executável compatível com Chromium, defina `VM_BROWSER` com o caminho completo.

O teste de interface usa o Playwright com uma pasta temporária e uma OpenRouter simulada. Percorre o Estúdio até a montagem local com FFmpeg, abre a Galeria e testa o Canvas sem consumir créditos.

### Simulação manual no PowerShell

No primeiro terminal, execute `node tools/studio/mock-openrouter.mjs`. No segundo, use uma chave fictícia e inicie o Vite.

```powershell
$env:VM_DATA_DIR = Join-Path $env:TEMP ("vm-test-" + [guid]::NewGuid())
$env:VM_OPENROUTER_ORIGIN = "http://127.0.0.1:4010"
$env:OPENROUTER_BASE_URL = "http://127.0.0.1:4010/api/v1"
$env:OPENROUTER_API_KEY = "teste"
$env:VM_POLL_MS = "500"
npm run dev
```

Escolha OpenRouter para imagens e use apenas a chave fictícia no Canvas. Feche os terminais ao terminar para descartar as variáveis da sessão.

## Mapa das pastas

| Pasta | O que tem |
| --- | --- |
| `src/studio/` | Telas do Estúdio: biblioteca, barra do projeto, tiras de etapa e cada etapa |
| `src/nodes/` | Blocos do Canvas |
| `src/components/` | Topo, Galeria, Configurações e janelas compartilhadas |
| `src/lib/` | Estado, modelos, mídias, tema e a ponte com a API local |
| `src/desktop/` | Partes que só existem no app instalado |
| `src/styles/` | Cores e componentes. Leia [Identidade visual](identidade.md) antes de mudar. |
| `tools/*.mjs` | Comandos: `cli`, `mcp`, `conectar`, `precos` e `release-notes` |
| `tools/lib/` | Núcleo usado pelos comandos, pelo Vite e pelo app: API local, chave, limites, segurança e caminhos |
| `tools/studio/` | Produção do curta: Diretor, planos, imagens, vídeos, som e montagem. Inclui a OpenRouter simulada. |
| `tools/assets/` | Guia de prompts e fontes gravadas nos vídeos |
| `server/` | Servidor local do app instalado |
| `electron/` | Janela, tela de abertura e atualizador |
| `build/` | Ícone e instalador do Windows |
| `tests/` | Testes do Node, da interface e do instalador em `tests/windows/` |
| `docs/` | Documentação. Análises antigas ficam em `docs/historico/`. |

`tools/mcp.mjs` e `tools/cli.mjs` não podem mudar de lugar: os assistentes já conectados guardam esses endereços.

## Publicação

1. Atualize a versão em `package.json` e `package-lock.json`. Adicione a seção `## X.Y.Z · Título` ao `CHANGELOG.md`. Confira o texto que aparece no app com `node tools/release-notes.mjs X.Y.Z`.
2. Execute `npm run check` e `npm run test:ui`. Depois de integrar as mudanças, crie a tag com `git tag vX.Y.Z` e envie com `git push origin vX.Y.Z`.
3. Acompanhe [Actions → Release](../.github/workflows/release.yml). O fluxo gera o instalador no Windows e publica os arquivos do atualizador.
