# Estúdio de curtas

[Início](../README.md) · [Créditos e limites](guia.md#creditos) · [Guia de prompts](../tools/prompt-guide.md)

Em **Meus projetos → Novo curta**, escreva sua ideia ou escolha um exemplo. Ajuste os campos e clique em **Criar projeto**. A coluna esquerda mostra as oito etapas e o próximo passo. À direita ficam os modelos, o orçamento e as notas de continuidade.

Ao editar um texto do projeto, use **Ctrl+S** ou saia do campo para salvar. Em caso de falha, escolha **Tentar salvar** para recuperar as alterações. **Descartar** reabre a última versão salva no computador.

## Planejamento

1. **Ideia** — Defina duração, formato e idioma. Descreva o conflito e como a história termina.
2. **Roteiro** — Cole seu texto ou peça uma versão ao Diretor. Revise as falas antes de seguir.
3. **Bíblia** — Defina o estilo, os personagens, os objetos e os cenários. Use **Reutilizar** para trazer referências prontas de outro projeto.
4. **Planos** — Escolha **Gerar planos com o Diretor** e revise a sequência. Use **Continuar com o Diretor** para pedir outro lote ou **Adicionar plano** para escrever a cena e o prompt de vídeo à mão.

### Ajustar um plano com o Diretor

Selecione a cena na sequência e abra **Diretor**. Escreva, por exemplo, “Reduza para seis segundos e troque a fala final por um olhar para a janela”. Clique em **Enviar ao Diretor**, confira a proposta e escolha **Aplicar ao plano sem gerar vídeo**. A consulta usa créditos.

**Conversar sobre todos os planos** permite pedir mudanças de ritmo ou continuidade na sequência. Confira os planos indicados e aplique a proposta. **Corrigir alertas com o Diretor** usa uma consulta paga e aplica as mudanças diretamente. **Desfazer alterações** recupera a versão anterior enquanto a sequência não tiver mudado. Os dois comandos preservam a mídia. Gerar outra versão de um vídeo continua sendo uma ação separada.

O Diretor principal atende as conversas sobre planos. Escolha um modelo com visão para analisar clipes. Se o provedor cortar a resposta, o Estúdio aproveita planos completos quando possível. Clique em **Continuar com o Diretor** para pedir o restante. Cada nova consulta pode ser cobrada.

Em **Continuidade**, registre detalhes que precisam se repetir, como “A escrivaninha fica à esquerda da janela e a mochila permanece no chão”. Em **Cena**, escolha como o plano começa.

| Opção | Quando usar |
| --- | --- |
| Quadro inicial | Definir a composição de uma nova cena. |
| Continuar do anterior | Retomar a ação a partir do último quadro do clipe anterior. |
| Só referências | Deixar o modelo escolher o enquadramento. |

## Produção

Em **Revisar orçamento**, confira a resolução e escolha quando pausar para revisão. O limite inclui o que você já gastou. Aprovar o orçamento libera a produção sem iniciar a fila.

A foto de rosto vinculada a um personagem é enviada aos modelos de imagem ao gerar ou ajustar a ficha e os quadros iniciais que usam esse personagem. Use fotos autorizadas. Se trocar a foto, refaça as imagens que precisar atualizar. A semelhança depende do modelo escolhido.

**Imagens** — Escolha um modelo para **Elementos** e outro para **Quadros iniciais**. Envie arquivos próprios ou use **Só Bíblia** para gerar primeiro as referências. Confira o resultado antes de clicar em **Gerar pendentes**. Para corrigir uma imagem, abra a prévia e peça a mudança apenas nela.

**Vídeos** — Confira a sequência, a fila e o valor de cada plano. Em **Modelo deste plano**, você pode trocar o gerador de uma cena. Para mudar a instrução de vídeo, abra **Prompt**. A edição só altera o texto. Se o vídeo já estiver pronto, use **Refazer** para pedir uma nova versão paga. Antes de clicar em **Gerar curta**, configure uma pausa para revisar o primeiro clipe. Use **Aprovar e continuar** quando estiver satisfeito.

> Antes de pagar por outra tentativa, abra **Comparar versões**. Restaurar um vídeo existente é grátis. Se o último quadro mudar, confira o encaixe com o plano seguinte.

Em **Conversar com o Diretor → Analisar quadros**, a IA recebe três quadros reduzidos e o contexto da cena. Essa consulta usa créditos e não avalia o áudio nem o movimento entre as amostras.

## Finalização

**Relatório do curta** — Depois de montar o filme, selecione a prévia do filme na Edição. O relatório soma os lançamentos do projeto, inclusive tentativas e reservas estimadas. A conversão usa a última [cotação de venda do Banco Central](https://dadosabertos.bcb.gov.br/dataset/1-taxa-de-cambio---livre---dolar-americano-venda---diario) ou a taxa informada no campo. A consulta de câmbio não envia dados do projeto. Versões antigas podem não ter registrado o nome do modelo.

**Edição** — Selecione os clipes na linha do tempo, ajuste a entrada e a saída e revise a ordem, as transições, as cartelas e a trilha. **Montar filme** usa o FFmpeg no computador. Confira as legendas SRT, que seguem as falas planejadas.

**Publicação** — Prepare título e descrição, escolha uma capa e monte o trailer. Salve os materiais para publicar por conta própria. Em **Galeria → Estúdio**, use **Abrir projeto** para voltar à montagem.

**Atalhos** · `Alt + 1` a `Alt + 8` mudam de etapa. `Esc` sai do modo foco. `?` abre a ajuda.
