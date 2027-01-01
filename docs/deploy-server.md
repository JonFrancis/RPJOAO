# Deploy seguro no Ubuntu Server

Este fluxo publica uma release já revisada na instância privada do Ubuntu Server. O script não configura Funnel, Cloudflare, ngrok, encaminhamento de porta nem qualquer acesso público.

## O que o script protege

- Só aceita um SHA completo que corresponda ao checkout local e esteja apontado por uma tag SemVer.
- Verifica que os arquivos de execução em api/, web/, Dockerfile e compose.yaml não tenham mudanças locais.
- Confirma que /srv/storage é o ext4 existente no disco ST1000LM048-2E71, UUID c36d5da7-6a1d-45e3-96fc-dbf3fdf02cc2.
- Examina a configuração efetiva do Docker Compose e os mounts do container sem imprimir valores de .env. Os caminhos de origem de /app/uploads e /app/data precisam coincidir com o runtime e permanecer em /srv/storage/RPJOAO/uploads e /srv/storage/RPJOAO/data.
- Exige .env com permissão restrita ao proprietário e verifica a saúde atual do PostgreSQL e da API, exceto no rollback explicitamente pedido.
- Calcula o espaço necessário incluindo banco, uploads e o catálogo/dados de regras persistidos.
- Cria backups de banco, uploads e dados de regras em uma pasta privada sob /srv/storage/RPJOAO/backups, cada arquivo com permissão 600.
- Atualiza somente o serviço api; não remove volumes, arquivos de upload, dados de regras, configurações ou rotas.

Os dados em /app/data são montados de /srv/storage/RPJOAO/data. Eles precisam acompanhar o banco e os uploads nas cópias de backup e recuperação.

O backend executa as migrations ao iniciar. Antes de migrar, pare as sessões, mantenha o backup externo atualizado e confira que a release anterior continua disponível para rollback.

## Preparar a release

No Ubuntu Server, entre no checkout do SHA revisado e tagueado:

    git switch --detach v0.2.7
    SHA="$(git rev-parse HEAD)"
    ./scripts/deploy-server.sh --expected-sha "$SHA" --dry-run

O modo padrão é somente leitura. Ele não cria arquivos, reinicia containers nem altera rotas de rede.

## Criar e verificar o backup externo

Antes da janela de backup e deploy, avise a mesa e suspenda todo uso que grave dados. Ninguém deve alterar contas, campanhas, fichas, cadernos ou enviar imagens enquanto o banco, uploads e dados de regras são copiados e a API é atualizada. Então gere os arquivos locais:

    ./scripts/deploy-server.sh --expected-sha "$SHA" --backup-only

O comando informa uma pasta com cinco arquivos: dump SQL comprimido, arquivo de uploads, arquivo dos dados de regras, manifesto e SHA256SUMS. A pasta recebe um nome de release + timestamp UTC. O script reserva primeiro uma pasta temporária exclusiva e publica a pasta final com renomeação atômica. Se a pasta final ou a temporária já existir, ele falha sem sobrescrever. Uma pasta .building deixada por interrupção também bloqueia aquele nome; inspecione-a antes de qualquer remoção manual.

Copie a pasta inteira por um canal seguro para um destino fora do servidor escolhido pelo proprietário. No destino externo, rode sha256sum -c SHA256SUMS dentro da pasta copiada. Confirme que os checksums passam e guarde a pasta completa.

O backup local não substitui a cópia fora do servidor. A tarefa atual não tem um destino externo autorizado ou verificado; por isso, este passo continua obrigatório antes de qualquer deploy.

## Aplicar a release

Somente depois de validar a cópia externa, use o timestamp UTC e a tag devolvidos por --backup-only:

    ./scripts/deploy-server.sh --expected-sha "$SHA" --apply --backup-set 20261230T184842Z --offsite-backup-verified

--offsite-backup-verified é uma confirmação manual do operador; o script não consegue inspecionar o destino externo. Antes de reiniciar a API, ele verifica novamente os arquivos locais e seus checksums, depois cria outro conjunto local do banco, uploads e dados de regras. Em seguida, executa docker compose up -d --build --no-deps api, sem iniciar ou recriar o banco por dependência, e aguarda o health check em 127.0.0.1:28766/api/health.

Não use docker compose down -v, não apague rpjoao_pgdata e não remova /srv/storage/RPJOAO/uploads ou /srv/storage/RPJOAO/data.

## Verificação e rollback

Depois do health check, abra a URL privada do Tailscale e valide login, campanha, ficha, painel ao vivo, rolagens SSE, imagens e dados de regras. O deploy não muda a URL nem a exposição de rede.

Se a nova API não ficar saudável, o PostgreSQL continuar healthy e a causa for código, volte para a última tag estável usando o conjunto externo verificado criado antes do deploy. O modo --rollback ignora apenas o health check da API que falhou; ainda exige PostgreSQL healthy, mounts certos, disco correto, backup íntegro e confirmação externa. Exemplo:

    git switch --detach v0.2.6
    SHA="$(git rev-parse HEAD)"
    ./scripts/deploy-server.sh --expected-sha "$SHA" --apply --rollback --backup-release v0.2.7 --backup-set 20261230T184842Z --offsite-backup-verified

Use a tag e o timestamp reais do deploy que falhou. O rollback normal é de código e não reverte o banco nem os arquivos persistidos. Migrations aditivas permanecem no PostgreSQL.

A recuperação completa exige arquivos do mesmo conjunto: dump do banco, uploads.tar.gz e rules-data.tar.gz. O último corresponde a /srv/storage/RPJOAO/data; não o omita ao reconstruir o servidor. Restaurar banco ou extrair arquivos sobre os diretórios ativos é uma recuperação de dados separada, com parada da API, validação de checksums e plano próprio. Não execute isso como parte do rollback rotineiro. Se o banco estiver unhealthy ou os checksums falharem, pare antes de alterar dados.

## Fora deste fluxo

Publicar o RPJOAO para amigos requer uma etapa separada de exposição. Nenhuma rota pública foi configurada. Siga todos os gates listados em [public-access-plan.md](public-access-plan.md) antes de ativar o sidecar. A validação privada do deploy não substitui o teste de IP encaminhado, limites de login, origens/cookies seguros, SSE sem buffering, imagens e isolamento de rede fora do tailnet.

O conjunto externo de backup contém banco, uploads e dados de regras, mas exclui `.env` e credenciais do Tailscale. Mantenha `SESSION_SECRET`, `POSTGRES_PASSWORD` e a credencial do sidecar num cofre externo controlado pelo proprietário. Na recuperação, restaure esses valores sem registrá-los no repositório; crie `.env` com permissão de leitura/escrita apenas do proprietário (`chmod 600 .env`) antes de iniciar a API. Se a credencial do sidecar tiver sido revogada ou perdida, emita uma nova no painel Tailscale em vez de copiar segredos para o conjunto de backup.
