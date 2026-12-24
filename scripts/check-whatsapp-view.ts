import assert from "node:assert/strict";
import { content } from "../context/content";
import { getWhatsappSample, whatsappSampleNames } from "../components/dashboard/whatsapp-preview-data";
import { changedContent, parseWhatsappReport, parseWhatsappWorkflows } from "../convex/whatsappValidators";
import {
  formatWhatsappMetric, formatWhatsappStats, getWhatsappApproval, getWhatsappMetricChange, getWhatsappStatus, isRunning, languageName,
  visibleActions, visibleMetrics, whatsappFlowState, type WhatsappOverview, type WhatsappStatus,
} from "../lib/whatsapp-report";

function sample(name: string): WhatsappOverview {
  const state = getWhatsappSample(name);
  assert.ok(state.status === "ready" && state.overview);
  return state.overview;
}
const internal = { agent: "whatsapp_agent", runId: "", notes: [] };

// The preview must only show what the server would accept.
const full = whatsappSampleNames.filter(name => { const state = getWhatsappSample(name); return state.status === "ready" && state.overview; });
for (const { site, report, workflows } of full.map(sample)) {
  const client = { slug: "acme", ...site };
  const { reportId, ...rest } = report!;
  parseWhatsappReport({ schema: "whatsapp-report/1", client, report: { id: reportId, ...rest, internal: { ...internal, sources: [] } } }, rest.generatedAt);
  parseWhatsappWorkflows({ schema: "whatsapp-workflows/1", client, workflows: { ...workflows, internal } }, rest.generatedAt);
}

const statuses: Record<string, WhatsappStatus> = {
  premium: "waiting", "one-time": "waiting", "not-connected": "not_connected", "not-connected-approved": "not_connected",
  approved: "approved", on: "on", paused: "paused", problem: "problem",
};
assert.deepEqual(Object.fromEntries(full.map(name => [name, getWhatsappStatus(sample(name))])), statuses);

// "On" is never said while something holds it back, whatever the states in the document say.
const on = sample("on"), workflows = on.workflows!;
for (const [change, status, flow] of [
  [{ connection: { ...workflows.connection, live: false } }, "approved", "off"],
  [{ connection: { state: "problem", live: true } }, "problem", "off"],
  [{ connection: { state: "pending", live: true } }, "pending", "off"],
  [{ connection: { state: "not_connected", live: true } }, "not_connected", "off"],
  [{ state: "paused" }, "paused", "paused"],
] as const) {
  const held = { ...workflows, ...change } as typeof workflows;
  assert.equal(getWhatsappStatus({ ...on, workflows: held }), status);
  assert.equal(whatsappFlowState(held.flows[0], held, true), flow);
  assert.equal(isRunning(held), false);
}
assert.equal(whatsappFlowState(workflows.flows[0], workflows, true), "on");

const premium = sample("premium"), oneTime = sample("one-time");
assert.deepEqual(getWhatsappApproval(premium), { approvedAt: null, waiting: true }, "An approval of an older version does not count.");
assert.ok(isRunning(premium.workflows!), "Waiting for a new version does not hide that the rest is running.");
assert.equal(whatsappFlowState(premium.workflows!.flows[2], premium.workflows!, true), "approved");
assert.equal(getWhatsappApproval(sample("not-connected-approved")).waiting, false);

// Plans, missing numbers and measured numbers.
assert.equal(visibleActions(premium.report!.actions, "premium")[0].status, "needs_you");
assert.ok(visibleActions(premium.report!.actions, "premium").some(({ status }) => status === "suggested"));
assert.ok(!visibleActions(premium.report!.actions, "one-time").some(({ status }) => status === "suggested"), "Suggestions belong to the monthly plan.");
const unconnected = { ...premium, workflows: sample("not-connected").workflows };
assert.deepEqual(visibleMetrics(unconnected), [], "Without a number there is nothing to measure, so not even a 0.");
assert.equal(visibleMetrics(sample("not-connected")).length, 2);
const copy = content.dashboard;
const [conversations, , , replied, cost] = premium.report!.metrics;
assert.equal(formatWhatsappMetric(replied, "en"), "77.3%");
assert.equal(formatWhatsappMetric(cost, "en"), "₹2.53");
assert.equal(getWhatsappMetricChange(conversations, "weekly", copy.seo.change, "en")?.text, "Up 25%");
assert.equal(getWhatsappMetricChange(conversations, "setup", copy.seo.change, "en"), null, "A setup report never shows a trend.");
assert.equal(getWhatsappMetricChange(cost, "weekly", copy.seo.change, "en"), null);
assert.equal(formatWhatsappStats({ sent: 22, delivered: 22, read: 19 }, copy.whatsapp.stats, "en"), "Sent 22 · Read at least 19");
assert.equal(formatWhatsappStats({ sent: 22, delivered: 22, read: 19 }, copy.whatsapp.stats, "en", true), "Sent 22 · Delivered 22 · Read at least 19");
assert.equal(formatWhatsappStats({ failed: 1 }, copy.whatsapp.stats, "en"), null, "No empty line for a number the card does not show.");
assert.equal(formatWhatsappStats(undefined, copy.whatsapp.stats, "en"), null);
assert.equal(languageName("en_US", "en"), "American English");

// Contract rule 7: words and steps need a new version; numbers, states and WhatsApp's answers do not.
const edited = (edit: (copy: typeof workflows) => void) => { const next = structuredClone(workflows); edit(next); return changedContent(workflows, next); };
assert.equal(edited(({ flows, templates, connection }) => {
  flows[0].state = "paused"; flows[0].stateReason = "Check"; delete flows[0].nodes[1].stats; flows[0].nodes.reverse(); flows[0].edges.reverse();
  Object.assign(templates[0], { status: "paused", category: "marketing", reason: "Too many complaints" }); connection.quality = "low";
}), null);
for (const edit of [
  ({ flows }) => { flows[0].nodes[1].text![0] += "!"; },
  ({ flows }) => { flows[0].nodes[1].buttons![0] = "My order"; },
  ({ flows }) => { flows[1].nodes[4].title = "Wait 5 hours"; },
  ({ flows }) => { flows[0].edges[1].label = "My order"; },
  ({ flows }) => { flows[0].anytime![0].text = ["Bye."]; },
] as ((copy: typeof workflows) => void)[]) assert.match(edited(edit)!, /^the flow "/);
assert.equal(edited(({ templates }) => { templates[0].body = ["Hello"]; }), 'the template "cod_confirm"');
assert.equal(edited(({ flows }) => { flows.pop(); }), `the flow "${workflows.flows.at(-1)!.key}"`, "A flow that is gone is a change too.");
assert.equal(oneTime.report!.source, "setup");

// Every locale has its own copy for each string and each metric in the contract.
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
function compare(base: object, translated: object, path: string) {
  assert.deepEqual(Object.keys(translated).filter(key => !(key in base) && !path.endsWith("metricLabels")), [], `${path} has unknown keys.`);
  for (const [key, value] of Object.entries(base)) {
    const own = (translated as Record<string, unknown>)[key];
    if (typeof value !== "string") compare(value, (own ?? {}) as object, `${path}.${key}`);
    else {
      assert.ok(typeof own === "string" && own, `${path}.${key} is not translated.`);
      assert.equal(placeholders(own), placeholders(value), `${path}.${key} lost its placeholder.`);
    }
  }
}
const metricKeys = ["flows_ready", "templates_ready", "conversations", "messages_sent", "delivered_rate", "read_rate", "reply_rate", "opt_ins", "opt_outs", "handed_over", "orders", "revenue", "message_cost"];
for (const locale of ["ar", "de", "es", "fr", "hi", "it", "ja", "ko", "pt", "ru", "zh"]) {
  const dictionary = (await import(`../context/translations/${locale}`))[locale];
  compare(copy.whatsapp, dictionary.dashboard.whatsapp ?? {}, locale);
  for (const key of metricKeys) assert.ok(dictionary.dashboard.whatsapp.metricLabels[key], `${locale}: ${key}`);
  assert.ok(dictionary.dashboard.viewNames.whatsapp && dictionary.shared.workspaceViewNames.whatsapp, `${locale}: view name`);
}
console.log("WhatsApp view checks passed: status, approvals, plans, numbers, versions, sample data, and all 11 translations.");
