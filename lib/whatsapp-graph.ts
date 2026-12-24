/**
 * Layout for one WhatsApp flow. Kept identical in the client and admin apps
 * (scripts/check-shared-backend.mjs compares the two copies).
 *
 * A chat may lead back to its menu and many answers may end in the same step. Drawing each of those as a line
 * turns a real chatbot into a knot, so every step is placed once, below the first step that leads to it, and any
 * other way into it becomes a short note on the step it comes from ("Back to: Main menu"). What is left is a tree:
 * its branches sit side by side and wrap into rows when there is no room, so no line ever crosses a card.
 */
export type WhatsappStepType = "trigger" | "wait" | "condition" | "message" | "menu" | "question" | "lookup" | "handover" | "exit";
export type WhatsappGraphNode = { id: string; type: WhatsappStepType };
export type WhatsappGraphEdge = { from: string; to: string; label?: string };

export type WhatsappJump = { to: string; label?: string; back: boolean };
export type WhatsappPlan = {
  root: string;
  /** Reading order: down each branch, then on to the next one. */
  order: string[];
  /** The steps drawn below a step, with the label of the way to them. */
  next: Map<string, { id: string; label?: string }[]>;
  /** Ways on to a step that is drawn elsewhere. `back` is true when it was passed on the way here. */
  jumps: Map<string, WhatsappJump[]>;
  /** Steps whose branches keep the order of the choices the shopper sees. */
  menus: Set<string>;
};

/** Expects a flow that passed the contract's graph rules: one trigger, every step reachable. Loops are fine. */
export function planWhatsappGraph(nodes: WhatsappGraphNode[], edges: WhatsappGraphEdge[]): WhatsappPlan {
  const root = (nodes.find(node => node.type === "trigger") ?? nodes[0]).id;
  const out = new Map<string, WhatsappGraphEdge[]>(nodes.map(node => [node.id, []]));
  for (const edge of edges) out.get(edge.from)?.push(edge);

  // Nearest first: a step shared by several branches belongs to the shortest way to it.
  const parent = new Map<string, string>();
  const next: WhatsappPlan["next"] = new Map(nodes.map(node => [node.id, []]));
  const others: WhatsappGraphEdge[] = [];
  const seen = new Set([root]);
  for (const id of seen) {
    for (const edge of out.get(id) ?? []) {
      if (seen.has(edge.to) || !out.has(edge.to)) {
        others.push(edge);
        continue;
      }
      seen.add(edge.to);
      parent.set(edge.to, id);
      next.get(id)!.push({ id: edge.to, label: edge.label });
    }
  }
  const passed = (step: string, before: string) => {
    for (let id: string | undefined = step; id !== undefined; id = parent.get(id)) if (id === before) return true;
    return false;
  };
  const jumps: WhatsappPlan["jumps"] = new Map(nodes.map(node => [node.id, []]));
  for (const { from, to, label } of others) if (out.has(to)) jumps.get(from)!.push({ to, label, back: passed(from, to) });

  const menus = new Set(nodes.filter(node => node.type === "menu").map(node => node.id));
  const depth = (id: string): number => 1 + Math.max(0, ...next.get(id)!.map(child => depth(child.id)));
  // Away from menus the longest way on goes first, so the main path runs straight down.
  for (const [id, children] of next) if (!menus.has(id)) children.sort((a, b) => depth(b.id) - depth(a.id));

  const order: string[] = [];
  const read = (id: string) => {
    order.push(id);
    for (const child of next.get(id)!) read(child.id);
  };
  read(root);
  return { root, order, next, jumps, menus };
}

/** Space below a card before the next one, or before the line its branches hang from. */
const DROP = 14;
const BRANCH_DROP = 10;
const COLUMN_GAP = 16;
const ROW_GAP = 26;
/** The lane on the left that carries the line down to further rows. */
const LANE = 18;
const MIN_CARD = 132;
const WIDE = 560;
const CARD = 176;
const NARROW_CARD = 236;

type Point = { x: number; y: number };
export type PlacedWhatsappGraph = {
  width: number;
  height: number;
  cardWidth: number;
  cards: (Point & { id: string })[];
  /** Straight pieces only: horizontal or vertical. */
  lines: { from: Point; to: Point }[];
};
type Block = Omit<PlacedWhatsappGraph, "cardWidth"> & { center: number };

const move = (block: Block, dx: number, dy: number) => ({
  cards: block.cards.map(card => ({ ...card, x: card.x + dx, y: card.y + dy })),
  lines: block.lines.map(({ from, to }) => ({ from: { x: from.x + dx, y: from.y + dy }, to: { x: to.x + dx, y: to.y + dy } })),
});

/** Turns a plan into pixels. `heights` are the measured heights at the returned `cardWidth`. */
export function placeWhatsappGraph(
  plan: WhatsappPlan, available: number, heights: ReadonlyMap<string, number>, fallbackHeight = 72,
): PlacedWhatsappGraph {
  const place = (cardWidth: number) => {
    // A branch that does not fit is laid out a second time, narrower. Remembered, or a deep chat takes seconds.
    const known = new Map<string, Block>();
    const block = (id: string, room: number): Block => {
      const key = `${room} ${id}`;
      const result = known.get(key) ?? layOut(id, room);
      known.set(key, result);
      return result;
    };
    const layOut = (id: string, room: number): Block => {
      const height = heights.get(id) ?? fallbackHeight;
      const children = plan.next.get(id)!;
      const card = (center: number) => ({ id, x: center - cardWidth / 2, y: 0 });
      if (!children.length) return { width: cardWidth, height, center: cardWidth / 2, cards: [card(cardWidth / 2)], lines: [] };
      if (children.length === 1) {
        const below = block(children[0].id, room);
        const moved = move(below, 0, height + DROP);
        return {
          width: below.width,
          height: height + DROP + below.height,
          center: below.center,
          cards: [card(below.center), ...moved.cards],
          lines: [{ from: { x: below.center, y: height }, to: { x: below.center, y: height + DROP } }, ...moved.lines],
        };
      }

      const total = (blocks: Block[]) => blocks.reduce((sum, item) => sum + item.width + COLUMN_GAP, -COLUMN_GAP);
      let blocks = children.map(child => block(child.id, room));
      let rows = [blocks];
      const wraps = total(blocks) > room;
      if (wraps) {
        blocks = children.map(child => block(child.id, room - LANE));
        rows = [];
        for (const item of blocks) {
          const row = rows.at(-1);
          if (row && total([...row, item]) <= room - LANE) row.push(item);
          else rows.push([item]);
        }
      }

      const cards: Block["cards"] = [], lines: Block["lines"] = [];
      const start = wraps ? LANE : 0;
      let top = height + BRANCH_DROP, width = 0, center = 0, lastBus = top;
      rows.forEach((row, index) => {
        const bus = top;
        const centers: number[] = [];
        let x = start;
        for (const item of row) {
          const moved = move(item, x, bus + BRANCH_DROP);
          cards.push(...moved.cards);
          lines.push(...moved.lines, { from: { x: x + item.center, y: bus }, to: { x: x + item.center, y: bus + BRANCH_DROP } });
          centers.push(x + item.center);
          x += item.width + COLUMN_GAP;
        }
        width = Math.max(width, x - COLUMN_GAP);
        // A menu sits above the middle of its choices, any other step straight above its main path.
        // One branch per row reads as an outline: the step keeps the edge and its branches are set in below it.
        if (index === 0) {
          if (wraps && blocks.length === rows.length) center = cardWidth / 2;
          else center = plan.menus.has(id) ? (centers[0] + centers.at(-1)!) / 2 : centers[0];
        }
        lines.push({
          from: { x: wraps ? LANE / 2 : Math.min(center, centers[0]), y: bus },
          to: { x: Math.max(centers.at(-1)!, index === 0 ? center : 0), y: bus },
        });
        lastBus = bus;
        top = bus + BRANCH_DROP + Math.max(...row.map(item => item.height)) + ROW_GAP;
      });
      lines.push({ from: { x: center, y: height }, to: { x: center, y: height + BRANCH_DROP } });
      if (rows.length > 1) lines.push({ from: { x: LANE / 2, y: height + BRANCH_DROP }, to: { x: LANE / 2, y: lastBus } });
      return { width, height: top - ROW_GAP, center, cards: [card(center), ...cards], lines };
    };
    return block(plan.root, available);
  };

  let cardWidth = available >= WIDE ? CARD : Math.max(MIN_CARD, Math.min(NARROW_CARD, Math.floor(available)));
  let placed = place(cardWidth);
  while (placed.width > available && cardWidth > MIN_CARD) {
    cardWidth = Math.max(MIN_CARD, cardWidth - 8);
    placed = place(cardWidth);
  }
  const { width, height, cards, lines } = placed;
  return { width, height, cardWidth, cards, lines };
}
