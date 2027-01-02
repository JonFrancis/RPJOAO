# RPJOAO — roteiro manual do MVP

A candidata v0.2.10 inclui ajustes de apresentação da Rodada 5; o build TypeScript/Vite e os 30 testes existentes da web passaram. A revisão visual ainda está pendente. Estes passos são a validação manual do usuário. Confirme que a instância privada está na v0.2.10 antes de testar.

## Acabamento da Rodada 5

- [ ] Na ficha do QA Mago v2, confirme 9 m em Visão geral.
- [ ] Em Atributos e perícias, confira nomes de salvaguardas em português.
- [ ] Em Equipamento e Equipamento pronto, confirme que a escolha de pacote não aparece como observação; notas manuais continuam visíveis.
- [ ] Faça um descanso longo com Recuperação Arcana disponível; a mensagem deve usar o nome em português.
- [ ] Na criação, confira que o pacote do Sábio aparece como Pacote A/B e que os itens completos ficam legíveis abaixo do seletor.
- [ ] Na Etapa 4, confirme Mago nos contadores de truques e magias.
- [ ] No login, confirme que o título ocupa duas linhas.
- [ ] Na ficha, confirme que a pill de rolagens em tempo real permanece em uma linha no painel direito, inclusive em celular.

## Acabamento da Rodada 4

- [ ] Verifique condições sem sobreposição, quadro de cards, timer após iniciar/F5, alinhamento do atributo mínimo e pill de rolagens em desktop e celular.
- [ ] Confira tema por ícones no login e no app, título do login em duas linhas e botão de arquivo estilizado.
- [ ] Na criação de ficha, confira unidade/tamanho da espécie, dado de vida, proficiências, pacote inicial, nomes de recursos e singular/plural.

## Contas, cargos e sistema

- [ ] Admin lista usuários/campanhas; cadastro novo começa como Jogador.
- [ ] Atualize a sessão da conta promovida a Admin e confirme que o painel global de contas aparece. Teste concessão e remoção do cargo Mestre habilitado.
- [ ] Mestre remove um participante da campanha e confirma que o acesso à campanha, ficha e caderno é revogado.
- [ ] Na criação da campanha, confirme seleção/persistência do sistema; D&D 2024 é a única opção ativa.
- [ ] Adicione contas existentes. Confirme papel Mestre/Jogador independente por campanha e acesso somente às campanhas do jogador.
- [ ] Na tela Conta, troque o próprio PIN/senha com a credencial atual; confirme que a sessão atual segue ativa, a antiga não autentica e o novo PIN funciona sem informá-lo a ninguém.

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
- [ ] No quadro de cards, arraste e use as setas para mover cartões; confirme que não se sobrepõem, permanecem dentro do quadro e mantêm posição após atualizar em desktop e celular.


## Sessão e dados compartilhados

- [ ] Mestre inicia, pausa, retoma e encerra sessão; confira horário, duração pausada e histórico. Antes de iniciar, o cronômetro deve mostrar `00:00:00`; autores do histórico devem aparecer por nome.
- [ ] Durante pausa, confirme que rolagens e eventos de sessão são bloqueados; ao retomar, o tempo pausado não entra na duração ativa.
- [ ] Publique texto e imagem com descrição; a imagem sem descrição deve ser rejeitada e outra conta participante deve ver ambos.
- [ ] Apague uma cena com imagem e confirme que o arquivo também é removido; confira a mensagem e integridade se a remoção de arquivo falhar.
- [ ] Role publicamente: animação e resultado devem chegar a Mestre e Jogadores da campanha.
- [ ] Role privadamente como Mestre: Jogador não deve ver a rolagem.
- [ ] Confirme que rolagens e cena não vazam entre campanhas.
- [ ] Atualize/reconecte com rolagens recentes; valide cursor assinado, ordem cronológica do replay e ausência de eventos duplicados ou fora de ordem.

## Combate

- [ ] Altere PV atuais e temporários; confira os limites, a persistência e o cálculo de CA automático.
- [ ] Marque/remova condições e exaustão; confirme que estado inválido é rejeitado.
- [ ] Com PV zero, confira testes contra a morte, estabilização, morte e recuperação por cura.
- [ ] Confirme que somente o Mestre consegue aplicar override em estado morto e que jogador de outra campanha não altera o personagem.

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
- [ ] Em um celular estreito (aprox. 350 px), crie nove cards, mova o quarto para a posição do nono e atualize; confirme que cada card permanece visível, sem sobreposição, no lugar salvo.

## Acesso público para os amigos

A aba Links da mesa do server-panel está implantada e saudável. O JSON público responde HTTP 200 com lista vazia, Jornada aparece e o card RPJOAO ainda não existe. A instância RPJOAO segue privada na v0.2.6; nenhum Funnel foi ativado.

- [ ] Antes do deploy privado do RPJOAO, criar o backup local da release e copiá-lo para fora do Ubuntu; validar todos os arquivos com `SHA256SUMS`. Se o Google Drive continuar sem autenticação, escolher outro destino externo. Não iniciar o deploy sem essa segunda cópia verificada.
- [x] Depois do push, o JSON público `docs/public-links.json` respondeu HTTP 200 com `schemaVersion: 1` e `links: []`; a aba Links do server-panel foi implantada com a lista vazia e a Jornada aparece. RPJOAO ainda não tem card público; o painel atualiza a lista a cada 60 segundos.
- [ ] Preparar no Tailscale a tag `tag:rpjoao-public`, restringir seus administradores, permitir Funnel somente para essa tag, habilitar MagicDNS/HTTPS e guardar a chave do sidecar no servidor em arquivo restrito.
- [ ] Aplicar a release pelo script de deploy e validar primeiro a URL privada: health, login, campanhas, ficha, anotações, magias, imagens e eventos SSE.
- [ ] Com Funnel desligado, iniciar somente sidecar e relay; verificar peer `172.24.0.3`, rota privada Serve, relay em `127.0.0.1:18080` e ausência de acesso do sidecar ao banco.
- [ ] Trocar o PIN administrativo pela tela Conta antes de expor o site.
- [ ] Em teste temporário, verificar de redes externas registro/login, limites por conta e IP, associação às campanhas, rolagens SSE/reconexão, imagens e isolamento. Confirmar que só RPJOAO responde publicamente.
- [ ] Se algum teste falhar, desligar Funnel dentro do sidecar, confirmar externamente que RPJOAO não responde e depois parar relay e sidecar.
- [ ] Só após todos os testes passarem, publicar o endereço em `docs/public-links.json` e compartilhar com os amigos. O arquivo está no repositório público.

## Casos mecânicos aprovados para validação manual

- [ ] Humano: confira a escolha do segundo talento de origem e a persistência ao reabrir a ficha.
- [ ] Recuperação Arcana: depois do descanso pertinente, confira uso de múltiplos espaços dentro do limite aprovado pelo nível de Mago.
- [ ] Áreas de magia: confira geometria estruturada, forma, tamanho e posicionamento.
- [ ] Magias: embora o fluxo esteja aprovado, não trate o catálogo inteiro como auditado: 38 itens têm `reviewNeeded` e `detailsStatus: draft`.
- [ ] Manual dos Monstros: confirme que não há catálogo auditado; o PDF disponível é composto por imagens.

## Limitações fora desta release

- [ ] Cobertura completa de magias: 38 entradas seguem `reviewNeeded` e `detailsStatus` permanece `draft`.
- [ ] Catálogo de monstros: o PDF disponível é image-only e ainda não foi auditado.

## Fechamento

- [ ] Percorra os fluxos com Admin, Mestre e Jogador em mais de uma campanha.
- [ ] Registre defeitos com tela, papel, passos e resultado esperado antes de aprovar o MVP.
