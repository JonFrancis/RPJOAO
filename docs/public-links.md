# Links mutáveis do painel do servidor

O painel do servidor busca `docs/public-links.json` na branch `main` do RPJOAO. Para adicionar ou trocar um endereço, edite esse arquivo e publique a alteração em `main`; o painel consulta a lista automaticamente.

Cada entrada deve ter:

- `id`: identificador único com letras, números e hífens.
- `title`: nome mostrado no cartão.
- `description`: descrição curta, com até 180 caracteres.
- `url`: endereço público HTTPS.

Exemplo de uma entrada:

```json
{
  "id": "rpjoao",
  "title": "RPJOAO",
  "description": "Campanhas, fichas e mesa ao vivo",
  "url": "https://rpjoao.example.ts.net"
}
```

O painel ignora endereços que não usam HTTPS e mostra os títulos e descrições como texto. O limite é de 30 links. O arquivo começa vazio porque nenhum endereço público foi ativado ainda. Não coloque links privados, segredos, tokens ou endereços internos nesse arquivo: ele é público no GitHub.
