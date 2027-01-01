# Roadmap RPJOAO

O [roadmap visual](https://jonfrancis.github.io/RPJOAO/) apresenta o quadro de [docs/roadmap.json](docs/roadmap.json). A página atualiza após publicar o JSON no GitHub Pages. A candidata v0.2.7 está integrada, testada e revisada. A aba Links da mesa do server-panel foi implantada em 2027-01-01 e está saudável: overview e HTML retornam HTTP 200, o JSON público em main responde 200 com `links: []`, e a Jornada aparece. O card RPJOAO ainda não existe; o Funnel segue OFF e a instância RPJOAO continua privada na v0.2.6 enquanto o backup externo não for verificado.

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
- Caderno por personagem em modos livro/cards, painel de compartilhamento em drawer, compartilhamento por caderno ou página, revogação e exclusão de cartões. Arrasto e setas reorganizam a grade; swaps são atômicos e a sequência de oito cartões → nono cartão e troca posterior passou pela revisão independente em 350 px.
- Limitações de dados: escolha genérica de ferramenta não persiste o ID para Habilidoso; o PDF do Manual dos Monstros é image-only e não foi auditado. Só D&D 2024 está habilitado.
- README, escopo, roteiro manual, procedimento de deploy e plano de acesso público estão documentados.

Os juízes de API, mecânica, sessão, caderno e infraestrutura pública aprovaram esta rodada. A API passou 53/53 testes, a web 30/30, TypeScript e build Vite passaram; Compose foi validado nos perfis normal e público, e a imagem candidata foi construída sem iniciar serviço. O lint terminou sem erros, com 28 avisos React já conhecidos. A revisão interna está concluída; o teste manual do usuário continua pendente porque a instância ao vivo ainda está na v0.2.6. O deploy privado aguarda uma cópia de backup verificada fora do servidor. Siga o [checklist de validação manual](docs/manual-test-checklist.md) após a atualização.

## Depois do MVP

1. Revisar as 38 entradas sinalizadas e os detalhes mecânicos antes de declarar o catálogo de magias auditado; depois, adicionar busca geral.
2. Habilitar outros sistemas com ficha e regras próprias.
3. Avanço de nível, subclasses, multiclasse e recursos ainda não cobertos.
4. Catálogo de monstros, encontros, NPCs e ferramentas ampliadas do Mestre.
5. Notificações, exportação e backups com recuperação.

O plano escolhido usa um nó Tailscale Funnel gratuito e isolado; os amigos abrem o link no navegador sem instalar Tailscale. O recurso está em beta e tem limites de largura de banda. A aba Links do server-panel está ativa com Jornada e lista vazia; RPJOAO ainda não tem card público e o Funnel continua OFF. A exposição permanece bloqueada até backup externo verificado, deploy e teste privados, troca do PIN, política/tag e chave do sidecar e testes externos. Depois que os gates passarem, o link será publicado em `docs/public-links.json`; o painel o atualiza a cada 60 segundos. Veja [docs/public-access-plan.md](docs/public-access-plan.md).

Mantenha [docs/roadmap.json](docs/roadmap.json) alinhado. A página visual muda depois que o JSON atualizado for publicado.
