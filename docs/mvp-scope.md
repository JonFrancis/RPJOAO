# RPJOAO — escopo do MVP

## Decisões de escopo

- A primeira entrega é uma aplicação utilizável para teste de mesa, baseada na prévia aprovada.
- O foco de criação de personagem é personagem de nível 1 pela edição 2024 do Livro do Jogador.
- A ficha pode ser acompanhada nas campanhas; uma conta pode ter personagens em várias campanhas.
- O registro de sessão começa com cronômetro e anotações manuais. XP e eventos não serão inferidos automaticamente.
- As regras serão representadas como dados estruturados e cálculos próprios, com referência de livro/página; não serão copiadas páginas ou ilustrações.
- Tema por conta: Escuro = Obsidiana e latão; Médio = Bosque noturno; Claro = Pergaminho e tinta.

## MVP para o primeiro teste

1. **Contas e papéis**
   - Cadastro, login e sair.
   - Papéis globais Admin, Mestre habilitado e Jogador; novas contas começam como Jogador.
   - Admin gerencia contas e atribui ou remove cargos globais. A conta admin inicial recebe senha somente na configuração inicial.
   - O cargo global libera criação de campanhas; papel Mestre/Jogador é configurado separadamente em cada campanha.

2. **Campanhas e elenco**
   - Conta com cargo global Mestre habilitado ou Admin cria campanhas e adiciona usuários cadastrados.
   - A mesma pessoa pode ser Mestre em uma campanha e Jogador em outra; cada campanha mantém ao menos um Mestre.
   - Jogador vê apenas campanhas das quais participa.
   - Mestre administra elenco, fichas e conteúdo compartilhado da própria campanha.
   - Admin pode consultar campanhas e mestres em toda a instalação.

3. **Área do jogador**
   - Lista de campanhas e de todos os personagens da conta.
   - Acesso direto à ficha de cada personagem dentro da campanha correspondente.
   - Preferência de tema salva por conta, com controle Escuro / Médio / Claro.

4. **Criação da ficha do zero**
   - Assistente passo a passo para personagem de nível 1, com nome, uma das 12 classes, um dos 16 antecedentes, uma das 10 espécies, idiomas e escolhas de proficiências/equipamento exigidas na criação.
   - Três métodos oficiais de valores de atributo: rolagem 4d6 descartando o menor em cada atributo, matriz padrão e compra de pontos.
   - No método de rolagem, gerar os seis resultados de uma vez e deixar o jogador distribuí-los entre os atributos antes de aplicar os ajustes do antecedente.
   - Mostrar cálculos derivados da ficha, como modificadores, bônus de proficiência e valores de combate, com a origem do cálculo.
   - Salvar rascunho, concluir e voltar para editar escolhas.
   - A ficha inicial tem Resumo, Atributos e perícias, Combate, Magias, Equipamento e Anotações privadas. A lista pesquisável de todo o conteúdo de magias fica para fase posterior.

5. **Sessões e conteúdo da campanha**
   - Mestre inicia e encerra sessão; guardar horário, duração e estado.
   - Linha do tempo simples com entradas manuais de nota, XP concedido e encontro/monstro mencionado.
   - Mestre publica texto e imagem para os jogadores da campanha.
   - Anotações privadas de personagem ficam visíveis apenas ao próprio jogador.

6. **Entrega de teste**
   - Aplicação em execução no servidor, acessível inicialmente por túnel SSH privado.
   - Lista manual de cenários para validar cadastro, papéis, campanha, ficha, tema e sessão.
   - Nenhuma exposição pública do serviço antes de validar acesso e VPN.

## Depois do MVP

1. Busca completa de magias e catálogo de monstros com filtros e detalhes; o Manual dos Monstros precisa de OCR e validação visual.
2. Avanço de nível, subclasses, multiclasse, escolhas e recursos de classe, preparação de magias e acompanhamento automático de XP.
3. Rolagens com animação 3D e resultado sincronizado entre participantes; avaliar DiceBox e alternativas quando a stack e o desempenho em celular estiverem validados.
4. Combate e iniciativa completos, construtor de encontros, fichas de NPCs e automações de campanha.
5. Ferramentas do mestre baseadas no Livro do Mestre: preparação de aventuras, tesouros, itens mágicos, Bastions e referências de campanha.
6. Notificações, exportação e backups para jogadores e mestres.

## Referência inicial de regras

A criação de personagem de nível 1 está no capítulo 2 do Livro do Jogador 2024, a partir da página impressa 33 (PDF p. 37): classe, origem, atributos, alinhamento e detalhes. Os três métodos de atributos estão na p. 38 (PDF p. 42): matriz 15/14/13/12/10/8, rolagem de 4d6 mantendo os três maiores seis vezes, e compra de pontos com 27 pontos. Origens ocupam as pp. 178–185 e espécies as pp. 186–197. O modelo registra regra, versão e página de referência sem reproduzir o texto.
