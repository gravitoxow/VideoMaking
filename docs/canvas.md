# Canvas

[Início](../README.md) · [Créditos e limites](guia.md#creditos) · [Guia de prompts](../tools/assets/prompt-guide.md)

## Criar um clipe

1. Abra **Canvas** e escolha **Texto para vídeo**, **Imagem para vídeo**, **Primeiro + último quadro**, **Cena com referências** ou **Gerar e estender**.
2. Escreva o prompt e arraste seus arquivos para a área de trabalho. Para adicionar um bloco, clique ou arraste um item da barra de ferramentas.
3. Conecte os pontos da mesma cor. Roxo indica texto, azul indica imagem, rosa indica vídeo e verde indica áudio.
4. Em **Gerar vídeo**, escolha o modelo, confira os parâmetros e o custo e clique em **Gerar**. Use **Gerar pendentes** para enviar os blocos sem resultado.
5. Abra a **Galeria** para comparar os resultados, buscar pelo prompt ou baixar o vídeo.

## Dirigir o prompt

Embaixo do prompt, o app mostra os **clichês de IA** que encontrou no texto. Abra o aviso para ver o que trocar. A checagem é grátis e não impede a geração.

**Dirigir com IA** reescreve o texto com luz, câmera e atuação. A consulta usa créditos, em geral menos de US$ 0,01. Leia o resultado e escolha **Usar este texto** ou **Manter o meu**. Depois de aceitar, **Voltar ao meu texto** recupera o original. Se o prompt estiver dividido em mais de um bloco, junte tudo em um só antes.

## Acabamento de cinema

Na **Galeria**, o botão com brilhos cria uma cópia do vídeo em 1080p ou mais, com cor menos saturada, brilho suave e grão de película. O processo roda no computador, não usa créditos e mantém o original. A cópia aparece em **IAs / CLI**. O acabamento muda textura e cor; erros da cena continuam lá.

## Escolher o modelo

Clique no nome do modelo, no bloco **Gerar vídeo**, para ver todos os modelos de vídeo da OpenRouter.

- **Destaques** abre primeiro, com os mais usados na semana, os mais bem avaliados e os lançamentos dos últimos 30 dias. **Todos**, **Recentes** e **Menor preço** mostram o catálogo completo.
- **Precisa de** filtra por primeiro quadro, último quadro, referências, áudio ou edição de vídeo.
- O painel ao lado mostra preço, duração, resolução, formatos e o que o modelo aceita.
- Ao trocar de modelo, o app ajusta duração, resolução e formato para o valor aceito mais próximo. Se alguma ligação não servir, **Ajustar ligações** passa para **Referências** o que couber e desliga o resto. `Ctrl + Z` desfaz.

O catálogo, os preços e o ranking de uso atualizam sozinhos ao abrir o app e depois a cada hora, sem usar créditos. Quando chega um modelo novo, o app avisa. Para atualizar na hora, use **Configurações → Modelos → Atualizar agora**. A nota de qualidade vem da votação da Artificial Analysis e só muda com uma nova versão do app; a data aparece na lista.

Confira a estimativa antes de gerar. O sinal **≈** ao lado do preço por segundo indica modelo cobrado por tokens, com valor aproximado. Alguns modelos cobram também pela duração dos vídeos de referência. Vídeos de entrada precisam de um link `https`, porque a OpenRouter não aceita arquivos do computador.

Os dois modelos com guia próprio de prompt:

| Recurso | HappyWan e HappyWan Prime | Muse Video 2 |
| --- | --- | --- |
| Duração | 2 a 45 s | 4 a 30 s |
| Resolução | 480p, 720p ou 1080p | 720p |
| Primeiro e último quadros | Entradas próprias | Use a imagem como referência |
| Referências | Até 50 imagens, 10 vídeos e 10 áudios | Até 20 imagens, 5 vídeos e 5 áudios |
| Citação no prompt | `Image 1`, `Video 1`, `Audio 1` | `@Image1`, `@Video1`, `@Audio1` |
| Áudio | Opcional | Incluso |
| Seed | Pode ser fixada | Indisponível |

Para **editar ou estender no HappyWan**, conecte um clipe à entrada **Vídeo base** e escolha **Editar** ou **Estender**. Para **editar no Muse**, conecte o clipe a **Referências** e comece o prompt com `Edit @Video1:`.

## Atalhos e arquivos

| Atalho | Ação |
| --- | --- |
| `Ctrl + Enter` | Gerar o bloco selecionado ou os pendentes |
| `Ctrl + D` | Duplicar a seleção com as ligações |
| `Ctrl + C` / `Ctrl + V` | Copiar e colar blocos, imagens ou texto |
| Clique duplo ou botão direito no fundo | Adicionar um bloco ali |
| Soltar uma ligação no vazio | Criar o bloco que falta, já ligado |
| `Ctrl + Z` / `Ctrl + Y` | Desfazer ou refazer |
| `Delete` | Excluir a seleção |
| `?` | Ver conexões e atalhos |

O botão **Organizar os nós**, junto do zoom, alinha tudo em colunas. Use o menu **Fluxo** para exportar ou importar o JSON. Guarde as mídias locais separadamente. Em **Configurações → Arquivos**, confira o espaço ocupado e libere arquivos sem uso. Excluir um vídeo da Galeria também apaga o arquivo após a confirmação.
