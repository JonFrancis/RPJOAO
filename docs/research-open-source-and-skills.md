# Pesquisa: reutilização open source e skills para RPJOAO

**Data:** 2026-12-29
**Escopo:** fontes primárias sobre rolagens, dados 3D, sincronização em tempo real e skills para Antigravity. Não houve clone de bibliotecas nem alteração do app; a decisão de skill está atualizada na recomendação final. A stack do RPJOAO ainda não foi escolhida, então as opções são condicionais.

## Componentes que podem ser reaproveitados

| Componente | Licença e manutenção | Compatibilidade e uso possível | O que continua sendo nosso |
|---|---|---|---|
| [rpg-dice-roller](https://github.com/dice-roller/rpg-dice-roller) | MIT; o [pacote npm](https://www.npmjs.com/package/@dice-roller/rpg-dice-roller?activeTab=versions) lista a versão 5.5.4 e declarações TypeScript. | Avaliador independente de interface, para Node e navegador. Se escolhermos Node no servidor, pode ser avaliado para interpretar e calcular fórmulas. A [documentação](https://dice-roller.github.io/documentation/guide/customisation.html) oferece fontes de aleatoriedade configuráveis; para rolagens oficiais no backend, selecionar nodeCrypto explicitamente, em vez do padrão Math.random. | Camada D&D versionada para vantagem/desvantagem, proficiência, salvaguardas, recursos, críticos e validação de permissões. O servidor deve calcular e persistir o resultado canônico; o cliente não deve enviar um total para ser aceito como verdade. |
| [@3d-dice/dice-box](https://github.com/3d-dice/dice-box) | MIT; baseado em BabylonJS/AmmoJS. O [npm](https://www.npmjs.com/package/@3d-dice/dice-box?activeTab=versions) mostra a versão 1.1.4, com publicação bem mais antiga que a do avaliador acima; revisar manutenção e compatibilidade antes de adotar. | Componente visual 3D para JavaScript com build e assets estáticos. Pode ser uma camada opcional de animação depois que a stack e o mobile forem validados. A documentação descreve simulação local e leitura do resultado ao parar; não demonstra, por si só, controle autoritativo de faces pelo servidor. Tratar como risco de integração, não como motor de regras. | Resultado autorizado, animação acessível alternativa, fallback 2D e sincronização inequívoca do resultado final. Validar carregamento/performance em celular antes de incorporar; o pacote publicado é grande. |
| [dice-ui](https://github.com/3d-dice/dice-ui) e [dice-parser-interface](https://github.com/3d-dice/dice-parser-interface) | MIT. Os READMEs exibem áreas WIP/TODO no UI; o parser faz a ponte entre módulos, não fornece uma experiência completa de produto. | Podem servir como referência de integração ou controles isolados, mas não parecem uma base pronta para a interface do jogador. | Construir UI própria para ficha, entrada de rolagem, histórico e estado compartilhado, seguindo o visual aprovado e acessibilidade do RPJOAO. |

### Compartilhamento das rolagens

- Se a stack for Node, [Socket.IO](https://github.com/socketio/socket.io) é MIT e tem manutenção recente; o changelog upstream registra a versão 4.8.4 em setembro de 2026. [Rooms](https://socket.io/docs/v4/rooms/) permitem transmitir a uma campanha, mas só o servidor controla adesão e sala: isso não substitui checagem de usuário, campanha e papel.
- A garantia padrão de [entrega de eventos](https://socket.io/docs/v4/delivery-guarantees/) é at-most-once; eventos perdidos não são reproduzidos automaticamente. Para histórico correto e reconexão, persistir um evento de rolagem com ID, autor, campanha, fórmula/entrada validada, resultado e instante; reconstituir o histórico ou replayar depois do último ID conhecido.
- [Supabase Broadcast](https://supabase.com/docs/guides/realtime/broadcast) é alternativa se o projeto escolher Supabase: tópicos privados podem usar autenticação e políticas RLS. Não é recomendação para adicionar uma dependência antes de decidir a stack.

**Fluxo recomendado, independente da biblioteca:** jogador solicita rolagem → backend confere identidade, campanha e regra → backend calcula com RNG apropriado → persiste evento → emite o mesmo resultado aos membros autorizados. A animação só representa esse evento.

## Skills para Antigravity

A [documentação oficial do Antigravity](https://antigravity.google/docs/skills/?tab=ide) descreve skills com SKILL.md; skills por projeto podem ficar em .agents/skills/, ser versionadas e carregadas pelos agentes. Isso é distinto das skills disponíveis na sessão Codex: elas não são instaladas automaticamente no Antigravity.

| Skill candidata | Situação e encaixe |
|---|---|
| [gemini-frontend-design](https://github.com/google-gemini/demolab/blob/main/skills/gemini-frontend-design/SKILL.md) no repositório [Google Gemini DemoLab](https://github.com/google-gemini/demolab) | Apache-2.0; skill focada em direção visual frontend, respeita framework/tokens existentes e inclui contraste WCAG. Boa candidata opcional para transformar a base visual do jogador em interface responsiva, depois da aprovação. O README do DemoLab avisa que não é um produto oficialmente suportado; usar como guia, não como dependência. |
| Skills comunitárias de [rmyndharis/antigravity-skills](https://github.com/rmyndharis/antigravity-skills) | MIT; release [v2.0.1 de 2026-12-13](https://github.com/rmyndharis/antigravity-skills/releases). architect-review, backend-architect, database-architect e security-scanning-security-hardening são candidatas para revisões pontuais. O catálogo é amplo e genérico: inspecionar/recortar a skill escolhida, evitar instruções que forcem microserviços ou infraestrutura que o projeto não precisa. |
| Skill local de modelagem de regras de RPG | Recomendação de produto; não encontrei uma skill Antigravity confiável e específica para D&D 2024/5. Se útil, criar futuramente uma skill pequena para dados tipados e versionados, fonte/página de referência, escolhas explícitas, cálculo derivado separado de ajustes manuais e proibição de copiar prosa do livro. |

**Skills já disponíveis nesta sessão Codex (não precisam ser instaladas aqui):** prototype, codebase-design, domain-modeling, research, code-review, tdd e as skills de segurança codex-security:threat-model, codex-security:security-scan, codex-security:deep-security-scan, codex-security:assess-patch-risk, codex-security:attack-path-analysis, codex-security:validation, codex-security:verify-fix e codex-security:security-diff-scan. Para Antigravity, as candidatas acima continuam opcionais; podem ser adicionadas ao projeto apenas se trouxerem instruções específicas e úteis.

## Limite de conteúdo da edição

O [SRD 5.2.1 oficial](https://www.dndbeyond.com/srd) identifica a versão atual das regras de 2024 e disponibiliza esse material sob CC BY 4.0 com atribuição. Isso não equivale ao texto completo do Livro do Jogador, Livro do Mestre ou Manual dos Monstros. Para o produto, manter estrutura própria e referências de origem; usar material coberto pelo SRD conforme sua licença, sem presumir que os PDFs completos podem ser reproduzidos.

## Recomendação

Não instalar bibliotecas nesta etapa. Para preparar as próximas passagens de UI, foi instalada de forma local ao projeto a skill [frontend-design do repositório anthropics/skills](https://github.com/anthropics/skills/tree/719bc4d770751e89b8937629f83a2f87bcdef070/skills/frontend-design), sob Apache-2.0, em .agents/skills/frontend-design/ com a licença incluída. Ela fica para a implementação e refinamento depois que a base visual for aprovada; não foi usada para gerar o mockup atual e o Antigravity carrega skills sob demanda. Após escolher stack, prototipar primeiro o fluxo autoritativo de rolagem e histórico. Se Node for escolhido, avaliar rpg-dice-roller no backend com nodeCrypto e Socket.IO com persistência/reconexão; avaliar DiceBox somente como efeito visual opcional. Manter a interface do jogador própria e responsiva.