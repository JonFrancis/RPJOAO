# Publicar o RPJOAO para os amigos

## Estado atual

O RPJOAO continua privado no Tailscale. Não há Funnel nem porta de roteador aberta. O Compose desta branch prepara a rede de borda, o sidecar Tailscale e o relay; nada disso foi iniciado no servidor. A rota privada atual fica intacta.

## Opção recomendada

Usar um nó Tailscale Funnel isolado em um serviço Docker separado, conectado apenas à rede Docker do RPJOAO. Ele termina HTTPS na porta 443 e encaminha ao relay loopback do próprio sidecar, que alcança a API pela rede de borda. A equipe existente continua com as rotas privadas atuais; o Funnel roda no sidecar isolado, não é ativado no nó Tailscale do servidor e não pede instalação nos computadores dos jogadores. A documentação oficial informa que o Funnel está disponível em todos os planos do Tailscale, usa TLS e atende visitantes em um navegador. O serviço ainda está em beta e tem limites de largura de banda não configuráveis; por isso vamos validar rolagens SSE e imagens com os jogadores antes de divulgar o link: [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel).

O nó isolado terá o hostname `rpjoao-public`, estado persistido em `/srv/storage/RPJOAO/tailscale` e credencial de entrada restrita ao servidor. Ele ficará em uma rede Docker de borda dedicada com somente a API; o banco e os outros serviços não entram nessa rede. A API mantém a rede atual do PostgreSQL e a porta privada, e ganha uma segunda interface de borda em `172.24.0.2`. A CLI atual do Funnel aceita como alvo HTTP somente `http://127.0.0.1`. Dentro do namespace de rede isolado do sidecar Tailscale em `172.24.0.3`, um relay TCP como `socat` escuta apenas em `127.0.0.1:18080` e encaminha para `172.24.0.2:3000` pela rede Docker de borda. O comando do Funnel aponta para `http://127.0.0.1:18080`; o relay não recebe porta publicada no host. [Referência da CLI Funnel](https://tailscale.com/docs/reference/tailscale-cli/funnel). A configuração da API permite apenas as origens e os IPs de proxy privados e públicos explicitamente aprovados. A URL `*.ts.net` permanece estável enquanto o nó e o nome forem mantidos.

## Infraestrutura preparada no Compose

A configuração versionada define a bridge `rpjoao-public-edge` como `172.24.0.0/29`, depois de confirmar que o servidor não tem rota LAN ou rede Docker usando esse bloco. A API permanece na rede default com o PostgreSQL e ganha o IP fixo `172.24.0.2` na edge. O banco fica somente na rede default. O sidecar oficial `tailscale/tailscale:v1.106.4` recebe `172.24.0.3`, usa userspace networking e persiste estado em `/srv/storage/RPJOAO/tailscale`. O relay `alpine/socat:1.8.1.3` usa o namespace de rede do sidecar, escuta em `127.0.0.1:18080` e encaminha para `172.24.0.2:3000`. Nenhum dos dois serviços públicos publica portas no host.

Os serviços `rpjoao-funnel` e `rpjoao-funnel-relay` pertencem ao perfil Compose `public`. Um `docker compose up` normal não os inicia. Só usar o perfil em uma janela autorizada de teste público. A configuração está na branch de preparação; o servidor continua sem Funnel e sem mudanças de runtime até a release ser aprovada e implantada.

A credencial opcional do sidecar fica exclusivamente em `/srv/storage/RPJOAO/secrets/funnel.env`, carregada só pelo serviço Tailscale. Criar o diretório com modo `700` e o arquivo com modo `600`; o formato da linha, quando for necessário autenticar o nó, é `TS_AUTHKEY=<chave gerada no painel Tailscale>`. Não colocar essa variável no `.env` da aplicação, em backups de dados, no Git ou em mensagens. O script de deploy rejeita `TS_AUTHKEY` no `.env` principal e verifica os modos do arquivo opcional.

Para dar acesso ao Funnel, criar uma chave de autenticação associada somente a `tag:rpjoao-public` e restringir os operadores autorizados a administrar essa tag. No policy file Tailscale, permitir o atributo Funnel apenas para esse tag, por exemplo:

    "nodeAttrs": [
      {
        "target": ["tag:rpjoao-public"],
        "attr": ["funnel"]
      }
    ]

Restringir também quem pode criar e usar `tag:rpjoao-public` por meio de `tagOwners`/ACL; limitar o `nodeAttrs` ao tag e aos operadores pretendidos, sem liberar `autogroup:member` de forma ampla. Habilitar MagicDNS e certificados HTTPS para o tailnet no painel Tailscale. O nome público será do nó isolado, não do Tailscale instalado no host.

Depois de aprovar e implantar a release privada, a sequência de opt-in será:

    sudo docker compose --profile public up -d rpjoao-funnel-relay
    sudo docker compose --profile public exec rpjoao-funnel tailscale status
    sudo docker compose --profile public exec rpjoao-funnel tailscale funnel --bg --https=443 http://127.0.0.1:18080
    sudo docker compose --profile public exec rpjoao-funnel tailscale funnel status

O último comando ativa exposição pública e só deve ser executado depois dos gates abaixo. Não foi executado durante a preparação. A URL final deve ser adicionada a `docs/public-links.json` apenas após os testes; esse registro pertence ao repositório público e qualquer visitante poderá ver o link.

## Opções descartadas

- **Cloudflare Quick Tunnel:** não serve para a mesa ao vivo; a documentação diz que não há suporte a SSE e limita a 200 requisições simultâneas. O endereço de teste também é aleatório e não tem garantia de disponibilidade. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
- **ngrok Free:** dá URL de navegador sem instalação para os amigos, mas o plano documenta 20.000 requisições HTTP e 1 GB de tráfego por mês. Só o polling atual do painel da mesa, a cada 15 segundos, projetaria cerca de 40.320 chamadas mensais com 7 participantes, 3 horas por sessão e 8 sessões no mês. Isso não inclui login, rolagens, imagens nem outras chamadas; portanto, não atende essa estimativa. [Limites do ngrok Free](https://ngrok.com/docs/pricing-limits/free-plan-limits).

## Ordem para publicar

1. Fechar a release revisada, tagueada e com verificações aprovadas. Congelar gravações durante a janela, criar o backup local de PostgreSQL, uploads e dados persistidos de regras, copiá-lo para fora do Ubuntu e validar SHA256SUMS. O deploy não começa sem a segunda cópia verificada.
2. Preparar a política do tailnet sem ligar Funnel: limitar `tag:rpjoao-public` aos operadores pretendidos em `tagOwners`/ACL; conceder o node attribute `funnel` somente a esse tag; habilitar MagicDNS e certificados HTTPS; preparar uma auth key do sidecar para esse tag. O hostname Compose será `rpjoao-public`. A bridge `172.24.0.0/29`, o IP da API `172.24.0.2` e o IP do sidecar `172.24.0.3` já foram comparados com as rotas LAN e redes Docker existentes. Mantenha Funnel desligado.
3. No checkout principal `/home/jonfrancis/projects/Projetos Pessoais/RPJOAO`, preparar o `.env` restrito que o script de deploy lê e o arquivo opcional `/srv/storage/RPJOAO/secrets/funnel.env`. Definir `COOKIE_SECURE=true`, `APP_ORIGINS` com as origens HTTPS privada e pública exatas (incluindo o MagicDNS completo) e `TRUST_PROXY_IPS` com exatamente `172.24.0.3` e o peer privado Serve já confirmado. Manter `APP_ORIGIN` e `TRUST_PROXY_IP` com os valores privados para rollback v0.2.6. O arquivo `funnel.env` recebe somente `TS_AUTHKEY`, tem modo 600 dentro de diretório 700 e nunca é copiado ao Git, ao `.env` da aplicação, aos backups de dados ou a mensagens.
4. Rodar `scripts/deploy-server.sh --expected-sha "$SHA" --dry-run` no checkout principal depois de preencher esses valores. O dry-run valida configuração Compose, rede e permissões sem reiniciar serviços.
5. Aplicar a release pelo script guarded somente depois do backup externo confirmado. A API é recriada em default+edge e o banco continua em default. O perfil `public` permanece desligado; nenhum sidecar/relay é iniciado e Funnel continua OFF.
6. Validar a release privada: health, login, campanha, ficha, imagens, dados de regras e SSE pela URL privada. Verificar cookie Secure sem imprimir o valor e testar a rota privada Serve. A API já está na edge; registrar o teste do peer `172.24.0.3` quando o sidecar for conectado na etapa seguinte.
7. Com Funnel ainda desligado, iniciar sidecar e relay de forma explícita: `sudo docker compose --profile public up -d rpjoao-funnel-relay`. Confirmar `sudo docker compose --profile public exec rpjoao-funnel tailscale status`, que o hostname é `rpjoao-public`, que o relay escuta em `127.0.0.1:18080` e que a API observa `172.24.0.3` como peer. Testar login e requests pela rota privada Serve.
8. Trocar o PIN administrativo pela tela Conta antes de abrir a janela pública.
9. Só então ativar o Funnel pelo sidecar com `sudo docker compose --profile public exec rpjoao-funnel tailscale funnel --bg --https=443 http://127.0.0.1:18080` e testar de redes externas. Durante a janela, qualquer pessoa que conheça ou descubra o hostname poderá alcançar a página de login. Testar login, cadastro, limites por IP/conta, campanhas, permissões, imagens, SSE sem buffering e reconexão. Não inserir a URL em registro público ou mensagens antes de todos os gates passarem.
10. Se algum teste falhar, desligar Funnel e confirmar de uma rede externa que RPJOAO não responde; depois parar sidecar/relay. Se todos passarem, manter Funnel e publicar a URL em `docs/public-links.json`. Esse arquivo pertence ao repositório público e deixa o link visível a qualquer pessoa; login, associação à campanha e permissões protegem os dados. Só depois enviar o link aos amigos.

## Gates técnicos do proxy

A API valida configuração exata em api/src/network-config.js: APP_ORIGINS aceita origens HTTP(S) sem curingas; TRUST_PROXY_IPS aceita somente IPv4/IPv6 exatos, sem CIDR. O Express confia nos headers encaminhados apenas quando o IP do socket corresponde à lista. Usar APP_ORIGINS como lista completa e manter APP_ORIGIN com a origem privada. TRUST_PROXY_IPS precisa conter o IP fixo do sidecar declarado no Compose e o peer privado Serve já confirmado; preservar também TRUST_PROXY_IP com esse peer durante a janela de rollback. A release nova combina variáveis plurais e singulares; v0.2.6 lê somente as singulares. Após o deploy, testar a rota privada Serve. Não remover o legado enquanto rollback para v0.2.6 for necessário.

O Funnel injeta o IP visitante em X-Forwarded-For para alvos HTTP, segundo a documentação upstream do Tailscale (https://github.com/tailscale/tailscale/issues/13809). A conexão do sidecar até a API aparece com o IP exato do sidecar. Confirmar no caminho Docker que dois clientes externos de redes distintas chegam com dois valores distintos em req.ip e que X-Forwarded-For falso enviado pelo cliente não substitui o valor do Funnel. O peer confiável do sidecar vem do IP estático declarado no Compose; depois do deploy, confirmar que a API realmente vê esse endereço. O peer privado Serve já confirmado deve permanecer em TRUST_PROXY_IPS e TRUST_PROXY_IP, e a rota privada deve ser testada. Se o IP real não for preservado, ou puder ser falsificado, desligar Funnel e corrigir antes de publicar. Não confiar em localhost, sub-redes, CIDRs ou headers indiscriminadamente.

A API aplica limite global de 120 pedidos por minuto em `/api/auth`, limite de login por IP e limite por nome de usuário. Fazer tentativas de login controladas com contas de teste através de clientes externos de IPs distintos; confirmar que um jogador não consome o limite de outro e que o limite por conta continua valendo. Não fazer carga excessiva.

## Topologia e teste externo

O serviço `rpjoao-funnel` tem estado Tailscale persistido, IP fixo `172.24.0.3` na rede Docker de borda e namespace de rede compartilhado entre Tailscale e relay. O relay TCP escuta apenas em `127.0.0.1:18080` nesse namespace e encaminha para `172.24.0.2:3000`. O Funnel termina HTTPS na porta 443 e encaminha ao relay. A API participa da rede de borda e da rede PostgreSQL existente; o banco não participa da rede de borda nem publica porta no host. O sidecar não usa host networking, não compartilha a LAN e não substitui as rotas atuais de Tailscale Serve.

De fora da rede, verificar que a URL temporária entrega somente RPJOAO e que banco, URL privada, SSH e outros serviços não respondem pela internet. No stream, conferir `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`, heartbeat de 25 segundos, ausência de buffering e reconexão após uma interrupção controlada. Repetir com mais de um jogador e uma imagem real.

## Desligar após falha no teste

Se qualquer gate falhar, primeiro desativar o Funnel dentro do sidecar com os mesmos flags e target usados para ligar:

    sudo docker compose --profile public exec rpjoao-funnel tailscale funnel --bg --https=443 http://127.0.0.1:18080 off
    sudo docker compose --profile public exec rpjoao-funnel tailscale funnel status

Conferir o status enquanto o sidecar ainda está rodando. Depois de confirmar o Funnel desligado, parar o relay e o sidecar:

    sudo docker compose --profile public stop rpjoao-funnel-relay rpjoao-funnel

Por fim, testar de uma rede externa que a URL não serve RPJOAO. A CLI exige repetir os flags e target originais na ação `off` ([tailscale funnel](https://tailscale.com/docs/reference/tailscale-cli/funnel)). Não executar `tailscale serve reset` nem parar o Tailscale do host.

Os segredos do aplicativo e a credencial/estado do sidecar não entram no repositório público nem no backup de dados; .env também fica fora do backup. Se não houver cofre externo com esses valores, recuperar com um SESSION_SECRET novo (mínimo de 32 caracteres) e um POSTGRES_PASSWORD novo: em cluster PostgreSQL recém-criado, configurar a senha antes de restaurar o dump; em volume existente, parar a API, redefinir a senha da role de POSTGRES_USER pelo prompt local do superusuário PostgreSQL e gravar o mesmo valor no .env, sem colocá-lo em argumentos/histórico do shell. Recriar a API, validar o login privado e trocar o PIN administrativo. O SESSION_SECRET novo invalida todas as sessões. Reemitir a chave Tailscale pelo painel, reingressar o sidecar com Funnel desligado e medir de novo os peers exatos.

## Portas e rotas

Não abrir porta no roteador. Não mover nem substituir as rotas de Tailscale Serve existentes. A implantação do Funnel é um serviço separado; uma falha nele não deve interromper os outros serviços privados. Qualquer mudança na rede do host exige uma revisão e um plano de retorno próprios.

## O que falta para a ativação

- Destino externo para o backup e verificação da cópia.
- O proprietário ainda precisa trocar o PIN administrativo depois do deploy privado.
- Criar e validar o sidecar isolado, inclusive o IP de visitante real no backend, cookies/origens exatos e limites de login pelo caminho externo.
- Confirmar de fora da rede que somente o RPJOAO está acessível e que SSE, reconexão e imagens passam antes de publicar a URL.
