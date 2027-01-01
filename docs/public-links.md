# Links mutáveis do painel do servidor

O painel do servidor busca `docs/public-links.json` na branch `main` do RPJOAO. Para adicionar ou trocar um endereço, edite esse arquivo e publique a alteração em `main`; o painel consulta a lista automaticamente.

O arquivo tem `schemaVersion: 1`, `updatedAt` em UTC e uma lista `links`. Cada entrada deve ter:

- `id`: identificador único com letras, números e hífens.
- `title`: nome mostrado no cartão, com até 80 caracteres.
- `description`: descrição curta, com até 180 caracteres.
- `url`: endereço público HTTPS.

Exemplo de arquivo:

```json
{
  "schemaVersion": 1,
  "updatedAt": "2027-01-01T00:00:00Z",
  "links": [
    {
      "id": "rpjoao",
      "title": "RPJOAO",
      "description": "Campanhas, fichas e mesa ao vivo",
      "url": "https://rpjoao.example.ts.net"
    }
  ]
}
```

O painel ignora endereços que não usam HTTPS e mostra os títulos e descrições como texto. O limite é de 30 links. O arquivo começa vazio porque nenhum endereço público foi ativado ainda. Não coloque links privados, segredos, tokens ou endereços internos nesse arquivo: ele é público no GitHub.
