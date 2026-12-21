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

O bloco de geração mostra as entradas disponíveis e o formato das referências. Atualize o catálogo em **Configurações → Modelos → Sincronizar modelos**. Confira a estimativa antes de gerar. Alguns modelos cobram também pela duração dos vídeos de referência.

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
| `Ctrl + D` | Duplicar a seleção |
| `Ctrl + Z` / `Ctrl + Y` | Desfazer ou refazer |
| `Delete` | Excluir a seleção |
| `?` | Ver conexões e atalhos |

Use o menu **Fluxo** para exportar ou importar o JSON. Guarde as mídias locais separadamente. Em **Configurações → Arquivos**, confira o espaço ocupado e libere arquivos sem uso. Excluir um vídeo da Galeria também apaga o arquivo após a confirmação.
