# Novidades do VideoMaking

Cada versão tem uma seção "## X.Y.Z". O texto vira as notas da release e aparece no app em "O que há de novo".
Versões que mudam o 1º ou o 2º número (ex.: 0.3 → 0.4) são "grandes": o app mostra a tela de novidades depois de atualizar.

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
