# Estudo de design — propostas 01 e 02

## 01A · Revisão de Mesa de aventura

- **Pergunta:** como manter o arranjo favorito, usando melhor as laterais e dando presença à mesa ao vivo?
- **Composição:** o layout usa toda a largura disponível, com a navegação alinhada ao recuo mínimo da página. A ficha ocupa a coluna central e a mesa ao vivo ganha uma coluna flexível maior à direita. Em desktop, essa coluna permanece acessível ao rolar a ficha; em tablet ela recebe largura mínima confortável; no celular, vira uma seção de largura total.
- **Indicadores:** vida, classe de armadura, iniciativa e deslocamento agora ficam dentro da visão geral da ficha. Ao abrir Magias, Recursos, Equipamento ou Caderno, a faixa desaparece. O cabeçalho de personagem permanece para orientar a navegação.
- **Revisão responsiva:** desktop prioriza ficha e mesa lado a lado; tablet empilha a área de trabalho da ficha sem apertar a mesa; celular preserva a navegação no rodapé e remove a fixação da coluna ao vivo.
- **Mesa no tablet/celular:** o rodapé fixo inclui **Mesa** (alvo de toque de 44 px) para saltar à área ao vivo. Os resultados de perícia vão para uma região de status global visível e acessível.
- **Arquivo:** v1-revision.html. O v1.html original permanece intacto para comparação.


## 01 · Mesa de aventura

- **Composição:** trilho lateral persistente, ficha central e uma coluna “Mesa ao vivo” para cena compartilhada e rolagens. Os quatro números de combate ficam juntos no topo; atributos e perícias aparecem logo abaixo sem caixas aninhadas.
- **Cores:** mantém o ponto de partida atual (ouro, verde e superfícies em carvão) nos modos escuro e médio; o claro usa papel quente com tinta escura. A separação por bordas e tipografia evita precisar multiplicar cartões.
- **Referências de interação:** [D&D Beyond — Character Builder](https://www.dndbeyond.com/characters/builder) para progressão orientada por seções; [Roll20 — uso em dispositivos móveis](https://help.roll20.net/hc/en-us/articles/4411213438231-Using-Roll20-on-Mobile-Devices) para controles acessíveis por toque; [Foundry D&D 5e](https://foundryvtt.com/packages/dnd5e) para ações, recursos e informação contextual.

## 02 · Caderno de campanha

- **Composição:** cabeçalho editorial de personagem, navegação em linha e uma ficha em formato de página larga; a mesa ao vivo vira uma faixa horizontal própria para imagem do mestre e rolagens recentes. Em telas pequenas, os blocos viram lista vertical e a navegação fica presa ao rodapé.
- **Cores:** mantém o claro em tom de papel, mas muda a tinta para azul-petróleo e usa cobre como destaque. Os modos médio e escuro usam azul profundo e verde-azulado. A intenção é separar identidade editorial da paleta verde e ouro sem adicionar excesso de saturação.
- **Referências de interação:** [HexSheet](https://www.hexsheet.com/) como referência de ficha legível por áreas; [OpenPentacle](https://github.com/arrowedisgaming/OpenPentacle) como referência de organizar dados de personagem em seções; [D&D Beyond — Character Builder](https://www.dndbeyond.com/characters/builder) para hierarquia de criação e revisão.

## 03 · Painel de comando

- **Composição:** a faixa de combate presa no topo reúne campanha, vida, armadura, iniciativa e deslocamento. A navegação fica numa régua curta; abaixo, atributos e perícias ocupam uma matriz compacta sem cartões em cascata. Ações e recursos ficam num painel lateral de toque rápido; cena compartilhada e rolagens formam uma faixa própria. No celular, indicadores rolam horizontalmente e a navegação vai para o rodapé.
- **Cores:** explora azul-ardósia, coral e verde-água. O claro usa pedra e tinta avermelhada, o médio usa verde-ardósia, e o escuro usa azul profundo com sinais de coral. A intenção é dar leitura de painel de jogo sem repetir ouro e verde como destaque dominante.
- **Referências de interação:** [Foundry D&D 5e](https://foundryvtt.com/packages/dnd5e) para ações e recursos próximos da ficha; [Roll20 — uso em dispositivos móveis](https://help.roll20.net/hc/en-us/articles/4411213438231-Using-Roll20-on-Mobile-Devices) para navegação e controles por toque; [HexSheet](https://www.hexsheet.com/) para separar informação de combate em regiões legíveis.


## 04 · Palco da sessão

- **Composição:** a cena compartilhada vira o primeiro elemento e ocupa a largura principal. Em telas largas, a navegação de seções fica numa faixa persistente à esquerda; a identidade da personagem fica sobre a imagem; vida, CA, iniciativa e deslocamento seguem numa faixa enxuta; atributos, perícias e rolagens públicas vêm abaixo. No telefone, a faixa lateral sai da tela e a cena continua em destaque com atalhos em duas linhas.
- **Cores:** azul de tinta, cobre e verde-água no escuro; pedra clara e cobre queimado no modo claro; ardósia e âmbar no modo médio. O contraste separa imagem, controles e resultados sem usar caixas em cada perícia.
- **Referências de interação:** [Foundry D&D 5e](https://foundryvtt.com/packages/dnd5e) para manter ações próximas da ficha; [Roll20 — uso em dispositivos móveis](https://help.roll20.net/hc/en-us/articles/4411213438231-Using-Roll20-on-Mobile-Devices) para controles por toque; [D&D Beyond — Character Builder](https://www.dndbeyond.com/characters/builder) para agrupar informações de personagem por tarefa.

## 05 · Caderno de campo

- **Composição:** a identidade e os indicadores de combate ficam numa faixa lateral persistente em telas largas; as seções e o diário ocupam a coluna principal; atributos ficam numa matriz 3×2 para dar espaço aos nomes completos. No celular, a faixa lateral vira um cabeçalho compacto com vitais roláveis, os atributos usam uma matriz 3×2, a faixa de vitais quebra em duas colunas sem corte, e a navegação fixa fica no rodapé. A cena compartilhada permanece como uma faixa visual curta perto dos atalhos.
- **Cores:** papel de campo, musgo e latão. O claro usa areia e vinho para contraste; o médio usa oliva fechado; o escuro usa carvão quente e latão. A paleta mantém o jogo acolhedor e dá um sinal verde claro para recursos prontos.
- **Referências de interação:** [HexSheet](https://www.hexsheet.com/) para leitura rápida da ficha em áreas; [Roll20 — uso em dispositivos móveis](https://help.roll20.net/hc/en-us/articles/4411213438231-Using-Roll20-on-Mobile-Devices) para hierarquia por toque; [OpenPentacle](https://github.com/arrowedisgaming/OpenPentacle) para separar conteúdo por seções e pacotes.
