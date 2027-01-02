# RPJOAO

**Portal open source para campanhas, fichas e sessões de RPG.**

RPJOAO reúne contas, campanhas, personagens e informações compartilhadas pela mesa em uma aplicação web em português. O primeiro sistema disponível é D&D 2024 (5.5e); cada campanha registra o sistema utilizado.

> Projeto independente, sem afiliação ou endosso da Wizards of the Coast.

## Estado atual

A release v0.2.10 reúne ajustes de apresentação encontrados na Rodada 5 de QA: unidade de deslocamento, nomes de salvaguardas, observações de equipamento, nome da Recuperação Arcana, pill de rolagens, opções do pacote do Sábio, contadores de magias e quebra do título no login. O build TypeScript/Vite passou e os 30 testes existentes da web passaram. A revisão visual desta candidata e a validação manual ainda estão pendentes; o acesso público permanece desligado.

- Cadastro, login, administração de contas e papéis globais. Mestre/Jogador é independente em cada campanha.
- Sistema por campanha; só D&D 2024 está habilitado. Outros sistemas ainda não têm regras/catálogos prontos.
- Ficha com layout aprovado “Mesa de aventura”, navegação lateral, painel real da mesa ao vivo e atalhos móveis para Campanhas/Mesa. Design e atualização de acesso passaram por revisão especializada; teste manual ainda pendente.
- Assistente de personagem do zero, inclusão de personagem existente e remoções autorizadas. A campanha valida atributos mínimos em todos os métodos; PV levam CON em conta.
- Sessões com pausa/retomada, cronômetro, histórico, remoção de participantes e publicações de texto/imagem com descrição obrigatória. Rolagens animadas sincronizam para a mesa e o histórico exibe os autores por nome.
- Rolagens com cursor assinado e replay ordenado; as públicas são visíveis à mesa e as privadas somente ao Mestre. Segurança e replay passaram por revisão especializada.
- Escolha de truques/magias por classe/origem, uso, espaços/recursos, descanso e gerenciamento do preparo de acordo com as regras da classe.
- Caderno por personagem em modo livro ou quadro de cards; cartões podem ser reorganizados por arrasto/setas, e páginas ou cadernos podem ser compartilhados e revogados.
- A tela Conta permite trocar a própria senha/PIN (mínimo de 4 caracteres) e encerra as sessões antigas.
- Combate com PV atuais e temporários, condições, exaustão, testes contra a morte e estado de personagem. O Mestre pode remover participantes e excluir cenas compartilhadas.

### Cobertura e validação

Os fluxos de magia, descanso, combate, sessão e moderação passaram por revisão especializada e verificações automatizadas. A validação manual na instância servida ainda está pendente. O catálogo de magias continua incompleto: em `data/dnd2024/spells.json`, `detailsStatus` é `draft` e 38 entradas têm `reviewNeeded`; isso não representa uma auditoria completa dos livros.

Limitações conhecidas: o identificador da escolha genérica de ferramenta de antecedente não é armazenado, então Habilidoso não pode validar aquela escolha exata. O PDF do Manual dos Monstros é composto por imagens e ainda não foi auditado; não há catálogo de monstros revisado. Só D&D 2024 está habilitado.

Consulte o [escopo do MVP](docs/mvp-scope.md), o [roteiro manual](docs/manual-test-checklist.md), o [roadmap](ROADMAP.md), o [plano de acesso público](docs/public-access-plan.md) e o [roadmap visual](https://jonfrancis.github.io/RPJOAO/).

## Permissões

| Cargo global | Permissão |
| --- | --- |
| Admin | Gerencia contas, consulta campanhas e pode criar campanhas. |
| Mestre habilitado | Pode criar campanhas. |
| Jogador | Não pode criar campanhas pelo cargo global. |

Dentro de cada campanha, o papel Mestre/Jogador é independente. Novos cadastros começam como Jogador. A conta inicial `admin` não tem senha padrão; defina-a na configuração inicial. Senhas podem ser texto ou PIN com 4 a 256 caracteres.

## Instalação

Requisitos: Docker Engine e Docker Compose v2.

1. Clone o repositório e entre na pasta.
2. Copie `.env.example` para `.env`.
3. Defina valores aleatórios para `POSTGRES_PASSWORD` e `SESSION_SECRET`.
4. Adicione um catálogo autorizado a `data/dnd2024/player-options.json`; veja [docs/api-contract.md](docs/api-contract.md). Catálogo não é distribuído no GitHub.
5. Execute `docker compose up --build -d`.
6. Abra `http://127.0.0.1:28766`.

A porta fica local por padrão. Para publicar a instância deste projeto, siga o [plano de acesso público](docs/public-access-plan.md); não exponha a porta da API diretamente no roteador.

## Regras e arquivos

O repositório inclui o código, não os PDFs ou catálogos derivados dos livros comerciais. O SRD 5.2.1 oficial cobre parte das regras de 2024/5.5e sob CC BY 4.0: [SRD 5.2.1](https://www.dndbeyond.com/srd) e [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Essa licença não inclui automaticamente os livros integrais.

Não publique PDFs, senhas, uploads, banco de dados, `.env` ou dados sem licença adequada.

## Desenvolvimento e licença

Stack: Node.js 22, Express, PostgreSQL, React, TypeScript e Vite. Os testes da API podem ser executados com `npm test` na pasta `api`. Use `docker compose logs -f api` para logs. Leia [docs/release-process.md](docs/release-process.md) antes de publicar; cada estado estável de `main` deve ter tag e GitHub Release.

O código é distribuído sob [MIT](LICENSE). Conteúdo de regras, imagens, dados locais e dependências mantêm suas licenças próprias.
