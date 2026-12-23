import type { SeoOverview, SeoReport, SeoState } from "@/lib/seo-report";

/** Sample reports for /dashboard/preview?view=seo&seo=<name>, matching agents/seo_contract/examples. */
const day = 24 * 60 * 60 * 1000;
const checkedAt = 1797930000000;

const setup: SeoReport = {
  reportId: "setup-20261222-0900",
  source: "setup",
  generatedAt: checkedAt,
  status: "attention",
  headline: "We fixed 2 SEO issues on your site; 1 is in progress and 1 is still open.",
  totals: { fixed: 2, inProgress: 1, open: 1 },
  metrics: [{ key: "pages_checked", label: "Pages checked", value: 42, unit: "count", better: "neutral" }],
  issues: [
    { key: "broken_links", kind: "broken_links", title: "Broken links", why: "Dead ends lose shoppers and waste Google's visits.", change: "We pointed these links to pages that exist.", severity: "major", status: "fixed", pages: 11, example: "/shop" },
    { key: "image_format", kind: "image_format", title: "Image size and format", why: "Lighter images make pages open faster.", change: "We converted these images to a lighter format.", severity: "minor", status: "fixed", pages: 17 },
    { key: "page_titles", kind: "page_titles", title: "Page titles", why: "The title is the first thing people read on Google.", change: "New titles are written and waiting to be published.", severity: "major", status: "in_progress", pages: 26, example: "/products/oak-chair" },
    { key: "headings", kind: "headings", title: "Page headings", why: "Clear headings tell Google what each page is about.", severity: "major", status: "open", pages: 4 },
  ],
};

const weekly: SeoReport = {
  reportId: "weekly-2026-W52",
  source: "weekly",
  generatedAt: checkedAt,
  periodStart: "2026-12-12",
  periodEnd: "2026-12-18",
  status: "attention",
  headline: "Visits from Google grew 12% this week. 1 issue was resolved and 2 need work.",
  totals: { fixed: 1, inProgress: 0, open: 2 },
  metrics: [
    { key: "clicks", label: "Visits from Google", value: 280, previous: 250, unit: "count", better: "up" },
    { key: "position", label: "Average Google position", value: 14.2, previous: 15.1, unit: "position", better: "down" },
    { key: "organic_sessions", label: "Search sessions", value: 301, previous: 266, unit: "count", better: "up" },
    { key: "mobile_speed", label: "Mobile speed score", value: 71, previous: 68, unit: "score", better: "up" },
  ],
  issues: [
    { key: "page_error", kind: "page_error", title: "Pages that did not load", why: "Shoppers and Google hit an error on these pages.", change: "These pages load again; we checked them this week.", severity: "critical", status: "fixed", pages: 2, example: "/collections/desks" },
    { key: "search_ctr", kind: "search_ctr", title: "Seen on Google but rarely clicked", why: "A clearer title and description would win more visits.", severity: "major", status: "open", pages: 3, example: "/products/oak-chair" },
    { key: "image_alt", kind: "image_alt", title: "Image descriptions", why: "Google Images and screen readers need them.", severity: "minor", status: "open", pages: 6 },
  ],
};

/** The fullest report the contract allows, to check that the view stays short. */
const busy: SeoReport = {
  ...weekly,
  status: "action",
  headline: "Visits from Google fell 12% this week. 7 issues were resolved and 5 need work.",
  totals: { fixed: 7, inProgress: 2, open: 3 },
  metrics: [
    { key: "clicks", label: "Visits from Google", value: 12450, previous: 14148, unit: "count", better: "up" },
    { key: "position", label: "Average Google position", value: 15.1, previous: 14.2, unit: "position", better: "down" },
    { key: "impressions", label: "Times shown on Google", value: 98200, previous: 98100, unit: "count", better: "up" },
    { key: "mobile_speed", label: "Mobile speed score", value: 71, unit: "score", better: "up" },
  ],
  issues: [
    ...["broken_links", "page_titles", "image_format", "sitemap", "headings", "social_sharing", "urls"].map((kind, index) => ({
      ...setup.issues[index % 2],
      key: `fixed-${kind}`,
      kind,
      title: ["Broken links", "Page titles", "Image size and format", "Sitemap", "Page headings", "Social sharing previews", "Page addresses"][index],
    })),
    { ...weekly.issues[0], status: "open" as const, change: undefined },
    { ...setup.issues[2] },
    { ...setup.issues[3], status: "in_progress" as const },
    ...weekly.issues.slice(1),
  ],
};

function history(reports: SeoReport[]): SeoOverview["history"] {
  return reports.map(({ reportId, source, generatedAt, status, totals }) => ({
    reportId, source, generatedAt, status, fixed: totals.fixed, open: totals.open,
  }));
}

const earlierSetup = { ...setup, generatedAt: checkedAt - 21 * day };
const earlierWeeks = [1, 2].map((weeks) => ({
  ...weekly,
  reportId: `weekly-2026-W${52 - weeks}`,
  generatedAt: checkedAt - weeks * 7 * day,
  totals: { fixed: 3 - weeks, inProgress: 0, open: 2 + weeks },
}));

function premium(latest: SeoReport): SeoState {
  return {
    status: "ready",
    overview: {
      site: { domain: "acme.com", plan: "premium" },
      latest,
      setup: earlierSetup,
      history: history([latest, ...earlierWeeks, earlierSetup]),
    },
  };
}

const samples: Record<string, SeoState> = {
  premium: premium(weekly),
  busy: premium(busy),
  "one-time": {
    status: "ready",
    overview: { site: { domain: "acme.com", plan: "one-time" }, latest: setup, setup, history: history([setup]) },
  },
  resolved: {
    status: "ready",
    overview: {
      site: { domain: "acme.com", plan: "one-time" },
      latest: setup,
      setup: {
        ...setup,
        status: "good",
        headline: "We fixed 2 SEO issues on your site and nothing is left open.",
        totals: { fixed: 2, inProgress: 0, open: 0 },
        issues: setup.issues.slice(0, 2),
      },
      history: history([setup]),
    },
  },
  empty: { status: "ready", overview: null },
  loading: { status: "loading" },
  error: { status: "error" },
};

export function getSeoSample(name: string | null): SeoState {
  return samples[name ?? ""] ?? samples.premium;
}
