# RPJOAO — roteiro manual do MVP

Os juízes especializados aprovaram os fluxos descritos; estes passos são a validação manual do usuário e ainda não foram executados. O runtime atualmente servido está desatualizado e sem deploy desta versão. Execute o roteiro depois de publicar o código consolidado.

## Contas, cargos e sistema

- [ ] Admin lista usuários/campanhas; cadastro novo começa como Jogador.
- [ ] Admin promove e rebaixa Mestre habilitado; confirme que a permissão de criar campanha é concedida e removida.
- [ ] Remova um participante da campanha e confirme que o acesso dele à mesa e às fichas compartilhadas é revogado após atualizar/reabrir a interface.
- [ ] Na criação da campanha, confirme seleção/persistência do sistema; D&D 2024 é a única opção ativa.
- [ ] Adicione contas existentes. Confirme papel Mestre/Jogador independente por campanha e acesso somente às campanhas do jogador.

## Ficha e permissões

- [ ] Crie personagem do zero; rode seis grupos de 4d6, descarte o menor e distribua resultados.
- [ ] Com mínimo 8 na campanha, confira rerrolagem de resultados abaixo do mínimo.
- [ ] Confira matriz padrão, compra de pontos, modificadores e valores calculados.
- [ ] Confira classe/origem, limites de proficiência, idiomas, equipamento e escolhas de truques/magias.
- [ ] Salve/retome um rascunho e apague um rascunho próprio.
- [ ] Adicione personagem existente sem exigir rolagem inicial.
- [ ] Mestre apaga personagem da própria campanha; Jogador e Mestre de outra campanha não devem conseguir.
- [ ] PV/CA/iniciativa/deslocamento aparecem na Visão geral e não repetem faixa na aba Combate.

## Design A e celular

- [ ] Desktop: navegação à esquerda, ficha legível e painel Mesa ao vivo com dados reais da campanha.
- [ ] Celular: atalhos para Campanhas e Mesa ao vivo, abas acessíveis e sem rolagem horizontal.
- [ ] Após o deploy, remova/revoque um acesso e confirme que conteúdo e controles somem quando a sessão/painel atualiza.
- [ ] Abra o caderno pela ficha e confirme rota separada.
- [ ] Alterne temas claro/médio/escuro; confirme cabeçalho, conta e preferência persistida.
- [ ] Confirme que não há conteúdo demonstrativo na mesa ao vivo.

## Sessão e dados compartilhados

- [ ] Mestre inicia/encerra sessão; confira horário, duração e histórico.
- [ ] Publique texto e imagem; outra conta participante deve ver ambos.
- [ ] Role publicamente: animação e resultado devem chegar a Mestre e Jogadores da campanha.
- [ ] Role privadamente como Mestre: Jogador não deve ver a rolagem.
- [ ] Confirme que rolagens e cena não vazam entre campanhas.
- [ ] Atualize/reconecte com rolagens recentes; valide cursor assinado, ordem cronológica do replay e ausência de eventos duplicados ou fora de ordem.

## Magias e descansos

- [ ] Escolhas de truques/magias correspondem às opções e limites de classe/origem.
- [ ] Use magia que consome espaço; confira contador e bloqueio quando não há espaços.
- [ ] Faça descansos curto e longo; confirme recuperação apropriada de recursos.
- [ ] Configure ritual de Mago, salve, atualize e reabra a ficha; confira se a escolha persiste.
- [ ] Use Habilidoso repetidamente e confira que as escolhas de ferramenta são distintas e persistem; lembre que o ID genérico da escolha de antecedente não é armazenado, então a escolha exata não pode ser cruzada.
- [ ] Lembre que o catálogo não está completamente auditado: `detailsStatus: draft` e 38 entradas `reviewNeeded`.

## Caderno

- [ ] Crie/edite páginas e cards; confira modos livro/cards e persistência após atualizar.
- [ ] Compartilhe uma página, confirme leitura pelo destinatário e revogue.
- [ ] Compartilhe o caderno inteiro, revogue e confirme que outra ficha não herda o acesso.
- [ ] Confirme que notas continuam separadas do resumo da campanha.

## Casos mecânicos aprovados para validação manual

- [ ] Humano: confira a escolha do segundo talento de origem e a persistência ao reabrir a ficha.
- [ ] Recuperação Arcana: depois do descanso pertinente, confira uso de múltiplos espaços dentro do limite aprovado pelo nível de Mago.
- [ ] Áreas de magia: confira geometria estruturada, forma, tamanho e posicionamento.
- [ ] Magias: embora o fluxo esteja aprovado, não trate o catálogo inteiro como auditado: 38 itens têm `reviewNeeded` e `detailsStatus: draft`.
- [ ] Manual dos Monstros: confirme que não há catálogo auditado; o PDF disponível é composto por imagens.

## Fechamento

- [ ] Percorra os fluxos com Admin, Mestre e Jogador em mais de uma campanha.
- [ ] Registre defeitos com tela, papel, passos e resultado esperado antes de aprovar o MVP.
