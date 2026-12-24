import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { supportChat, getWhatsappSample } from "../components/dashboard/whatsapp-preview-data";
import { checkWhatsappGraph } from "../convex/whatsappValidators";
import { placeWhatsappGraph, planWhatsappGraph, type WhatsappGraphEdge, type WhatsappGraphNode } from "../lib/whatsapp-graph";

type Flow = { nodes: (WhatsappGraphNode & { title: string })[]; edges: WhatsappGraphEdge[] };

/** Every width a graph is really shown at: a phone, a tablet, and both dashboards on a desktop. */
const WIDTHS = [286, 310, 420, 640, 780, 960];

function check(name: string, { nodes, edges }: Flow, widths = WIDTHS) {
  const plan = planWhatsappGraph(nodes, edges);
  assert.deepEqual([...plan.order].sort(), nodes.map(node => node.id).sort(), `${name}: every step is drawn once.`);
  // Nothing may be lost: each edge is either a line or a note.
  const lines = [...plan.next].flatMap(([from, ways]) => ways.map(way => `${from}>${way.id}:${way.label ?? ""}`));
  const notes = [...plan.jumps].flatMap(([from, ways]) => ways.map(way => `${from}>${way.to}:${way.label ?? ""}`));
  assert.deepEqual([...lines, ...notes].sort(), edges.map(edge => `${edge.from}>${edge.to}:${edge.label ?? ""}`).sort(), `${name}: every way on is shown.`);
  assert.equal(lines.length, nodes.length - 1);

  for (const available of widths) {
    // Uneven heights, as real text gives them.
    const heights = new Map(nodes.map((node, index) => [node.id, 64 + ((index * 37) % 90)]));
    const graph = placeWhatsappGraph(plan, available, heights);
    const at = `${name} at ${available}px`;
    assert.ok(graph.width <= available, `${at}: ${graph.width}px wide, so it would scroll sideways.`);
    assert.ok(graph.cardWidth >= 132, `${at}: cards are too narrow to read.`);
    const boxes = graph.cards.map(card => ({ ...card, right: card.x + graph.cardWidth, bottom: card.y + heights.get(card.id)! }));
    for (const [index, a] of boxes.entries()) {
      assert.ok(a.x >= 0 && a.right <= graph.width + 0.5 && a.y >= 0 && a.bottom <= graph.height + 0.5, `${at}: ${a.id} is cut off.`);
      for (const b of boxes.slice(index + 1)) {
        assert.ok(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y, `${at}: ${a.id} covers ${b.id}.`);
      }
      for (const { from, to } of graph.lines) {
        const [left, right] = [Math.min(from.x, to.x), Math.max(from.x, to.x)], [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
        assert.ok(right <= a.x || left >= a.right || bottom <= a.y || top >= a.bottom, `${at}: a line runs through ${a.id}.`);
      }
      // A line really arrives at every step below the first one.
      if (a.id !== plan.root) {
        assert.ok(graph.lines.some(({ from, to }) => from.x === to.x && from.x === a.x + graph.cardWidth / 2 && Math.max(from.y, to.y) === a.y), `${at}: no line reaches ${a.id}.`);
      }
    }
  }
  return plan;
}

const chat = supportChat(true);
assert.equal(chat.nodes.length, 24);
checkWhatsappGraph(chat.nodes, chat.edges, "sample");
const plan = check("24-step chat", chat);
assert.equal(plan.next.get("main")!.length, 10);
assert.deepEqual(plan.next.get("main")!.map(way => way.label), chat.nodes.find(node => node.id === "main")!.buttons, "Choices keep the order the shopper sees.");
assert.deepEqual(plan.jumps.get("delivery"), [{ to: "main", label: "Main menu", back: true }], "A way back to the menu is a note, not a line.");
assert.deepEqual(plan.jumps.get("order_retry")!.map(jump => [jump.to, jump.back]), [["order_number", true], ["person", false]]);
assert.equal([...plan.next].find(([, ways]) => ways.some(way => way.id === "person"))![0], "main", "A shared step belongs to the shortest way to it.");

for (const name of ["workflows", "workflows-not-connected"]) {
  const file = new URL(`../../../agents/whatsapp_contract/examples/${name}.json`, import.meta.url);
  for (const flow of JSON.parse(await readFile(file, "utf8")).workflows.flows) check(`${name}/${flow.key}`, flow);
}
for (const name of ["premium", "one-time"]) {
  const state = getWhatsappSample(name);
  assert.ok(state.status === "ready");
  for (const flow of state.overview!.workflows!.flows) check(`${name}/${flow.key}`, flow);
}

const node = (id: string, type: WhatsappGraphNode["type"]) => ({ id, type, title: id });
check("shortest flow", { nodes: [node("a", "trigger"), node("b", "exit")], edges: [{ from: "a", to: "b" }] });
check("a menu that leads to itself", {
  nodes: [node("a", "trigger"), node("m", "menu"), node("z", "exit")],
  edges: [{ from: "a", to: "m" }, { from: "m", to: "m", label: "Again" }, { from: "m", to: "z", label: "Finish" }],
});
// The largest flow the contract allows: 40 steps, menus inside menus.
const big = Array.from({ length: 38 }, (_, index) => node(`m${index}`, "menu"));
check("40 steps", {
  nodes: [node("a", "trigger"), ...big, node("z", "exit")],
  edges: [
    { from: "a", to: "m0" },
    ...big.slice(1).map((item, index) => ({ from: `m${Math.floor(index / 4)}`, to: item.id, label: `Choice ${index}` })),
    ...big.flatMap(item => [{ from: item.id, to: "m0", label: "Main menu" }, { from: item.id, to: "z", label: "Finish" }]),
  ],
});
// Deep, not wide: a chain of 19 conditions with an end on each side. It took ten seconds on a phone before branches were remembered.
const chain = Array.from({ length: 19 }, (_, index) => node(`c${index}`, "condition"));
const ends = Array.from({ length: 20 }, (_, index) => node(`e${index}`, "exit"));
const deep = planWhatsappGraph([node("a", "trigger"), ...chain, ...ends], [
  { from: "a", to: "c0" },
  ...chain.flatMap((item, index) => [
    { from: item.id, to: `e${index}`, label: "No" },
    { from: item.id, to: index < 18 ? `c${index + 1}` : "e19", label: "Yes" },
  ]),
]);
const started = performance.now();
assert.equal(placeWhatsappGraph(deep, 286, new Map()).cards.length, 40);
assert.ok(performance.now() - started < 1500, "A deep chat must not hold up the page.");
console.log("WhatsApp graph checks passed: a 24-step chat with 10 choices, the contract examples, loops and 40 steps, at 6 widths.");
