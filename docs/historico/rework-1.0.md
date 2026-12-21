# VideoMaking 1.0: o que muda no rework

21 de dezembro de 2026 · coordenado e executado por Claude Opus 5.6

[Início](../../README.md) · [Estúdio](../estudio.md)

## Resumo

A versão 1.0 faz o Estúdio entregar um curta inteiro, com história revisada, som, narração, música e acabamento, a partir de uma ideia e de um orçamento aprovado uma vez.

## Análise: o que encontrei

A base é boa: 95 testes passam, os gastos têm trava e o Estúdio vai da ideia ao filme. O que falta está na qualidade do curta e em avisos que chegam tarde demais.

| Área | O que já funciona | O que falta |
| --- | --- | --- |
| História | Ideia, roteiro e revisão em texto | Não guarda desejo, conflito, virada e final; a revisão não dá nota nem obriga a corrigir |
| Continuidade | Costura pelo último quadro e trava de personagem | Cortes na mesma cena não recebem o quadro anterior; o estado final de um plano não passa ao próximo |
| Personagens | Imagens de referência com código | Nenhuma voz fixa; nos modelos da Alibaba o primeiro quadro elimina as referências do personagem |
| Som | Mistura e volume padronizado | Sem música, sem narração e sem ambiência planejada |
| Qualidade | Checagem do texto dos planos | Ninguém confere o vídeo pronto antes de gastar no próximo |
| Acabamento | Transições e trailer | Cor varia entre planos; cartelas dependem da tela aberta; sem legenda gravada |
| Uso | 8 etapas claras | É preciso clicar etapa por etapa; não existe “produza tudo” |
| Gastos | Reserva, teto por dia e por vídeo | Erro de saldo pouco claro; melhorar prompt pela linha de comando gasta sem passar pelo teto |
| Canvas | Nós de geração completos | Aceita vídeo de referência do PC, que o OpenRouter recusa, e só avisa depois |

## O que foi adicionado

| Mudança | O que você ganha | Status |
| --- | --- | --- |
| Produzir o curta inteiro | Um botão leva da ideia ao filme, com orçamento aprovado e pausa opcional para conferir | Implementado |
| Estrutura da história | Protagonista, desejo, obstáculo, virada, final e tema ficam salvos, editáveis e guiam o resto | Implementado |
| Revisão com notas | Gancho, conflito, virada, final e diálogo recebem nota; roteiro fraco é reescrito uma vez | Implementado |
| Voz por personagem | Cada personagem tem uma voz descrita ou uma amostra, usada em todas as falas | Implementado |
| Etapa Som | Música original e narração geradas no app, ou arquivos seus | Implementado |
| Supervisor visual | Compara cada clipe com as referências e pausa se o personagem ou o cenário mudou | Implementado |
| Âncora de cena | Planos da mesma cena recebem o último quadro do anterior para manter luz, roupa e cenário | Implementado |
| Acabamento | Cor equilibrada na cena, visuais prontos, cartelas e legenda gravada | Implementado |
| Saldo na tela | Mostra quanto resta no OpenRouter e avisa antes de gastar | Implementado |

## O que mudou

| Mudança | Antes | Depois | Status |
| --- | --- | --- | --- |
| Planos | Ação e texto do prompt | Também tamanho do plano, câmera, som, estado final e quem fala | Implementado |
| Primeiro quadro na Alibaba | Quadro exato, sem referência do personagem | Você escolhe: costura exata, ou quadro guiado com rosto e voz mantidos | Implementado |
| Áudio dos vídeos | Pouco dirigido | Ambiência e efeitos pedidos; sem música aleatória dentro do clipe | Implementado |
| Checagem dos planos | Continuidade básica | Também tamanho repetido, fala longa demais e cena sem plano de abertura | Implementado |
| Tela inicial do Estúdio | Só cria o projeto | Também produz o curta completo | Implementado |
| Exportação | 720p por padrão | 1080p por padrão | Implementado |
| Mensagens de saldo | Erro 402 genérico | Diz se é saldo, limite da chave ou pedidos demais ao mesmo tempo | Implementado |

## O que saiu

- Cartelas do filme desenhadas pela tela: passam a ser feitas no motor de vídeo.
- Rota antiga que anotava gastos sem reserva.
- Textos desatualizados e a mistura de “bloco” com “plano”.

Seus projetos antigos continuam abrindo. Nenhum arquivo seu é apagado.

## Segurança e gastos

Nada passa a gastar sem a sua aprovação: música, narração e supervisor entram no mesmo orçamento e nos mesmos tetos dos vídeos.

| Mudança | Status |
| --- | --- |
| Melhorar prompt pela linha de comando passa a contar no teto diário | Implementado |
| Vídeo de referência do PC é recusado antes de reservar dinheiro, com explicação | Implementado |
| O link de um vídeo gerado aqui é renovado de graça quando vence | Implementado |
| Saldo conhecido menor que o preço bloqueia o envio antes de gastar | Implementado |
| Download de imagem só por endereço seguro e com resposta conferida | Implementado |
| Configurações gravadas sem risco de arquivo cortado | Implementado |
| Refazer um clipe sozinho fica desligado; se você ligar, é no máximo uma vez por plano | Implementado |

## Testes e publicação

- [x] Testes atuais: 95 de 95 passando antes de mexer
- [x] Testes novos: agora são 108, todos passando
- [x] Teste das telas
- [x] Curta completo simulado, da ideia ao filme, sem gastar
- [x] Pull request, merge e versão 1.0.0 no GitHub

## O que só dá para validar com modelos reais

Os testes usam um OpenRouter simulado, sem custo. Três coisas dependem de uma geração paga para confirmar:

- Se a voz de referência fica igual em todos os planos do HappyWan.
- Se o quadro guiado mantém bem a pose e o cenário.
- Se o pedido de música ao Lyria sai no formato esperado, porque a documentação não mostra o formato exato.

## Pontos conhecidos

- `npm audit` acusa pacotes usados só para empacotar o app (electron-builder e atualizador). A correção exige trocar versões que quebram o instalador, então ficou para quando houver versão compatível.
- Vídeos do seu computador ainda precisam de um link https para servir de referência. O app não envia vídeos pessoais para sites de terceiros.
