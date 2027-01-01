# Releases e recuperação

Cada versão estável publicada em `main` recebe uma tag Git e uma GitHub Release. Isso cria um ponto nomeado para revisão e recuperação.

## Publicar

1. Revise o que entrará em `main` e atualize o roadmap.
2. Execute as verificações relevantes e confirme que a aplicação está saudável.
3. Use SemVer; durante o MVP, use `0.x.y`. A primeira versão pública é `v0.1.0`.
4. Crie uma tag anotada e uma GitHub Release com resumo, correções e limitações.
5. Confira que a release aponta para o commit revisado de `main`.
6. Para atualizar o Ubuntu Server, siga o [deploy seguro](deploy-server.md): dry run, backup local, copia externa verificada, aplicação explícita e health check.

Não sobrescreva tags nem force push em `main`; mudanças posteriores recebem commit e release novos.

## Recuperar

Investigue uma tag em checkout/branch separado. Para restaurar o serviço, volte o código ao estado da release e publique uma nova release corretiva, preservando o histórico de `main`. Não reverta banco, uploads ou segredos junto com o código.

## Checklist

- [ ] `.env`, PDFs, catálogo privado e uploads não estão versionados.
- [ ] Verificações relevantes passaram e o serviço responde com saúde.
- [ ] Tag e GitHub Release apontam para o commit correto.
- [ ] Roadmap lista o que terminou e o próximo passo.
