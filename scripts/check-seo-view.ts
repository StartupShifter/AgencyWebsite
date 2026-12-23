import assert from "node:assert/strict";
import { content } from "../context/content";
import { getSeoSample } from "../components/dashboard/seo-preview-data";
import { formatMetric, getMetricChange, getSeoSummary, plural, type SeoMetric, type SeoOverview } from "../lib/seo-report";

function sample(name: string): SeoOverview {
  const state = getSeoSample(name);
  assert.ok(state.status === "ready" && state.overview);
  return state.overview;
}

const oneTime = getSeoSummary(sample("one-time"));
assert.equal(oneTime.report.source, "setup");
assert.equal(oneTime.checks.length, 0, "One-time clients have no weekly section.");
assert.equal(oneTime.setup, null);
assert.deepEqual(oneTime.working.map((issue) => issue.status), ["in_progress", "open"]);
const leaked = getSeoSummary({ ...sample("premium"), site: { domain: "acme.com", plan: "one-time" } });
assert.equal(leaked.report.source, "setup", "A one-time client never sees a weekly report.");
assert.equal(leaked.checks.length, 0);

const premium = getSeoSummary(sample("premium"));
assert.equal(premium.report.source, "weekly");
assert.equal(premium.setup?.totals.fixed, 2, "Setup fixes stay reachable from a weekly report.");
assert.equal(premium.checks.length, 4);
const first = sample("premium");
assert.equal(getSeoSummary({ ...first, history: first.history.slice(0, 1) }).checks.length, 0, "One check is not a history.");

const busy = getSeoSummary(sample("busy"));
assert.deepEqual([busy.fixed.length, busy.moreFixed, busy.working.length, busy.moreWorking], [5, 2, 3, 2]);
assert.equal(busy.working[2].severity, "critical", "Open issues list critical ones first.");

const copy = content.dashboard.seo;
const change = (metric: Pick<SeoMetric, "value" | "previous" | "unit" | "better">) =>
  getMetricChange({ key: "clicks", label: "", ...metric }, copy.change, "en");
assert.equal(change({ value: 5, unit: "count", better: "up" }), null, "No previous value means no change is shown.");
assert.deepEqual(change({ value: 280, previous: 250, unit: "count", better: "up" }), { direction: "up", tone: "better", text: "Up 12%" });
assert.deepEqual(change({ value: 14.2, previous: 15.1, unit: "position", better: "down" }), { direction: "up", tone: "better", text: "0.9 places higher" });
assert.deepEqual(change({ value: 15.1, previous: 14.2, unit: "position", better: "down" }), { direction: "down", tone: "worse", text: "0.9 places lower" });
assert.deepEqual(change({ value: 3, previous: 0, unit: "count", better: "up" }), { direction: "up", tone: "better", text: "Up 3" });
assert.equal(change({ value: 50, previous: 42, unit: "count", better: "neutral" })?.tone, "neutral");
assert.equal(change({ value: 1001, previous: 1000, unit: "count", better: "up" })?.text, copy.change.same);
assert.equal(formatMetric({ value: 3.25, unit: "percent" }, "en"), "3.3%");
assert.equal(plural(copy.pages, 1, "en"), "1 page");
assert.equal(plural(copy.pages, 11, "en"), "11 pages");

// Every locale has its own copy for each string, issue kind and metric in the contract.
const kinds = "page_error broken_links broken_images not_indexable page_titles page_descriptions headings canonical structured_data image_alt image_format speed sitemap security social_sharing content urls articles search_clicks search_position search_ctr organic_traffic".split(" ");
const metrics = ["clicks", "impressions", "position", "organic_sessions", "mobile_speed", "pages_checked", "pages_healthy"];
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).join();
function compare(base: object, translated: object, path: string) {
  for (const [key, value] of Object.entries(base)) {
    const own = (translated as Record<string, unknown>)[key];
    if (typeof value === "string") {
      assert.ok(typeof own === "string" && own, `${path}.${key} is not translated.`);
      if (!/pages|setupFixed/.test(path)) assert.equal(placeholders(own), placeholders(value), `${path}.${key} lost its placeholder.`);
    } else compare(value, own as object, `${path}.${key}`);
  }
}
for (const locale of ["ar", "de", "es", "fr", "hi", "it", "ja", "ko", "pt", "ru", "zh"]) {
  const dictionary = (await import(`../context/translations/${locale}`))[locale];
  const { pages, setupFixed, ...rest } = copy;
  compare(rest, dictionary.dashboard.seo, locale);
  for (const forms of [dictionary.dashboard.seo.pages, dictionary.dashboard.seo.setupFixed]) {
    for (const category of new Intl.PluralRules(locale).resolvedOptions().pluralCategories) {
      if (!["zero", "many"].includes(category) || ["ar", "ru"].includes(locale) && category === "many") assert.ok(forms[category], `${locale} lacks the plural "${category}".`);
    }
  }
  for (const kind of kinds) assert.ok(dictionary.dashboard.seo.issueKinds[kind]?.title && dictionary.dashboard.seo.issueKinds[kind]?.why, `${locale}: ${kind}`);
  for (const metric of metrics) assert.ok(dictionary.dashboard.seo.metricLabels[metric], `${locale}: ${metric}`);
  assert.equal(dictionary.shared.workspaceViewNames.seo, "SEO");
  assert.ok(pages.other && setupFixed.other);
}
console.log("SEO view checks passed: plan rules, row limits, order, metric changes, plurals, and all 11 translations.");
