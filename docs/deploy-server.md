# Deploy seguro no Ubuntu Server

Este fluxo publica uma release já revisada na instância privada do Ubuntu Server. O script não configura Funnel, Cloudflare, ngrok, encaminhamento de porta nem qualquer acesso público.

## O que o script protege

- Só aceita um SHA completo que corresponda ao checkout local e esteja apontado por uma tag SemVer.
- Verifica que os arquivos de execução em api/, web/, Dockerfile e compose.yaml não tenham mudanças locais.
- Confirma que /srv/storage é o ext4 existente no disco ST1000LM048-2E71, UUID c36d5da7-6a1d-45e3-96fc-dbf3fdf02cc2.
- Examina a configuração efetiva do Docker Compose e os mounts do container sem imprimir valores de .env. Os caminhos de origem de /app/uploads e /app/data precisam coincidir com o runtime e permanecer em /srv/storage/RPJOAO/uploads e /srv/storage/RPJOAO/data.
- Confere a topologia de borda na configuração efetiva: API em default+edge com IP 172.24.0.2, banco somente em default, subnet edge 172.24.0.0/29, e sidecar/relay no perfil opt-in public sem portas publicadas; o relay precisa compartilhar o namespace do sidecar. Confirma que funnel.env é opcional e aparece somente no env_file resolvido de rpjoao-funnel, rejeita TS_AUTHKEY no .env da aplicação tanto com = quanto com :, e exige modos restritos no arquivo opcional.
- Exige .env com permissão restrita ao proprietário e verifica a saúde atual do PostgreSQL e da API, exceto no rollback explicitamente pedido.
- Calcula o espaço necessário incluindo banco, uploads e o catálogo/dados de regras persistidos.
- Cria backups de banco, uploads e dados de regras em uma pasta privada sob /srv/storage/RPJOAO/backups, cada arquivo com permissão 600.
- Recria somente o serviço api com o perfil public desligado; não inicia sidecar/relay nem remove volumes, arquivos de upload, dados de regras, configurações ou rotas.

Os dados em /app/data são montados de /srv/storage/RPJOAO/data. Eles precisam acompanhar o banco e os uploads nas cópias de backup e recuperação.

O backend executa as migrations ao iniciar. Antes de migrar, pare as sessões, mantenha o backup externo atualizado e confira que a release anterior continua disponível para rollback.

## Criar e verificar o backup externo

No checkout principal do Ubuntu Server, depois de fast-forward para a release aprovada e antes das mudanças públicas do `.env`, defina o SHA da release:

    SHA="$(git rev-parse HEAD)"

Antes da janela de backup e deploy, avise a mesa e suspenda todo uso que grave dados. Ninguém deve alterar contas, campanhas, fichas, cadernos ou enviar imagens enquanto o banco, uploads e dados de regras são copiados e a API é atualizada. Então gere os arquivos locais:

    ./scripts/deploy-server.sh --expected-sha "$SHA" --backup-only

O comando informa uma pasta com cinco arquivos: dump SQL comprimido, arquivo de uploads, arquivo dos dados de regras, manifesto e SHA256SUMS. A pasta recebe um nome de release + timestamp UTC. O script reserva primeiro uma pasta temporária exclusiva e publica a pasta final com renomeação atômica. Se a pasta final ou a temporária já existir, ele falha sem sobrescrever. Uma pasta .building deixada por interrupção também bloqueia aquele nome; inspecione-a antes de qualquer remoção manual.

Copie a pasta inteira por um canal seguro para um destino fora do servidor escolhido pelo proprietário. No destino externo, rode sha256sum -c SHA256SUMS dentro da pasta copiada. Confirme que os checksums passam e guarde a pasta completa.

O backup local não substitui a cópia fora do servidor. A tarefa atual não tem um destino externo autorizado ou verificado; por isso, este passo continua obrigatório antes de qualquer deploy.

## Preparar a release

No Ubuntu Server, use o checkout principal /home/jonfrancis/projects/Projetos Pessoais/RPJOAO, que contém o .env restrito do runtime. Não execute o script na worktree release-0.2.7 sem .env e não copie o arquivo para ela. Depois que o checkout principal estiver fast-forwardado para a tag revisada, confira que alterações locais do proprietário continuam preservadas e rode o script nesse checkout. Ele usa ROOT/.env; mantenha o arquivo em modo 600 e nunca execute git add .env.

    SHA="$(git rev-parse HEAD)"

O modo `--dry-run` é somente leitura. Execute-o depois de preparar os valores descritos abaixo; ele não cria arquivos, reinicia containers nem altera rotas de rede.

### Segredo isolado do Tailscale

A rede de borda e os serviços públicos são definidos no Compose, mas `rpjoao-funnel` e `rpjoao-funnel-relay` só iniciam com `--profile public`. O `docker compose up` normal mantém o caminho privado. O sidecar usa userspace, hostname `rpjoao-public`, estado em `/srv/storage/RPJOAO/tailscale` e IP fixo `172.24.0.3`; a API usa `172.24.0.2` na bridge dedicada. O banco não participa da edge. O relay usa o namespace do sidecar, escuta em `127.0.0.1:18080` e encaminha a `172.24.0.2:3000`, sem host port.

Se for preparar a autenticação do nó, crie o arquivo separado que só o serviço Tailscale lê:

    sudo install -d -m 700 /srv/storage/RPJOAO/secrets /srv/storage/RPJOAO/tailscale
    sudo install -m 600 /dev/null /srv/storage/RPJOAO/secrets/funnel.env
    sudoedit /srv/storage/RPJOAO/secrets/funnel.env
    sudo chmod 600 /srv/storage/RPJOAO/secrets/funnel.env

O formato da linha é `TS_AUTHKEY=<chave criada no painel Tailscale>`. Gere a chave associada somente a `tag:rpjoao-public`; mantenha o arquivo ausente ou restrito a modo 600. O arquivo é opcional no Compose, não entra em `.env`, Git, backup de dados ou comandos com segredo no histórico. O script falha se encontrar `TS_AUTHKEY` no `.env` principal ou se o arquivo opcional permitir leitura por grupo/outros.

O policy file Tailscale precisa atribuir `funnel` somente a `tag:rpjoao-public` e limitar `tagOwners`/ACL aos operadores pretendidos. Habilite MagicDNS e certificados HTTPS no painel. Não iniciar o perfil público durante a configuração do segredo. Depois do deploy e da validação privada, iniciar sidecar e relay com `--profile public`, mantendo Funnel desligado. A ativação pública ocorre somente depois da troca do PIN administrativo e da aprovação dos gates de publicação.

Antes do `--dry-run` e do `--apply`, editar somente as opções necessárias no `.env` restrito do checkout principal: `COOKIE_SECURE=true`; `APP_ORIGINS` com as origens HTTPS privada e pública exatas; `TRUST_PROXY_IPS` com `172.24.0.3` e o peer privado Serve já confirmado. Preservar `APP_ORIGIN` com a origem privada e `TRUST_PROXY_IP` com o peer privado confirmado durante a janela de rollback: v0.2.7 combina os campos legados com as listas, mas v0.2.6 lê somente `APP_ORIGIN` e `TRUST_PROXY_IP`. Não colocar IP de visitante, hostnames inteiros, curingas ou CIDRs em `TRUST_PROXY_IPS`. O script valida o `.env` sem imprimir valores.

Depois de configurar o `.env` e o arquivo isolado `funnel.env`, rode o dry-run:

    ./scripts/deploy-server.sh --expected-sha "$SHA" --dry-run

O dry-run confere a rede desejada e os arquivos de configuração, mas não inicia serviços. O `--apply` recria somente a API; o sidecar e o relay continuam desligados até o perfil público ser iniciado depois da validação privada.

## Aplicar a release

Somente depois de validar a cópia externa, use o timestamp UTC e a tag devolvidos por --backup-only:

    ./scripts/deploy-server.sh --expected-sha "$SHA" --apply --backup-set 20261230T184842Z --offsite-backup-verified

--offsite-backup-verified é uma confirmação manual do operador; o script não consegue inspecionar o destino externo. Antes de reiniciar a API, ele verifica novamente os arquivos locais e seus checksums, depois cria outro conjunto local do banco, uploads e dados de regras. Em seguida, executa docker compose up -d --build --no-deps api, sem iniciar o perfil public nem recriar o banco por dependência, e aguarda o health check em 127.0.0.1:28766/api/health. Essa recriação conecta a API à edge da configuração, mas não inicia o sidecar ou o relay.

Não use docker compose down -v, não apague rpjoao_pgdata e não remova /srv/storage/RPJOAO/uploads ou /srv/storage/RPJOAO/data.

## Verificação e rollback

Depois do health check, confirmar a rota privada Serve, abrir a URL privada do Tailscale e validar login, campanha, ficha, painel ao vivo, rolagens SSE, imagens e dados de regras. Verificar que a resposta de login contém Set-Cookie com a flag Secure usando um filtro local que reporte somente presente/ausente, sem imprimir nem guardar o valor do cookie. O perfil público continua desligado nessa etapa. Depois da validação privada, iniciar sidecar e relay com `sudo docker compose --profile public up -d rpjoao-funnel-relay`, mantendo Funnel OFF; confirmar que a API observa `172.24.0.3` como peer do sidecar e repetir o teste privado. Trocar o PIN administrativo antes de ativar Funnel. O deploy não publica a URL nem abre o site para a internet.

Se a nova API não ficar saudável, o PostgreSQL continuar healthy e a causa for código, desligue primeiro o Funnel dentro do sidecar com `sudo docker compose --profile public exec rpjoao-funnel tailscale funnel --bg --https=443 http://127.0.0.1:18080 off`; confira com `sudo docker compose --profile public exec rpjoao-funnel tailscale funnel status` enquanto ele ainda está ativo; depois pare os dois serviços com `sudo docker compose --profile public stop rpjoao-funnel-relay rpjoao-funnel` e confirme de fora que RPJOAO não está acessível. Só então volte para a última tag estável usando o conjunto externo verificado criado antes do deploy. Mantenha no .env APP_ORIGIN com a origem privada e TRUST_PROXY_IP com o peer privado medido: v0.2.6 não conhece as variáveis plurais. O modo --rollback ignora apenas o health check da API que falhou; ainda exige PostgreSQL healthy, mounts certos, disco correto, backup íntegro e confirmação externa. Exemplo:

    git switch --detach v0.2.6
    SHA="$(git rev-parse HEAD)"
    ./scripts/deploy-server.sh --expected-sha "$SHA" --apply --rollback --backup-release v0.2.7 --backup-set 20261230T184842Z --offsite-backup-verified

Use a tag e o timestamp reais do deploy que falhou. O rollback normal é de código e não reverte o banco nem os arquivos persistidos. Migrations aditivas permanecem no PostgreSQL.

A recuperação completa exige arquivos do mesmo conjunto: dump do banco, uploads.tar.gz e rules-data.tar.gz. O último corresponde a /srv/storage/RPJOAO/data; não o omita ao reconstruir o servidor. Restaurar banco ou extrair arquivos sobre os diretórios ativos é uma recuperação de dados separada, com parada da API, validação de checksums e plano próprio. Não execute isso como parte do rollback rotineiro. Se o banco estiver unhealthy ou os checksums falharem, pare antes de alterar dados.

## Fora deste fluxo

A CLI atual do Funnel aceita alvo HTTP somente http://127.0.0.1, então a exposição exige o perfil opt-in public, relay loopback no namespace do sidecar, API em 172.24.0.2 e TRUST_PROXY_IPS com o sidecar em 172.24.0.3 e o peer privado Serve já confirmado. A ativação de teste deixa o hostname acessível pela internet, mas a URL fica fora do registro público de links. Se falhar, desligar dentro do sidecar com `sudo docker compose --profile public exec rpjoao-funnel tailscale funnel --bg --https=443 http://127.0.0.1:18080 off`, confirmar com `sudo docker compose --profile public exec rpjoao-funnel tailscale funnel status`, depois parar relay e sidecar com `sudo docker compose --profile public stop rpjoao-funnel-relay rpjoao-funnel` e verificar de fora que RPJOAO não está acessível. Só após todos os testes passarem publicar a URL. O arquivo docs/public-links.json pertence ao repositório público e deixa o endereço visível a qualquer pessoa; autenticação, associação à campanha e permissões, não a obscuridade da URL, protegem os dados.

Publicar o RPJOAO para amigos requer uma etapa separada de exposição. Nenhuma rota pública foi configurada. Siga todos os gates listados em [public-access-plan.md](public-access-plan.md) antes de ativar o sidecar. A validação privada do deploy não substitui o teste de IP encaminhado, limites de login, origens/cookies seguros, SSE sem buffering, imagens e isolamento de rede fora do tailnet.

O conjunto externo contém banco, uploads e dados de regras, mas exclui `.env` e credenciais do Tailscale. Se existir cofre externo, restaure os valores de lá. Se não existir, gere um novo `SESSION_SECRET` (mínimo de 32 caracteres) e um novo `POSTGRES_PASSWORD` sem imprimir ou registrar os valores; crie `.env` com permissão 600 antes de iniciar a API. Em PostgreSQL recém-criado, definir `POSTGRES_PASSWORD` antes da primeira inicialização e depois restaurar o dump. Em volume existente, manter a API parada, abrir uma sessão local do superusuário PostgreSQL (`sudo -n docker compose exec -u postgres db psql -d postgres`) e redefinir a senha da role indicada por POSTGRES_USER no prompt interativo de `\password`; gravar o mesmo valor no `.env` sem passar senha na linha de comando ou histórico. Recriar a API para carregar os valores, restaurar/verificar uploads e dados de regras, validar o login privado e trocar o PIN administrativo. O novo `SESSION_SECRET` invalida sessões antigas. Reemitir a chave de autenticação do sidecar no painel Tailscale e reingressá-lo com Funnel desligado; medir novamente os peers antes de preparar a exposição pública. Não guardar a chave no backup nem no GitHub.
