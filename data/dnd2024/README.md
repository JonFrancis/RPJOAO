# Dados de regras locais

O catálogo `player-options.json` não é distribuído. Cada instalação pode adicionar dados próprios ou material cuja licença autorize redistribuição.

A API lê o caminho definido em `RULE_OPTIONS_PATH` (no container, por padrão, `/app/data/dnd2024/player-options.json`). Os campos esperados estão em [docs/api-contract.md](../../docs/api-contract.md). Sem o arquivo, o portal inicia com catálogo vazio e o restante da aplicação continua disponível.

Não adicione PDFs ou catálogos de livros sem permissão.
