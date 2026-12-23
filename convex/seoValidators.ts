import { ConvexError, v, type Infer } from "convex/values";

// Mirrors agents/seo_contract/seo-report.schema.json (seo-report/1). Change both together.

export const seoPlanValidator = v.union(v.literal("one-time"), v.literal("premium"));
export const seoSourceValidator = v.union(v.literal("setup"), v.literal("weekly"));
export const seoStatusValidator = v.union(v.literal("good"), v.literal("attention"), v.literal("action"));

export const seoTotalsValidator = v.object({ fixed: v.number(), inProgress: v.number(), open: v.number() });

export const seoMetricValidator = v.object({
  key: v.union(
    v.literal("clicks"),
    v.literal("impressions"),
    v.literal("position"),
    v.literal("organic_sessions"),
    v.literal("mobile_speed"),
    v.literal("pages_checked"),
    v.literal("pages_healthy"),
  ),
  label: v.string(),
  value: v.number(),
  previous: v.optional(v.number()),
  unit: v.union(v.literal("count"), v.literal("position"), v.literal("score"), v.literal("percent")),
  better: v.union(v.literal("up"), v.literal("down"), v.literal("neutral")),
});

export const seoIssueValidator = v.object({
  key: v.string(),
  kind: v.string(),
  title: v.string(),
  why: v.string(),
  change: v.optional(v.string()),
  severity: v.union(v.literal("critical"), v.literal("major"), v.literal("minor")),
  status: v.union(v.literal("fixed"), v.literal("in_progress"), v.literal("open")),
  pages: v.number(),
  example: v.optional(v.string()),
});

/** Agency only. Never part of a client-facing return value. */
export const seoInternalValidator = v.object({
  agent: v.union(v.literal("seo_agents"), v.literal("seo_agent_premium")),
  runId: v.string(),
  sources: v.array(v.object({
    name: v.string(),
    state: v.union(v.literal("ok"), v.literal("not_connected"), v.literal("failed"), v.literal("partial")),
    detail: v.optional(v.string()),
  })),
  notes: v.array(v.string()),
});

/** The fields a client may see. */
export const clientSeoReportFields = {
  reportId: v.string(),
  source: seoSourceValidator,
  generatedAt: v.number(),
  periodStart: v.optional(v.string()),
  periodEnd: v.optional(v.string()),
  status: seoStatusValidator,
  headline: v.string(),
  totals: seoTotalsValidator,
  metrics: v.array(seoMetricValidator),
  issues: v.array(seoIssueValidator),
};
export const clientSeoReportValidator = v.object(clientSeoReportFields);

export const seoClientValidator = v.object({ slug: v.string(), domain: v.string(), plan: seoPlanValidator });
export const seoIngestReportValidator = v.object({ ...clientSeoReportFields, internal: seoInternalValidator });

export const seoSiteTableValidator = v.object({
  slug: v.string(),
  domain: v.string(),
  plan: seoPlanValidator,
  authUserId: v.optional(v.string()),
  linkedAt: v.optional(v.number()),
  lastReportAt: v.optional(v.number()),
});
export const seoReportTableValidator = v.object({
  slug: v.string(),
  ...clientSeoReportFields,
  internal: seoInternalValidator,
  visible: v.boolean(),
});

type SeoClient = Infer<typeof seoClientValidator>;
type SeoIngestReport = Infer<typeof seoIngestReportValidator>;

// The checks below are shared with emailValidators.ts.

/** Messages name the field and the rule, never the received value. */
export function fail(message: string): never {
  throw new ConvexError(message);
}

export function object(value: unknown, path: string, required: string[], optional: string[] = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${path} must be an object.`);
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) {
      fail(`${path} has an unknown field "${key.replace(/[^\w.-]/g, "?").slice(0, 40)}".`);
    }
  }
  for (const key of required) if (record[key] === undefined) fail(`${path}.${key} is required.`);
  return record;
}
export function text(value: unknown, path: string, max: number, allowEmpty = false) {
  if (typeof value !== "string") fail(`${path} must be text.`);
  const trimmed = (value as string).trim();
  if (!trimmed && !allowEmpty) fail(`${path} must not be empty.`);
  // JSON Schema counts code points, not UTF-16 units.
  if ([...trimmed].length > max) fail(`${path} is longer than ${max} characters.`);
  return trimmed;
}
export const optionalText = (value: unknown, path: string, max: number) =>
  value === undefined ? undefined : text(value, path, max, true) || undefined;
export function oneOf<const T extends string>(value: unknown, path: string, options: readonly T[]) {
  const match = options.find(option => option === value);
  return match ?? fail(`${path} must be one of: ${options.join(", ")}.`);
}
export function number(value: unknown, path: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${path} must be a number.`);
  return value as number;
}
export function count(value: unknown, path: string) {
  if (!Number.isSafeInteger(value) || (value as number) < 0) fail(`${path} must be a whole number, 0 or more.`);
  return value as number;
}
export function list<T>(value: unknown, path: string, max: number, item: (value: unknown, path: string) => T) {
  if (!Array.isArray(value)) fail(`${path} must be a list.`);
  const items = value as unknown[];
  if (items.length > max) fail(`${path} has more than ${max} entries.`);
  return items.map((entry, index) => item(entry, `${path}[${index}]`));
}
export function optionalDay(value: unknown, path: string) {
  if (value === undefined) return undefined;
  const day = typeof value === "string" ? value.trim() : "";
  const date = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
    fail(`${path} must be a date such as 2026-12-31.`);
  }
  return day;
}
/** Convex treats an absent key and `undefined` alike, but absent keys keep the stored rows clean. */
export function compact<T extends object>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** Strict, whole-payload check of a `seo-report/1` document. Throws a ConvexError that names the first problem. */
export function parseSeoReport(input: unknown, now: number): { client: SeoClient; report: SeoIngestReport } {
  const root = object(input, "body", ["schema", "client", "report"]);
  if (root.schema !== "seo-report/1") fail("schema must be seo-report/1.");

  const rawClient = object(root.client, "client", ["slug", "domain", "plan"]);
  const slug = text(rawClient.slug, "client.slug", 64);
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) fail("client.slug may only use lowercase letters, numbers and dashes.");
  const domain = text(rawClient.domain, "client.domain", 253).toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(domain)) fail("client.domain must be a host name such as shop.example.com, without https:// or a path.");
  const plan = oneOf(rawClient.plan, "client.plan", ["one-time", "premium"]);

  const raw = object(
    root.report, "report",
    ["id", "source", "generatedAt", "status", "headline", "totals", "metrics", "issues", "internal"],
    ["periodStart", "periodEnd"],
  );
  const reportId = text(raw.id, "report.id", 90);
  if (!/^(setup|weekly)-[A-Za-z0-9._-]{1,80}$/.test(reportId)) fail("report.id must look like setup-<name> or weekly-<name>.");
  const source = oneOf(raw.source, "report.source", ["setup", "weekly"]);
  if (!reportId.startsWith(`${source}-`)) fail("report.id and report.source must name the same kind of report.");
  if (source === "weekly" && plan === "one-time") fail("Weekly reports are only accepted for premium clients; this client is on the one-time plan.");
  const generatedAt = count(raw.generatedAt, "report.generatedAt");
  // One wrong clock would otherwise pin a report as the latest for good.
  if (generatedAt > now + 24 * 60 * 60 * 1000) fail("report.generatedAt is in the future. Use epoch milliseconds.");
  if (generatedAt < Date.UTC(2020, 0, 1)) fail("report.generatedAt is too old. Use epoch milliseconds.");

  const rawTotals = object(raw.totals, "report.totals", ["fixed", "inProgress", "open"]);
  const rawInternal = object(raw.internal, "report.internal", ["agent", "runId", "sources", "notes"]);

  return {
    client: { slug, domain, plan },
    report: compact({
      reportId,
      source,
      generatedAt,
      periodStart: optionalDay(raw.periodStart, "report.periodStart"),
      periodEnd: optionalDay(raw.periodEnd, "report.periodEnd"),
      status: oneOf(raw.status, "report.status", ["good", "attention", "action"]),
      headline: text(raw.headline, "report.headline", 160),
      totals: {
        fixed: count(rawTotals.fixed, "report.totals.fixed"),
        inProgress: count(rawTotals.inProgress, "report.totals.inProgress"),
        open: count(rawTotals.open, "report.totals.open"),
      },
      metrics: list(raw.metrics, "report.metrics", 4, (value, path) => {
        const metric = object(value, path, ["key", "label", "value", "unit", "better"], ["previous"]);
        return compact({
          key: oneOf(metric.key, `${path}.key`, ["clicks", "impressions", "position", "organic_sessions", "mobile_speed", "pages_checked", "pages_healthy"]),
          label: text(metric.label, `${path}.label`, 40),
          value: number(metric.value, `${path}.value`),
          previous: metric.previous === undefined ? undefined : number(metric.previous, `${path}.previous`),
          unit: oneOf(metric.unit, `${path}.unit`, ["count", "position", "score", "percent"]),
          better: oneOf(metric.better, `${path}.better`, ["up", "down", "neutral"]),
        });
      }),
      issues: list(raw.issues, "report.issues", 12, (value, path) => {
        const issue = object(value, path, ["key", "kind", "title", "why", "severity", "status", "pages"], ["change", "example"]);
        return compact({
          key: text(issue.key, `${path}.key`, 80),
          kind: text(issue.kind, `${path}.kind`, 40),
          title: text(issue.title, `${path}.title`, 80),
          why: text(issue.why, `${path}.why`, 160),
          change: optionalText(issue.change, `${path}.change`, 200),
          severity: oneOf(issue.severity, `${path}.severity`, ["critical", "major", "minor"]),
          status: oneOf(issue.status, `${path}.status`, ["fixed", "in_progress", "open"]),
          pages: count(issue.pages, `${path}.pages`),
          example: optionalText(issue.example, `${path}.example`, 200),
        });
      }),
      internal: {
        agent: oneOf(rawInternal.agent, "report.internal.agent", ["seo_agents", "seo_agent_premium"]),
        runId: text(rawInternal.runId, "report.internal.runId", 120, true),
        sources: list(rawInternal.sources, "report.internal.sources", 8, (value, path) => {
          const item = object(value, path, ["name", "state"], ["detail"]);
          return compact({
            name: text(item.name, `${path}.name`, 40),
            state: oneOf(item.state, `${path}.state`, ["ok", "not_connected", "failed", "partial"]),
            detail: optionalText(item.detail, `${path}.detail`, 200),
          });
        }),
        notes: list(rawInternal.notes, "report.internal.notes", 8, (value, path) => text(value, path, 240, true)).filter(Boolean),
      },
    }),
  };
}
