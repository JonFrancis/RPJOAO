# RPJOAO — escopo do MVP

## Decisões

- A base visual é a proposta aprovada **Mesa de aventura**.
- A campanha armazena o sistema; fichas e regras ficam vinculadas a ele.
- D&D 2024 (5.5e) é o único sistema habilitado. Estrutura extensível não significa suporte pronto a outros sistemas.
- A release v0.2.7 está revisada e passou por build e testes automatizados. A instância privada ainda está na versão anterior; o deploy espera uma cópia de backup verificada fora do servidor.
- Dados de regras devem ser estruturados sem copiar páginas ou ilustrações dos livros.

## Implementado no código atual — validar

### Contas, cargos e campanhas

- Cadastro/login; novas contas iniciam como Jogador.
- Admin gerencia contas; Admin e Mestre habilitado podem criar campanhas.
- Cada campanha determina seus Mestres/Jogadores. Uma pessoa pode ocupar papéis diferentes em campanhas distintas.
- A pessoa pode trocar o próprio PIN/senha confirmando a credencial atual; a nova credencial aceita 4 ou mais caracteres e encerra as outras sessões.
- A campanha registra o sistema escolhido; D&D 2024 é a única opção ativa.

### Fichas e jogador

- Lista de campanhas e personagens da conta.
- Assistente para criar personagem do zero e fluxo para adicionar personagem já existente.
- Criação inclui escolhas de classe/origem, atributos, proficiências, equipamento e truques/magias previstos nos dados disponíveis.
- Jogador remove o próprio rascunho. Mestre remove personagem da própria campanha; não deve poder remover em outras campanhas.
- Design A usa trilho de navegação esquerdo, ficha e mesa ao vivo. No celular há atalhos para Campanhas e Mesa, sem overflow horizontal.
- PV, CA, iniciativa e deslocamento ficam na Visão geral, sem faixa duplicada em Combate. Combate inclui PV atuais/temporários, condições, exaustão e testes contra a morte.
- O caderno é uma rota separada por personagem, acessada pela ficha.

### Magias e descansos

- Seleção de truques/magias por classe/origem conforme dados configurados.
- Ficha registra uso de magia e acompanha espaços/recursos. Descansos recuperam recursos conforme as regras configuradas; o fluxo passou por revisão especializada.
- Catálogo incompleto: `data/dnd2024/spells.json` declara `detailsStatus: draft`; 38 entradas estão marcadas `reviewNeeded`. A revisão especializada dos fluxos de magia/descanso passou, mas isso não equivale a uma auditoria integral dos dados.
- Busca geral e cobertura completa do catálogo não estão prontas. O identificador da escolha genérica de ferramenta de antecedente não é armazenado, então Habilidoso não pode cruzar aquela escolha exata.
- O PDF do Manual dos Monstros é composto por imagens e ainda não foi auditado; o catálogo de monstros permanece futuro.
- Cursor assinado, replay ordenado e privacidade das rolagens passaram pela revisão especializada; validação manual do usuário ainda está pendente.

### Mesa e caderno

- Mestre inicia, pausa, retoma e encerra sessão; há cronômetro e histórico. Também pode remover participantes e apagar cenas compartilhadas.
- Mestre publica texto e imagem aos participantes.
- Rolagens públicas sincronizam para a mesa com animação; rolagens privadas do Mestre ficam restritas ao Mestre. Cursor assinado, replay em ordem e segurança passaram pela revisão especializada.
- Caderno separado do resumo da campanha, por personagem, com modos livro e cards. Pode compartilhar o caderno todo ou páginas específicas e revogar o acesso. No modo cards, arrasto e setas reorganizam itens; swaps persistem numa transação única.

## Teste do MVP pendente

Nenhum roteiro manual da release v0.2.7 foi executado na instância. Siga [docs/deploy-server.md](deploy-server.md) depois de verificar o backup externo e, após o deploy privado, percorra [docs/manual-test-checklist.md](manual-test-checklist.md) em desktop/celular com Admin, Mestre e Jogador.

## Depois do MVP

1. Revisar entradas sinalizadas e completar detalhes mecânicos; só então declarar o catálogo auditado.
2. Busca completa de magias com filtros.
3. Outros sistemas e seus próprios fluxos.
4. Avanço de nível, subclasses, multiclasse e opções adicionais.
5. Catálogo de monstros, encontros, NPCs e ferramentas do Mestre.
6. Notificações, exportação e backups restauráveis.
7. Publicação pública gratuita via Funnel isolado, após o deploy privado e a validação do acesso; veja [plano de acesso público](public-access-plan.md).
