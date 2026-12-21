# Primeiros passos no Windows

[Início](../README.md) · [Estúdio](estudio.md) · [Canvas](canvas.md) · [Integrações](integracoes.md)

## Instalar e configurar

1. Baixe o [instalador para Windows x64](https://github.com/gravitoxow/VideoMaking/releases/latest), abra o `.exe` e clique em **Instalar**. O aplicativo cria atalhos na Área de Trabalho e no Menu Iniciar.
2. Para usar IA, abra **Adicionar chave** ou **Configurações → Chave**. Cole a [chave da OpenRouter](https://openrouter.ai/settings/keys) e clique em **Salvar e testar**.
3. No **Estúdio**, escolha uma ideia de exemplo ou escreva a sua e clique em **Criar projeto**. Preencher o formulário e criar o projeto é grátis.

O instalador ainda não tem assinatura digital. Se o Windows exibir um aviso, confira se o download veio do repositório oficial.

<a id="creditos"></a>

## Créditos e orçamento

Abra **Orçamento → Detalhes** no projeto. **Registrado** inclui as reservas em aberto. **Falta gerar** estima o custo da produção pendente. A soma é a previsão total. **Saldo do limite** mostra quanto ainda cabe no orçamento aprovado.

Por exemplo, com US$ 0,02 registrados e US$ 3,04 em produção pendente, a previsão é de **US$ 3,06** para o curta.

| Controle | Valor inicial | Abrangência |
| --- | ---: | --- |
| Teto do Diretor | US$ 0,50 | Consultas antes da aprovação do orçamento. Use zero para bloqueá-las nessa fase. |
| Projeto | Você escolhe | Todo o curta, inclusive o gasto de planejamento. |
| Dia | US$ 10 | App e ferramentas que usam a mesma pasta de dados. |
| Vídeo | US$ 5 | Cada geração de vídeo. |

Clique em **Hoje** para conferir os limites gerais. Na CLI, use `npm run vm -- gastos`. As variáveis correspondentes em `.env.local` são `VM_DAILY_LIMIT_USD`, `VM_MAX_PER_VIDEO_USD` e `VM_CONFIRM_ABOVE_USD`.

O app reserva o valor antes de enviar um pedido e ajusta o registro quando recebe o custo real. Preços, referências, novas consultas e repetições podem alterar o total.

### Se a geração parar

- Se o pedido já foi enviado, use **Retomar** para acompanhar o mesmo vídeo. Parar o acompanhamento não cancela a cobrança.
- Se o envio ficou sem confirmação, confira a [atividade da OpenRouter](https://openrouter.ai/activity) antes de repetir. A reserva pode permanecer no medidor.
- A CLI e o MCP verificam pedidos repetidos nos últimos 15 minutos. Use `--novo` ou `force_new` apenas para pedir outra versão paga.

O **saldo** no topo aparece quando a chave tem limite próprio ou permissão para consultar créditos. Com saldo conhecido abaixo do preço, o app não envia o pedido.

## Arquivos e privacidade

Os projetos ficam em `Documentos\VideoMaking\studio\<projeto>` e os materiais exportados na subpasta `final`. Vídeos da CLI e do MCP ficam em `Documentos\VideoMaking\outputs`. Em **Configurações → Arquivos**, confira o espaço usado pelo Canvas e limpe mídias sem uso.

O desktop guarda a chave no cofre do sistema. **Compartilhar com CLI e MCP** cria uma cópia legível em `.env.local`. Desative o compartilhamento para remover a cópia. A chave opcional do Gemini também fica nesse arquivo. Mantenha-o privado.

Ao usar IA, os textos e as referências da operação são enviados ao provedor escolhido.

## Atualizações

O app procura versões novas ao abrir e a cada quatro horas. Para conferir agora, use **Configurações → App → Procurar atualizações**. Se a atualização falhar, consulte `%APPDATA%\videomaking\updates.log` e a [lista de versões](https://github.com/gravitoxow/VideoMaking/releases).
