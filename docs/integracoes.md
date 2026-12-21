# Integrações com assistentes e terminal

[Início](../README.md) · [Créditos e privacidade](guia.md#creditos) · [Desenvolvimento](desenvolvimento.md)

## Conectar um assistente via MCP

Peça a um assistente conectado que gere um vídeo. Por exemplo, “Use minha foto como referência para um vídeo vertical de oito segundos. Mostre o custo antes de gerar.” Os resultados ficam em **Galeria → IAs / CLI** e na pasta `outputs/`.

O compartilhamento grava uma cópia da chave em texto no arquivo `.env.local`. Ative apenas para ferramentas de confiança.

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

Para usar o **Claude Code**, abra a raiz do repositório. O arquivo `.mcp.json` já registra o servidor.

## Usar a CLI

Execute os comandos na pasta do projeto após [instalar as dependências](desenvolvimento.md). Os exemplos com `gerar` enviam pedidos pagos.

```bash
npm run vm -- gerar "um gato astronauta na lua" -d 8 -r 1080p -p 9:16 --aprimorar
npm run vm -- gerar "a pessoa da Image 1 dançando" --ref eu.png --ref musica.mp3 -d 10
npm run vm -- gerar -f prompt.txt -d 8        # prompt longo ou com falas entre aspas, lido de um arquivo
npm run vm -- gerar "ele olha para o céu" --estender gen-vid-...     # continua um vídeo
npm run vm -- gerar "a pessoa de @Image1 andando na chuva" --modelo meta/muse-video-2 --ref eu.png -d 8
npm run vm -- acabamento video.mp4               # cópia com cor e grão de cinema, feita no computador (não gasta nada)
npm run vm -- listar
npm run vm -- modelos
npm run vm -- gastos
npm run precos                                   # tabela de preços dos modelos de vídeo (não gasta nada)
```

`--aprimorar` reescreve o prompt como direção de cena, com um modelo de texto da OpenRouter (padrão `openrouter/auto`, troque com
`VM_PROMPT_MODEL=...` no `.env.local`).

Para consultar um pedido, substitua `ID_DO_PEDIDO` em `npm run vm -- status ID_DO_PEDIDO`.

## Prompts

O [guia de prompts](../tools/assets/prompt-guide.md) explica como descrever cenas e citar referências. Respeite as regras de conteúdo do provedor.
