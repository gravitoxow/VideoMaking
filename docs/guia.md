# Instalação e uso no Windows

[Início](../README.md) · [Estúdio](estudio.md) · [Canvas](canvas.md) · [Integrações](integracoes.md)

## Instalação

Baixe o instalador `.exe` em [Releases](https://github.com/gravitoxow/VideoMaking/releases/latest) e clique em **Instalar**. O aplicativo cria atalhos no Menu Iniciar e na Área de Trabalho. Você pode usar o app instalado sem Node.js ou terminal.

<details>
<summary>Ver telas do instalador</summary>

| Boas-vindas | Instalação |
| --- | --- |
| ![Tela inicial](instalador/boas-vindas.png) | ![Progresso da instalação](instalador/instalando.png) |

</details>

O instalador ainda não tem assinatura digital. Se o Windows exibir um aviso, confira se o download veio da página oficial deste repositório.

## Atualizações

O app procura atualizações ao abrir e a cada quatro horas durante o uso. Se estiver com pressa, escolha **Abrir agora e atualizar depois**. Para buscar manualmente, use **Configurações → App → Procurar atualizações**.

Em caso de falha, consulte `%APPDATA%\videomaking\updates.log` e a [lista de versões](https://github.com/gravitoxow/VideoMaking/releases).

<a id="creditos"></a>

## Créditos e orçamento

| Controle | Valor inicial | O que cobre |
| --- | ---: | --- |
| Planejamento | US$ 0,50 | Chamadas do Diretor antes de aprovar a produção. Defina zero para desativá-las nessa fase. |
| Projeto | Você escolhe | Após a aprovação, inclui o que já foi gasto no projeto. |
| Dia | US$ 10 | Gastos do app e das ferramentas que usam a mesma pasta de dados. |
| Vídeo | US$ 5 | Limite individual de geração. |

O indicador **Hoje** abre os controles de gastos. Na CLI, use `npm run vm -- gastos`. Para configurar os limites no arquivo `.env.local`, use `VM_DAILY_LIMIT_USD`, `VM_MAX_PER_VIDEO_USD` e `VM_CONFIRM_ABOVE_USD`.

A estimativa inicial do Estúdio cobre o vídeo pela duração pretendida. Depois do planejamento, confira os planos, as imagens pendentes e o gasto acumulado. O app reserva valores antes do envio e ajusta o registro quando recebe o custo real. Preços, tokens e cobranças por referências podem alterar o total.

### Se a geração parar

- **Antes do envio**, parar o nó impede que o pedido seja enviado.
- **Com um pedido já enviado**, use **Retomar** para acompanhar o mesmo vídeo. Parar de acompanhar não cancela a cobrança.
- **Sem confirmação do envio**, confira a [atividade da OpenRouter](https://openrouter.ai/activity) antes de refazer. A reserva pode permanecer no medidor.
- **Ao descartar um pedido pendente no Canvas**, a lixeira verifica se o vídeo já está pronto e oferece a opção de recuperá-lo.

A CLI e o MCP verificam pedidos repetidos nos últimos 15 minutos. Use `--novo` ou `force_new` apenas se quiser gerar outra versão paga.

## Arquivos e privacidade

Os projetos do Estúdio ficam em `Documentos\VideoMaking\studio\<projeto>`. A pasta `final` contém o filme e os materiais exportados. Vídeos da CLI e do MCP ficam em `Documentos\VideoMaking\outputs`.

O Canvas guarda mídias no armazenamento do app. Em **Configurações → Arquivos**, confira o espaço ocupado e limpe mídias sem uso. Para transferir fluxos entre o navegador e o desktop, use **Exportar** e **Importar** no menu **Fluxo**.

O desktop protege a chave da OpenRouter com o cofre do sistema. **Compartilhar com CLI e MCP grava uma cópia legível em `.env.local`**. Desative o compartilhamento para remover essa cópia. A chave opcional do Gemini também fica no arquivo local. Não compartilhe esse arquivo.

O servidor do desktop usa `127.0.0.1:47831` e uma sessão autenticada. Ao usar IA, o app envia os textos e as referências da operação ao provedor escolhido.
