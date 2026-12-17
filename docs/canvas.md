# Canvas e modelos de vídeo

[Início](../README.md) · [Controle de gastos](guia.md#creditos) · [Guia de prompts](../tools/prompt-guide.md)

## Monte seu primeiro fluxo

1. Abra **Fluxo → Começar de um modelo**. Escolha texto para vídeo, imagem para vídeo, primeiro e último quadro, referências ou geração com extensão.
2. Adicione nós pela barra lateral ou arraste arquivos para o Canvas. Conecte os pontos da mesma cor. Roxo indica texto, azul indica imagem, rosa indica vídeo e verde indica áudio.
3. Selecione o modelo no nó **Gerar vídeo**. Confira o custo e clique em **Gerar**. Para enviar todos os nós sem resultado, use **Gerar pendentes**.
4. Abra a **Galeria** para comparar resultados, buscar pelo prompt ou baixar o vídeo. Use o menu **Fluxo** para exportar ou importar o projeto.

| Atalho | Ação |
| --- | --- |
| `?` | Ver conexões e atalhos |
| `Ctrl + Enter` | Gerar pendentes |
| `Ctrl + Z` / `Ctrl + Y` | Desfazer ou refazer alterações nos nós e nas conexões |

## Entradas e parâmetros

| Entrada | Como usar no app |
| --- | --- |
| Texto | Nó **Texto** → entrada *Prompt* (ou escreva direto no nó de geração) |
| Imagem → vídeo | Nó **Imagem** → *Primeiro quadro* e/ou *Último quadro* (HappyWan e Prime) |
| Referências | Nós **Imagem / Vídeo / Áudio** → entrada *Referências*; o nó mostra como citar cada uma (`Image 1` ou `@Image1`) |
| Edição / extensão | HappyWan: saída de um **Gerar vídeo** → *Vídeo base* de outro, modo *Editar* ou *Estender*. Muse: ligue o vídeo em *Referências* e comece o prompt com `Edit @Video1:` |
| Parâmetros | Duração, resolução, proporção, áudio, seed travável e JSON extra do provedor, conforme o modelo |

## Modelos integrados

O nó **Gerar vídeo** mostra os controles disponíveis para o modelo escolhido. Use **Configurações → Sincronizar modelos** para atualizar o catálogo da OpenRouter. Confira os preços no app antes de gerar. Alguns modelos também cobram pelos segundos de vídeo enviados como referência.

| | **HappyWan** (`alibaba/happywan`) | **HappyWan Prime** (`alibaba/happywan-prime`) | **Muse Video 2** (`meta/muse-video-2`) |
| --- | --- | --- | --- |
| Quem faz | Alibaba (padrão do app) | Alibaba, versão rápida | Meta |
| Duração | 2–45 s, 24 fps | 2–45 s, 24 fps | 4–30 s |
| Resolução | 480p / 720p / 1080p | 480p / 720p / 1080p | só 720p |
| Primeiro / último quadro | sim | sim | não (use a imagem como referência) |
| Referências | 50 imagens, 10 vídeos, 10 áudios | iguais ao HappyWan | 20 imagens, 5 vídeos, 5 áudios |
| Como citar no prompt | `Image 1`, `Video 1`, `Audio 1` | iguais ao HappyWan | `@Image1`, `@Video1`, `@Audio1` |
| Editar / estender | modo *Editar* / *Estender* com *Vídeo base* | iguais ao HappyWan | vídeo como referência + prompt `Edit @Video1: ...` |
| Áudio | liga/desliga | liga/desliga | sempre incluso |
| Seed | sim (travável) | sim (travável) | não |

## Arquivos e espaço

Imagens, vídeos e áudios do canvas ficam no armazenamento do app (IndexedDB). Em *Configurações → Arquivos* você vê quanto
ocupam, libera os que nenhum nó/galeria usa mais e protege tudo contra limpeza automática do navegador. Remover um vídeo da
Galeria pede confirmação e apaga o arquivo.
