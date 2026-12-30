# Acesso público ao RPJOAO

**Pesquisa:** 2026-12-30
**Escopo:** Cloudflare Quick Tunnel, Cloudflare Tunnel nomeado, Tailscale Funnel, ngrok e encaminhamento de porta do roteador.

## Contexto do RPJOAO

A aplicação escuta em `127.0.0.1:28766`. A mesa ao vivo usa Server-Sent Events (SSE) para transmitir rolagens: [`api/src/routes/rolls.js`](../api/src/routes/rolls.js), [`web/src/views/SessionView.tsx`](../web/src/views/SessionView.tsx) e [`web/src/views/PlayerLiveTablePanel.tsx`](../web/src/views/PlayerLiveTablePanel.tsx). Uma tela que abre sem manter o feed de dados conectado não atende ao uso da mesa.

A Jornada está publicada por um Cloudflare Quick Tunnel (`jornada-test-tunnel.service`). Não encontrei credenciais de Cloudflare Tunnel nomeado ou um domínio Cloudflare pronto para criar uma rota estável para o RPJOAO. Portanto, a Jornada demonstra o método Quick Tunnel, mas não prova que exista uma zona/domínio disponível para o túnel nomeado.

Um URL que muda não é uma barreira de acesso: quem receber o endereço pode tentar acessar a aplicação. Mantenha o login do RPJOAO ativo e trate credenciais curtas, especialmente de Admin, com limitação de tentativas e proteção contra adivinhação.

## Comparação

| Opção | URL e requisitos | Exposição e operação | Adequação ao RPJOAO |
| --- | --- | --- | --- |
| **Cloudflare Quick Tunnel** | Gera um subdomínio aleatório `trycloudflare.com`; não exige conta Cloudflare nem domínio. O hostname muda quando o Quick Tunnel é recriado. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) | O processo precisa permanecer ativo; ao parar, o link cai. É indicado para teste/desenvolvimento, sem garantia de disponibilidade; documenta limite de 200 pedidos simultâneos e acesso por qualquer pessoa que tenha o link. [Limites](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) | **Não usar para a mesa completa:** Quick Tunnels não suportam SSE. Pode servir para uma prévia estática da interface, mas não para rolagens ao vivo nem para validar a sessão completa. |
| **Cloudflare Tunnel nomeado** | Túnel persistente com hostname configurado; publicar um hostname exige um domínio ativo no Cloudflare e uma rota para o serviço. [Criar túnel remoto](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/) | `cloudflared` inicia conexões de saída, sem abertura de portas de entrada no roteador. Pode iniciar como serviço no boot. [Modelo outbound-only](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/tunnel-useful-terms/), [serviço Linux](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/as-a-service/) | Boa opção de produção **se houver domínio/túnel disponível**. Neste momento não há credenciais de túnel nomeado/domínio encontradas para reutilizar. A documentação confirma WebSockets, mas não confirma SSE explicitamente; testar o feed e a reconexão antes de anunciar. [FAQ](https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/) |
| **Tailscale Funnel** | Publica uma URL HTTPS `*.ts.net`; jogadores acessam sem instalar Tailscale. Não requer domínio próprio, mas exige MagicDNS, HTTPS e autorização Funnel na política do tailnet. [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel) | Não abre porta no roteador nem revela o IP residencial. Está em beta e tem limite de banda não configurável. Só pode escutar em 443, 8443 ou 10000. | Viável sem domínio se uma dessas portas ficar livre. Neste servidor, 443, 8443 e 10000 já estão em uso por Tailscale Serve; a mesma porta não pode ser Serve e Funnel ao mesmo tempo. Seria necessário realocar outra rota sem interromper os demais serviços. |
| **ngrok Free** | Cada conta recebe um domínio de desenvolvimento automático, como `nome.ngrok-free.app` ou `nome.ngrok-free.dev`. Ele é estável entre reinícios do agente; `ngrok http` usa esse domínio automaticamente. Não é domínio customizável. [Limites Free](https://ngrok.com/docs/pricing-limits/free-plan-limits) | Requer conta ngrok, agente instalado no servidor e authtoken guardado como segredo; não abre portas no roteador. [Agent authtokens](https://ngrok.com/docs/gateway/agent/authtokens) | **Melhor candidata imediata sem domínio próprio:** a documentação do ngrok lista HTTP + SSE e Streamable HTTP como compatíveis com um Agent Endpoint. Validar o feed real do RPJOAO após configurar. [Transporte SSE pelo Agent Endpoint](https://ngrok.com/docs/gateway/api-gateway/expose-mcp-server) |
| **Encaminhar uma porta no roteador** | Encaminha tráfego público para IP/porta interna. Precisa de IP local reservado e IP WAN público; CGNAT ou WAN privada do provedor impede acesso direto. [Guia TP-Link](https://www.tp-link.com/us/support/faq/1379/), [RFC 6887, seção 10.1](https://datatracker.ietf.org/doc/html/rfc6887#section-10.1) | Cria uma entrada direta da Internet para a rede de casa. Exige firewall e proxy HTTPS bem mantidos; encaminhar a porta da aplicação ou do banco amplia a superfície exposta. O IP pode mudar e exigir DNS dinâmico. | **Não recomendada:** não oferece vantagem sobre um túnel e deixa mais responsabilidade de rede e segurança no servidor e roteador. |

## ngrok Free: limites e experiência

- O agente precisa estar autenticado à conta por authtoken. A documentação do ngrok recomenda guardar o token como segredo; não o enviar por chat. Pode-se criar token dedicado com ACL, por exemplo limitado ao domínio designado. [Agent Authtokens](https://ngrok.com/docs/gateway/agent/authtokens)
- O plano Free inclui 1 domínio de desenvolvimento por conta, até 3 agentes/endpoints online, 20.000 pedidos HTTP por mês e 1 GB de tráfego de saída por mês. Ao atingir as cotas, pedidos/transferência deixam de ser servidos até a renovação no início do mês seguinte. [Free Plan Limits](https://ngrok.com/docs/pricing-limits/free-plan-limits)
- O navegador mostra a interstitial de aviso na primeira visita; depois do clique em “Visit”, um cookie suprime o aviso para aquele domínio por 7 dias. GETs de JavaScript também podem receber o HTML de aviso sem esse cookie, exceto quando o cliente envia o header documentado. Como RPJOAO serve a interface e a API no mesmo hostname, testar a primeira entrada e o login após o aviso. [Browser Warning FAQ](https://ngrok.com/docs/faq/browser-warning), [regras do aviso](https://ngrok.com/docs/pricing-limits/free-plan-limits)
- O domínio é estável, então não precisaria atualizar a aba de links a cada reinício. A aba ainda pode manter o endereço corrente, a Jornada e uma data de atualização.

## Recomendação

1. **Testar ngrok Free como a rota pública do RPJOAO**, após o dono da conta criar um token e inseri-lo diretamente em um prompt/configuração restrita no servidor. É a opção que não precisa de domínio próprio, não exige mudança no roteador, oferece domínio estável e tem suporte documentado a SSE via Agent Endpoint.
2. Validar com duas contas: abrir o app, concluir o aviso inicial, entrar, manter a mesa aberta, transmitir uma rolagem e reconectar. Observar uso real antes de depender do limite mensal de 20.000 pedidos e 1 GB.
3. Se o limite ou a interstitial incomodarem, considerar plano ngrok pago ou, se houver domínio disponível, Cloudflare Tunnel nomeado. Quick Tunnel permanece inadequado para a mesa completa, embora possa ser usado em prévia sem rolagem ao vivo.
4. Não abrir porta de entrada no roteador; mantenha PostgreSQL e o painel do servidor inacessíveis pela rota pública.

No painel, a aba pode ler um JSON público de links diretamente da `main` do GitHub, com entradas como Jornada e RPJOAO, URL e data da última atualização. Para um endereço ngrok estável, basta publicar a URL uma vez; para alterar o valor via automação, seria necessária uma credencial GitHub restrita no servidor.

## Fontes primárias

- [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
- [Cloudflare: criar túnel remoto e rota pública](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/)
- [Cloudflare: termos e conexões outbound-only](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/tunnel-useful-terms/)
- [Cloudflare: executar como serviço](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/as-a-service/)
- [Cloudflare: FAQ de Tunnels e WebSockets](https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/)
- [ngrok: Free Plan Limits](https://ngrok.com/docs/pricing-limits/free-plan-limits)
- [ngrok: Agent Authtokens](https://ngrok.com/docs/gateway/agent/authtokens)
- [ngrok: SSE em Agent Endpoints](https://ngrok.com/docs/gateway/api-gateway/expose-mcp-server)
- [ngrok: interstitial de navegador](https://ngrok.com/docs/faq/browser-warning)
- [Tailscale Funnel: requisitos e limites](https://tailscale.com/docs/features/tailscale-funnel)
- [Tailscale: compartilhar serviço com a Internet](https://tailscale.com/docs/use-cases/application-testing/share-local-dev-server-with-internet)
- [TP-Link: encaminhamento de portas e requisito de IP WAN público](https://www.tp-link.com/us/support/faq/1379/)
- [IETF RFC 6887: mapeamento para conexões de entrada](https://datatracker.ietf.org/doc/html/rfc6887#section-10.1)
