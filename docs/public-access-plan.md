# Publicar o RPJOAO para os amigos

## Estado atual

O RPJOAO continua privado no Tailscale. Não há Funnel nem porta de roteador aberta. A rota privada atual fica intacta durante a preparação.

## Opção recomendada

Usar um nó Tailscale Funnel isolado em um serviço Docker separado, conectado apenas à rede Docker do RPJOAO. Ele termina HTTPS na porta 443 e encaminha ao relay loopback do próprio sidecar, que alcança a API pela rede de borda. A equipe existente continua com as rotas privadas atuais; o Funnel roda no sidecar isolado, não é ativado no nó Tailscale do servidor e não pede instalação nos computadores dos jogadores. A documentação oficial informa que o Funnel está disponível em todos os planos do Tailscale, usa TLS e atende visitantes em um navegador. O serviço ainda está em beta e tem limites de largura de banda não configuráveis; por isso vamos validar rolagens SSE e imagens com os jogadores antes de divulgar o link: [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel).

O nó isolado terá estado persistido em `/srv/storage/RPJOAO/`, nome próprio e credencial de entrada restrita ao servidor. Ele ficará em uma rede Docker de borda dedicada com somente a API; o banco e os outros serviços não entram nessa rede. A API mantém a rede atual do PostgreSQL e a porta privada, e ganha uma segunda interface de borda. A CLI atual do Funnel aceita como alvo HTTP somente `http://127.0.0.1`. Dentro do namespace de rede isolado do sidecar Tailscale, um relay TCP como `socat` escuta apenas em `127.0.0.1:18080` e encaminha para `api:3000` pela rede Docker de borda. O comando do Funnel aponta para `http://127.0.0.1:18080`; o relay não recebe porta publicada no host. [Referência da CLI Funnel](https://tailscale.com/docs/reference/tailscale-cli/funnel). A configuração da API permite apenas as origens e os IPs de proxy privados e públicos explicitamente aprovados. A URL `*.ts.net` permanece estável enquanto o nó e o nome forem mantidos.

## Opções descartadas

- **Cloudflare Quick Tunnel:** não serve para a mesa ao vivo; a documentação diz que não há suporte a SSE e limita a 200 requisições simultâneas. O endereço de teste também é aleatório e não tem garantia de disponibilidade. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
- **ngrok Free:** dá URL de navegador sem instalação para os amigos, mas o plano documenta 20.000 requisições HTTP e 1 GB de tráfego por mês. Só o polling atual do painel da mesa, a cada 15 segundos, projetaria cerca de 40.320 chamadas mensais com 7 participantes, 3 horas por sessão e 8 sessões no mês. Isso não inclui login, rolagens, imagens nem outras chamadas; portanto, não atende essa estimativa. [Limites do ngrok Free](https://ngrok.com/docs/pricing-limits/free-plan-limits).

## Ordem para publicar

1. Fechar a release revisada, tagueada e com verificações aprovadas. Criar o conjunto local de backup de PostgreSQL, uploads e dados persistidos de regras, copiá-lo para fora do Ubuntu e validar SHA256SUMS. O deploy não começa sem a segunda cópia verificada.
2. Preparar o sidecar isolado e o relay loopback, sem ligar o Funnel. Confirmar o hostname MagicDNS do nó e fixar seu IP na rede Docker de borda. O relay fica no mesmo namespace de rede do processo Tailscale, escuta somente em 127.0.0.1:18080 e encaminha para api:3000 pela rede Docker dedicada. A CLI Funnel HTTP aceita somente um alvo http://127.0.0.1; ela vai apontar para http://127.0.0.1:18080, não diretamente para api:3000.
3. Usar como peer esperado do sidecar o IP fixo definido no Compose da rede de borda; esse valor pode ser colocado em TRUST_PROXY_IPS antes do deploy. Preservar em TRUST_PROXY_IP o valor privado atual usado por v0.2.6, sem tentar medir um peer novo antes da API entrar na rede de borda. Depois que a API for recriada e conectada à edge, confirmar que o socket vê exatamente o IP estático do sidecar.
4. No checkout principal /home/jonfrancis/projects/Projetos Pessoais/RPJOAO, preparar (editar, sem adicionar ao Git) o .env restrito que o script de deploy lê. Não criar .env na worktree release-0.2.7, não executar git add .env e não registrar valores no GitHub. Definir COOKIE_SECURE=true, APP_ORIGINS com as origens HTTPS privada e pública exatas e TRUST_PROXY_IPS com dois peers exatos: o IP fixo do sidecar declarado no Compose e o peer privado Serve já confirmado. Manter APP_ORIGIN (origem privada) e TRUST_PROXY_IP (peer privado Serve já confirmado) para rollback v0.2.6; v0.2.7 combina ambas com as listas plurais. Manter modo 600.
5. Suspender gravações e uploads na janela de manutenção, aplicar a tag pelo script guarded e validar health, login, campanha, ficha, imagem e SSE na URL privada. Depois que a API recriada estiver conectada à edge network, confirmar por observação server-side que req.socket.remoteAddress corresponde ao IP estático do sidecar declarado no Compose. Testar também login e requests pela rota privada Serve, cujo peer exato deve continuar confiável. Verificar se o Set-Cookie de login inclui Secure com um filtro local que exibe somente presente/ausente; descartar e não imprimir o valor do cookie. Trocar o PIN administrativo pela tela Conta antes de iniciar o teste público.
6. Ativar o Funnel temporariamente para testar o caminho externo. Durante essa janela, o host estará acessível pela internet a qualquer pessoa que conheça ou descubra o hostname. Não inserir a URL no registro do GitHub, painel de links mutáveis ou mensagens para os jogadores. Testar com clientes externos de redes/IPs distintos, limites de login, cadastro, imagens, SSE sem buffering, reconexão, campanhas e permissões. Verificar que só o RPJOAO está público.
7. Se qualquer teste falhar, desligar o Funnel e confirmar que não serve o RPJOAO antes de parar o sidecar. Se todos passarem, manter o Funnel ativo e só então publicar a URL em docs/public-links.json e confirmar que aparece no painel. Esse arquivo faz parte do repositório público; a URL ficará visível a qualquer pessoa. O endereço não é controle de acesso: login, associação à campanha e permissões da aplicação protegem os dados. Enviar o link aos amigos depois dessa aprovação.

## Gates técnicos do proxy

A API valida configuração exata em api/src/network-config.js: APP_ORIGINS aceita origens HTTP(S) sem curingas; TRUST_PROXY_IPS aceita somente IPv4/IPv6 exatos, sem CIDR. O Express confia nos headers encaminhados apenas quando o IP do socket corresponde à lista. Usar APP_ORIGINS como lista completa e manter APP_ORIGIN com a origem privada. TRUST_PROXY_IPS precisa conter o IP fixo do sidecar declarado no Compose e o peer privado Serve já confirmado; preservar também TRUST_PROXY_IP com esse peer durante a janela de rollback. A release nova combina variáveis plurais e singulares; v0.2.6 lê somente as singulares. Após o deploy, testar a rota privada Serve. Não remover o legado enquanto rollback para v0.2.6 for necessário.

O Funnel injeta o IP visitante em X-Forwarded-For para alvos HTTP, segundo a documentação upstream do Tailscale (https://github.com/tailscale/tailscale/issues/13809). A conexão do sidecar até a API aparece com o IP exato do sidecar. Confirmar no caminho Docker que dois clientes externos de redes distintas chegam com dois valores distintos em req.ip e que X-Forwarded-For falso enviado pelo cliente não substitui o valor do Funnel. O peer confiável do sidecar vem do IP estático declarado no Compose; depois do deploy, confirmar que a API realmente vê esse endereço. O peer privado Serve já confirmado deve permanecer em TRUST_PROXY_IPS e TRUST_PROXY_IP, e a rota privada deve ser testada. Se o IP real não for preservado, ou puder ser falsificado, desligar Funnel e corrigir antes de publicar. Não confiar em localhost, sub-redes, CIDRs ou headers indiscriminadamente.

A API aplica limite global de 120 pedidos por minuto em `/api/auth`, limite de login por IP e limite por nome de usuário. Fazer tentativas de login controladas com contas de teste através de clientes externos de IPs distintos; confirmar que um jogador não consome o limite de outro e que o limite por conta continua valendo. Não fazer carga excessiva.

## Topologia e teste externo

O serviço `rpjoao-funnel` tem estado Tailscale persistido, IP fixo na rede Docker de borda e namespace de rede compartilhado entre Tailscale e relay. O relay TCP escuta apenas em `127.0.0.1:18080` nesse namespace e encaminha para `api:3000`. O Funnel termina HTTPS na porta 443 e encaminha ao relay. A API participa da rede de borda e da rede PostgreSQL existente; o banco não participa da rede de borda nem publica porta no host. O sidecar não usa host networking, não compartilha a LAN e não substitui as rotas atuais de Tailscale Serve.

De fora da rede, verificar que a URL temporária entrega somente RPJOAO e que banco, URL privada, SSH e outros serviços não respondem pela internet. No stream, conferir `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`, heartbeat de 25 segundos, ausência de buffering e reconexão após uma interrupção controlada. Repetir com mais de um jogador e uma imagem real.

## Desligar após falha no teste

Se qualquer gate falhar, primeiro desativar o Funnel dentro do sidecar com os mesmos flags e target usados para ligar:

    tailscale funnel --bg --https=443 http://127.0.0.1:18080 off
    tailscale funnel status

Conferir o status enquanto o sidecar ainda está rodando; então executar `docker compose stop rpjoao-funnel`. Se o relay TCP for implementado como serviço Compose separado `rpjoao-funnel-relay`, parar também esse serviço. Por fim, testar de uma rede externa que a URL não serve RPJOAO. A CLI exige repetir os flags e target originais na ação `off` ([tailscale funnel](https://tailscale.com/docs/reference/tailscale-cli/funnel)). Não executar `tailscale serve reset` nem parar o Tailscale do host.

Os segredos do aplicativo e a credencial/estado do sidecar não entram no repositório público nem no backup de dados; .env também fica fora do backup. Se não houver cofre externo com esses valores, recuperar com um SESSION_SECRET novo (mínimo de 32 caracteres) e um POSTGRES_PASSWORD novo: em cluster PostgreSQL recém-criado, configurar a senha antes de restaurar o dump; em volume existente, parar a API, redefinir a senha da role de POSTGRES_USER pelo prompt local do superusuário PostgreSQL e gravar o mesmo valor no .env, sem colocá-lo em argumentos/histórico do shell. Recriar a API, validar o login privado e trocar o PIN administrativo. O SESSION_SECRET novo invalida todas as sessões. Reemitir a chave Tailscale pelo painel, reingressar o sidecar com Funnel desligado e medir de novo os peers exatos.

## Portas e rotas

Não abrir porta no roteador. Não mover nem substituir as rotas de Tailscale Serve existentes. A implantação do Funnel é um serviço separado; uma falha nele não deve interromper os outros serviços privados. Qualquer mudança na rede do host exige uma revisão e um plano de retorno próprios.

## O que falta para a ativação

- Destino externo para o backup e verificação da cópia.
- O proprietário ainda precisa trocar o PIN administrativo depois do deploy privado.
- Criar e validar o sidecar isolado, inclusive o IP de visitante real no backend, cookies/origens exatos e limites de login pelo caminho externo.
- Confirmar de fora da rede que somente o RPJOAO está acessível e que SSE, reconexão e imagens passam antes de publicar a URL.
