# RPJOAO

**Portal open source para campanhas, fichas e sessões de RPG.**

RPJOAO reúne contas, campanhas, personagens e informações compartilhadas pela mesa em uma aplicação web em português. O primeiro sistema disponível é D&D 2024 (5.5e); cada campanha registra o sistema utilizado.

> Projeto independente, sem afiliação ou endosso da Wizards of the Coast.

## Estado atual

A versão consolidada está implantada no servidor e o serviço está saudável. Os fluxos passaram por revisão especializada; a validação manual do usuário ainda está pendente.

- Cadastro, login, administração de contas e papéis globais. Mestre/Jogador é independente em cada campanha.
- Sistema por campanha; só D&D 2024 está habilitado. Outros sistemas ainda não têm regras/catálogos prontos.
- Ficha com layout aprovado “Mesa de aventura”, navegação lateral, painel real da mesa ao vivo e atalhos móveis para Campanhas/Mesa. Design e atualização de acesso passaram por revisão especializada; teste manual ainda pendente.
- Assistente de personagem do zero, inclusão de personagem existente e remoções autorizadas. A campanha valida atributos mínimos em todos os métodos; PV levam CON em conta.
- Sessões, cronômetro, histórico, publicações de texto/imagem com descrição obrigatória e rolagens animadas sincronizadas. Autores do histórico aparecem por nome e o contador ocioso começa em `00:00:00`.
- Rolagens com cursor assinado e replay ordenado; as públicas são visíveis à mesa e as privadas somente ao Mestre. Segurança e replay passaram por revisão especializada.
- Escolha de truques/magias por classe/origem, uso, espaços/recursos, descanso e gerenciamento do preparo de acordo com as regras da classe.
- Caderno separado por personagem, em livro ou cards, com compartilhar/revogar acesso, excluir cartões e cancelar leituras autenticadas ao sair da página.

### Dados de magia incompletos

O fluxo de magia e descanso passou por revisão especializada e aguarda teste manual. O catálogo segue incompleto: em `data/dnd2024/spells.json`, `detailsStatus` é `draft` e 38 entradas têm `reviewNeeded`; não trate detalhes ou cobertura como auditoria completa dos livros.

Pendências do QA: controles manuais de PV atuais/temporários, testes contra a morte e condições; pausa de sessão; remoção de participantes; exclusão de cenas compartilhadas. Limitações conhecidas: o identificador da escolha genérica de ferramenta de antecedente não é armazenado, então Habilidoso não pode validar aquela escolha exata. O PDF do Manual dos Monstros é composto por imagens e ainda não foi auditado; não há catálogo de monstros revisado. Só D&D 2024 está habilitado.

Consulte o [escopo do MVP](docs/mvp-scope.md), o [roteiro manual](docs/manual-test-checklist.md), o [roadmap](ROADMAP.md) e o [roadmap visual](https://jonfrancis.github.io/RPJOAO/).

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

A porta fica local por padrão. Para hospedar em rede, use HTTPS por proxy reverso e configure `APP_ORIGIN`, `COOKIE_SECURE` e a publicação da porta.

## Regras e arquivos

O repositório inclui o código, não os PDFs ou catálogos derivados dos livros comerciais. O SRD 5.2.1 oficial cobre parte das regras de 2024/5.5e sob CC BY 4.0: [SRD 5.2.1](https://www.dndbeyond.com/srd) e [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Essa licença não inclui automaticamente os livros integrais.

Não publique PDFs, senhas, uploads, banco de dados, `.env` ou dados sem licença adequada.

## Desenvolvimento e licença

Stack: Node.js 22, Express, PostgreSQL, React, TypeScript e Vite. Os testes da API podem ser executados com `npm test` na pasta `api`. Use `docker compose logs -f api` para logs. Leia [docs/release-process.md](docs/release-process.md) antes de publicar; cada estado estável de `main` deve ter tag e GitHub Release.

O código é distribuído sob [MIT](LICENSE). Conteúdo de regras, imagens, dados locais e dependências mantêm suas licenças próprias.
