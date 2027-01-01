const CARD_HEIGHT = 320;
const CARD_GAP = 24;
const BOARD_GUTTER = 8;
const BOARD_PADDING = 16;
const COLLISION_MARGIN = 2;

export function notebookBoardMetrics(width, cardCount, mobile, viewportHeight) {
  const safeWidth = Math.max(320, Number.isFinite(width) ? width : 0);
  const cardWidth = Math.min(mobile ? 300 : 320, Math.max(0, safeWidth - BOARD_PADDING));
  const columns = Math.max(1, Math.floor((safeWidth - BOARD_PADDING + CARD_GAP) / (cardWidth + CARD_GAP)));
  const rows = Math.max(1, Math.ceil(Math.max(1, cardCount) / columns));
  const minimumHeight = mobile ? 780 : Math.max(680, Math.min(viewportHeight * 0.78, 860));
  const requiredHeight = BOARD_PADDING + rows * CARD_HEIGHT + (rows - 1) * CARD_GAP;
  return { width: safeWidth, height: Math.max(minimumHeight, requiredHeight), cardWidth, cardHeight: CARD_HEIGHT, columns, rows, gap: CARD_GAP };
}

export function defaultNotebookCardPosition(index, metrics) {
  const column = index % metrics.columns;
  const row = Math.floor(index / metrics.columns);
  const left = BOARD_GUTTER + column * (metrics.cardWidth + metrics.gap);
  const top = BOARD_GUTTER + row * (metrics.cardHeight + metrics.gap);
  const maxLeft = Math.max(BOARD_GUTTER, metrics.width - metrics.cardWidth - BOARD_GUTTER);
  const maxTop = Math.max(BOARD_GUTTER, metrics.height - metrics.cardHeight - BOARD_GUTTER);
  const maxX = Math.floor(((metrics.width - metrics.cardWidth) / metrics.width) * 100);
  const maxY = Math.floor(((metrics.height - metrics.cardHeight) / metrics.height) * 100);
  return {
    x: Math.max(0, Math.min(maxX, Math.round((Math.min(left, maxLeft) / metrics.width) * 100))),
    y: Math.max(0, Math.min(maxY, Math.round((Math.min(top, maxTop) / metrics.height) * 100))),
  };
}

export function notebookCardPosition(item, index, metrics) {
  const fallback = defaultNotebookCardPosition(index, metrics);
  const stableOrder = Number.isInteger(item.sortOrder) && item.sortOrder >= 0 ? item.sortOrder : index;
  const oldDefaultX = 8 + (stableOrder % 4) * 23;
  const oldDefaultY = 8 + Math.floor(stableOrder / 4) * 28;
  const matchesOldDefault = (item.x == null || Math.abs(item.x - oldDefaultX) < 0.01)
    && (item.y == null || Math.abs(item.y - oldDefaultY) < 0.01);
  if (matchesOldDefault) return fallback;

  const maxX = Math.max(0, ((metrics.width - metrics.cardWidth) / metrics.width) * 100);
  const maxY = Math.max(0, ((metrics.height - metrics.cardHeight) / metrics.height) * 100);
  return {
    x: Math.max(0, Math.min(maxX, item.x ?? fallback.x)),
    y: Math.max(0, Math.min(maxY, item.y ?? fallback.y)),
  };
}

function positionsOverlap(first, second, metrics) {
  const left = (first.x / 100) * metrics.width;
  const top = (first.y / 100) * metrics.height;
  const otherLeft = (second.x / 100) * metrics.width;
  const otherTop = (second.y / 100) * metrics.height;
  return left < otherLeft + metrics.cardWidth + COLLISION_MARGIN
    && left + metrics.cardWidth > otherLeft - COLLISION_MARGIN
    && top < otherTop + metrics.cardHeight + COLLISION_MARGIN
    && top + metrics.cardHeight > otherTop - COLLISION_MARGIN;
}

function firstFreePosition(occupied, metrics) {
  const capacity = Math.max(metrics.rows * metrics.columns, occupied.length + 1);
  for (let slot = 0; slot < capacity; slot += 1) {
    const candidate = defaultNotebookCardPosition(slot, metrics);
    if (!occupied.some((position) => positionsOverlap(candidate, position, metrics))) return candidate;
  }
  return defaultNotebookCardPosition(occupied.length, metrics);
}

export function notebookCardLimits(metrics) {
  return {
    maxX: Math.max(0, ((metrics.width - metrics.cardWidth) / metrics.width) * 100),
    maxY: Math.max(0, ((metrics.height - metrics.cardHeight) / metrics.height) * 100),
    cardWidth: metrics.cardWidth,
    cardHeight: metrics.cardHeight,
  };
}

export function clampNotebookCardPosition(position, metrics) {
  const limits = notebookCardLimits(metrics);
  return {
    x: Math.max(0, Math.min(limits.maxX, position.x)),
    y: Math.max(0, Math.min(limits.maxY, position.y)),
  };
}

export function layoutNotebookCards(items, metrics) {
  const desired = items.map((item, index) => notebookCardPosition(item, index, metrics));
  for (let first = 0; first < desired.length; first += 1) {
    for (let second = first + 1; second < desired.length; second += 1) {
      if (positionsOverlap(desired[first], desired[second], metrics)) {
        return items.map((_, index) => defaultNotebookCardPosition(index, metrics));
      }
    }
  }
  return desired;
}

export function firstFreeNotebookCardPosition(items, metrics) {
  const rows = Math.max(metrics.rows, Math.ceil((items.length + 1) / metrics.columns));
  if (rows === metrics.rows) return firstFreePosition(layoutNotebookCards(items, metrics), metrics);

  const height = Math.max(metrics.height, BOARD_PADDING + rows * CARD_HEIGHT + (rows - 1) * metrics.gap);
  const expandedMetrics = { ...metrics, rows, height };
  const scaleY = metrics.height / height;
  const expandedItems = layoutNotebookCards(items, metrics).map((position) => ({
    x: position.x,
    y: position.y * scaleY,
  }));
  return firstFreePosition(expandedItems, expandedMetrics);
}

export function planNotebookCardCreation(items, currentMetrics, nextMetrics, currentHeight = currentMetrics.height) {
  const currentPositions = layoutNotebookCards(items, currentMetrics);
  const expandBoard = nextMetrics.height > currentHeight;
  const maxCurrentY = Math.max(0, ((currentHeight - currentMetrics.cardHeight) / currentHeight) * 100);
  let positions = items.map((item, index) => {
    const visible = currentPositions[index];
    const y = expandBoard
      ? Math.round((Math.min(maxCurrentY, Math.max(0, visible.y)) * currentHeight) / nextMetrics.height)
      : Math.round(visible.y);
    return { id: item.id, x: Math.round(visible.x), y };
  });
  const positionById = new Map(positions.map((position) => [position.id, position]));
  const nextItems = items.map((item) => {
    const position = positionById.get(item.id);
    return { ...item, x: position.x, y: position.y };
  });
  let candidate = firstFreeNotebookCardPosition(nextItems, nextMetrics);
  candidate = { x: Math.round(candidate.x), y: Math.round(candidate.y) };

  const hasOverlap = (existing, next) => [
    ...existing.map((position) => ({ x: position.x, y: position.y })),
    next,
  ].some((position, index, all) => all.slice(index + 1).some((other) => positionsOverlap(position, other, nextMetrics)));
  if (hasOverlap(positions, candidate)) {
    positions = items.map((item, index) => ({
      id: item.id,
      ...defaultNotebookCardPosition(index, nextMetrics),
    }));
    candidate = defaultNotebookCardPosition(items.length, nextMetrics);
    if (hasOverlap(positions, candidate)) {
      throw new Error('The card board cannot fit another non-overlapping slot at these dimensions.');
    }
  }

  return { positions, position: candidate };
}

export function moveNotebookCardSafely(start, target, otherPositions, metrics) {
  const safeTarget = clampNotebookCardPosition(target, metrics);
  if (!otherPositions.some((other) => positionsOverlap(safeTarget, other, metrics))) return safeTarget;

  const distance = Math.max(
    Math.abs(safeTarget.x - start.x) * metrics.width / 100,
    Math.abs(safeTarget.y - start.y) * metrics.height / 100,
  );
  const steps = Math.max(1, Math.ceil(distance));
  for (let step = steps - 1; step >= 0; step -= 1) {
    const fraction = step / steps;
    const candidate = clampNotebookCardPosition({
      x: start.x + (safeTarget.x - start.x) * fraction,
      y: start.y + (safeTarget.y - start.y) * fraction,
    }, metrics);
    if (!otherPositions.some((other) => positionsOverlap(candidate, other, metrics))) return candidate;
  }
  return clampNotebookCardPosition(start, metrics);
}

export function moveNotebookCardWithSwap(start, target, otherPositions, metrics) {
  const safeTarget = clampNotebookCardPosition(target, metrics);
  const swappedIndex = otherPositions.findIndex((other) => positionsOverlap(safeTarget, other, metrics));
  if (swappedIndex >= 0) return { position: otherPositions[swappedIndex], swappedIndex };
  return {
    position: moveNotebookCardSafely(start, safeTarget, otherPositions, metrics),
    swappedIndex: -1,
  };
}

export function moveNotebookCardWithDropTarget(start, target, point, otherPositions, metrics) {
  const targetIndex = otherPositions.findIndex((position) => {
    const left = (position.x / 100) * metrics.width;
    const top = (position.y / 100) * metrics.height;
    return point.x >= left && point.x <= left + metrics.cardWidth
      && point.y >= top && point.y <= top + metrics.cardHeight;
  });
  if (targetIndex >= 0) return { position: otherPositions[targetIndex], swappedIndex: targetIndex };
  return { position: moveNotebookCardSafely(start, target, otherPositions, metrics), swappedIndex: -1 };
}

export function moveNotebookCardInDirection(start, axis, delta, otherPositions, metrics) {
  const direction = delta < 0 ? -1 : 1;
  const step = axis === 'x'
    ? ((metrics.cardWidth + metrics.gap) / metrics.width) * 100
    : ((metrics.cardHeight + metrics.gap) / metrics.height) * 100;
  const target = axis === 'x'
    ? { x: start.x + direction * step, y: start.y }
    : { x: start.x, y: start.y + direction * step };
  return moveNotebookCardWithSwap(start, target, otherPositions, metrics);
}
