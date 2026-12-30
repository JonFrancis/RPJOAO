export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatElapsed(startedAt: string, endedAt?: string | null, now = Date.now()): string {
  const start = new Date(startedAt).getTime();
  const end = endedAt ? new Date(endedAt).getTime() : now;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—';
  const totalSeconds = Math.floor((end - start) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

export function creatorLabel(creator: string | { displayName: string } | undefined): string {
  return typeof creator === 'string' ? creator : creator?.displayName ?? 'Mestre';
}

export function sentenceCasePtBr(value: string): string {
  let capitalizeNext = true;
  let formatted = '';

  for (const character of value) {
    if (capitalizeNext && /\p{L}/u.test(character)) {
      formatted += character.toLocaleUpperCase('pt-BR');
      capitalizeNext = false;
      continue;
    }

    formatted += character;
    if (/[.!?]/u.test(character)) capitalizeNext = true;
  }

  return formatted;
}

const equipmentTermTranslations: Record<string, string> = {
  'dagger': 'adaga', 'daggers': 'adagas',
  "thieves' tools": 'ferramentas de ladrão',
  'staff focus': 'foco de bordão', 'crystal focus': 'foco de cristal',
  'orb focus': 'foco de orbe', 'mistletoe focus': 'foco de visco',
  'scholar pack': 'kit de estudioso', 'spellbook': 'grimório', 'robe': 'túnica',
  'gp': 'po', 'pouch': 'bolsa', 'pouches': 'bolsas',
  'crowbar': 'pé de cabra', 'travel clothes': 'roupas de viagem',
  'bedroll': 'saco de dormir', 'handaxes': 'machadinhas',
  'greataxe': 'machado grande', 'adventurer kit': 'kit de aventureiro',
  'chain mail': 'cota de malha', 'greatsword': 'espada grande',
  'flail': 'mangual', 'javelins': 'azagaias',
  'dungeon explorer kit': 'kit de explorador de masmorras',
  'studded leather': 'armadura de couro batido', 'scimitar': 'cimitarra',
  'shortsword': 'espada curta', 'longbow': 'arco longo',
  'arrows': 'flechas', 'quiver': 'aljava',
  'calligrapher supplies': 'materiais de caligrafia',
  'lamp': 'lamparina', 'oil': 'óleo', 'parchment sheets': 'folhas de pergaminho',
  'fine clothes': 'roupas finas', 'prayer book': 'livro de preces',
  'holy symbol': 'símbolo sagrado', 'priest pack': 'kit de sacerdote',
  'chosen artisan tool': 'ferramenta de artesão à escolha',
  'chosen instrument': 'instrumento à escolha', 'mirror': 'espelho',
  'costumes': 'trajes', 'costume': 'traje', 'perfume': 'perfume',
  'navigator tools': 'ferramentas de navegador', 'rope': 'corda',
  'forgery kit': 'kit de falsificação', 'gaming set': 'conjunto de jogos',
  'leather armor': 'armadura de couro', 'instrument': 'instrumento musical',
  'entertainer pack': 'kit de artista', 'burglar pack': 'kit de arrombador',
  'sickle': 'foice', 'explorer pack': 'kit de explorador',
  'herbalism kit': 'kit de herbalismo', 'occult book': 'livro ocultista',
  'scale mail': 'cota de escamas', 'mace': 'maça',
  'cartographer tools': 'ferramentas de cartógrafo', 'tent': 'barraca',
  'carpenter tools': 'ferramentas de carpinteiro',
  'healer kit': 'kit de curandeiro', 'iron bucket': 'balde de ferro',
  'shovel': 'pá', 'spear': 'lança', 'light crossbow': 'besta leve',
  'bolts': 'virotes', 'manacles': 'algemas',
  'hooded lantern': 'lanterna furta-fogo', 'history book': 'livro de história',
  'philosophy book': 'livro de filosofia',
  'chosen artisan tool or instrument': 'ferramenta de artesão ou instrumento à escolha',
};

export function translateEquipmentChoicePtBr(value: string): string {
  let translatedAny = false;
  const translated = value.split(', ').map((segment) => {
    const marker = /^([A-Z]:\s*)(.*)$/u.exec(segment);
    const markerText = marker?.[1] ?? '';
    const body = marker?.[2] ?? segment;
    const quantityMatch = /^(\d+)\s+(.+)$/u.exec(body);
    const quantity = quantityMatch?.[1] ?? '';
    const term = (quantityMatch?.[2] ?? body).toLocaleLowerCase('pt-BR');
    let translation = equipmentTermTranslations[term];
    if (!translation) return segment;
    if (term === 'oil' && quantity) translation = 'frascos de óleo';
    translatedAny = true;
    return `${markerText}${quantity ? `${quantity} ` : ''}${translation}`;
  });
  return translatedAny ? translated.join(', ') : value;
}

export function ruleDescriptionPtBr(value: { summary?: string; description?: string }): string {
  const description = value.summary?.trim() || value.description?.trim();
  return description ? sentenceCasePtBr(description) : '';
}
