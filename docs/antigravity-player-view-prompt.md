No projeto remoto RPJOAO no servidor Ubuntu, crie somente um mockup visual estático e responsivo da visão do jogador. Salve apenas um arquivo chamado preview.html na raiz, com CSS, JavaScript mínimo e ilustração SVG original embutidos no próprio arquivo. Não crie backend, autenticação, dependências, package.json, outras páginas ou telas. Não instale pacotes nem use a rede. Não copie arte ou texto dos livros.

Mostre uma única tela Resumo de uma campanha fictícia. O layout precisa priorizar a ficha que o jogador consulta durante a sessão e o conteúdo que o mestre compartilhou com toda a mesa.

Inclua:
- cabeçalho com RPJOAO, campanha fictícia, personagem e estado visual de sessão;
- resumo da personagem com classe e nível;
- faixa compacta para PV, CA, iniciativa, deslocamento e Bônus de Proficiência;
- uma linha com os seis atributos e modificadores;
- rótulos de navegação da ficha: Resumo, Atributos e perícias, Combate, Magias, Equipamento e Anotações. Só o conteúdo de Resumo precisa aparecer;
- área principal “O mestre compartilhou” com uma ilustração original, título breve, contexto fictício e indicação clara de que todos os jogadores da campanha podem ver;
- painel pequeno “Anotação privada”, identificado como visível só para o jogador. Não implemente salvamento;
- um indicador visual discreto para uma atualização recente do mestre, sem implementar sincronização real.

Use três direções de cor no mesmo layout, com um seletor de tema no topo da prévia:
1. Obsidiana e latão: fundo #111318, superfícies #1B2028 e #242B35, texto #F4F0E8, secundário #BDC5CF, latão #D2AA63 e teal #5FA99A.
2. Bosque noturno: fundo #101816, superfícies #19231F e #26332C, texto #F2F0E6, secundário #BEC9BD, ouro #D6B66B e sálvia #73A58E.
3. Pergaminho e tinta: fundo #ECE5D5, cartões #F7F1E5, texto #29271F, secundário #5C584D e acentos #704C25, #315C4A e #8A3841.

Faça a composição desktop em destaque e uma adaptação mobile simples no mesmo arquivo. Use exatamente os mesmos dados e a mesma hierarquia nas três paletas. Mantenha a interface legível, com contraste WCAG 2.2 (4,5:1 para texto comum e 3:1 para texto grande) e sinais além da cor para comunicar estados. Prefira tipografia confortável e ornamentos leves.

Fora desta base visual: chat, rolagens, feed de eventos, mapas, VTT, biblioteca de monstros, telas do mestre e fluxos de autenticação. Termine após criar preview.html e responda com um resumo curto do layout e dos três temas.