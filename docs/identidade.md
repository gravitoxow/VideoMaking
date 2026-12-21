# Identidade visual

[Documentação](README.md)

## A ideia

Em um set, a produção organiza a filmagem em um quadro com tiras de papel coloridas, uma para cada cena. O VideoMaking usa esse quadro como navegação: cada etapa do curta é uma tira. A cor diz a fase, a tira cheia diz que a etapa está pronta e a tira aberta é onde você está. A sequência de planos usa a mesma linguagem, com a largura da tira igual à duração do plano.

As tiras são o único elemento forte. O resto da tela fica quieto: moldura petróleo, papel claro e texto.

## Cores

Todas as cores ficam em `src/styles/tokens.css`. Não escreva cor em outro arquivo. O tema escuro troca só os valores desse arquivo.

| Papel | Claro | Escuro |
| --- | --- | --- |
| Moldura (`--shell`) | `#0f3b40` | `#0a2529` |
| Fundo da mesa (`--bg`) | `#e4ebe9` | `#12292c` |
| Papel (`--panel`) | `#ffffff` | `#1a373a` |
| Texto (`--text`) | `#10292d` | `#eef6f4` |
| Ação principal (`--solid`) | `#0f3b40` | `#ffd84a` |
| Seleção (`--tint`), o marca-texto | `#fff1b0` | `#4b4720` |

| Fase | Tira | Etapas |
| --- | --- | --- |
| Escrita | `#ffd84a` | Ideia e Roteiro |
| Preparação | `#8fcbee` | Bíblia, Planos e Imagens |
| Filmagem | `#f79f8b` | Vídeos |
| Finalização | `#93d3a5` | Som, Edição e Publicação |

Imagens e vídeos aparecem sempre sobre `--screen`, quase preto e neutro, para a cor da interface não alterar a leitura da cena.

## Letras

A interface usa Archivo, com duas larguras: normal no texto e expandida nos títulos. Os números são alinhados em toda parte. JetBrains Mono aparece só no roteiro, nos códigos da Bíblia e nos atalhos do teclado.

## Ícone, instalador e tela de abertura

O símbolo está em `public/mark.svg`. Depois de mudar o símbolo ou as cores, rode `node build/installer/gerar-arte.mjs` para refazer ícones, telas do instalador e as imagens desta documentação. A tela de abertura é `electron/splash.html`, e as cores da barra do instalador ficam em `build/installer/installer.nsh`.

## Capas dos exemplos

O [painel de quatro capas](../public/film-atlas.webp) ilustra os pontos de partida do Estúdio. Ele foi criado com a ferramenta integrada ImageGen. As capas ficam no computador e não entram automaticamente no vídeo ou nos pedidos de geração.

### Prompt de criação

Use case: cinematic editorial contact sheet for a professional desktop film editor. Deliver ONE edge-to-edge 16:9 landscape stills atlas. Exactly four equally-sized 16:9 film frames touching in a precise TWO COLUMNS BY TWO ROWS GRID, seams exactly at 50% of width and height. No gutters or borders, each quadrant is an independent full bleed shot from a different original film, absolutely no text, no graphics, no lettering, no watermarks, no UI anywhere. Strong readable main subjects kept centered within each quadrant, arresting cinematic composition, lush high-end production design, controlled film grain, luminous deep colors and dramatic light in every quadrant.
TOP LEFT: widescreen live-action science fiction, a solitary explorer in worn burnt orange spacesuit from behind, medium full figure against a vast dark teal rocky exoplanet, hazy sky with a monumental pale ringed planet and sun streak, blowing dust catching amber light.
TOP RIGHT: live-action neon noir, an expressive adult Brazilian-Japanese woman detective with short wet black bob in black coat, 3/4 profile close up in rainy São Paulo by a train window, blue light on one cheek, striking red-orange light behind, cinematic bokeh.
BOTTOM LEFT: whimsical tactile stop motion film, small beautiful handcrafted red fox with bright glinting black eyes and tiny ochre scarf, centered on a mossy log, deep green pines behind, floating golden fireflies, detailed soft fur, soft fog.
BOTTOM RIGHT: dreamy naturalistic modern drama, a striking wide side view of a vintage small pale turquoise car with luggage on its roof driving past the ocean along an empty Brazilian coastal road at golden pink sunset, silhouettes of palms, red taillights, warm pastel clouds, 35mm film.
Each quadrant a full composition completely filling the space, sharp clean split at center. No black bars.
