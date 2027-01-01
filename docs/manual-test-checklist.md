# RPJOAO — roteiro manual do MVP

Os juízes especializados aprovaram a revisão de código; estes passos são a validação manual do usuário e ainda não foram executados. Confirme que a instância está na release mais recente antes de testar.

## Contas, cargos e sistema

- [ ] Admin lista usuários/campanhas; cadastro novo começa como Jogador.
- [ ] Atualize a sessão da conta promovida a Admin e confirme que o painel global de contas aparece. Teste concessão e remoção do cargo Mestre habilitado.
- **Pendente de implementação:** remoção de participante da campanha.
- [ ] Na criação da campanha, confirme seleção/persistência do sistema; D&D 2024 é a única opção ativa.
- [ ] Adicione contas existentes. Confirme papel Mestre/Jogador independente por campanha e acesso somente às campanhas do jogador.

## Ficha e permissões

- [ ] Crie personagem do zero; rode seis grupos de 4d6, descarte o menor e distribua resultados.
- [ ] Com mínimo configurado, confira rerrolagem automática abaixo do mínimo e validação equivalente em matriz padrão, compra de pontos e importação manual.
- [ ] Abra uma ficha nova sem tocar nos rádios; confirme Matriz padrão selecionada e a finalização sem erro. Troque de campanha e confirme que o método padrão é selecionado novamente. Troque de método e confirme que os valores são preservados quando aplicável.
- [ ] Retome rascunho com melhorias +2/+1 e confirme atributos e escolhas sem duplicação.
- [ ] Confira matriz padrão, compra de pontos, modificadores e valores calculados; PV devem incluir CON no nível 1 e em níveis seguintes.
- [ ] Confira classe/origem, limites de proficiência, idiomas, equipamento e escolhas de truques/magias.
- [ ] Salve/retome um rascunho e apague um rascunho próprio.
- [ ] Adicione personagem existente sem exigir rolagem inicial.
- [ ] Mestre apaga personagem da própria campanha; Jogador e Mestre de outra campanha não devem conseguir.
- [ ] PV/CA/iniciativa/deslocamento aparecem na Visão geral e não repetem faixa na aba Combate.

## Design A e celular

- [ ] Desktop: navegação à esquerda, ficha legível e painel Mesa ao vivo com dados reais da campanha.
- [ ] Celular: atalhos para Campanhas e Mesa ao vivo, abas acessíveis e sem rolagem horizontal.
- [ ] Remova/revoque um acesso e confirme que conteúdo e controles somem quando a sessão/painel atualiza.
- [ ] Abra o caderno pela ficha e confirme rota separada.
- [ ] Alterne temas claro/médio/escuro; confirme cabeçalho, conta e preferência persistida.
- [ ] Confirme que não há conteúdo demonstrativo na mesa ao vivo.

## Sessão e dados compartilhados

- [ ] Mestre inicia/encerra sessão; confira horário, duração e histórico. Antes de iniciar, o cronômetro deve mostrar `00:00:00`; autores do histórico devem aparecer por nome.
- [ ] Publique texto e imagem com descrição; a imagem sem descrição deve ser rejeitada e outra conta participante deve ver ambos.
- [ ] Role publicamente: animação e resultado devem chegar a Mestre e Jogadores da campanha.
- [ ] Role privadamente como Mestre: Jogador não deve ver a rolagem.
- [ ] Confirme que rolagens e cena não vazam entre campanhas.
- [ ] Atualize/reconecte com rolagens recentes; valide cursor assinado, ordem cronológica do replay e ausência de eventos duplicados ou fora de ordem.

## Magias e descansos

- [ ] Escolhas de truques/magias correspondem às opções e limites de classe/origem.
- [ ] Use magia que consome espaço; confira contador e bloqueio quando não há espaços. Magia não preparada deve informar que precisa ser preparada, sem confundir com espaço esgotado.
- [ ] Prepare/troque magias conforme classe e descanso; confira lista, grimório e limites de substituição.
- [ ] Faça descansos curto e longo; confirme recuperação apropriada de recursos.
- [ ] Configure ritual de Mago, salve, atualize e reabra a ficha; confira se a escolha persiste.
- [ ] Use Habilidoso repetidamente e confira que as escolhas de ferramenta são distintas e persistem; lembre que o ID genérico da escolha de antecedente não é armazenado, então a escolha exata não pode ser cruzada.
- [ ] Lembre que o catálogo não está completamente auditado: `detailsStatus: draft` e 38 entradas `reviewNeeded`.

## Caderno

- [ ] Crie/edite/exclua páginas e cards; confira modos livro/cards e persistência após atualizar.
- [ ] Saia do caderno compartilhado e confirme que não ocorre uma requisição 401 tardia.
- [ ] Compartilhe uma página, confirme leitura pelo destinatário e revogue.
- [ ] Compartilhe o caderno inteiro, revogue e confirme que outra ficha não herda o acesso.
- [ ] Confirme que notas continuam separadas do resumo da campanha.

## Casos mecânicos aprovados para validação manual

- [ ] Humano: confira a escolha do segundo talento de origem e a persistência ao reabrir a ficha.
- [ ] Recuperação Arcana: depois do descanso pertinente, confira uso de múltiplos espaços dentro do limite aprovado pelo nível de Mago.
- [ ] Áreas de magia: confira geometria estruturada, forma, tamanho e posicionamento.
- [ ] Magias: embora o fluxo esteja aprovado, não trate o catálogo inteiro como auditado: 38 itens têm `reviewNeeded` e `detailsStatus: draft`.
- [ ] Manual dos Monstros: confirme que não há catálogo auditado; o PDF disponível é composto por imagens.

## Pendências fora desta release

- [ ] Ainda não há controles manuais de PV atuais/temporários, testes contra a morte ou condições.
- [ ] Pausar/retomar sessão e excluir cenas compartilhadas ainda não estão implementados.

## Fechamento

- [ ] Percorra os fluxos com Admin, Mestre e Jogador em mais de uma campanha.
- [ ] Registre defeitos com tela, papel, passos e resultado esperado antes de aprovar o MVP.
