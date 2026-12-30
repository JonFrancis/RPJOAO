# Tema e tokens de cor

Referência para implementar as três paletas da prévia aprovada. Use os tokens semânticos abaixo em telas futuras; evite cores isoladas inline. Os nomes seguem as propriedades já usadas por `preview.html` e acrescentam foco, controles e estados.

## Presets

- **Escuro — Obsidiana e latão:** neutros grafite, texto marfim e acentos de latão/teal.
- **Médio — Bosque noturno:** superfícies verdes profundas, texto marfim e acentos de ouro/sálvia.
- **Claro — Pergaminho e tinta:** superfícies quentes, tinta escura e acentos de madeira/verde/vinho.

## Tokens

| Token | Uso |
|---|---|
| `--bg` | Fundo da página |
| `--surface-1`, `--surface-2` | Cartões e superfícies elevadas |
| `--text`, `--text-muted` | Texto principal e secundário legível |
| `--accent`, `--accent-ink` | Ação principal e conteúdo sobre ela |
| `--secondary-accent` | Realce secundário |
| `--border`, `--border-subtle` | Separadores decorativos |
| `--control-border` | Limite visível de campos e controles |
| `--focus` | Indicador de foco de teclado |
| `--state-success`, `--state-warning`, `--state-danger` | Ícone/realce de estado |
| `--status-bg`, `--status-text` | Fundo e texto de mensagens de estado |

## CSS

```css
:root,
[data-theme="obsidiana"] {
  color-scheme: dark;
  --bg: #111318;
  --surface-1: #1B2028;
  --surface-2: #242B35;
  --text: #F4F0E8;
  --text-muted: #BDC5CF;
  --accent: #D2AA63;
  --accent-ink: #111318;
  --secondary-accent: #5FA99A;
  --border: rgba(210, 170, 99, 0.24);
  --border-subtle: rgba(189, 197, 207, 0.16);
  --control-border: var(--text-muted);
  --focus: var(--text);
  --state-success: #5FA99A;
  --state-warning: #D2AA63;
  --state-danger: #E07870;
  --status-bg: var(--surface-2);
  --status-text: var(--text);
}

[data-theme="bosque"] {
  color-scheme: dark;
  --bg: #101816;
  --surface-1: #19231F;
  --surface-2: #26332C;
  --text: #F2F0E6;
  --text-muted: #BEC9BD;
  --accent: #D6B66B;
  --accent-ink: #101816;
  --secondary-accent: #73A58E;
  --border: rgba(214, 182, 107, 0.24);
  --border-subtle: rgba(190, 201, 189, 0.16);
  --control-border: var(--text-muted);
  --focus: var(--text);
  --state-success: #73A58E;
  --state-warning: #D6B66B;
  --state-danger: #E78A7F;
  --status-bg: var(--surface-2);
  --status-text: var(--text);
}

[data-theme="pergaminho"] {
  color-scheme: light;
  --bg: #ECE5D5;
  --surface-1: #F7F1E5;
  --surface-2: #EFE7D6;
  --text: #29271F;
  --text-muted: #5C584D;
  --accent: #704C25;
  --accent-ink: #F7F1E5;
  --secondary-accent: #315C4A;
  --border: rgba(112, 76, 37, 0.28);
  --border-subtle: rgba(92, 88, 77, 0.18);
  --control-border: var(--text-muted);
  --focus: var(--text);
  --state-success: #315C4A;
  --state-warning: #704C25;
  --state-danger: #8A3841;
  --status-bg: var(--surface-2);
  --status-text: var(--text);
}
```

## Contraste verificado

Cálculo de luminância relativa WCAG para cores opacas. “Mínimo” considera o token comparado com `--bg`, `--surface-1` e `--surface-2`. A coluna de estados considera os acentos de sucesso, aviso e erro. “Texto no acento” compara `--accent-ink` com `--accent`.

| Preset | Texto principal, mínimo | Texto secundário, mínimo | Acentos/estados, mínimo | Texto no acento | Foco em superfícies |
|---|---:|---:|---:|---:|---:|
| Escuro — Obsidiana | 12,55:1 | 8,19:1 | 4,82:1 | 8,56:1 | 12,55:1 |
| Médio — Bosque | 11,54:1 | 7,71:1 | 4,71:1 | 9,52:1 | 11,54:1 |
| Claro — Pergaminho | 11,92:1 | 5,66:1 | 6,06:1 | 6,79:1 | 11,92:1 |

Todas as combinações listadas passam 4,5:1 para texto comum e, portanto, também o mínimo de 3:1 para texto grande. O foco e os limites de controle passam 3:1 contra as superfícies adjacentes. A orientação vem de WCAG 2.2: [contraste de texto](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum) e [contraste não textual](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast).

## Tratamento de foco e estados

- Aplique `outline: 2px solid var(--focus)` e `outline-offset: 2px` em `:focus-visible`. O token `--focus` usa o texto principal, com contraste forte em superfícies e botões de acento.
- Use `--control-border` em campos e controles. Reserve as bordas translúcidas para agrupamento decorativo; elas não devem ser o único sinal de limite ou estado.
- Estados de sucesso, aviso e erro usam `--state-*` no ícone ou indicador, com rótulo textual em `--status-text`. Não comunique estado só pela cor.
- Indique seleção com semântica HTML (`aria-current` ou `aria-pressed`) e uma marca visual adicional, como sublinhado, contorno ou ícone.
- Mantenha texto de controles desabilitados legível com `--text-muted`; não dependa apenas de reduzir opacidade.
- Prefira fundos sólidos `--status-bg` para mensagens. Se usar transparência, recalcule o contraste depois da composição com a superfície real.

## Nota de escopo

O preset chamado **Médio** conserva as superfícies verde-escuras da prévia. Ele se diferencia principalmente pela identidade verde, não por uma luminância intermediária. Se “Médio” precisar significar uma interface visualmente mais clara, isso requer uma decisão de paleta antes de ajustar os hexadecimais.
