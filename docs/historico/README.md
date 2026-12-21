# Histórico técnico

[Início](../../README.md) · [Notas de todas as versões](../../CHANGELOG.md)

## Modelos usados no desenvolvimento

| Atualização | Coordenou | Executou |
|---|---|---|
| Estúdio de curtas, parte A (projetos, Diretor, imagens, piloto automático, edição, thumb/trailer/YouTube) | Claude Opus 5.5 | Claude Sonnet 5.5 |
| Modelo de vídeo escolhível (lista ao vivo da OpenRouter com preço e selos), Editor LLM (plano de montagem com transições e cartelas), visual novo do Estúdio | Claude Opus 5.5 | Claude Sonnet 5.5 |
| Diretor com modelos por etapa (Gemini Flash para ideias/rascunhos; Sonnet para roteiro final, bíblia e shots; perfis Barato/Equilibrado/Máximo) | Claude Opus 5.5 | Claude Sonnet 5.5 |
| App desktop instalável para Windows com atualização automática (Electron + electron-updater, servidor embutido, GitHub Releases, "O que há de novo") | Claude Opus 5.5 | Claude Sonnet 5.5 |
| 0.4.0 · Análise completa e melhorias: segurança da API local e do app desktop, reserva de gastos com trava entre processos, custo real, preço ao vivo para CLI/Claude, vídeo pago nunca se perde, aba Arquivos, Estúdio sob demanda, 37 testes + CI ([detalhes](analise-e-melhorias-0.4.md)) | Claude Opus 5.5 | Claude Opus 5.5 |
| 0.5.0 · Estúdio de curtas caprichado: continuidade no quadro exato, prompt final com descrição fixa e estilo, checagem grátis antes de gastar, edição com ducking e -14 LUFS, legendas, thumbnail grátis, trailer editável, nenhum caminho de cobrança dupla, 57 testes ([detalhes](estudio-0.5.md)) | Claude Opus 5.5 | Claude Opus 5.5 |
| 0.6.0 · Muse Video 2 (Meta) no canvas, HappyWan Prime com preço certo por resolução, custo do vídeo enviado na estimativa, repositório sem `.bat` (abre pelo app instalado), 68 testes | Claude Opus 5.5 | Claude Opus 5.5 |
| 0.7.0 · Lixeira para descartar vídeo pendente no nó (confere o job de graça antes), Parar antes do envio sem cobrar, MCP conectável ao Codex (app do ChatGPT, CLI e VS Code), Cursor, Gemini CLI e VS Code, 78 testes | Claude Opus 5.5 | Claude Opus 5.5 |
| 0.8.0 · Instalador com tela própria (NSIS personalizado, arte em 5 escalas), tela de abertura que atualiza antes de abrir, ícone novo em todo lugar, teste de ponta a ponta do instalador e da atualização no Windows | Claude Opus 5.5 | Claude Opus 5.5 |
| 1.0.0 · Rework completo: produção da ideia ao filme com um orçamento, história estruturada e roteiro com nota, vozes fixas, quadro guiado, âncora de cena, supervisor visual, etapa Som (trilha e narração), acabamento de cor, saldo da OpenRouter e pedidos impossíveis barrados antes da reserva, 108 testes ([detalhes](rework-1.0.md)) | Claude Opus 5.6 | Claude Opus 5.6 |
| 1.1.0 · Identidade nova em todo o app (tiras de etapa, tema claro e escuro, tipografia Archivo, ícone e instalador), cores em um só arquivo, `tools/lib/`, documentação separada entre uso, código e histórico, 111 testes ([identidade](../identidade.md)) | Claude Opus 5.6 | Claude Opus 5.6 |
| 1.2.0 · Direção contra a cara de IA: guia de prompts e Diretor reescritos, fiscal de clichês (`tools/lib/cliches.mjs`), Dirigir com IA no Canvas, acabamento de película na montagem e em vídeos prontos, 119 testes | Claude Opus 5.6 | Claude Opus 5.6 |
| 1.3.0 · Todos os modelos de vídeo da OpenRouter no Canvas: seletor com destaques, catálogo e ranking que se atualizam sozinhos, leitura de preços em `tools/lib/videoCatalog.mjs`, ajuste de parâmetros e ligações, menu de adicionar, copiar e colar, organizar, 128 testes | Claude Opus 5.6 | Claude Opus 5.6 |
