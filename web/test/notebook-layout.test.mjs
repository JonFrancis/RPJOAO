import assert from 'node:assert/strict';
import test from 'node:test';
import { clampNotebookCardPosition, defaultNotebookCardPosition, firstFreeNotebookCardPosition, layoutNotebookCards, moveNotebookCardInDirection, moveNotebookCardSafely, moveNotebookCardWithDropTarget, moveNotebookCardWithSwap, notebookBoardMetrics, notebookCardPosition, planNotebookCardCreation } from '../src/lib/notebook-layout.mjs';

function assertNoOverlap(positions, metrics) {
  for (let first = 0; first < positions.length; first += 1) {
    for (let second = first + 1; second < positions.length; second += 1) {
      const a = positions[first];
      const b = positions[second];
      const ax = (a.x / 100) * metrics.width;
      const ay = (a.y / 100) * metrics.height;
      const bx = (b.x / 100) * metrics.width;
      const by = (b.y / 100) * metrics.height;
      const overlaps = ax < bx + metrics.cardWidth && ax + metrics.cardWidth > bx && ay < by + metrics.cardHeight && ay + metrics.cardHeight > by;
      assert.equal(overlaps, false, 'card positions must not overlap');
    }
  }
}

function overlapCount(positions, metrics) {
  let overlaps = 0;
  for (let first = 0; first < positions.length; first += 1) {
    for (let second = first + 1; second < positions.length; second += 1) {
      const a = positions[first];
      const b = positions[second];
      const ax = (a.x / 100) * metrics.width;
      const ay = (a.y / 100) * metrics.height;
      const bx = (b.x / 100) * metrics.width;
      const by = (b.y / 100) * metrics.height;
      if (ax < bx + metrics.cardWidth && ax + metrics.cardWidth > bx && ay < by + metrics.cardHeight && ay + metrics.cardHeight > by) overlaps += 1;
    }
  }
  return overlaps;
}

function oldCards(count) {
  return Array.from({ length: count }, (_, index) => ({
    sortOrder: index,
    x: 8 + (index % 4) * 23,
    y: 8 + Math.floor(index / 4) * 28,
  }));
}

test('default and first-free card positions are integers at a narrow 350px width', () => {
  const metrics = notebookBoardMetrics(350, 0, true, 844);
  const rawPercent = (8 / 350) * 100;
  assert.equal(Math.round(rawPercent), 2);
  assert.equal(Math.abs(rawPercent - 2.2857142857) < 0.000001, true);

  const defaultPosition = defaultNotebookCardPosition(0, metrics);
  const freePosition = firstFreeNotebookCardPosition([], metrics);
  assert.deepEqual(defaultPosition, { x: 2, y: 1 });
  assert.equal(Number.isInteger(defaultPosition.x), true);
  assert.equal(Number.isInteger(defaultPosition.y), true);
  assert.equal(Number.isInteger(freePosition.x), true);
  assert.equal(Number.isInteger(freePosition.y), true);
});

test('delete first then add on a two-column board reflows legacy slots before choosing a target', () => {
  const currentMetrics = notebookBoardMetrics(700, 4, false, 844);
  const nextMetrics = notebookBoardMetrics(700, 5, false, 844);
  const items = [
    { id: 'b', sortOrder: 1, x: 0, y: 0 },
    { id: 'c', sortOrder: 2, x: 0, y: 0 },
    { id: 'd', sortOrder: 3, x: 40, y: 60 },
    { id: 'e', sortOrder: 4, x: 1, y: 68 },
  ];

  const plan = planNotebookCardCreation(items, currentMetrics, nextMetrics, currentMetrics.height);
  assert.equal(currentMetrics.columns, 2);
  assert.deepEqual(plan.position, { x: 1, y: 68 });
  assert.equal(items.some((item) => item.x === plan.position.x && item.y === plan.position.y), true,
    'the raw persisted position is occupied even though visual reflow moves its card');
  assertNoOverlap([...plan.positions, { id: 'new', ...plan.position }], nextMetrics);
  assert.equal(plan.positions.some((item) => item.x === plan.position.x && item.y === plan.position.y), false);
});

test('mobile 8-to-9 creation uses safe slots and a later fourth-to-last swap remains visible', () => {
  const currentMetrics = notebookBoardMetrics(350, 8, true, 844);
  const nextMetrics = notebookBoardMetrics(350, 9, true, 844);
  const cards = Array.from({ length: 8 }, (_, index) => ({
    id: 'card-' + index,
    sortOrder: index,
    ...defaultNotebookCardPosition(index, currentMetrics),
  }));
  const plan = planNotebookCardCreation(cards, currentMetrics, nextMetrics, currentMetrics.height);
  const created = { id: 'card-new', sortOrder: 8, x: plan.position.x, y: plan.position.y };
  const persisted = [
    ...cards.map((card) => {
      const position = plan.positions.find((candidate) => candidate.id === card.id);
      return { ...card, x: position.x, y: position.y };
    }),
    created,
  ];

  assert.equal(currentMetrics.columns, 1);
  assert.equal(nextMetrics.height, 3088);
  assertNoOverlap(persisted, nextMetrics);
  assert.deepEqual(layoutNotebookCards(persisted, nextMetrics), persisted.map(({ x, y }) => ({ x, y })));

  const selected = persisted[3];
  const target = persisted[8];
  const others = persisted.filter((card) => card.id !== selected.id);
  const move = moveNotebookCardWithSwap(
    { x: selected.x, y: selected.y },
    { x: target.x, y: target.y },
    others.map(({ x, y }) => ({ x, y })),
    nextMetrics,
  );
  assert.notEqual(move.swappedIndex, -1);
  const swappedId = others[move.swappedIndex].id;
  const afterSwap = persisted.map((card) => card.id === selected.id
    ? { ...card, ...move.position }
    : card.id === swappedId
      ? { ...card, x: selected.x, y: selected.y }
      : card);
  assertNoOverlap(afterSwap, nextMetrics);
  assert.deepEqual(layoutNotebookCards(afterSwap, nextMetrics), afterSwap.map(({ x, y }) => ({ x, y })));
});

test('mobile board stacks new cards into enough rows without overlap', () => {
  const metrics = notebookBoardMetrics(350, 4, true, 844);
  assert.equal(metrics.columns, 1);
  assert.equal(metrics.rows, 4);
  assert.equal(metrics.height >= 4 * 320 + 3 * 24 + 16, true);
  assertNoOverlap(Array.from({ length: 4 }, (_, index) => defaultNotebookCardPosition(index, metrics)), metrics);
});

test('desktop board uses available columns for new cards', () => {
  const metrics = notebookBoardMetrics(1095, 6, false, 860);
  assert.equal(metrics.columns, 3);
  assert.equal(metrics.rows, 2);
  assertNoOverlap(Array.from({ length: 6 }, (_, index) => defaultNotebookCardPosition(index, metrics)), metrics);
});

test('legacy saved card positions are remapped on mobile and desktop', () => {
  for (const [width, count, mobile, viewportHeight] of [[350, 4, true, 844], [1095, 6, false, 860]]) {
    const metrics = notebookBoardMetrics(width, count, mobile, viewportHeight);
    const positions = oldCards(count).map((card, index) => notebookCardPosition(card, index, metrics));
    assertNoOverlap(positions, metrics);
  }
});

test('legacy positions still remap after deleting a leading card', () => {
  const metrics = notebookBoardMetrics(350, 3, true, 844);
  const positions = oldCards(4).slice(1).map((card, index) => notebookCardPosition(card, index, metrics));
  assertNoOverlap(positions, metrics);
});

test('a manual position that matches another legacy slot is preserved', () => {
  const metrics = notebookBoardMetrics(350, 3, true, 844);
  const manual = { sortOrder: 0, x: 8, y: 36 };
  assert.deepEqual(notebookCardPosition(manual, 0, metrics), { x: manual.x, y: manual.y });
});

test('manually moved card positions are preserved within the new board', () => {
  const metrics = notebookBoardMetrics(1095, 3, false, 860);
  const moved = { sortOrder: 1, x: 11, y: 19 };
  assert.deepEqual(notebookCardPosition(moved, 1, metrics), { x: moved.x, y: moved.y });
});

test('legacy card arrow movement persists its remapped position on both axes', () => {
  const metrics = notebookBoardMetrics(350, 4, true, 844);
  const legacy = oldCards(4)[1];
  const displayed = notebookCardPosition(legacy, 1, metrics);
  const moved = { sortOrder: legacy.sortOrder, x: displayed.x + 3, y: displayed.y };
  assert.deepEqual(notebookCardPosition(moved, 1, metrics), { x: moved.x, y: moved.y });
});

test('new cards choose a free slot instead of an occupied default position', () => {
  const metrics = notebookBoardMetrics(1095, 3, false, 860);
  const occupiedPosition = defaultNotebookCardPosition(2, metrics);
  const existingCards = [{ sortOrder: 0, x: occupiedPosition.x, y: occupiedPosition.y }];
  const nextPosition = firstFreeNotebookCardPosition(existingCards, metrics);
  assert.deepEqual(nextPosition, defaultNotebookCardPosition(0, metrics));
  assertNoOverlap([occupiedPosition, nextPosition], metrics);
});

test('layout reflows overlapping desktop positions and stacked mobile cards', () => {
  const cards = [
    { sortOrder: 0, x: 3.6, y: 4 },
    { sortOrder: 1, x: 34, y: 4 },
    { sortOrder: 2, x: 64.5, y: 4 },
    { sortOrder: 3, x: 77, y: 36 },
    { sortOrder: 4, x: 8, y: 36 },
    { sortOrder: 5, x: 31, y: 36 },
  ];
  const desktopMetrics = notebookBoardMetrics(891, cards.length, false, 768);
  const desktopPositions = layoutNotebookCards(cards, desktopMetrics);
  assertNoOverlap(desktopPositions, desktopMetrics);

  const mobileMetrics = notebookBoardMetrics(350, cards.length, true, 844);
  const mobilePositions = layoutNotebookCards(cards, mobileMetrics);
  assertNoOverlap(mobilePositions, mobileMetrics);
  assert.equal(mobileMetrics.columns, 1);
  assert.equal(mobileMetrics.rows, cards.length);
});

test('render clamping uses the measured board after its initial resize', () => {
  const initialMetrics = notebookBoardMetrics(1126, 8, false, 625);
  const measuredMetrics = notebookBoardMetrics(889, 8, false, 625);
  const displayed = Array.from({ length: 8 }, (_, index) => defaultNotebookCardPosition(index, measuredMetrics));
  const staleClamp = displayed.map((position) => clampNotebookCardPosition(position, initialMetrics));
  const currentClamp = displayed.map((position) => clampNotebookCardPosition(position, measuredMetrics));

  assert.ok(overlapCount(staleClamp, measuredMetrics) > 0, 'the previous shorter board height would overlap the last row');
  assertNoOverlap(currentClamp, measuredMetrics);
  assert.equal(currentClamp[6].y, displayed[6].y);
});

test('a full default board grows into a free row for the next card', () => {
  const currentMetrics = notebookBoardMetrics(889, 4, false, 625);
  const nextMetrics = notebookBoardMetrics(889, 5, false, 625);
  const currentPositions = Array.from({ length: 4 }, (_, index) => defaultNotebookCardPosition(index, currentMetrics));
  const nextPosition = firstFreeNotebookCardPosition(currentPositions, currentMetrics);
  const existingOnExpandedBoard = currentPositions.map((position) => ({
    x: position.x,
    y: position.y * currentMetrics.height / nextMetrics.height,
  }));

  assert.deepEqual(nextPosition, defaultNotebookCardPosition(4, nextMetrics));
  assertNoOverlap([...existingOnExpandedBoard, nextPosition], nextMetrics);
});

test('collision-safe movement stops at the last clear position instead of resetting the board', () => {
  const metrics = notebookBoardMetrics(889, 4, false, 625);
  const positions = Array.from({ length: 4 }, (_, index) => defaultNotebookCardPosition(index, metrics));
  const moved = moveNotebookCardSafely(
    positions[0],
    { x: positions[0].x + 3, y: positions[0].y },
    positions.slice(1),
    metrics,
  );
  const updated = positions.map((position, index) => index === 0 ? moved : position);
  const items = updated.map((position, sortOrder) => ({ ...position, sortOrder }));

  assert.ok(moved.x > positions[0].x, 'the card still moves toward its neighbor');
  assertNoOverlap(updated, metrics);
  assert.deepEqual(layoutNotebookCards(items, metrics), updated);
});

test('mobile drag keeps a collision margin when the CSS board is smaller than its inline height', () => {
  const metrics = notebookBoardMetrics(350, 8, true, 701);
  const renderedMetrics = { ...metrics, width: 348, height: metrics.height - 2 };
  const positions = Array.from({ length: 8 }, (_, index) => defaultNotebookCardPosition(index, metrics));
  const moved = moveNotebookCardSafely(
    positions[2],
    { x: positions[2].x, y: positions[2].y + (24 / metrics.height) * 100 },
    positions.filter((_, index) => index !== 2),
    metrics,
  );
  const actual = positions.map((position, index) => index === 2 ? moved : position);
  assertNoOverlap(actual, renderedMetrics);
  assert.ok(moved.y > positions[2].y, 'the card still moves down toward the next card');
});

test('dropping on an occupied card swaps positions across a full desktop board', () => {
  const metrics = notebookBoardMetrics(1434, 8, false, 768);
  const positions = Array.from({ length: 8 }, (_, index) => defaultNotebookCardPosition(index, metrics));
  assert.equal(metrics.columns, 4);
  assert.equal(metrics.rows, 2);
  const move = moveNotebookCardWithSwap(positions[0], positions[5], positions.slice(1), metrics);
  const swappedIndex = move.swappedIndex + 1;
  const updated = positions.map((position, index) => index === 0
    ? move.position
    : index === swappedIndex
      ? positions[0]
      : position);
  const items = updated.map((position, sortOrder) => ({ ...position, sortOrder }));

  assert.deepEqual(move.position, positions[5]);
  assert.equal(swappedIndex, 5);
  assertNoOverlap(updated, metrics);
  assert.deepEqual(layoutNotebookCards(items, metrics), updated);
});

test('directional controls swap neighboring cards across a full mobile board', () => {
  const metrics = notebookBoardMetrics(348, 8, true, 700);
  const positions = Array.from({ length: 8 }, (_, index) => defaultNotebookCardPosition(index, metrics));
  assert.equal(metrics.columns, 1);
  assert.equal(metrics.rows, 8);
  const move = moveNotebookCardInDirection(positions[3], 'y', 1, positions.filter((_, index) => index !== 3), metrics);
  const swappedIndex = [0, 1, 2, 4, 5, 6, 7][move.swappedIndex];
  const updated = positions.map((position, index) => index === 3
    ? move.position
    : index === swappedIndex
      ? positions[3]
      : position);

  assert.deepEqual(move.position, positions[4]);
  assert.equal(swappedIndex, 4);
  assertNoOverlap(updated, metrics);
  assert.deepEqual(layoutNotebookCards(updated.map((position, sortOrder) => ({ ...position, sortOrder })), metrics), updated);
});

test('directional controls move desktop cards by one slot and swap an occupied neighbor', () => {
  const metrics = notebookBoardMetrics(1434, 8, false, 768);
  const positions = Array.from({ length: 8 }, (_, index) => defaultNotebookCardPosition(index, metrics));
  const move = moveNotebookCardInDirection(positions[0], 'x', 1, positions.slice(1), metrics);

  assert.deepEqual(move.position, positions[1]);
  assert.equal(move.swappedIndex, 0);
  assertNoOverlap([move.position, positions[0], ...positions.slice(2)], metrics);
});

test('drag drop swaps with the card under the pointer even when the dragged rectangle overlaps an earlier neighbor', () => {
  const metrics = notebookBoardMetrics(889, 8, false, 1200);
  const positions = Array.from({ length: 8 }, (_, index) => defaultNotebookCardPosition(index, metrics));
  assert.equal(metrics.columns, 2);
  const targetCard = positions[5];
  const point = {
    x: (targetCard.x / 100) * metrics.width + metrics.cardWidth / 2,
    y: (targetCard.y / 100) * metrics.height + metrics.cardHeight / 2,
  };
  const offsetTarget = {
    x: point.x - 300,
    y: point.y - 22,
  };
  const move = moveNotebookCardWithDropTarget(
    positions[0],
    { x: (offsetTarget.x / metrics.width) * 100, y: (offsetTarget.y / metrics.height) * 100 },
    point,
    positions.slice(1),
    metrics,
  );

  assert.equal(move.swappedIndex, 4, 'card-5 is the fifth entry after excluding card-0');
  assert.deepEqual(move.position, targetCard);
  const updated = positions.map((position, index) => index === 0
    ? move.position
    : index === 5
      ? positions[0]
      : position);
  assertNoOverlap(updated, metrics);
  assert.deepEqual(layoutNotebookCards(updated.map((position, sortOrder) => ({ ...position, sortOrder })), metrics), updated);
});

test('dragging through the gap between cards does not trigger an accidental swap', () => {
  const metrics = notebookBoardMetrics(889, 8, false, 1200);
  const positions = Array.from({ length: 8 }, (_, index) => defaultNotebookCardPosition(index, metrics));
  const point = {
    x: (positions[0].x / 100) * metrics.width + metrics.cardWidth + metrics.gap / 2,
    y: (positions[0].y / 100) * metrics.height + metrics.cardHeight / 2,
  };
  const target = {
    x: ((point.x - 300) / metrics.width) * 100,
    y: ((point.y - 22) / metrics.height) * 100,
  };
  const move = moveNotebookCardWithDropTarget(positions[0], target, point, positions.slice(1), metrics);

  assert.equal(move.swappedIndex, -1);
  assertNoOverlap(positions.map((position, index) => index === 0 ? move.position : position), metrics);
});
