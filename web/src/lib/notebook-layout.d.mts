export interface NotebookBoardMetrics { width: number; height: number; cardWidth: number; cardHeight: number; columns: number; rows: number; gap: number; }
export function notebookBoardMetrics(width: number, cardCount: number, mobile: boolean, viewportHeight: number): NotebookBoardMetrics;
export function defaultNotebookCardPosition(index: number, metrics: NotebookBoardMetrics): { x: number; y: number };
export function notebookCardPosition(item: { x?: number | null; y?: number | null; sortOrder?: number }, index: number, metrics: NotebookBoardMetrics): { x: number; y: number };

export function notebookCardLimits(metrics: NotebookBoardMetrics): { maxX: number; maxY: number; cardWidth: number; cardHeight: number };
export function clampNotebookCardPosition(position: { x: number; y: number }, metrics: NotebookBoardMetrics): { x: number; y: number };
export function firstFreeNotebookCardPosition(items: Array<{ x?: number | null; y?: number | null; sortOrder?: number }>, metrics: NotebookBoardMetrics): { x: number; y: number };
export function moveNotebookCardSafely(start: { x: number; y: number }, target: { x: number; y: number }, otherPositions: Array<{ x: number; y: number }>, metrics: NotebookBoardMetrics): { x: number; y: number };
export function moveNotebookCardWithSwap(start: { x: number; y: number }, target: { x: number; y: number }, otherPositions: Array<{ x: number; y: number }>, metrics: NotebookBoardMetrics): { position: { x: number; y: number }; swappedIndex: number };
export function moveNotebookCardWithDropTarget(start: { x: number; y: number }, target: { x: number; y: number }, point: { x: number; y: number }, otherPositions: Array<{ x: number; y: number }>, metrics: NotebookBoardMetrics): { position: { x: number; y: number }; swappedIndex: number };
export function moveNotebookCardInDirection(start: { x: number; y: number }, axis: 'x' | 'y', delta: number, otherPositions: Array<{ x: number; y: number }>, metrics: NotebookBoardMetrics): { position: { x: number; y: number }; swappedIndex: number };
export function layoutNotebookCards(items: Array<{ x?: number | null; y?: number | null; sortOrder?: number }>, metrics: NotebookBoardMetrics): Array<{ x: number; y: number }>;
export function planNotebookCardCreation(items: Array<{ id: string; x?: number | null; y?: number | null; sortOrder?: number }>, currentMetrics: NotebookBoardMetrics, nextMetrics: NotebookBoardMetrics, currentHeight?: number): { positions: Array<{ id: string; x: number; y: number }>; position: { x: number; y: number } };
