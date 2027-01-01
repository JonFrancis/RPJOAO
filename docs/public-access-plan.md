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
5. Configurar o nó isolado do Funnel, sua autorização Tailscale restrita e o proxy HTTPS apenas para o RPJOAO. Manter o Funnel desligado durante a preparação.
6. Com o backup verificado, deploy privado validado e PIN trocado, ativar o Funnel para o teste externo já autorizado pelo proprietário (sem instalar nada nos computadores dos jogadores): cadastro, login, permissões, imagem, rolagens compartilhadas, desconexão/reconexão e isolamento entre campanhas.
7. Publicar a URL estável na fonte de links mutáveis do GitHub e confirmar que aparece no painel do servidor. Não publicar a URL antes de o teste externo passar.

## Portas e rotas

Não abrir porta no roteador. Não mover nem substituir as rotas de Tailscale Serve existentes. A implantação do Funnel é um serviço separado; uma falha nele não deve interromper os outros serviços privados. Qualquer mudança na rede do host exige uma revisão e um plano de retorno próprios.

## O que falta para a ativação

- Destino externo para o backup e verificação da cópia.
- O proprietário ainda precisa trocar o PIN administrativo depois do deploy privado.
- Instalação e validação do serviço lateral do Funnel, com as regras de acesso limitadas a esse app.
