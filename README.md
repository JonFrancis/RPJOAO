# RPJOAO

**Portal open source para campanhas, fichas e sessões de RPG.**

RPJOAO reúne contas, campanhas, personagens e informações compartilhadas pela mesa em uma aplicação web em português. O MVP começa com foco em D&D 2024 (5.5e); os dados de regras são configuráveis por instalação.

> Projeto independente, sem afiliação ou endosso da Wizards of the Coast.

## O que já existe

- Cadastro, login e configuração inicial da conta admin.
- Cargos globais Admin, Mestre habilitado e Jogador; o Admin pode gerenciar contas.
- Papéis próprios por campanha: uma pessoa pode ser Mestre em uma e Jogador em outra.
- Campanhas, elenco, área de personagens e assistente de ficha de nível 1.
- Três temas selecionáveis por ícones de sol, meia-lua e lua cheia.
- Sessões com início/término, eventos e publicações de texto ou imagem para a mesa.

O MVP continua em validação. Consulte o [roadmap em Markdown](ROADMAP.md) e o [roadmap visual](https://jonfrancis.github.io/RPJOAO/).

## Permissões

| Cargo global | Permissão |
| --- | --- |
| Admin | Gerencia contas, consulta todas as campanhas e pode criar campanhas. |
| Mestre habilitado | Pode criar campanhas. |
| Jogador | Não pode criar campanhas pelo cargo global. |

Dentro da campanha, o papel Mestre/Jogador é independente. Novos cadastros começam como Jogador. A conta inicial `admin` não tem senha padrão; defina-a na configuração inicial do app. Uma senha pode ser texto ou PIN; são aceitos 4 a 256 caracteres, sem exigência de combinação de letras, números ou símbolos.

## Instalação

Requisitos: Docker Engine e Docker Compose v2.

1. Clone o repositório e entre na pasta.
2. Copie `.env.example` para `.env`.
3. Defina valores aleatórios para `POSTGRES_PASSWORD` e `SESSION_SECRET`.
4. Para preencher o assistente de ficha, adicione um catálogo autorizado em `data/dnd2024/player-options.json`. O formato está descrito em [docs/api-contract.md](docs/api-contract.md); o catálogo não é distribuído no GitHub.
5. Execute `docker compose up --build -d`.
6. Abra `http://127.0.0.1:28766`.

A porta fica local por padrão. Para hospedar em rede, use HTTPS por proxy reverso e configure `APP_ORIGIN`, `COOKIE_SECURE` e a publicação da porta para sua infraestrutura.

## Regras e arquivos

O repositório inclui o código, não os PDFs nem catálogos derivados dos livros comerciais. Sem catálogo de regras, o portal inicia, mas as opções do assistente de personagem ficam vazias.

O SRD 5.2.1 oficial cobre parte das regras de 2024/5.5e e é disponibilizado sob CC BY 4.0, que exige atribuição: [SRD 5.2.1](https://www.dndbeyond.com/srd) e [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Essa licença não inclui automaticamente o conteúdo integral dos livros.

Não publique PDFs, senhas, uploads, banco de dados, `.env` ou dados sem licença adequada.

## Desenvolvimento

Stack: Node.js 22, Express, PostgreSQL, React, TypeScript e Vite. Use `docker compose logs -f api` para logs. Uploads persistem no caminho `UPLOADS_HOST_PATH`; o banco usa volume Docker.

Leia [docs/release-process.md](docs/release-process.md) antes de publicar. Cada estado estável de `main` deve ter tag e GitHub Release.

## Licença

O código é distribuído sob [MIT](LICENSE). Conteúdo de regras, imagens, dados locais e dependências mantêm as licenças próprias.
