import { v, type Infer } from "convex/values";
import { checkGraph, matching, parseClient, parseNotes, parseSlug, parseTime } from "./emailValidators";
import {
  compact,
  count,
  fail,
  list,
  number,
  object,
  oneOf,
  optionalDay,
  seoClientValidator,
  seoPlanValidator,
  seoSourceValidator,
  seoStatusValidator,
  text,
} from "./seoValidators";

// Mirrors agents/pinterest_contract (pinterest-report/1, pinterest-workflows/1, pinterest-answer/1). Change both together.

const METRIC_KEYS = [
  "pins_ready", "boards_ready", "pins_published", "impressions", "saves", "clicks", "visits", "orders", "revenue", "save_rate", "click_rate",
] as const;
const NUMBER_KEYS = ["impressions", "saves", "clicks", "visits", "orders"] as const;
const KEY = /^[a-z][a-z0-9_]*$/;

export const pinterestMetricValidator = v.object({
  key: v.union(
    v.literal("pins_ready"),
    v.literal("boards_ready"),
    v.literal("pins_published"),
    v.literal("impressions"),
    v.literal("saves"),
    v.literal("clicks"),
    v.literal("visits"),
    v.literal("orders"),
    v.literal("revenue"),
    v.literal("save_rate"),
    v.literal("click_rate"),
  ),
  label: v.string(),
  value: v.number(),
  previous: v.optional(v.number()),
  unit: v.union(v.literal("count"), v.literal("percent"), v.literal("money")),
  currency: v.optional(v.string()),
  better: v.union(v.literal("up"), v.literal("down"), v.literal("neutral")),
});

export const pinterestActionValidator = v.object({
  key: v.string(),
  flowKey: v.optional(v.string()),
  pinId: v.optional(v.string()),
  title: v.string(),
  why: v.string(),
  result: v.optional(v.string()),
  status: v.union(v.literal("done"), v.literal("testing"), v.literal("suggested"), v.literal("needs_you")),
});

const agentValidator = v.union(v.literal("pinterest_agent"), v.literal("pinterest_agent_premium"));

/** Agency only. Never part of a client-facing return value. */
export const pinterestReportInternalValidator = v.object({
  agent: agentValidator,
  runId: v.string(),
  sources: v.array(v.object({
    name: v.string(),
    state: v.union(v.literal("ok"), v.literal("not_connected"), v.literal("failed"), v.literal("partial")),
    detail: v.optional(v.string()),
  })),
  notes: v.array(v.string()),
});
export const pinterestWorkflowsInternalValidator = v.object({ agent: agentValidator, runId: v.string(), notes: v.array(v.string()) });

/** The report fields a client may see. */
export const clientPinterestReportFields = {
  reportId: v.string(),
  source: seoSourceValidator,
  generatedAt: v.number(),
  periodStart: v.optional(v.string()),
  periodEnd: v.optional(v.string()),
  status: seoStatusValidator,
  headline: v.string(),
  metrics: v.array(pinterestMetricValidator),
  actions: v.array(pinterestActionValidator),
};
export const clientPinterestReportValidator = v.object(clientPinterestReportFields);
export const pinterestIngestReportValidator = v.object({ ...clientPinterestReportFields, internal: pinterestReportInternalValidator });

const numberFields = {
  impressions: v.optional(v.number()),
  saves: v.optional(v.number()),
  clicks: v.optional(v.number()),
  visits: v.optional(v.number()),
  orders: v.optional(v.number()),
};
const statsValidator = v.object(numberFields);
export const pinterestNodeValidator = v.object({
  id: v.string(),
  type: v.union(
    v.literal("trigger"),
    v.literal("make"),
    v.literal("condition"),
    v.literal("approval"),
    v.literal("wait"),
    v.literal("publish"),
    v.literal("results"),
    v.literal("exit"),
  ),
  title: v.string(),
  detail: v.optional(v.string()),
  count: v.optional(v.object({ value: v.number(), label: v.string() })),
  stats: v.optional(statsValidator),
});
export const pinterestEdgeValidator = v.object({ from: v.string(), to: v.string(), label: v.optional(v.string()) });
export const pinterestFlowValidator = v.object({
  key: v.string(),
  name: v.string(),
  goal: v.string(),
  state: v.union(v.literal("on"), v.literal("off"), v.literal("paused"), v.literal("proposed")),
  stateReason: v.optional(v.string()),
  why: v.optional(v.string()),
  nodes: v.array(pinterestNodeValidator),
  edges: v.array(pinterestEdgeValidator),
  stats: v.optional(statsValidator),
});
export const pinterestBoardValidator = v.object({
  key: v.string(),
  name: v.string(),
  description: v.string(),
  state: v.union(v.literal("planned"), v.literal("created")),
  pins: v.number(),
});
export const pinterestSeasonValidator = v.object({
  key: v.string(),
  title: v.string(),
  from: v.string(),
  to: v.string(),
  date: v.optional(v.string()),
  pins: v.number(),
  flowKey: v.optional(v.string()),
  note: v.optional(v.string()),
});
export const pinterestPinValidator = v.object({
  id: v.string(),
  flowKey: v.string(),
  boardKey: v.string(),
  product: v.string(),
  title: v.string(),
  description: v.string(),
  altText: v.string(),
  link: v.string(),
  imageUrl: v.optional(v.string()),
  plannedAt: v.number(),
  state: v.union(
    v.literal("draft"),
    v.literal("scheduled"),
    v.literal("held"),
    v.literal("published"),
    v.literal("removed"),
    v.literal("failed"),
  ),
  stateReason: v.optional(v.string()),
  publishedAt: v.optional(v.number()),
  url: v.optional(v.string()),
  stats: v.optional(statsValidator),
});

/** The workflow fields a client may see. */
export const clientPinterestWorkflowsFields = {
  version: v.string(),
  state: v.union(v.literal("awaiting_approval"), v.literal("approved"), v.literal("live"), v.literal("paused")),
  updatedAt: v.number(),
  connection: v.object({
    state: v.union(
      v.literal("connected"),
      v.literal("expires_soon"),
      v.literal("expired"),
      v.literal("refused"),
      v.literal("needs_connection"),
    ),
    account: v.optional(v.string()),
    checkedAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
  }),
  publishing: v.object({ on: v.boolean(), reason: v.optional(v.string()) }),
  summary: v.optional(v.string()),
  suggestion: v.optional(v.object({ key: v.string(), title: v.string(), why: v.string(), flowKey: v.optional(v.string()) })),
  totals: v.object({
    live: v.number(),
    scheduled: v.number(),
    waiting: v.number(),
    ...numberFields,
    revenue: v.optional(v.number()),
    currency: v.optional(v.string()),
    resultsUntil: v.optional(v.string()),
  }),
  missing: v.optional(v.array(v.object({
    what: v.union(
      v.literal("impressions"),
      v.literal("saves"),
      v.literal("clicks"),
      v.literal("visits"),
      v.literal("orders"),
      v.literal("revenue"),
    ),
    why: v.string(),
  }))),
  flows: v.array(pinterestFlowValidator),
  boards: v.array(pinterestBoardValidator),
  calendar: v.array(pinterestSeasonValidator),
  pins: v.array(pinterestPinValidator),
};
export const clientPinterestWorkflowsValidator = v.object(clientPinterestWorkflowsFields);
export const pinterestIngestWorkflowsValidator = v.object({ ...clientPinterestWorkflowsFields, internal: pinterestWorkflowsInternalValidator });

export const pinterestRequestKindValidator = v.union(
  v.literal("timing"),
  v.literal("wording"),
  v.literal("picture"),
  v.literal("fewer_pins"),
  v.literal("remove_pin"),
  v.literal("stop_flow"),
  v.literal("new_idea"),
  v.literal("other"),
);
export const pinterestAnswerStatusValidator = v.union(v.literal("planned"), v.literal("done"), v.literal("declined"));
const requestFields = {
  kind: pinterestRequestKindValidator,
  flowKey: v.optional(v.string()),
  pinId: v.optional(v.string()),
  version: v.string(),
  message: v.string(),
  createdAt: v.number(),
};
/** What the premium agent and the agency CLI read. */
export const openPinterestRequestValidator = v.object({ id: v.id("pinterestRequests"), ...requestFields });
export const pinterestRequestValidator = v.object({
  id: v.id("pinterestRequests"),
  ...requestFields,
  status: v.union(v.literal("open"), pinterestAnswerStatusValidator),
  reply: v.optional(v.string()),
  answeredAt: v.optional(v.number()),
});
export const pinterestApprovalValidator = v.object({ version: v.string(), approvedAt: v.number() });

/** Each Pinterest document carries its own plan, so a Pinterest run never changes what the other tabs show. */
export const pinterestReportTableValidator = v.object({
  slug: v.string(),
  plan: seoPlanValidator,
  ...clientPinterestReportFields,
  internal: pinterestReportInternalValidator,
  visible: v.boolean(),
});
export const pinterestWorkflowsTableValidator = v.object({
  slug: v.string(),
  plan: seoPlanValidator,
  ...clientPinterestWorkflowsFields,
  internal: pinterestWorkflowsInternalValidator,
});
export const pinterestRequestTableValidator = v.object({
  slug: v.string(),
  ...requestFields,
  status: v.union(v.literal("open"), pinterestAnswerStatusValidator),
  reply: v.optional(v.string()),
  answeredAt: v.optional(v.number()),
});
export const pinterestApprovalTableValidator = v.object({ slug: v.string(), version: v.string(), approvedAt: v.number(), authUserId: v.string() });

type Client = Infer<typeof seoClientValidator>;
type IngestReport = Infer<typeof pinterestIngestReportValidator>;
type IngestWorkflows = Infer<typeof pinterestIngestWorkflowsValidator>;

/** An optional field may be absent, but when it is there it follows its rule. */
function optional<T>(value: unknown, parse: (value: unknown) => T) {
  return value === undefined ? undefined : parse(value);
}
const words = (value: unknown, path: string, max: number) => optional(value, item => text(item, path, max));
const parseKey = (value: unknown, path: string, max = 60) =>
  matching(value, path, max, KEY, "must start with a letter and may only use lowercase letters, numbers and underscores.");
const parsePinId = (value: unknown, path: string) => matching(value, path, 24, /^[a-f0-9]{24}$/, "must be 24 characters from 0-9 and a-f.");
const parseCurrency = (value: unknown, path: string) => matching(value, path, 3, /^[A-Z]{3}$/, "must be a currency code such as EUR.");
const parseAgent = (value: unknown, path: string) => oneOf(value, path, ["pinterest_agent", "pinterest_agent_premium"]);
const parseDay = (value: unknown, path: string) => optionalDay(value ?? null, path)!;
/** A time that may lie ahead, such as a planned Pin. The lower limit catches seconds sent as milliseconds. */
function parseMoment(value: unknown, path: string) {
  const time = count(value, path);
  if (time < Date.UTC(2020, 0, 1)) fail(`${path} is too old. Use epoch milliseconds.`);
  return time;
}
function parseUrl(value: unknown, path: string) {
  const address = text(value, path, 2048);
  let url: URL | null = null;
  try {
    url = new URL(address);
  } catch { /* refused below */ }
  if (url?.protocol !== "https:" || !address.startsWith("https://") || url.username || url.password) fail(`${path} must be an https:// address.`);
  return address;
}
function parseStats(value: unknown, path: string) {
  const raw = object(value, path, [], [...NUMBER_KEYS]);
  return parseNumbers(raw, path);
}
function parseNumbers(raw: Record<string, unknown>, path: string) {
  const measured = (key: (typeof NUMBER_KEYS)[number]) => optional(raw[key], value => count(value, `${path}.${key}`));
  return compact({
    impressions: measured("impressions"),
    saves: measured("saves"),
    clicks: measured("clicks"),
    visits: measured("visits"),
    orders: measured("orders"),
  });
}
function unique<T>(items: T[], id: (item: T) => string, message: string) {
  const ids = new Set(items.map(id));
  if (ids.size !== items.length) fail(message);
  return ids;
}

/** Strict, whole-payload check of a `pinterest-report/1` document. Throws a ConvexError that names the first problem. */
export function parsePinterestReport(input: unknown, now: number): { client: Client; report: IngestReport } {
  const root = object(input, "body", ["schema", "client", "report"]);
  if (root.schema !== "pinterest-report/1") fail("schema must be pinterest-report/1.");
  const client = parseClient(root.client);
  const raw = object(
    root.report, "report",
    ["id", "source", "generatedAt", "status", "headline", "metrics", "actions", "internal"],
    ["periodStart", "periodEnd"],
  );
  const reportId = matching(raw.id, "report.id", 90, /^(setup|weekly)-[A-Za-z0-9._-]{1,80}$/, "must look like setup-<name> or weekly-<name>.");
  const source = oneOf(raw.source, "report.source", ["setup", "weekly"]);
  if (!reportId.startsWith(`${source}-`)) fail("report.id and report.source must name the same kind of report.");
  if (source === "weekly" && client.plan === "one-time") fail("Weekly reports are only accepted for premium clients; this client is on the one-time plan.");
  const internal = object(raw.internal, "report.internal", ["agent", "runId", "sources", "notes"]);
  const metrics = list(raw.metrics, "report.metrics", 6, (value, path) => {
    const metric = object(value, path, ["key", "label", "value", "unit", "better"], ["previous", "currency"]);
    const unit = oneOf(metric.unit, `${path}.unit`, ["count", "percent", "money"]);
    if (unit === "money" && metric.currency === undefined) fail(`${path}.currency is required for unit money.`);
    return compact({
      key: oneOf(metric.key, `${path}.key`, METRIC_KEYS),
      label: text(metric.label, `${path}.label`, 40),
      value: number(metric.value, `${path}.value`),
      previous: optional(metric.previous, item => number(item, `${path}.previous`)),
      unit,
      currency: optional(metric.currency, item => parseCurrency(item, `${path}.currency`)),
      better: oneOf(metric.better, `${path}.better`, ["up", "down", "neutral"]),
    });
  });
  return {
    client,
    report: compact({
      reportId,
      source,
      generatedAt: parseTime(raw.generatedAt, "report.generatedAt", now),
      periodStart: optionalDay(raw.periodStart, "report.periodStart"),
      periodEnd: optionalDay(raw.periodEnd, "report.periodEnd"),
      status: oneOf(raw.status, "report.status", ["good", "attention", "action"]),
      headline: text(raw.headline, "report.headline", 160),
      metrics,
      actions: list(raw.actions, "report.actions", 12, (value, path) => {
        const action = object(value, path, ["key", "title", "why", "status"], ["flowKey", "pinId", "result"]);
        return compact({
          key: text(action.key, `${path}.key`, 80),
          flowKey: optional(action.flowKey, item => parseKey(item, `${path}.flowKey`)),
          pinId: optional(action.pinId, item => parsePinId(item, `${path}.pinId`)),
          title: text(action.title, `${path}.title`, 80),
          why: text(action.why, `${path}.why`, 200),
          result: words(action.result, `${path}.result`, 200),
          status: oneOf(action.status, `${path}.status`, ["done", "testing", "suggested", "needs_you"]),
        });
      }),
      internal: {
        agent: parseAgent(internal.agent, "report.internal.agent"),
        runId: text(internal.runId, "report.internal.runId", 120, true),
        sources: list(internal.sources, "report.internal.sources", 8, (value, path) => {
          const item = object(value, path, ["name", "state"], ["detail"]);
          return compact({
            name: text(item.name, `${path}.name`, 40),
            state: oneOf(item.state, `${path}.state`, ["ok", "not_connected", "failed", "partial"]),
            detail: words(item.detail, `${path}.detail`, 200),
          });
        }),
        notes: parseNotes(internal.notes, "report.internal.notes"),
      },
    }),
  };
}

function parseNode(value: unknown, path: string) {
  const raw = object(value, path, ["id", "type", "title"], ["detail", "count", "stats"]);
  const type = oneOf(raw.type, `${path}.type`, ["trigger", "make", "condition", "approval", "wait", "publish", "results", "exit"]);
  if (raw.stats !== undefined && type !== "results") fail(`${path}.stats is only allowed on a results step.`);
  return compact({
    id: parseKey(raw.id, `${path}.id`, 40),
    type,
    title: text(raw.title, `${path}.title`, 80),
    detail: words(raw.detail, `${path}.detail`, 200),
    count: optional(raw.count, item => {
      const amount = object(item, `${path}.count`, ["value", "label"]);
      return { value: count(amount.value, `${path}.count.value`), label: text(amount.label, `${path}.count.label`, 30) };
    }),
    stats: optional(raw.stats, item => parseStats(item, `${path}.stats`)),
  });
}

function parseFlow(value: unknown, path: string) {
  const raw = object(value, path, ["key", "name", "goal", "state", "nodes", "edges"], ["stateReason", "why", "stats"]);
  const nodes = list(raw.nodes, `${path}.nodes`, 20, parseNode);
  if (nodes.length < 2) fail(`${path}.nodes needs at least 2 entries.`);
  const edges = list(raw.edges, `${path}.edges`, 30, (item, edgePath) => {
    const edge = object(item, edgePath, ["from", "to"], ["label"]);
    return compact({
      from: text(edge.from, `${edgePath}.from`, 40),
      to: text(edge.to, `${edgePath}.to`, 40),
      label: words(edge.label, `${edgePath}.label`, 40),
    });
  });
  checkGraph(nodes, edges, path);
  return compact({
    key: parseKey(raw.key, `${path}.key`),
    name: text(raw.name, `${path}.name`, 60),
    goal: text(raw.goal, `${path}.goal`, 200),
    state: oneOf(raw.state, `${path}.state`, ["on", "off", "paused", "proposed"]),
    stateReason: words(raw.stateReason, `${path}.stateReason`, 200),
    why: words(raw.why, `${path}.why`, 200),
    nodes,
    edges,
    stats: optional(raw.stats, item => parseStats(item, `${path}.stats`)),
  });
}

function parsePin(value: unknown, path: string) {
  const raw = object(
    value, path,
    ["id", "flowKey", "boardKey", "product", "title", "description", "altText", "link", "plannedAt", "state"],
    ["imageUrl", "stateReason", "publishedAt", "url", "stats"],
  );
  return compact({
    id: parsePinId(raw.id, `${path}.id`),
    flowKey: parseKey(raw.flowKey, `${path}.flowKey`),
    boardKey: parseKey(raw.boardKey, `${path}.boardKey`),
    product: text(raw.product, `${path}.product`, 90),
    title: text(raw.title, `${path}.title`, 100),
    description: text(raw.description, `${path}.description`, 800),
    altText: text(raw.altText, `${path}.altText`, 500),
    link: parseUrl(raw.link, `${path}.link`),
    imageUrl: optional(raw.imageUrl, item => parseUrl(item, `${path}.imageUrl`)),
    plannedAt: parseMoment(raw.plannedAt, `${path}.plannedAt`),
    state: oneOf(raw.state, `${path}.state`, ["draft", "scheduled", "held", "published", "removed", "failed"]),
    stateReason: words(raw.stateReason, `${path}.stateReason`, 200),
    publishedAt: optional(raw.publishedAt, item => parseMoment(item, `${path}.publishedAt`)),
    url: optional(raw.url, item => parseUrl(item, `${path}.url`)),
    stats: optional(raw.stats, item => parseStats(item, `${path}.stats`)),
  });
}

/** Strict, whole-payload check of a `pinterest-workflows/1` document. */
export function parsePinterestWorkflows(input: unknown, now: number): { client: Client; workflows: IngestWorkflows } {
  const root = object(input, "body", ["schema", "client", "workflows"]);
  if (root.schema !== "pinterest-workflows/1") fail("schema must be pinterest-workflows/1.");
  const client = parseClient(root.client);
  const raw = object(
    root.workflows, "workflows",
    ["version", "state", "updatedAt", "connection", "publishing", "totals", "flows", "boards", "calendar", "pins", "internal"],
    ["summary", "suggestion", "missing"],
  );
  const state = oneOf(raw.state, "workflows.state", ["awaiting_approval", "approved", "live", "paused"]);

  const login = object(raw.connection, "workflows.connection", ["state"], ["account", "checkedAt", "expiresAt"]);
  const connection = compact({
    state: oneOf(login.state, "workflows.connection.state", ["connected", "expires_soon", "expired", "refused", "needs_connection"]),
    account: words(login.account, "workflows.connection.account", 80),
    checkedAt: optional(login.checkedAt, item => parseMoment(item, "workflows.connection.checkedAt")),
    expiresAt: optional(login.expiresAt, item => parseMoment(item, "workflows.connection.expiresAt")),
  });

  // Contract rule 8: the status is the truth.
  const switched = object(raw.publishing, "workflows.publishing", ["on"], ["reason"]);
  if (typeof switched.on !== "boolean") fail("workflows.publishing.on must be true or false.");
  const publishing = compact({ on: switched.on as boolean, reason: words(switched.reason, "workflows.publishing.reason", 200) });
  if (publishing.on && connection.state !== "connected" && connection.state !== "expires_soon") {
    fail("workflows.publishing.on needs a working Pinterest login (connection.state connected or expires_soon).");
  }
  if (publishing.on && state === "paused") fail("workflows.publishing.on must be false while workflows.state is paused.");
  if (!publishing.on && state === "live") fail("workflows.state may only be live when publishing.on is true.");
  if (!publishing.on && !publishing.reason) fail("workflows.publishing.reason is required when publishing.on is false.");

  const sums = object(
    raw.totals, "workflows.totals",
    ["live", "scheduled", "waiting"],
    [...NUMBER_KEYS, "revenue", "currency", "resultsUntil"],
  );
  if (sums.revenue !== undefined && sums.currency === undefined) fail("workflows.totals.currency is required with revenue.");
  const revenue = optional(sums.revenue, item => number(item, "workflows.totals.revenue"));
  if (revenue !== undefined && revenue < 0) fail("workflows.totals.revenue must be 0 or more.");

  const flows = list(raw.flows, "workflows.flows", 12, parseFlow);
  if (!flows.length) fail("workflows.flows needs at least 1 entry.");
  const boards = list(raw.boards, "workflows.boards", 20, (value, path) => {
    const board = object(value, path, ["key", "name", "description", "state", "pins"]);
    return {
      key: parseKey(board.key, `${path}.key`),
      name: text(board.name, `${path}.name`, 50),
      description: text(board.description, `${path}.description`, 500),
      state: oneOf(board.state, `${path}.state`, ["planned", "created"]),
      pins: count(board.pins, `${path}.pins`),
    };
  });
  const calendar = list(raw.calendar, "workflows.calendar", 20, (value, path) => {
    const season = object(value, path, ["key", "title", "from", "to", "pins"], ["note", "flowKey", "date"]);
    return compact({
      key: parseKey(season.key, `${path}.key`),
      title: text(season.title, `${path}.title`, 60),
      from: parseDay(season.from, `${path}.from`),
      to: parseDay(season.to, `${path}.to`),
      date: optionalDay(season.date, `${path}.date`),
      pins: count(season.pins, `${path}.pins`),
      flowKey: optional(season.flowKey, item => parseKey(item, `${path}.flowKey`)),
      note: words(season.note, `${path}.note`, 200),
    });
  });
  const pins = list(raw.pins, "workflows.pins", 120, parsePin);
  const suggestion = optional(raw.suggestion, value => {
    if (client.plan === "one-time") fail("workflows.suggestion is only accepted for premium clients; this client is on the one-time plan.");
    const idea = object(value, "workflows.suggestion", ["key", "title", "why"], ["flowKey"]);
    return compact({
      key: parseKey(idea.key, "workflows.suggestion.key"),
      title: text(idea.title, "workflows.suggestion.title", 80),
      why: text(idea.why, "workflows.suggestion.why", 200),
      flowKey: optional(idea.flowKey, item => parseKey(item, "workflows.suggestion.flowKey")),
    });
  });

  const flowKeys = unique(flows, flow => flow.key, "workflows.flows must have different keys.");
  const boardKeys = unique(boards, board => board.key, "workflows.boards must have different keys.");
  unique(pins, pin => pin.id, "workflows.pins must have different ids.");
  const needFlow = (key: string | undefined, path: string) => {
    if (key !== undefined && !flowKeys.has(key)) fail(`${path}.flowKey names a flow that is not in this document.`);
  };
  pins.forEach((pin, index) => {
    needFlow(pin.flowKey, `workflows.pins[${index}]`);
    if (!boardKeys.has(pin.boardKey)) fail(`workflows.pins[${index}].boardKey names a board that is not in this document.`);
  });
  calendar.forEach((season, index) => needFlow(season.flowKey, `workflows.calendar[${index}]`));
  needFlow(suggestion?.flowKey, "workflows.suggestion");

  const internal = object(raw.internal, "workflows.internal", ["agent", "runId", "notes"]);
  return {
    client,
    workflows: compact({
      version: matching(raw.version, "workflows.version", 80, /^[A-Za-z0-9._-]{1,80}$/, "may only use letters, numbers, dots, dashes and underscores."),
      state,
      updatedAt: parseTime(raw.updatedAt, "workflows.updatedAt", now),
      connection,
      publishing,
      summary: words(raw.summary, "workflows.summary", 300),
      suggestion,
      totals: compact({
        live: count(sums.live, "workflows.totals.live"),
        scheduled: count(sums.scheduled, "workflows.totals.scheduled"),
        waiting: count(sums.waiting, "workflows.totals.waiting"),
        ...parseNumbers(sums, "workflows.totals"),
        revenue,
        currency: optional(sums.currency, item => parseCurrency(item, "workflows.totals.currency")),
        resultsUntil: optionalDay(sums.resultsUntil, "workflows.totals.resultsUntil"),
      }),
      missing: optional(raw.missing, value => list(value, "workflows.missing", 6, (item, path) => {
        const gap = object(item, path, ["what", "why"]);
        return {
          what: oneOf(gap.what, `${path}.what`, [...NUMBER_KEYS, "revenue"]),
          why: text(gap.why, `${path}.why`, 200),
        };
      })),
      flows,
      boards,
      calendar,
      pins,
      internal: {
        agent: parseAgent(internal.agent, "workflows.internal.agent"),
        runId: text(internal.runId, "workflows.internal.runId", 120, true),
        notes: parseNotes(internal.notes, "workflows.internal.notes"),
      },
    }),
  };
}

type Approvable = Pick<IngestWorkflows, "flows" | "boards" | "pins">;

/**
 * Contract rule 5: what changed between two documents that carry the same version, or null when nothing a client
 * approves did. States, numbers and reasons may change. Pins that already went out are history from earlier
 * versions: they, and a flow or board that only they use, may come and go while a version waits.
 */
export function changedPinterestContent(before: Approvable, after: Approvable) {
  const isHistory = (pin: Approvable["pins"][number]) => pin.state === "published" || pin.state === "removed";
  /** An empty flow or board belongs to the version itself, so it is not history. */
  const onlyHistory = (pins: Approvable["pins"]) => pins.length > 0 && pins.every(isHistory);
  const entries = ({ flows, boards, pins }: Approvable) => new Map([
    ...flows.map(flow => [`The flow "${flow.key}"`, {
      history: onlyHistory(pins.filter(pin => pin.flowKey === flow.key)),
      content: JSON.stringify([
        flow.name,
        flow.goal,
        flow.nodes.map(node => [node.id, node.type, node.title, node.detail ?? ""]).sort(([a], [b]) => (a < b ? -1 : 1)),
        flow.edges.map(edge => JSON.stringify([edge.from, edge.to, edge.label ?? ""])).sort(),
      ]),
    }] as const),
    ...boards.map(board => [`The board "${board.key}"`, {
      history: onlyHistory(pins.filter(pin => pin.boardKey === board.key)),
      content: JSON.stringify([board.name, board.description]),
    }] as const),
    ...pins.map(pin => [`The Pin "${pin.id}"`, {
      history: isHistory(pin),
      content: JSON.stringify([
        pin.imageUrl ?? "", pin.title, pin.description, pin.altText, pin.link, pin.boardKey, pin.flowKey, pin.plannedAt,
      ]),
    }] as const),
  ]);
  const old = entries(before), next = entries(after);
  for (const name of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(name), b = next.get(name);
    if (a && b ? a.content !== b.content : !(a ?? b)!.history) return name;
  }
  return null;
}

/** Strict check of a `pinterest-answer/1` document. */
export function parsePinterestAnswer(input: unknown) {
  const raw = object(input, "body", ["schema", "slug", "id", "status"], ["reply"]);
  if (raw.schema !== "pinterest-answer/1") fail("schema must be pinterest-answer/1.");
  return compact({
    slug: parseSlug(raw.slug, "slug"),
    id: text(raw.id, "id", 80),
    status: oneOf(raw.status, "status", ["planned", "done", "declined"]),
    reply: optional(raw.reply, item => text(item, "reply", 300, true) || undefined),
  });
}
