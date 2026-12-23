import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { changedPinterestContent, parsePinterestReport, parsePinterestWorkflows } from "../convex/pinterestValidators";
import { MIN_CARD, placeGraph, planGraph } from "../lib/email-graph";

const examples = new URL("../../../agents/pinterest_contract/examples/", import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, examples), "utf8"));
const now = 1797930000000;
type Workflows = ReturnType<typeof parsePinterestWorkflows>["workflows"];

// The parser accepts the contract examples unchanged.
for (const name of ["weekly-report", "setup-report"]) {
  const { id, ...report } = read(name).report;
  assert.deepEqual(parsePinterestReport(read(name), now).report, { reportId: id, ...report });
}
for (const name of ["workflows", "workflows-one-time"]) {
  assert.deepEqual(parsePinterestWorkflows(read(name), now).workflows, read(name).workflows);
}

// Every flow in the examples can be drawn: no card overlaps another, and every step is above the next one.
for (const flow of [...read("workflows").workflows.flows, ...read("workflows-one-time").workflows.flows] as Workflows["flows"]) {
  const plan = planGraph(flow.nodes, flow.edges);
  const main = flow.nodes.filter(({ type }) => type !== "exit").map(({ id }) => plan.cells.get(id)!.column);
  assert.equal(new Set(main).size, 1, `${flow.key}: the main path runs straight down.`);
  const heights = new Map(flow.nodes.map((node, index) => [node.id, 48 + (index % 3) * 30]));
  for (const available of [290, 700, 1100]) {
    const graph = placeGraph(plan, available, heights);
    assert.equal(graph.lines.length, flow.edges.length);
    assert.ok(graph.cardWidth >= MIN_CARD);
    const boxes = graph.cards.map(card => ({ ...card, right: card.x + graph.cardWidth, bottom: card.y + heights.get(card.id)! }));
    for (const box of boxes) {
      assert.ok(box.x >= 0 && box.right <= graph.width && box.bottom <= graph.height, `${flow.key}: ${box.id} is inside the drawing`);
      for (const other of boxes) {
        assert.ok(box === other || box.x >= other.right || other.x >= box.right || box.y >= other.bottom || other.y >= box.bottom, `${flow.key}: ${box.id} overlaps ${other.id}`);
      }
    }
    for (const edge of flow.edges) {
      assert.ok(boxes.find(({ id }) => id === edge.from)!.bottom < boxes.find(({ id }) => id === edge.to)!.y, `${flow.key}: ${edge.from} is above ${edge.to}`);
    }
  }
}

// Broken documents are refused with a message that names the problem.
type Raw = ReturnType<typeof read>;
const refuse = (message: RegExp, edit: (workflows: Raw, document: Raw) => void, example = "workflows") => {
  const document = read(example);
  edit(document.workflows, document);
  assert.throws(() => parsePinterestWorkflows(document, now), message);
};
refuse(/exactly one trigger/, w => w.flows[0].nodes.push({ id: "again_2", type: "trigger", title: "x" }));
refuse(/two existing steps/, w => { w.flows[0].edges[0].to = "nowhere"; });
refuse(/both labelled/, w => { delete w.flows[0].edges[2].label; });
refuse(/only a condition/, w => w.flows[0].edges.push({ from: "start", to: "held" }));
refuse(/loop/, w => { w.flows[0].edges.find((edge: Raw) => edge.from === "results").to = "make"; });
refuse(/does not end in an exit/, w => { w.flows[0].edges = w.flows[0].edges.filter((edge: Raw) => edge.from !== "publish"); });
refuse(/cannot be reached/, w => w.flows[0].nodes.push({ id: "alone", type: "exit", title: "x" }));
refuse(/type must be one of/, w => { w.flows[0].nodes[1].type = "email"; });
refuse(/only allowed on a results step/, w => { w.flows[0].nodes[1].stats = { saves: 1 }; });
refuse(/whole number/, w => { w.flows[0].nodes[0].count.value = 1.5; });
refuse(/unknown field "sent"/, w => { w.flows[0].stats.sent = 1; });
refuse(/unknown field "extra"/, w => { w.pins[0].extra = 1; });
refuse(/flows must have different keys/, w => { w.flows[1].key = w.flows[0].key; });
refuse(/boards must have different keys/, w => { w.boards[1].key = w.boards[0].key; });
refuse(/pins must have different ids/, w => { w.pins[1].id = w.pins[0].id; });
refuse(/pins\[0\]\.flowKey names a flow/, w => { w.pins[0].flowKey = "gone"; });
refuse(/pins\[0\]\.boardKey names a board/, w => { w.pins[0].boardKey = "gone"; });
refuse(/calendar\[0\]\.flowKey names a flow/, w => { w.calendar[0].flowKey = "gone"; });
refuse(/suggestion\.flowKey names a flow/, w => { w.suggestion.flowKey = "gone"; });
refuse(/24 characters/, w => { w.pins[0].id = "abc"; });
for (const address of ["http://acme.com/a.jpg", "javascript:alert(1)", "https://", "data:image/png;base64,AA", "https://me:pw@acme.com/a.jpg"]) {
  refuse(/imageUrl must be an https/, w => { w.pins[0].imageUrl = address; });
  refuse(/link must be an https/, w => { w.pins[0].link = address; });
}
refuse(/url must be an https/, w => { w.pins[0].url = "http://pinterest.com/pin/1"; });
refuse(/plannedAt is too old/, w => { w.pins[0].plannedAt = 1797930000; });
refuse(/longer than 100/, w => { w.pins[0].title = "x".repeat(101); });
refuse(/stateReason must not be empty/, w => { w.pins[4].stateReason = " "; });
refuse(/more than 120/, w => { w.pins = Array.from({ length: 121 }, () => w.pins[0]); });
refuse(/from must be a date/, w => { w.calendar[0].from = "2027-02-30"; });
refuse(/in the future/, w => { w.updatedAt = now + 3 * 86_400_000; });
refuse(/may only be live when/, w => { w.state = "live"; w.publishing = { on: false, reason: "x" }; });
refuse(/publishing\.reason is required/, w => { w.publishing = { on: false }; });
refuse(/needs a working Pinterest login/, w => { w.connection.state = "expired"; });
refuse(/must be false while/, w => { w.state = "paused"; });
refuse(/currency is required/, w => { delete w.totals.currency; });
refuse(/one-time plan/, (w, document) => { document.client.plan = "one-time"; });
assert.throws(() => parsePinterestReport({ ...read("weekly-report"), client: read("setup-report").client }, now), /one-time plan/);

// Contract rule 5: what may change under one version.
const base = parsePinterestWorkflows(read("workflows"), now).workflows;
const change = (edit: (workflows: Workflows) => void) => {
  const next = structuredClone(base);
  edit(next);
  return changedPinterestContent(base, next);
};
const back = (edit: (workflows: Workflows) => void) => {
  const next = structuredClone(base);
  edit(next);
  return changedPinterestContent(next, base);
};
const newPin = (state: Workflows["pins"][number]["state"], more = {}) => ({ ...structuredClone(base.pins[0]), id: "f".repeat(24), state, ...more });
assert.equal(change(() => {}), null);
assert.equal(change(w => {
  w.state = "approved"; w.publishing = { on: false, reason: "x" }; w.summary = "x"; w.missing = []; w.totals.live = 9; w.calendar = [];
  delete w.suggestion;
  Object.assign(w.flows[0], { state: "paused", stateReason: "x", why: "x", stats: {} });
  w.flows[0].nodes[0].count = { value: 99, label: "products" };
  w.flows[0].nodes.find(node => node.type === "results")!.stats = { saves: 99 };
  w.flows[0].nodes.reverse(); w.flows[0].edges.reverse(); w.pins.reverse();
  Object.assign(w.boards[1], { state: "created", pins: 9 });
  Object.assign(w.pins[0], { state: "published", publishedAt: now, stateReason: "x", url: "https://x.test/1", stats: { saves: 1 } });
}), null, "States, numbers, reasons and order are not what a client approves.");
for (const [field, value] of Object.entries({
  imageUrl: "https://x.test/a.jpg", title: "x", description: "x", altText: "x", link: "https://x.test/", boardKey: "festive", flowKey: "season_holi", plannedAt: base.pins[0].plannedAt + 1,
})) assert.match(change(w => { Object.assign(w.pins[0], { [field]: value }); }) ?? "", /The Pin "0+1"/, field);
for (const field of ["name", "description"]) assert.match(change(w => { Object.assign(w.boards[0], { [field]: "x" }); }) ?? "", /The board "matching_sets"/, field);
for (const field of ["name", "goal"]) assert.match(change(w => { Object.assign(w.flows[0], { [field]: "x" }); }) ?? "", /The flow "product_showcase"/, field);
for (const field of ["title", "detail"]) assert.match(change(w => { Object.assign(w.flows[0].nodes[1], { [field]: "x" }); }) ?? "", /The flow "product_showcase"/, field);
assert.match(change(w => { w.flows[0].edges[2].label = "Nope"; }) ?? "", /The flow/);
// Pins that already went out are history: they may come and go. Anything else may not.
for (const state of ["published", "removed"] as const) {
  assert.equal(change(w => { w.pins.push(newPin(state)); }), null, state);
  assert.equal(back(w => { w.pins.push(newPin(state)); }), null, state);
}
for (const state of ["draft", "scheduled", "held", "failed"] as const) {
  assert.match(change(w => { w.pins.push(newPin(state)); }) ?? "", /The Pin "f+"/, state);
  assert.match(back(w => { w.pins.push(newPin(state)); }) ?? "", /The Pin "f+"/, state);
}
const oldParts = (state: Workflows["pins"][number]["state"]) => (w: Workflows) => {
  w.boards.push({ ...w.boards[0], key: "old_board" });
  w.flows.push({ ...structuredClone(w.flows[0]), key: "old_flow" });
  w.pins.push(newPin(state, { boardKey: "old_board", flowKey: "old_flow" }));
};
assert.equal(change(oldParts("published")), null, "A flow and a board that only published Pins use are history too.");
assert.equal(back(oldParts("removed")), null);
assert.match(change(oldParts("scheduled")) ?? "", /The flow "old_flow"/);
assert.match(change(w => { w.boards.push({ ...w.boards[0], key: "empty" }); }) ?? "", /The board "empty"/, "An empty board is part of the version.");
console.log("Pinterest flow layout and contract checks passed.");
