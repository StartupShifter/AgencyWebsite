import assert from "node:assert/strict";
import { content } from "../context/content";
import { getPinterestSample } from "../components/dashboard/pinterest-preview-data";
import { parsePinterestReport, parsePinterestWorkflows } from "../convex/pinterestValidators";
import {
  cleanLink,
  formatAmount,
  formatDay,
  formatDays,
  formatPinStats,
  getNumbers,
  getPinApproval,
  getPinMetricChange,
  getPinStatus,
  pinFlowState,
  pinState,
  type PinterestOverview,
  type PinterestWorkflows,
} from "../lib/pinterest-report";

type Ready = PinterestOverview & { workflows: PinterestWorkflows };
function sample(name: string): Ready {
  const state = getPinterestSample(name);
  assert.ok(state.status === "ready" && state.overview?.workflows);
  return state.overview as Ready;
}
const premium = sample("premium"), live = sample("live"), oneTime = sample("one-time"), oneTimeLive = sample("one-time-live"), expired = sample("expired"), paused = sample("paused");
const internal = { agent: "pinterest_agent", runId: "", notes: [] };

// The preview must only show what the server would accept.
for (const { site, report, workflows } of [premium, live, oneTime, oneTimeLive, expired, paused, sample("busy")]) {
  const client = { slug: "acme", ...site };
  if (report) {
    const { reportId, ...rest } = report;
    parsePinterestReport({ schema: "pinterest-report/1", client, report: { id: reportId, ...rest, internal: { ...internal, sources: [] } } }, rest.generatedAt);
  }
  parsePinterestWorkflows({ schema: "pinterest-workflows/1", client, workflows: { ...workflows, internal } }, workflows.updatedAt);
}

// Approvals.
assert.deepEqual(getPinApproval(premium), { approvedAt: null, waiting: true }, "An approval of an older version does not count.");
const approved: Ready = { ...premium, approval: { version: premium.workflows.version, approvedAt: 5 } };
assert.deepEqual(getPinApproval(approved), { approvedAt: 5, waiting: false });
assert.equal(pinFlowState({ state: "proposed" }, true), "approved");
assert.equal(pinFlowState({ state: "paused" }, true), "paused", "An approval does not restart a paused flow.");
assert.equal(pinState({ state: "draft" }, true), "approved");
assert.equal(pinState({ state: "held" }, true), "held");

// The status line is the truth: nothing is called on while something holds it back.
const status = (overview: Ready, edit: Partial<PinterestWorkflows> = {}) => getPinStatus({ ...overview, workflows: { ...overview.workflows, ...edit } }, now);
const now = Date.now(), hour = 3_600_000;
const off = { on: false, reason: "The safety switch is off." };
assert.equal(status(oneTime).key, "needs_connection");
assert.equal(status(oneTime, { connection: { state: "connected" } }).key, "first");
assert.equal(status(premium).key, "earlier");
assert.deepEqual(status(premium, { publishing: off }), { tone: "waiting", key: "held", reason: off.reason });
assert.equal(status(approved).key, "approved");
assert.equal(status(live).key, "live");
assert.equal(status(oneTimeLive).key, "live");
const justApproved: Ready = { ...oneTime, approval: { version: oneTime.workflows.version, approvedAt: 5 } };
assert.equal(status(justApproved).key, "needs_connection", "A yes does not hide a missing connection.");
assert.deepEqual(status(justApproved, { connection: { state: "connected" }, publishing: { on: false, reason: "Waiting for your yes." } }),
  { tone: "waiting", key: "approved", reason: undefined }, "After the yes, the older reason is no longer shown.");
assert.deepEqual(status(justApproved, { connection: { state: "connected" }, state: "approved", publishing: off }), { tone: "waiting", key: "held", reason: off.reason });
assert.equal(status(live, { state: "approved", publishing: off }).key, "held");
// The agent sends its document at least once a day. Silence is not "going out".
assert.equal(status(sample("stale")).key, "stale");
for (const [overview, key] of [[live, "live"], [premium, "earlier"], [approved, "approved"]] as const) {
  assert.equal(status(overview, { updatedAt: now - 47 * hour }).key, key);
  assert.deepEqual(status(overview, { updatedAt: now - 49 * hour }), { tone: "problem", key: "stale", reason: undefined });
}
const silent = { updatedAt: now - 49 * hour };
assert.equal(status(expired, silent).key, "expired", "A known problem is more useful than silence.");
assert.equal(status(paused, silent).key, "paused");
assert.equal(status(live, { ...silent, publishing: off }).key, "held");
// A login ends at its time, whether or not the agent has said so.
for (const state of ["connected", "expires_soon"] as const) {
  assert.equal(status(live, { connection: { state, expiresAt: now - 1 } }).key, "expired");
  assert.equal(status(live, { connection: { state, expiresAt: now + hour } }).key, "live");
}
assert.equal(status(expired).key, "expired");
assert.equal(status(live, { connection: { state: "refused" } }).key, "refused", "A refused login is never shown as going out.");
assert.deepEqual([status(paused).key, status(paused).reason], ["paused", paused.workflows.publishing.reason]);
for (const connection of ["needs_connection", "expired", "refused", "connected"] as const) {
  for (const state of ["awaiting_approval", "approved", "live", "paused"] as const) {
    for (const overview of [premium, approved, live, oneTime]) {
      const { key } = status(overview, { connection: { state: connection }, state, publishing: off });
      const fresh = state === "awaiting_approval" && getPinApproval(overview).approvedAt !== null;
      assert.ok(!["live", "earlier", ...(fresh ? [] : ["approved"])].includes(key), `${connection}/${state} without publishing shows ${key}.`);
    }
  }
}

// Numbers: measured, or missing with the reason. Never a 0 that nobody measured.
const numbers = getNumbers(live.workflows);
assert.deepEqual(numbers.map(({ key, value }) => [key, value]), [["impressions", 1540], ["saves", 27], ["clicks", 19], ["visits", null], ["orders", null], ["revenue", null]]);
assert.equal(numbers[3].why, "Your shop does not count visits from Pinterest yet.");
assert.deepEqual(getNumbers({ totals: { live: 0, scheduled: 0, waiting: 0, saves: 0 } }).map(({ value, why }) => [value, why]), [[null, null], [0, null], [null, null], [null, null], [null, null], [null, null]]);
const copy = content.dashboard;
assert.equal(formatAmount("revenue", 2400, "INR", "en"), "₹2,400");
assert.equal(formatAmount("impressions", 1540, undefined, "en"), "1,540");
assert.equal(formatPinStats({ impressions: 920, orders: 0 }, copy.pinterest.stats, "en"), "Shown 920 · Orders after a visit 0", "A number that was not measured is not shown.");
assert.equal(formatPinStats({}, copy.pinterest.stats, "en"), null);
assert.equal(getPinMetricChange(premium.report!.metrics[0], "weekly", copy.seo.change, "en")?.text, "Up 40%");
assert.equal(getPinMetricChange(premium.report!.metrics[0], "setup", copy.seo.change, "en"), null, "A setup report never shows a trend.");
assert.equal(formatDay("2027-03-22", "en"), "Mar 22, 2027");
assert.match(formatDays("2027-03-20", "2027-01-25", "en"), /^Jan 25.*Mar 20, 2027$/);
assert.equal(cleanLink("https://acme.com/p?size=m&utm_source=pinterest&utm_content=1"), "https://acme.com/p?size=m");

// One-time clients see results, but no comparison with an earlier period, no suggestion and no weekly review.
for (const overview of [oneTime, oneTimeLive]) assert.ok(!/"previous"|suggestion|weekly/.test(JSON.stringify(overview)));
assert.equal(getNumbers(oneTimeLive.workflows)[0].value, 1540);
assert.ok(getNumbers(oneTime.workflows).every(({ value, why }) => value === null && why), "Before the first Pin every number has its reason.");

// Every locale has its own copy for each string, and client text has no jargon.
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
const jargon = /\b(API|token|UTM|CTR|sync|dry run|webhook|OAuth)\b/i;
function compare(base: object, translated: object, path: string) {
  assert.deepEqual(Object.keys(translated), Object.keys(base), `${path}: keys`);
  for (const [key, value] of Object.entries(base)) {
    const own = (translated as Record<string, unknown>)[key];
    if (typeof value !== "string") compare(value, own as object, `${path}.${key}`);
    else {
      assert.ok(typeof own === "string" && own, `${path}.${key} is not translated.`);
      assert.equal(placeholders(own), placeholders(value), `${path}.${key} lost its placeholder.`);
      assert.doesNotMatch(own, jargon, `${path}.${key}`);
    }
  }
}
compare(copy.pinterest, copy.pinterest, "en");
for (const locale of ["ar", "de", "es", "fr", "hi", "it", "ja", "ko", "pt", "ru", "zh"]) {
  const dictionary = (await import(`../context/translations/${locale}`))[locale];
  compare(copy.pinterest, dictionary.dashboard.pinterest, locale);
  assert.ok(dictionary.dashboard.viewNames.pinterest && dictionary.shared.workspaceViewNames.pinterest, `${locale}: view name`);
}
console.log("Pinterest view checks passed: approvals, status, numbers, sample data, and all 11 translations.");
