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

## Como usar

- **Arraste** nós da paleta à esquerda (ou clique para adicionar). Arraste arquivos do computador direto no canvas.
- **Conecte** as bolinhas coloridas: cada cor é um tipo de dado (roxo = texto, azul = imagem, rosa = vídeo, verde = áudio).
  Conexões inválidas são recusadas automaticamente.
- Clique em **Gerar** no nó, ou **Executar tudo** (Ctrl+Enter). Nós que dependem de outros esperam os anteriores terminarem.
- O custo estimado aparece antes de gerar; o custo real aparece depois.
- Os vídeos ficam salvos no navegador (IndexedDB) e na **Galeria**, mesmo após recarregar. Jobs em andamento são retomados.
- **Modelos de fluxo** traz pontos de partida prontos: texto→vídeo, imagem→vídeo, primeiro+último quadro, referências
  (personagem + voz) e gerar+estender.
- Exporte/importe o fluxo em JSON pelos botões do topo.

## Arquitetura

```
src/
  lib/models.ts     registro de modelos (capacidades, limites, preços) + conversão do /videos/models
  lib/openrouter.ts cliente da API de vídeo (submit, poll, download, modelos, chave)
  lib/runner.ts     junta as entradas do grafo, monta o pedido, acompanha o job e salva o resultado
  lib/store.ts      estado (zustand, persistido), regras de conexão
  lib/media.ts      arquivos no IndexedDB
  nodes/            nós do canvas (Texto, Imagem, Vídeo, Áudio, Gerar vídeo)
  components/       paleta, galeria, configurações, toasts
```

**Adicionar modelos:** em *Configurações → Sincronizar modelos* o app importa todos os modelos de vídeo da OpenRouter
(`GET /api/v1/videos/models`) com seus limites e preços, e o nó de geração se adapta sozinho (mostra só as entradas e
parâmetros que cada modelo aceita). Para fixar um modelo com valores próprios, adicione um objeto em `BUILTIN_MODELS`
(`src/lib/models.ts`).

## Scripts

- `npm run dev` — modo desenvolvimento
- `npm run build` — build de produção em `dist/`
- `npm run preview` — serve o build (com o mesmo proxy para a OpenRouter)
