# Roadmap RPJOAO

O [roadmap visual](https://jonfrancis.github.io/RPJOAO/) apresenta o quadro de [docs/roadmap.json](docs/roadmap.json). A página atualiza após publicar o JSON no GitHub Pages. A release v0.2.7 reúne as correções revisadas; a instância continua privada na versão anterior até existir um backup verificado fora do servidor.

## Estados

- **Concluído** — implementação e verificações internas terminaram.
- **Em andamento** — correção identificada ainda está sendo feita.
- **Revisão interna** — revisão técnica/visual ativa.
- **Aguardando João** — pronto para teste ou decisão do usuário.
- **Planejado** — fase posterior.
- **Bloqueado** — falta decisão ou dependência.

## MVP em validação

- Cargos globais Admin/Mestre habilitado/Jogador e papéis Mestre/Jogador por campanha. Admin gerencia contas; Admin e Mestre habilitado podem criar campanhas.
- Sistema registrado em cada campanha; D&D 2024 é o único habilitado.
- Fichas: criação guiada do zero, inclusão de personagem existente e remoções autorizadas. Método padrão selecionado ao abrir; mínimo da campanha validado em todos os métodos e na importação; PV incluem Constituição no nível 1 e nos níveis seguintes.
- Design A “Mesa de aventura”: HTMLs aprovados portados para login/cadastro, dashboard e ficha. Cabeçalho, escala tipográfica, temas, papéis e ações reais foram preservados.
- Sessão, pausa/retomada, cronômetro, histórico, remoção de participantes, texto/imagem com descrição e exclusão de cenas compartilhadas. Rolagens públicas sincronizadas e rolagens privadas restritas ao Mestre.
- Combate com PV atuais e temporários, condições, exaustão, testes contra a morte, estabilização e proteção para estado morto.
- Magias por classe/origem, uso, espaços/recursos e descansos passaram por revisão especializada. O catálogo segue incompleto: `detailsStatus: draft`, com 38 entradas `reviewNeeded`.
- Caderno por personagem em modos livro/cards, compartilhamento por caderno ou página, revogação e exclusão de cartões. Arrasto e setas reorganizam a grade cheia; swaps são atômicos e passaram pela revisão independente.
- Limitações de dados: escolha genérica de ferramenta não persiste o ID para Habilidoso; o PDF do Manual dos Monstros é image-only e não foi auditado. Só D&D 2024 está habilitado.
- README, escopo, roteiro manual, procedimento de deploy e plano de acesso público estão documentados.

Os juízes de API, mecânica, sessão e deploy revisaram as mudanças. Os testes automatizados da API passaram; a verificação final de cartões e a validação manual na instância ainda estão pendentes. O deploy privado espera uma cópia de backup verificada fora do servidor. Siga o [checklist de validação manual](docs/manual-test-checklist.md) após a atualização.

## Depois do MVP

1. Revisar as 38 entradas sinalizadas e os detalhes mecânicos antes de declarar o catálogo de magias auditado; depois, adicionar busca geral.
2. Habilitar outros sistemas com ficha e regras próprias.
3. Avanço de nível, subclasses, multiclasse e recursos ainda não cobertos.
4. Catálogo de monstros, encontros, NPCs e ferramentas ampliadas do Mestre.
5. Notificações, exportação e backups com recuperação.

O acesso público gratuito usa um nó Tailscale Funnel isolado no plano preparado em [docs/public-access-plan.md](docs/public-access-plan.md). Ele continua bloqueado até o backup externo verificado, a troca do PIN administrativo e a validação privada.

Mantenha [docs/roadmap.json](docs/roadmap.json) alinhado. A página visual muda depois que o JSON atualizado for publicado.
