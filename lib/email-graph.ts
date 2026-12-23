/**
 * Top-to-bottom layout for one email or Pinterest flow. Kept identical in the client and admin apps
 * (scripts/check-shared-backend.mjs compares the two copies).
 *
 * The longest path runs straight down one column. Every other branch gets the nearest free column,
 * and long connections to the same step share one narrow lane, so they never cross a card.
 */
export type GraphNode = { id: string; type: "trigger" | "wait" | "condition" | "email" | "exit" };
export type PinterestNode = { id: string; type: "trigger" | "make" | "condition" | "approval" | "wait" | "publish" | "results" | "exit" };
export type GraphEdge = { from: string; to: string; label?: string };

type Cell = { layer: number; column: number };
export type GraphPlan = {
  /** Reading order: top to bottom, then left to right. */
  order: string[];
  cells: Map<string, Cell>;
  layers: number;
  /** True for a column that holds cards, false for one that only holds lines. */
  columns: boolean[];
  routes: { edge: GraphEdge; via: Cell[]; straight: boolean }[];
};

/** Expects a flow that passed the contract's graph rules: one trigger, no loops, every step reachable. */
export function planGraph(nodes: { id: string }[], edges: GraphEdge[]): GraphPlan {
  const out = new Map<string, string[]>(nodes.map(node => [node.id, []]));
  const incoming = new Map<string, string[]>(nodes.map(node => [node.id, []]));
  for (const { from, to } of edges) {
    out.get(from)?.push(to);
    incoming.get(to)?.push(from);
  }
  const longest = (links: Map<string, string[]>) => {
    const known = new Map<string, number>();
    const visit = (id: string): number => {
      const cached = known.get(id);
      if (cached !== undefined) return cached;
      const value = Math.max(-1, ...links.get(id)!.map(visit)) + 1;
      known.set(id, value);
      return value;
    };
    for (const node of nodes) visit(node.id);
    return known;
  };
  const layerOf = longest(incoming);
  const stepsLeft = longest(out);

  // A connection that skips layers passes through one invisible point per layer, shared per target.
  const lane = (target: string, layer: number) => `${target}@${layer}`;
  const isLane = (id: string) => id.includes("@");
  const next = new Map<string, string[]>();
  const link = (from: string, to: string) => next.set(from, [...new Set([...(next.get(from) ?? []), to])]);
  const routes = edges.map(edge => {
    const points: string[] = [];
    for (let layer = layerOf.get(edge.from)! + 1; layer < layerOf.get(edge.to)!; layer += 1) points.push(lane(edge.to, layer));
    [edge.from, ...points].forEach((id, index) => link(id, points[index] ?? edge.to));
    for (const id of points) layerOf.set(id, Number(id.split("@")[1]));
    return { edge, points };
  });

  const byLayer = [...layerOf.keys()].sort((a, b) => layerOf.get(a)! - layerOf.get(b)!);
  const left = (id: string) => stepsLeft.get(id.split("@")[0])! + (isLane(id) ? 0.5 : 0);
  /** The child that continues straight down: the one with the most steps after it. */
  const mainChild = (id: string) =>
    (next.get(id) ?? []).reduce<string | undefined>((best, child) => (best === undefined || left(child) >= left(best) ? child : best), undefined);

  // Chains of steps that share a column.
  const chainOf = new Map<string, string[]>();
  const chains: string[][] = [];
  for (const id of byLayer) {
    const parents = byLayer.filter(parent => mainChild(parent) === id && chainOf.get(parent)?.at(-1) === parent);
    const parent = parents.sort((a, b) => Number(isLane(a)) - Number(isLane(b)) || chainOf.get(b)!.length - chainOf.get(a)!.length)[0];
    const chain = parent ? chainOf.get(parent)! : [];
    if (!parent) chains.push(chain);
    chain.push(id);
    chainOf.set(id, chain);
  }

  const columnOf = new Map<string, number>();
  const taken = new Set<string>();
  for (const chain of chains) {
    const parent = byLayer.find(id => next.get(id)?.includes(chain[0]));
    const home = parent === undefined ? 0 : columnOf.get(parent)!;
    let column = home;
    // 0, +1, -1, +2, -2 … from the step it branches off.
    for (let turn = 1; chain.some(id => taken.has(`${column}:${layerOf.get(id)}`)); turn += 1) {
      column = home + (turn % 2 ? Math.ceil(turn / 2) : -turn / 2);
    }
    for (const id of chain) {
      columnOf.set(id, column);
      taken.add(`${column}:${layerOf.get(id)}`);
    }
  }
  const used = [...new Set(columnOf.values())].sort((a, b) => a - b);
  const cell = (id: string): Cell => ({ layer: layerOf.get(id)!, column: used.indexOf(columnOf.get(id)!) });
  const cells = new Map(nodes.map(node => [node.id, cell(node.id)]));
  return {
    order: [...cells].sort(([, a], [, b]) => a.layer - b.layer || a.column - b.column).map(([id]) => id),
    cells,
    layers: Math.max(...[...cells.values()].map(({ layer }) => layer)) + 1,
    columns: used.map((_, index) => [...cells.values()].some(({ column }) => column === index)),
    routes: routes.map(({ edge, points }) => ({
      edge,
      via: points.map(cell),
      straight: mainChild(edge.from) === (points[0] ?? edge.to),
    })),
  };
}

const LANE = 20;
const COLUMN_GAP = 16;
const LAYER_GAP = 34;
/** Room for a line to change columns, and for the Yes / No labels below a condition. */
const TURN_GAP = 52;
const BRANCH_GAP = 58;
export const MIN_CARD = 132;
export const MAX_CARD = 236;

export type PlacedGraph = {
  width: number;
  height: number;
  cardWidth: number;
  cards: { id: string; x: number; y: number }[];
  lines: { key: string; path: string; label?: { text: string; x: number; y: number } }[];
};

/** Turns a plan into pixels. `heights` are the measured card heights at the returned `cardWidth`. */
export function placeGraph(plan: GraphPlan, available: number, heights: ReadonlyMap<string, number>, fallbackHeight = 64): PlacedGraph {
  const cards = plan.columns.filter(Boolean).length;
  const fixed = (plan.columns.length - cards) * LANE + (plan.columns.length - 1) * COLUMN_GAP;
  const cardWidth = Math.floor(Math.min(MAX_CARD, Math.max(MIN_CARD, (available - fixed) / cards)));
  const heightOf = (id: string) => heights.get(id) ?? fallbackHeight;

  let width = 0;
  const centers = plan.columns.map(card => {
    const size = card ? cardWidth : LANE;
    const center = width + size / 2;
    width += size + COLUMN_GAP;
    return center;
  });
  width -= COLUMN_GAP;

  const tops: number[] = [], bottoms: number[] = [];
  let height = 0;
  for (let layer = 0; layer < plan.layers; layer += 1) {
    const ids = plan.order.filter(id => plan.cells.get(id)!.layer === layer);
    tops.push(height);
    bottoms.push(height + Math.max(0, ...ids.map(heightOf)));
    const branches = plan.routes.some(({ edge }) => edge.label && plan.cells.get(edge.from)!.layer === layer);
    const turns = plan.routes.some(({ edge, via }) => {
      const stops = [plan.cells.get(edge.from)!, ...via, plan.cells.get(edge.to)!];
      return stops.some((stop, index) => stop.layer === layer && stops[index + 1] && stops[index + 1].column !== stop.column);
    });
    height = bottoms[layer] + (branches ? BRANCH_GAP : turns ? TURN_GAP : LAYER_GAP);
  }

  const lines = plan.routes.map(({ edge, via, straight }, index) => {
    const from = plan.cells.get(edge.from)!, to = plan.cells.get(edge.to)!;
    const first = via[0] ?? to;
    const side = Math.sign(first.column - from.column);
    const startX = centers[from.column] + (straight ? 0 : (side || 1) * cardWidth * 0.3);
    let x = startX;
    const parts = [`M ${x} ${tops[from.layer] + heightOf(edge.from)}`, `L ${x} ${bottoms[from.layer]}`];
    for (const point of [...via, to]) {
      const target = centers[point.column], startY = bottoms[point.layer - 1], endY = tops[point.layer], middle = (startY + endY) / 2;
      parts.push(x === target ? `L ${target} ${endY}` : `C ${x} ${middle} ${target} ${middle} ${target} ${endY}`);
      if (point !== to) parts.push(`L ${target} ${bottoms[point.layer]}`);
      x = target;
    }
    return {
      key: `${edge.from}-${edge.to}-${index}`,
      path: parts.join(" "),
      ...(edge.label && {
        label: { text: edge.label, x: (startX + centers[first.column]) / 2, y: (bottoms[from.layer] + tops[from.layer + 1]) / 2 },
      }),
    };
  });
  return {
    width,
    height: bottoms[plan.layers - 1],
    cardWidth,
    cards: plan.order.map(id => {
      const { layer, column } = plan.cells.get(id)!;
      return { id, x: centers[column] - cardWidth / 2, y: tops[layer] };
    }),
    lines,
  };
}
