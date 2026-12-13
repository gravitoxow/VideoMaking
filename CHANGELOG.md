# Novidades do VideoMaking

Cada versão tem uma seção "## X.Y.Z". O texto vira as notas da release e aparece no app em "O que há de novo".
Versões que mudam o 1º ou o 2º número (ex.: 0.3 → 0.4) são "grandes": o app mostra a tela de novidades depois de atualizar.

## 0.5.0 · Estúdio de curtas caprichado
- Emendas invisíveis: o bloco que continua o anterior começa do quadro mais nítido do fim, e a montagem corta exatamente ali (sem pulo).
- Rosto, roupa e estilo iguais em todos os blocos: o app coloca sozinho a descrição fixa de cada personagem e o estilo do filme no prompt.
- Checagem automática e grátis da continuidade antes de gastar (cena trocada, código errado, duração que o modelo não faz, texto na cena e mais), com o jeito de resolver.
- Prévia do prompt exato que vai para a IA em cada bloco.
- Som de cinema: transições corretas (corte, fusão, fade para preto), trilha que abaixa sozinha na fala e volume no padrão do YouTube.
- Legendas .srt das falas, prontas para subir no YouTube.
- Thumbnail grátis a partir de um quadro do filme, com o título escrito por cima.
- Trailer editável e checklist de publicação (inclui o aviso de conteúdo feito com IA do YouTube).
- Nenhum caminho de cobrança dupla: envio interrompido nunca é reenviado sem você conferir, e só uma ação paga por vez em cada projeto.
- Botão "Próximo passo", orçamento com total, divisão e valor sugerido, e "Tentar de novo" grátis quando nada foi cobrado.
- Detalhes de tudo (o que mudou, por quê e as vantagens) em docs/estudio-0.5.md.

## 0.4.0 · Mais seguro e mais econômico
- Segurança: sites abertos no seu navegador não conseguem mais mexer no VideoMaking (limites de gasto, chave ou piloto automático do Estúdio).
- Gasto do dia mais certo: quando o vídeo fica pronto, a estimativa é trocada pelo custo real que a OpenRouter cobrou.
- O Claude e a CLI agora sabem o preço de todos os modelos de vídeo (não só do HappyWan), então os limites valem para todos.
- Dois envios ao mesmo tempo não furam mais o limite do dia, e o Diretor do Estúdio também respeita esse limite.
- Se você apagar um nó enquanto o vídeo gera, o vídeo (que já foi pago) vai para a Galeria em vez de sumir.
- Parar e Retomar rápido não baixa mais o mesmo vídeo duas vezes.
- Nova aba Configurações → Arquivos: veja o espaço usado, libere os arquivos sem uso e proteja seus vídeos contra limpeza automática.
- Remover um vídeo da Galeria agora pede confirmação e libera o espaço.
- O app abre mais rápido: o Estúdio só carrega quando você abre a aba.
- Detalhes de tudo (o que mudou, por quê e como) em docs/analise-e-melhorias-0.4.md.

## 0.3.1 · Chave volta sozinha
- Se a chave da OpenRouter estiver salva na sua pasta de dados (como no app antigo), o app a carrega sozinho na primeira abertura.

## 0.3.0 · App de verdade para Windows
- O VideoMaking agora é um programa instalável: ícone próprio, janela própria, atalho no Menu Iniciar e na Área de Trabalho.
- Procura atualizações sozinho, baixa em segundo plano e avisa para reiniciar. Se você fechar o app, ele instala ao sair.
- Tela "O que há de novo" depois de atualizações grandes.
- Seus dados (chave, vídeos, projetos do Estúdio, referências, prompts) ficam em Documentos\VideoMaking e não se perdem ao atualizar.
- Todas as travas de gasto continuam valendo, do mesmo jeito.
