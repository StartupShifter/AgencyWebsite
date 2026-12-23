import assert from "node:assert/strict";
import { content } from "../context/content";
import { getEmailSample } from "../components/dashboard/email-preview-data";
import { parseEmailReport, parseEmailWorkflows } from "../convex/emailValidators";
import { flowState, formatEmailMetric, formatStats, getApproval, getEmailMetricChange, sortActions, type EmailOverview } from "../lib/email-report";

function sample(name: string): EmailOverview {
  const state = getEmailSample(name);
  assert.ok(state.status === "ready" && state.overview);
  return state.overview;
}
const premium = sample("premium"), oneTime = sample("one-time");
const internal = { agent: "email_agent", runId: "", notes: [] };

// The preview must only show what the server would accept.
for (const { site, report, workflows } of [premium, oneTime]) {
  const client = { slug: "acme", ...site };
  const { reportId, ...rest } = report!;
  parseEmailReport({ schema: "email-report/1", client, report: { id: reportId, ...rest, internal: { ...internal, sources: [] } } }, rest.generatedAt);
  parseEmailWorkflows({ schema: "email-workflows/1", client, workflows: { ...workflows, internal } }, rest.generatedAt);
}

assert.deepEqual(getApproval(premium), { approvedAt: null, waiting: true }, "An approval of an older version does not count.");
const approved = { ...premium, approval: { version: premium.workflows!.version, approvedAt: 5 } };
assert.deepEqual(getApproval(approved), { approvedAt: 5, waiting: false });
assert.equal(flowState(premium.workflows!.flows[1], true), "approved");
assert.equal(flowState(premium.workflows!.flows[2], true), "paused", "An approval does not restart a paused flow.");
assert.equal(getApproval({ workflows: { ...premium.workflows!, state: "live", flows: [premium.workflows!.flows[0]] }, approval: null }).waiting, false);

const copy = content.dashboard;
const [sent, clicks, , revenue] = premium.report!.metrics;
assert.equal(formatEmailMetric(clicks, "en"), "11.9%");
assert.equal(formatEmailMetric(revenue, "en"), "₹9,600");
assert.equal(getEmailMetricChange(revenue, "weekly", copy.seo.change, "en")?.text, "Up 35%");
assert.equal(getEmailMetricChange({ ...revenue, previous: 5 }, "weekly", copy.seo.change, "en"), null);
assert.equal(getEmailMetricChange({ ...sent, previous: undefined }, "weekly", copy.seo.change, "en"), null);
assert.equal(getEmailMetricChange(sent, "setup", copy.seo.change, "en"), null, "A setup report never shows a trend.");
assert.equal(formatStats({ sent: 12, clicked: 3 }, copy.email.stats, "en"), "Sent 12 · Clicked 3", "A number that was not measured is not shown.");
assert.equal(formatStats(undefined, copy.email.stats, "en"), null);
assert.equal(sortActions(premium.report!.actions)[0].status, "needs_you");

// Every locale has its own copy for each string and each metric in the contract.
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
function compare(base: object, translated: object, path: string) {
  for (const [key, value] of Object.entries(base)) {
    const own = (translated as Record<string, unknown>)[key];
    if (typeof value !== "string") compare(value, own as object, `${path}.${key}`);
    else {
      assert.ok(typeof own === "string" && own, `${path}.${key} is not translated.`);
      assert.equal(placeholders(own), placeholders(value), `${path}.${key} lost its placeholder.`);
    }
  }
}
const metricKeys = ["flows_ready", "emails_ready", "emails_sent", "delivered_rate", "click_rate", "orders", "revenue", "unsubscribe_rate"];
for (const locale of ["ar", "de", "es", "fr", "hi", "it", "ja", "ko", "pt", "ru", "zh"]) {
  const dictionary = (await import(`../context/translations/${locale}`))[locale];
  compare(copy.email, dictionary.dashboard.email, locale);
  for (const key of metricKeys) assert.ok(dictionary.dashboard.email.metricLabels[key], `${locale}: ${key}`);
  assert.ok(dictionary.dashboard.viewNames.email && dictionary.shared.workspaceViewNames.email, `${locale}: view name`);
}
console.log("Email view checks passed: approvals, numbers, sample data, and all 11 translations.");
