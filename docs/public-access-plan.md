# Publicar o RPJOAO para os amigos

## Estado atual

O RPJOAO continua privado no Tailscale. Não há Funnel nem porta de roteador aberta. A rota privada atual fica intacta durante a preparação.

## Opção recomendada

Usar um nó Tailscale Funnel isolado em um serviço Docker separado, conectado apenas à rede Docker do RPJOAO. Ele encaminha HTTPS na porta 443 para a API do RPJOAO. A equipe existente continua com as rotas privadas atuais; o Funnel não é ativado no nó do servidor e não pede instalação nos computadores dos jogadores. A documentação oficial informa que o Funnel está disponível em todos os planos do Tailscale, usa TLS e atende visitantes em um navegador. O serviço ainda está em beta e tem limites de largura de banda não configuráveis; por isso vamos validar rolagens SSE e imagens com os jogadores antes de divulgar o link: [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel).

O nó isolado terá estado persistido em `/srv/storage/RPJOAO/`, nome próprio e credencial de entrada restrita ao servidor. Ele ficará em uma rede Docker de borda dedicada com somente a API; o banco e os outros serviços não entram nessa rede. A API mantém a rede atual do PostgreSQL e a porta privada, e ganha uma segunda interface de borda. O proxy publica somente HTTPS para `api:3000`, sem compartilhar rede local, SSH ou outros serviços do servidor. A configuração da API permite apenas as origens e os IPs de proxy privados e públicos explicitamente aprovados. A URL `*.ts.net` permanece estável enquanto o nó e o nome forem mantidos.

## Opções descartadas

- **Cloudflare Quick Tunnel:** não serve para a mesa ao vivo; a documentação diz que não há suporte a SSE e limita a 200 requisições simultâneas. O endereço de teste também é aleatório e não tem garantia de disponibilidade. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
- **ngrok Free:** dá URL de navegador sem instalação para os amigos, mas o plano documenta 20.000 requisições HTTP e 1 GB de tráfego por mês. Só o polling atual do painel da mesa, a cada 15 segundos, projetaria cerca de 40.320 chamadas mensais com 7 participantes, 3 horas por sessão e 8 sessões no mês. Isso não inclui login, rolagens, imagens nem outras chamadas; portanto, não atende essa estimativa. [Limites do ngrok Free](https://ngrok.com/docs/pricing-limits/free-plan-limits).

## Ordem para publicar

1. Fechar a release revisada e suas verificações. O deploy privado usa `scripts/deploy-server.sh`, que só atualiza a API e nunca altera a exposição de rede.
2. Criar o conjunto local de backup de PostgreSQL, uploads e dados persistidos de regras. Copiar a pasta para fora do servidor e validar `SHA256SUMS`. O deploy permanece bloqueado enquanto não houver uma segunda cópia verificada fora do Ubuntu.
3. Na janela de manutenção, suspender gravações e uploads, aplicar a release pelo script e conferir health check, login, ficha, imagem e fluxo de rolagem SSE na URL privada.
4. Depois do deploy privado, usar a tela Conta para trocar o PIN administrativo por uma credencial escolhida pelo proprietário; não divulgar a URL antes dessa troca.
5. Criar o sidecar isolado e configurar o proxy HTTPS apenas para o RPJOAO. Antes de ligar o Funnel, definir COOKIE_SECURE=true, APP_ORIGINS com as origens HTTPS privada e pública exatas, e TRUST_PROXY_IPS somente com o IP fixo do sidecar. Validar o IP real do visitante no backend e os limites de login pelo caminho externo. Manter o Funnel desligado durante a preparação.
6. Com backup externo verificado, deploy privado validado, PIN trocado e gates de proxy aprovados, ativar o Funnel para o teste externo já autorizado (sem instalar nada nos computadores dos jogadores): cadastro, login, permissões, imagem, rolagens compartilhadas, SSE contínuo/reconexão e isolamento entre campanhas.
7. Confirmar de fora da rede que só o RPJOAO está acessível e que banco, porta privada e demais serviços continuam inacessíveis. Só então publicar a URL na fonte de links mutáveis do GitHub e confirmar que aparece no painel do servidor.

## Gates técnicos antes de ligar o Funnel

A API já valida configuração exata em `api/src/network-config.js`: `APP_ORIGINS` aceita origens HTTP(S) completas sem curingas, e `TRUST_PROXY_IPS` aceita endereços IPv4/IPv6 exatos, sem CIDR. O Express confia no proxy apenas quando o IP do socket corresponde a essa lista. Para a publicação, usar:

- `COOKIE_SECURE=true`, para cookies de sessão enviados somente por HTTPS.
- `APP_ORIGINS` contendo a origem privada atual e a origem pública `https://<hostname-do-funnel>`, sem caminho, consulta ou fragmento. Não usar wildcard.
- `TRUST_PROXY_IPS` contendo somente o endereço estático interno do sidecar Funnel. Não confiar na sub-rede inteira nem em headers recebidos diretamente pela API.

O backend usa `req.ip` nos limites de login por IP. O Tailscale documenta no upstream que o proxy Funnel/Serve injeta o IP visitante em `X-Forwarded-For` para um alvo HTTP ([discussão técnica do Tailscale](https://github.com/tailscale/tailscale/issues/13809)). Como o caminho planejado inclui Docker, isso precisa ser confirmado no ambiente real: dois clientes externos devem chegar ao backend com IPs distintos e confiáveis; o sidecar deve substituir/sanitizar headers de origem antes de encaminhá-los. Se isso não acontecer, o Funnel fica desligado até existir uma forma confiável de preservar o IP e os limites por IP. Nunca configure confiança indiscriminada em `X-Forwarded-For`.

A API aplica limite global de 120 pedidos por minuto em `/api/auth`, limite de login por IP e limite por nome de usuário. O teste externo deve confirmar que as respostas de limite continuam corretas sem agrupar todos os jogadores sob o IP do sidecar. Não faça carga excessiva; use tentativas controladas em contas de teste.

A validação final usa esta topologia: o sidecar tem estado persistido e IP fixo, publica HTTPS apenas no Funnel e conecta-se à rede de borda dedicada; somente a API participa dessa rede, além da rede interna PostgreSQL já existente. O PostgreSQL não recebe porta publicada no host nem participa da rede de borda. O host não compartilha a rede local com o sidecar e o nó Funnel não substitui as rotas privadas de Tailscale Serve. Antes de divulgar, verifique o estado do Funnel dentro do sidecar e de fora da rede confirme que a URL pública serve o RPJOAO, enquanto banco, API privada e outros serviços não respondem pela internet.

Para a mesa ao vivo, conferir no tráfego externo `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`, o heartbeat de 25 segundos, ausência de buffering e reconexão após uma interrupção controlada. Repetir o teste com mais de um jogador e uma imagem real da campanha.

Para interromper o acesso público, parar o serviço de sidecar (`docker compose stop rpjoao-funnel`) e confirmar `tailscale funnel status` sem Funnel ativo e que a URL pública deixou de alcançar a aplicação. A configuração deverá registrar o diretório/arquivo Compose do sidecar e o comando exato usado para habilitar o Funnel; a CLI oficial desliga uma regra repetindo os mesmos argumentos com `off` ([tailscale funnel](https://tailscale.com/docs/reference/tailscale-cli/funnel)). Não executar `tailscale serve reset` nem mexer no serviço Tailscale do host, pois isso poderia alterar rotas privadas de outros aplicativos.

A credencial/estado do sidecar e os segredos de aplicação não entram no repositório público. O conjunto de backup de dados não inclui `.env`; manter `SESSION_SECRET`, `POSTGRES_PASSWORD` e a credencial de autenticação do sidecar em um cofre externo controlado pelo proprietário. Na recuperação, repor o .env em modo `600` antes de iniciar a API e reemitir a credencial do sidecar pelo painel Tailscale se necessário. Não incluir segredos em logs, GitHub, manifestos de backup ou comandos compartilhados.

## Portas e rotas

Não abrir porta no roteador. Não mover nem substituir as rotas de Tailscale Serve existentes. A implantação do Funnel é um serviço separado; uma falha nele não deve interromper os outros serviços privados. Qualquer mudança na rede do host exige uma revisão e um plano de retorno próprios.

## O que falta para a ativação

- Destino externo para o backup e verificação da cópia.
- O proprietário ainda precisa trocar o PIN administrativo depois do deploy privado.
- Criar e validar o sidecar isolado, inclusive o IP de visitante real no backend, cookies/origens exatos e limites de login pelo caminho externo.
- Confirmar de fora da rede que somente o RPJOAO está acessível e que SSE, reconexão e imagens passam antes de publicar a URL.
