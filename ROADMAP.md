# Roadmap RPJOAO

O [roadmap visual](https://jonfrancis.github.io/RPJOAO/) apresenta o quadro de [docs/roadmap.json](docs/roadmap.json). A página atualiza após publicar o JSON no GitHub Pages. A versão consolidada está implantada e saudável; falta a validação manual do usuário.

## Estados

- **Concluído** — implementação e verificações internas terminaram.
- **Em andamento** — correção identificada ainda está sendo feita.
- **Revisão interna** — revisão técnica/visual ativa.
- **Aguardando João** — pronto para teste ou decisão do usuário.
- **Planejado** — fase posterior.
- **Bloqueado** — falta decisão ou dependência.

## MVP em validação

- Cargos globais Admin/Mestre habilitado/Jogador e papéis Mestre/Jogador por campanha; revisão especializada aprovada, validação manual de promoção, rebaixamento e revogação pendente.
- Sistema registrado em cada campanha; D&D 2024 é o único habilitado.
- Fichas: criação guiada do zero, inclusão de personagem existente e remoções autorizadas.
- Design A “Mesa de aventura”: HTMLs aprovados portados fielmente para login/cadastro, dashboard e ficha; cabeçalho, escala tipográfica, temas, papéis e ações reais preservados. Cookie seguro de sessão corrigido para o proxy Tailscale; build Compose e serviço passaram; re-teste manual do login pendente.
- Sessão, cronômetro, histórico, imagem/texto e rolagens animadas. Cursor assinado, replay em ordem e privacidade passaram pela revisão especializada; teste manual está pendente.
- Magias por classe/origem, uso, espaços/recursos e descansos passaram pela revisão especializada; teste manual pendente. **Dados incompletos:** `detailsStatus: draft`, 38 entradas `reviewNeeded`.
- Caderno por personagem, modo livro/cards, compartilhar caderno ou página e revogar passaram por revisão especializada; teste manual pendente.
- Limitações: escolha genérica de ferramenta de antecedente não persiste o ID, então Habilidoso não consegue cruzar a escolha exata; o PDF do Manual dos Monstros é image-only e ainda não foi auditado. Só D&D 2024 está habilitado.
- README, escopo e roteiro manual atualizados.

O juiz de fidelidade aprovou os ports de login/cadastro, dashboard e ficha. O cookie seguro de sessão atrás do proxy Tailscale foi corrigido; o build Compose passou e a API respondeu saudável. Re-teste manual do login e revisão visual pelo usuário continuam pendentes. Siga o [checklist de validação manual](docs/manual-test-checklist.md).

## Depois do MVP

1. Concluir revisão das 38 entradas sinalizadas e detalhes do catálogo; adicionar busca geral.
2. Habilitar outros sistemas com ficha e regras próprias.
3. Avanço de nível, subclasses, multiclasse e recursos ainda não cobertos.
4. Catálogo de monstros, encontros, NPCs e ferramentas ampliadas do Mestre. O PDF do Manual dos Monstros é image-only e ainda não foi auditado.
5. Notificações, exportação e backups com recuperação.

Mantenha [docs/roadmap.json](docs/roadmap.json) alinhado. A página visual muda depois que o JSON atualizado for publicado.
