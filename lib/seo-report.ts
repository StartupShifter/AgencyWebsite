import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Content } from "@/context/content";

export type SeoOverview = NonNullable<FunctionReturnType<typeof api.seo.getMine>>;
export type SeoReport = SeoOverview["latest"];
export type SeoIssue = SeoReport["issues"][number];
export type SeoMetric = SeoReport["metrics"][number];
export type SeoState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; overview: SeoOverview | null };

type SeoCopy = Content["dashboard"]["seo"];

export const FIXED_ROWS = 5;
export const OPEN_ROWS = 3;
const CHECK_ROWS = 4;
const METRICS = 4;
const severityOrder = { critical: 0, major: 1, minor: 2 };

/** Pick what one client sees. The server already filters by plan; one-time clients only ever get their setup report. */
export function getSeoSummary({ site, latest, setup, history }: SeoOverview) {
  const premium = site.plan === "premium";
  const report = premium ? latest : (setup ?? latest);
  const bySeverity = (a: SeoIssue, b: SeoIssue) => severityOrder[a.severity] - severityOrder[b.severity];
  const fixed = report.issues.filter((issue) => issue.status === "fixed").sort(bySeverity);
  const working = report.issues
    .filter((issue) => issue.status !== "fixed")
    .sort((a, b) => Number(a.status === "open") - Number(b.status === "open") || bySeverity(a, b));
  const { totals } = report;
  return {
    report,
    metrics: report.metrics.slice(0, METRICS),
    fixed: fixed.slice(0, FIXED_ROWS),
    // Totals can be larger than the issues list, which is capped.
    moreFixed: Math.max(totals.fixed, fixed.length) - Math.min(fixed.length, FIXED_ROWS),
    working: working.slice(0, OPEN_ROWS),
    moreWorking: Math.max(totals.inProgress + totals.open, working.length) - Math.min(working.length, OPEN_ROWS),
    setup: premium && report.source === "weekly" && setup && setup.totals.fixed > 0 ? setup : null,
    checks: premium && history.length >= 2 ? history.slice(0, CHECK_ROWS) : [],
  };
}

export function fill(template: string, value: string) {
  return template.replace("{count}", value).replace("{value}", value).replace("{date}", value);
}

export function plural(forms: Record<string, string>, count: number, locale: string) {
  const form = forms[new Intl.PluralRules(locale).select(count)] ?? forms.other;
  return fill(form, new Intl.NumberFormat(locale).format(count));
}

export function formatSeoDate(time: number, locale: string, year = true) {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", ...(year && { year: "numeric" }) }).format(time);
}

export function formatMetric({ value, unit }: Pick<SeoMetric, "value" | "unit">, locale: string) {
  if (unit === "percent") return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value / 100);
  return new Intl.NumberFormat(locale, { maximumFractionDigits: unit === "position" ? 1 : 0 }).format(value);
}

/** The change since the period before in words, or null when there is nothing to compare with. */
export function getMetricChange({ value, previous, unit, better }: SeoMetric, copy: SeoCopy["change"], locale: string) {
  if (previous === undefined) return null;
  const difference = value - previous;
  // Small counts read better as numbers than as large percentages.
  const relative = unit === "count" && previous >= 10;
  const size = Math.abs(relative ? (difference / previous) * 100 : difference);
  const amount = Math.round(size * (relative ? 1 : 10)) / (relative ? 1 : 10);
  if (!amount) return { direction: "same" as const, tone: "neutral" as const, text: copy.same };
  const improved = better === "up" ? difference > 0 : difference < 0;
  // A smaller Google position is a higher place, so its arrow follows the place and not the number.
  const up = unit === "position" ? difference < 0 : difference > 0;
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
    ...(relative && { style: "percent" }),
  }).format(relative ? amount / 100 : amount);
  const template = unit === "position" ? (up ? copy.higher : copy.lower) : up ? copy.up : copy.down;
  return {
    direction: up ? ("up" as const) : ("down" as const),
    tone: better === "neutral" ? ("neutral" as const) : improved ? ("better" as const) : ("worse" as const),
    text: fill(template, formatted),
  };
}
