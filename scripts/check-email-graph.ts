import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkGraph, parseEmailReport, parseEmailWorkflows } from "../convex/emailValidators";
import { MIN_CARD, placeGraph, planGraph, type GraphEdge, type GraphNode } from "../lib/email-graph";

const examples = new URL("../../../agents/email_contract/examples/", import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, examples), "utf8"));
const now = 1797930000000;

/** Lays a flow out at several widths and checks what a reader would notice. */
function check(name: string, nodes: GraphNode[], edges: GraphEdge[], columns?: number) {
  checkGraph(nodes.map(node => ({ ...node, title: "x" })), edges, name);
  const plan = planGraph(nodes, edges);
  if (columns) assert.equal(plan.columns.length, columns, `${name}: columns`);
  const heights = new Map(nodes.map((node, index) => [node.id, 48 + (index % 3) * 30]));
  for (const available of [290, 700, 1100]) {
    const graph = placeGraph(plan, available, heights);
    assert.equal(graph.cards.length, nodes.length);
    assert.equal(graph.lines.length, edges.length);
    assert.ok(graph.cardWidth >= MIN_CARD);
    const boxes = graph.cards.map(card => ({ ...card, right: card.x + graph.cardWidth, bottom: card.y + heights.get(card.id)! }));
    for (const box of boxes) {
      assert.ok(box.x >= 0 && box.right <= graph.width && box.bottom <= graph.height, `${name}: ${box.id} is inside the drawing`);
      for (const other of boxes) {
        assert.ok(box === other || box.x >= other.right || other.x >= box.right || box.y >= other.bottom || other.y >= box.bottom, `${name}: ${box.id} overlaps ${other.id}`);
      }
    }
    for (const edge of edges) {
      const [from, to] = [edge.from, edge.to].map(id => boxes.find(box => box.id === id)!);
      assert.ok(from.bottom < to.y, `${name}: ${edge.from} is above ${edge.to}`);
    }
    // Lines only run vertically beside cards: no vertical stretch may pass through one.
    for (const line of graph.lines) {
      assert.doesNotMatch(line.path, /NaN|undefined/);
      const points = [...line.path.matchAll(/([MLC]) ([-\d. ]+)/g)].map(([, kind, numbers]) => ({ kind, at: numbers.trim().split(" ").map(Number).slice(-2) }));
      points.forEach(({ kind, at: [x, y] }, index) => {
        if (kind !== "L") return;
        const [, startY] = points[index - 1].at;
        for (const box of boxes) assert.ok(x <= box.x || x >= box.right || y <= box.y || startY >= box.bottom, `${name}: a line crosses ${box.id}`);
      });
    }
  }
  return plan;
}
const node = (id: string): GraphNode => ({
  id,
  type: id.startsWith("if") ? "condition" : id.startsWith("exit") ? "exit" : id === "start" ? "trigger" : id.startsWith("wait") ? "wait" : "email",
});
const graph = (links: string) => {
  const edges = links.trim().split(/\s+/).map(link => {
    const [from, to, label] = link.split(">");
    return { from, to, ...(label && { label }) };
  });
  return [[...new Set(edges.flatMap(edge => [edge.from, edge.to]))].map(node), edges] as const;
};

const flow = parseEmailWorkflows(read("workflows"), now).workflows.flows[0];
const example = check("contract example", flow.nodes, flow.edges, 2);
assert.equal(example.order[0], "start");
assert.equal(new Set(["start", "wait_1", "bought_1", "email_1", "wait_2", "bought_2", "email_2", "done"].map(id => example.cells.get(id)!.column)).size, 1, "The main path runs straight down.");

check("two steps", ...graph("start>exit"), 1);
check("diamond", ...graph("start>if if>a>Yes if>b>No a>wait b>wait wait>exit"), 2);
check("shortcut", ...graph("start>if if>a>Yes if>wait>No a>b b>wait wait>exit"), 2);
check("both branches to one step", ...graph("start>if if>exit>Yes if>exit>No"), 1);
check("three checks share one exit", ...graph("start>if1 if1>exit>Yes if1>a>No a>if2 if2>exit>Yes if2>b>No b>if3 if3>exit>Yes if3>c>No c>exit2"), 2);
check("branches in branches", ...graph("start>if1 if1>if2>Yes if1>if3>No if2>a>Yes if2>b>No if3>c>Yes if3>d>No a>exit b>exit c>exit2 d>exit2"));
check("twenty steps", ...graph("start>wait1 wait1>if1 if1>exit1>Yes if1>a>No a>wait2 wait2>if2 if2>b>Yes if2>c>No b>wait3 c>wait3 wait3>if3 if3>exit1>Yes if3>d>No d>wait4 wait4>if4 if4>e>Yes if4>f>No e>wait5 f>g g>wait5 wait5>h h>exit2"));

// The parser accepts the contract examples unchanged and refuses broken graphs.
for (const name of ["weekly-report", "setup-report"]) {
  const { id, ...report } = read(name).report;
  assert.deepEqual(parseEmailReport(read(name), now).report, { reportId: id, ...report });
}
assert.deepEqual(parseEmailWorkflows(read("workflows"), now).workflows, read("workflows").workflows);
const refuse = (links: string, message: RegExp) => {
  const [nodes, edges] = graph(links);
  assert.throws(() => checkGraph(nodes.map(item => ({ ...item, title: "x" })), edges, "flow"), message);
};
refuse("a>exit", /exactly one trigger/);
refuse("start>a a>b b>a", /loop/);
refuse("start>a", /does not end in an exit/);
refuse("start>if if>exit>Yes if>a a>exit", /both labelled/);
refuse("start>if if>exit>Yes", /two outgoing/);
refuse("start>a a>exit a>exit2", /only a condition/);
refuse("start>exit a>exit", /cannot be reached/);
refuse("start>exit exit>exit2", /must not lead/);
assert.throws(() => parseEmailReport({ ...read("weekly-report"), client: read("setup-report").client }, now), /one-time plan/);
console.log("Email flow layout and contract checks passed.");
