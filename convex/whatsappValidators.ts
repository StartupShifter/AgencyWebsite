import { v, type Infer } from "convex/values";
import { parseSlug } from "./emailValidators";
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

// Mirrors agents/whatsapp_contract (whatsapp-report/1, whatsapp-workflows/1, whatsapp-answer/1). Change both together.

const METRIC_KEYS = [
  "flows_ready", "templates_ready", "conversations", "messages_sent", "delivered_rate", "read_rate", "reply_rate",
  "opt_ins", "opt_outs", "handed_over", "orders", "revenue", "message_cost",
] as const;
const STEP_TYPES = ["trigger", "wait", "condition", "message", "menu", "question", "lookup", "handover", "exit"] as const;
/** Steps whose words the shopper reads. */
const SPEAKS: readonly StepType[] = ["message", "menu", "question", "handover", "exit"];
/** Contract rule 8: the only steps with more than one way on. */
const BRANCHES: readonly StepType[] = ["condition", "menu", "question", "lookup"];
const ENDS: readonly StepType[] = ["handover", "exit"];
const STATS = ["started", "sent", "delivered", "read", "replied", "clicked", "orders", "handedOver", "optedOut", "failed"] as const;
const KEY = /^[a-z][a-z0-9_]{0,59}$/;
const NODE_ID = /^[a-z][a-z0-9_]{0,39}$/;
const KEY_RULE = "may only use lowercase letters, numbers and underscores, and starts with a letter.";
type StepType = (typeof STEP_TYPES)[number];

export const whatsappMetricValidator = v.object({
  key: v.union(
    v.literal("flows_ready"),
    v.literal("templates_ready"),
    v.literal("conversations"),
    v.literal("messages_sent"),
    v.literal("delivered_rate"),
    v.literal("read_rate"),
    v.literal("reply_rate"),
    v.literal("opt_ins"),
    v.literal("opt_outs"),
    v.literal("handed_over"),
    v.literal("orders"),
    v.literal("revenue"),
    v.literal("message_cost"),
  ),
  label: v.string(),
  value: v.number(),
  previous: v.optional(v.number()),
  unit: v.union(v.literal("count"), v.literal("percent"), v.literal("money")),
  currency: v.optional(v.string()),
  better: v.union(v.literal("up"), v.literal("down"), v.literal("neutral")),
});

export const whatsappActionValidator = v.object({
  key: v.string(),
  flowKey: v.optional(v.string()),
  title: v.string(),
  why: v.string(),
  result: v.optional(v.string()),
  status: v.union(v.literal("done"), v.literal("testing"), v.literal("suggested"), v.literal("needs_you")),
});

const agentValidator = v.union(v.literal("whatsapp_agent"), v.literal("whatsapp_agent_premium"));

/** Agency only. Never part of a client-facing return value. */
export const whatsappReportInternalValidator = v.object({
  agent: agentValidator,
  runId: v.string(),
  sources: v.array(v.object({
    name: v.string(),
    state: v.union(v.literal("ok"), v.literal("not_connected"), v.literal("failed"), v.literal("partial")),
    detail: v.optional(v.string()),
  })),
  notes: v.array(v.string()),
});
export const whatsappWorkflowsInternalValidator = v.object({ agent: agentValidator, runId: v.string(), notes: v.array(v.string()) });

/** The report fields a client may see. */
export const clientWhatsappReportFields = {
  reportId: v.string(),
  source: seoSourceValidator,
  generatedAt: v.number(),
  periodStart: v.optional(v.string()),
  periodEnd: v.optional(v.string()),
  status: seoStatusValidator,
  headline: v.string(),
  metrics: v.array(whatsappMetricValidator),
  missing: v.optional(v.array(v.object({ label: v.string(), why: v.string() }))),
  priceSource: v.optional(v.object({ name: v.string(), url: v.string(), effectiveFrom: v.string(), readOn: v.string() })),
  actions: v.array(whatsappActionValidator),
};
export const clientWhatsappReportValidator = v.object(clientWhatsappReportFields);
export const whatsappIngestReportValidator = v.object({ ...clientWhatsappReportFields, internal: whatsappReportInternalValidator });

const statsValidator = v.object({
  started: v.optional(v.number()),
  sent: v.optional(v.number()),
  delivered: v.optional(v.number()),
  read: v.optional(v.number()),
  replied: v.optional(v.number()),
  clicked: v.optional(v.number()),
  orders: v.optional(v.number()),
  handedOver: v.optional(v.number()),
  optedOut: v.optional(v.number()),
  failed: v.optional(v.number()),
});
export const whatsappNodeValidator = v.object({
  id: v.string(),
  type: v.union(
    v.literal("trigger"),
    v.literal("wait"),
    v.literal("condition"),
    v.literal("message"),
    v.literal("menu"),
    v.literal("question"),
    v.literal("lookup"),
    v.literal("handover"),
    v.literal("exit"),
  ),
  title: v.string(),
  detail: v.optional(v.string()),
  text: v.optional(v.array(v.string())),
  buttons: v.optional(v.array(v.string())),
  templateKey: v.optional(v.string()),
  stats: v.optional(statsValidator),
});
export const whatsappEdgeValidator = v.object({ from: v.string(), to: v.string(), label: v.optional(v.string()) });
export const whatsappFlowValidator = v.object({
  key: v.string(),
  kind: v.union(v.literal("chatbot"), v.literal("automation")),
  name: v.string(),
  goal: v.string(),
  state: v.union(v.literal("on"), v.literal("off"), v.literal("paused"), v.literal("proposed")),
  stateReason: v.optional(v.string()),
  why: v.optional(v.string()),
  nodes: v.array(whatsappNodeValidator),
  edges: v.array(whatsappEdgeValidator),
  anytime: v.optional(v.array(v.object({ title: v.string(), text: v.array(v.string()) }))),
  stats: v.optional(statsValidator),
});
export const whatsappTemplateValidator = v.object({
  key: v.string(),
  name: v.string(),
  category: v.union(v.literal("marketing"), v.literal("utility"), v.literal("authentication")),
  language: v.string(),
  status: v.union(
    v.literal("not_submitted"),
    v.literal("pending"),
    v.literal("approved"),
    v.literal("rejected"),
    v.literal("paused"),
    v.literal("disabled"),
  ),
  reason: v.optional(v.string()),
  body: v.array(v.string()),
  buttons: v.optional(v.array(v.string())),
});

/** The workflow fields a client may see. */
export const clientWhatsappWorkflowsFields = {
  version: v.string(),
  state: v.union(v.literal("awaiting_approval"), v.literal("approved"), v.literal("live"), v.literal("paused")),
  updatedAt: v.number(),
  connection: v.object({
    state: v.union(v.literal("not_connected"), v.literal("pending"), v.literal("connected"), v.literal("problem")),
    live: v.boolean(),
    number: v.optional(v.string()),
    needs: v.optional(v.array(v.string())),
    quality: v.optional(v.union(v.literal("good"), v.literal("medium"), v.literal("low"))),
    reason: v.optional(v.string()),
  }),
  summary: v.optional(v.string()),
  languages: v.optional(v.array(v.string())),
  flows: v.array(whatsappFlowValidator),
  templates: v.array(whatsappTemplateValidator),
};
export const clientWhatsappWorkflowsValidator = v.object(clientWhatsappWorkflowsFields);
export const whatsappIngestWorkflowsValidator = v.object({ ...clientWhatsappWorkflowsFields, internal: whatsappWorkflowsInternalValidator });

export const whatsappRequestKindValidator = v.union(
  v.literal("timing"),
  v.literal("wording"),
  v.literal("fewer_messages"),
  v.literal("stop_flow"),
  v.literal("new_flow"),
  v.literal("other"),
);
export const whatsappAnswerStatusValidator = v.union(v.literal("planned"), v.literal("done"), v.literal("declined"));
const requestFields = {
  kind: whatsappRequestKindValidator,
  flowKey: v.optional(v.string()),
  nodeId: v.optional(v.string()),
  version: v.string(),
  message: v.string(),
  createdAt: v.number(),
};
const requestStateFields = {
  status: v.union(v.literal("open"), whatsappAnswerStatusValidator),
  reply: v.optional(v.string()),
  answeredAt: v.optional(v.number()),
};
/** What the premium agent and the agency CLI read. */
export const openWhatsappRequestValidator = v.object({ id: v.id("whatsappRequests"), ...requestFields });
export const whatsappRequestValidator = v.object({ id: v.id("whatsappRequests"), ...requestFields, ...requestStateFields });
export const whatsappApprovalValidator = v.object({ version: v.string(), approvedAt: v.number() });

/** Each WhatsApp document carries its own plan, so a WhatsApp run never changes what the SEO and Email tabs show. */
export const whatsappReportTableValidator = v.object({
  slug: v.string(),
  plan: seoPlanValidator,
  ...clientWhatsappReportFields,
  internal: whatsappReportInternalValidator,
  visible: v.boolean(),
});
export const whatsappWorkflowsTableValidator = v.object({
  slug: v.string(),
  plan: seoPlanValidator,
  ...clientWhatsappWorkflowsFields,
  internal: whatsappWorkflowsInternalValidator,
});
export const whatsappRequestTableValidator = v.object({ slug: v.string(), ...requestFields, ...requestStateFields });
export const whatsappApprovalTableValidator = v.object({ slug: v.string(), version: v.string(), approvedAt: v.number(), authUserId: v.string() });

type Client = Infer<typeof seoClientValidator>;
type IngestReport = Infer<typeof whatsappIngestReportValidator>;
type IngestWorkflows = Infer<typeof whatsappIngestWorkflowsValidator>;
type Flow = Infer<typeof whatsappFlowValidator>;
type Step = Infer<typeof whatsappNodeValidator>;
type Edge = Infer<typeof whatsappEdgeValidator>;
type Template = Infer<typeof whatsappTemplateValidator>;

function parseClient(value: unknown): Client {
  const raw = object(value, "client", ["slug", "domain", "plan"]);
  const slug = parseSlug(raw.slug);
  const domain = text(raw.domain, "client.domain", 253).toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(domain)) fail("client.domain must be a host name such as shop.example.com, without https:// or a path.");
  return { slug, domain, plan: oneOf(raw.plan, "client.plan", ["one-time", "premium"]) };
}
function parseTime(value: unknown, path: string, now: number) {
  const time = count(value, path);
  // One wrong clock would otherwise pin a document as the latest for good.
  if (time > now + 24 * 60 * 60 * 1000) fail(`${path} is in the future. Use epoch milliseconds.`);
  if (time < Date.UTC(2020, 0, 1)) fail(`${path} is too old. Use epoch milliseconds.`);
  return time;
}
function matching(value: unknown, path: string, max: number, pattern: RegExp, rule: string) {
  const result = text(value, path, max);
  if (!pattern.test(result)) fail(`${path} ${rule}`);
  return result;
}
/** Leaves an absent field out. Unlike an email document, an empty text is refused, as the contract says. */
const optional = <T>(value: unknown, parse: (value: unknown) => T) => (value === undefined ? undefined : parse(value));
const optionalText = (value: unknown, path: string, max: number) => optional(value, item => text(item, path, max));
const texts = (value: unknown, path: string, items: number, max: number, least = 1) => {
  const result = list(value, path, items, (item, itemPath) => text(item, itemPath, max));
  if (result.length < least) fail(`${path} needs at least ${least} ${least === 1 ? "entry" : "entries"}.`);
  return result;
};
const day = (value: unknown, path: string) => optionalDay(value, path) ?? fail(`${path} is required.`);
const parseNotes = (value: unknown, path: string) =>
  list(value, path, 8, (note, notePath) => text(note, notePath, 240, true)).filter(Boolean);
const parseAgent = (value: unknown, path: string) => oneOf(value, path, ["whatsapp_agent", "whatsapp_agent_premium"]);
function different(keys: string[], path: string, what: string) {
  if (new Set(keys).size !== keys.length) fail(`${path} must have different ${what}.`);
}

/** Strict, whole-payload check of a `whatsapp-report/1` document. Throws a ConvexError that names the first problem. */
export function parseWhatsappReport(input: unknown, now: number): { client: Client; report: IngestReport } {
  const root = object(input, "body", ["schema", "client", "report"]);
  if (root.schema !== "whatsapp-report/1") fail("schema must be whatsapp-report/1.");
  const client = parseClient(root.client);
  const raw = object(
    root.report, "report",
    ["id", "source", "generatedAt", "status", "headline", "metrics", "actions", "internal"],
    ["periodStart", "periodEnd", "missing", "priceSource"],
  );
  const reportId = matching(raw.id, "report.id", 90, /^(setup|weekly)-[A-Za-z0-9._-]{1,80}$/, "must look like setup-<name> or weekly-<name>.");
  const source = oneOf(raw.source, "report.source", ["setup", "weekly"]);
  if (!reportId.startsWith(`${source}-`)) fail("report.id and report.source must name the same kind of report.");
  // Contract rule 1.
  if (source === "weekly" && client.plan === "one-time") fail("Weekly reports are only accepted for premium clients; this client is on the one-time plan.");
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
      currency: optional(metric.currency, item => matching(item, `${path}.currency`, 3, /^[A-Z]{3}$/, "must be a currency code such as EUR.")),
      better: oneOf(metric.better, `${path}.better`, ["up", "down", "neutral"]),
    });
  });
  // Contract rule 5.
  if (raw.priceSource === undefined && metrics.some(metric => metric.key === "message_cost")) {
    fail("report.priceSource is required with the metric message_cost.");
  }
  const internal = object(raw.internal, "report.internal", ["agent", "runId", "sources", "notes"]);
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
      missing: optional(raw.missing, items => list(items, "report.missing", 6, (value, path) => {
        const item = object(value, path, ["label", "why"]);
        return { label: text(item.label, `${path}.label`, 40), why: text(item.why, `${path}.why`, 200) };
      })),
      priceSource: optional(raw.priceSource, value => {
        const item = object(value, "report.priceSource", ["name", "url", "effectiveFrom", "readOn"]);
        return {
          name: text(item.name, "report.priceSource.name", 120),
          url: matching(item.url, "report.priceSource.url", 300, /^https:\/\/[^\s"<>]+$/, "must be an https address."),
          effectiveFrom: day(item.effectiveFrom, "report.priceSource.effectiveFrom"),
          readOn: day(item.readOn, "report.priceSource.readOn"),
        };
      }),
      actions: list(raw.actions, "report.actions", 12, (value, path) => {
        const action = object(value, path, ["key", "title", "why", "status"], ["flowKey", "result"]);
        return compact({
          key: text(action.key, `${path}.key`, 80),
          flowKey: optional(action.flowKey, item => matching(item, `${path}.flowKey`, 60, KEY, KEY_RULE)),
          title: text(action.title, `${path}.title`, 80),
          why: text(action.why, `${path}.why`, 200),
          result: optionalText(action.result, `${path}.result`, 200),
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
            detail: optionalText(item.detail, `${path}.detail`, 200),
          });
        }),
        notes: parseNotes(internal.notes, "report.internal.notes"),
      },
    }),
  };
}

function parseStats(value: unknown, path: string) {
  const raw = object(value, path, [], [...STATS]);
  const stats: Infer<typeof statsValidator> = {};
  for (const key of STATS) if (raw[key] !== undefined) stats[key] = count(raw[key], `${path}.${key}`);
  if (!Object.keys(stats).length) fail(`${path} needs at least one number. Leave it out when nothing was measured.`);
  return stats;
}

function parseStep(value: unknown, path: string): Step {
  const raw = object(value, path, ["id", "type", "title"], ["detail", "text", "buttons", "templateKey", "stats"]);
  const type = oneOf(raw.type, `${path}.type`, STEP_TYPES);
  if (!SPEAKS.includes(type)) {
    for (const key of ["text", "buttons"]) if (raw[key] !== undefined) fail(`${path}.${key} is not allowed on a ${type} step: the shopper reads nothing there.`);
  }
  if (type !== "message" && raw.templateKey !== undefined) fail(`${path}.templateKey is only allowed on a message step.`);
  return compact({
    id: matching(raw.id, `${path}.id`, 40, NODE_ID, KEY_RULE),
    type,
    title: text(raw.title, `${path}.title`, 80),
    detail: optionalText(raw.detail, `${path}.detail`, 200),
    text: optional(raw.text, item => texts(item, `${path}.text`, 12, 1100)),
    buttons: optional(raw.buttons, item => texts(item, `${path}.buttons`, 10, 25)),
    templateKey: optional(raw.templateKey, item => matching(item, `${path}.templateKey`, 60, KEY, KEY_RULE)),
    stats: optional(raw.stats, item => parseStats(item, `${path}.stats`)),
  });
}

/** Contract rule 8. Ids are only named when they already passed their own check. */
export function checkWhatsappGraph(nodes: Step[], edges: Edge[], path: string) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  if (byId.size !== nodes.length) fail(`${path}.nodes must have different ids.`);
  const triggers = nodes.filter(node => node.type === "trigger");
  if (triggers.length !== 1) fail(`${path} must have exactly one trigger.`);
  const next = new Map<string, Edge[]>(nodes.map(node => [node.id, []]));
  const before = new Map<string, string[]>(nodes.map(node => [node.id, []]));
  edges.forEach((edge, index) => {
    if (!byId.has(edge.from) || !byId.has(edge.to)) fail(`${path}.edges[${index}] must connect two existing steps.`);
    next.get(edge.from)!.push(edge);
    before.get(edge.to)!.push(edge.from);
  });
  for (const node of nodes) {
    const ways = next.get(node.id)!;
    if (ENDS.includes(node.type)) {
      if (ways.length) fail(`${path}: "${node.id}" is an end (${node.type}), so it must not lead to another step.`);
    } else if (ways.length > 1) {
      if (!BRANCHES.includes(node.type)) fail(`${path}: only a condition, menu, question or lookup may have more than one way on, not "${node.id}".`);
      if (ways.some(edge => !edge.label)) fail(`${path}: "${node.id}" has more than one way on, so each needs a label.`);
    }
  }
  const reach = (from: string[], links: (id: string) => string[]) => {
    const seen = new Set(from);
    // A set hands out entries that are added while it is walked.
    for (const id of seen) for (const other of links(id)) seen.add(other);
    return seen;
  };
  const reached = reach([triggers[0].id], id => next.get(id)!.map(edge => edge.to));
  const lost = nodes.find(node => !reached.has(node.id));
  if (lost) fail(`${path}: the step "${lost.id}" cannot be reached from the trigger.`);
  const ending = reach(nodes.filter(node => ENDS.includes(node.type)).map(node => node.id), id => before.get(id)!);
  const stuck = nodes.find(node => !ending.has(node.id));
  if (stuck) fail(`${path}: no end (exit or handover) can be reached from "${stuck.id}".`);
}

function parseFlow(value: unknown, path: string): Flow {
  const flow = object(value, path, ["key", "kind", "name", "goal", "state", "nodes", "edges"], ["stateReason", "why", "anytime", "stats"]);
  const kind = oneOf(flow.kind, `${path}.kind`, ["chatbot", "automation"]);
  const nodes = list(flow.nodes, `${path}.nodes`, 40, parseStep);
  if (nodes.length < 2) fail(`${path}.nodes needs at least 2 entries.`);
  const edges = list(flow.edges, `${path}.edges`, 120, (item, edgePath) => {
    const edge = object(item, edgePath, ["from", "to"], ["label"]);
    return compact({
      from: text(edge.from, `${edgePath}.from`, 40),
      to: text(edge.to, `${edgePath}.to`, 40),
      label: optionalText(edge.label, `${edgePath}.label`, 40),
    });
  });
  checkWhatsappGraph(nodes, edges, path);
  if (kind !== "chatbot" && flow.anytime !== undefined) fail(`${path}.anytime is only allowed on a chatbot.`);
  return compact({
    key: matching(flow.key, `${path}.key`, 60, KEY, KEY_RULE),
    kind,
    name: text(flow.name, `${path}.name`, 60),
    goal: text(flow.goal, `${path}.goal`, 200),
    state: oneOf(flow.state, `${path}.state`, ["on", "off", "paused", "proposed"]),
    stateReason: optionalText(flow.stateReason, `${path}.stateReason`, 200),
    why: optionalText(flow.why, `${path}.why`, 200),
    nodes,
    edges,
    anytime: optional(flow.anytime, items => list(items, `${path}.anytime`, 10, (entry, entryPath) => {
      const item = object(entry, entryPath, ["title", "text"]);
      return { title: text(item.title, `${entryPath}.title`, 80), text: texts(item.text, `${entryPath}.text`, 6, 1100) };
    })),
    stats: optional(flow.stats, item => parseStats(item, `${path}.stats`)),
  });
}

function parseTemplate(value: unknown, path: string): Template {
  const raw = object(value, path, ["key", "name", "category", "language", "status", "body"], ["reason", "buttons"]);
  return compact({
    key: matching(raw.key, `${path}.key`, 60, KEY, KEY_RULE),
    name: text(raw.name, `${path}.name`, 80),
    category: oneOf(raw.category, `${path}.category`, ["marketing", "utility", "authentication"]),
    language: matching(raw.language, `${path}.language`, 5, /^[a-z]{2}(_[A-Z]{2})?$/, "must be a language code such as en or en_US."),
    status: oneOf(raw.status, `${path}.status`, ["not_submitted", "pending", "approved", "rejected", "paused", "disabled"]),
    reason: optionalText(raw.reason, `${path}.reason`, 200),
    body: texts(raw.body, `${path}.body`, 12, 1100),
    buttons: optional(raw.buttons, item => texts(item, `${path}.buttons`, 10, 25, 0)),
  });
}

function parseConnection(value: unknown) {
  const path = "workflows.connection";
  const raw = object(value, path, ["state", "live"], ["number", "needs", "quality", "reason"]);
  if (typeof raw.live !== "boolean") fail(`${path}.live must be true or false.`);
  const connection = compact({
    state: oneOf(raw.state, `${path}.state`, ["not_connected", "pending", "connected", "problem"]),
    live: raw.live as boolean,
    number: optionalText(raw.number, `${path}.number`, 32),
    needs: optional(raw.needs, item => texts(item, `${path}.needs`, 10, 120, 0)),
    quality: optional(raw.quality, item => oneOf(item, `${path}.quality`, ["good", "medium", "low"])),
    reason: optionalText(raw.reason, `${path}.reason`, 200),
  });
  if (connection.live && connection.state !== "connected") fail(`${path}.live may only be true when the number is connected.`);
  return connection;
}

export const VERSION = /^[A-Za-z0-9._-]{1,80}$/;

/** Strict, whole-payload check of a `whatsapp-workflows/1` document. */
export function parseWhatsappWorkflows(input: unknown, now: number): { client: Client; workflows: IngestWorkflows } {
  const root = object(input, "body", ["schema", "client", "workflows"]);
  if (root.schema !== "whatsapp-workflows/1") fail("schema must be whatsapp-workflows/1.");
  const client = parseClient(root.client);
  const raw = object(
    root.workflows, "workflows",
    ["version", "state", "updatedAt", "connection", "flows", "templates", "internal"],
    ["summary", "languages"],
  );
  const connection = parseConnection(raw.connection);
  const state = oneOf(raw.state, "workflows.state", ["awaiting_approval", "approved", "live", "paused"]);
  // Contract rule 3. `live` was already refused without a connected number.
  if (state === "live" && !connection.live) fail("workflows.state may only be live when the number is connected and connection.live is true.");
  const flows = list(raw.flows, "workflows.flows", 12, parseFlow);
  if (!flows.length) fail("workflows.flows needs at least 1 entry.");
  different(flows.map(flow => flow.key), "workflows.flows", "keys");
  const templates = list(raw.templates, "workflows.templates", 30, parseTemplate);
  different(templates.map(template => template.key), "workflows.templates", "keys");
  const known = new Set(templates.map(template => template.key));
  for (const flow of flows) {
    if (flow.state === "on" && !connection.live) fail(`The flow "${flow.key}" may only be on when the number is connected and connection.live is true.`);
    // Contract rule 9.
    const step = flow.nodes.find(node => node.templateKey !== undefined && !known.has(node.templateKey));
    if (step) fail(`The step "${step.id}" of "${flow.key}" uses the template "${step.templateKey}", which is not in workflows.templates.`);
  }
  const internal = object(raw.internal, "workflows.internal", ["agent", "runId", "notes"]);
  return {
    client,
    workflows: compact({
      version: matching(raw.version, "workflows.version", 80, VERSION, "may only use letters, numbers, dots, dashes and underscores."),
      state,
      updatedAt: parseTime(raw.updatedAt, "workflows.updatedAt", now),
      connection,
      summary: optionalText(raw.summary, "workflows.summary", 300),
      languages: optional(raw.languages, item => texts(item, "workflows.languages", 6, 40)),
      flows,
      templates,
      internal: {
        agent: parseAgent(internal.agent, "workflows.internal.agent"),
        runId: text(internal.runId, "workflows.internal.runId", 120, true),
        notes: parseNotes(internal.notes, "workflows.internal.notes"),
      },
    }),
  };
}

type Approvable = { flows: Flow[]; templates: Template[] };
/** The parts a client approves, without numbers, states and WhatsApp's answers. Named, so a refusal can say what changed. */
function approvedParts({ flows, templates }: Approvable) {
  return new Map([
    ...flows.map(flow => [`the flow "${flow.key}"`, JSON.stringify([
      flow.nodes.map(node => [node.id, node.type, node.title, node.detail ?? "", node.text ?? [], node.buttons ?? [], node.templateKey ?? ""])
        .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
      flow.edges.map(edge => [edge.from, edge.to, edge.label ?? ""].join(" ")).sort(),
      (flow.anytime ?? []).map(item => [item.title, item.text]),
    ])] as const),
    ...templates.map(template => [`the template "${template.key}"`, JSON.stringify([template.language, template.body, template.buttons ?? []])] as const),
  ]);
}
/** Contract rule 7: names the first approved part that is new, different or gone, or null. */
export function changedContent(before: Approvable, after: Approvable) {
  const known = approvedParts(before), now = approvedParts(after);
  for (const name of new Set([...now.keys(), ...known.keys()])) if (known.get(name) !== now.get(name)) return name;
  return null;
}

/** Strict check of a `whatsapp-answer/1` document. */
export function parseWhatsappAnswer(input: unknown) {
  const raw = object(input, "body", ["schema", "slug", "id", "status"], ["reply"]);
  if (raw.schema !== "whatsapp-answer/1") fail("schema must be whatsapp-answer/1.");
  return compact({
    slug: parseSlug(raw.slug, "slug"),
    id: text(raw.id, "id", 80),
    status: oneOf(raw.status, "status", ["planned", "done", "declined"]),
    reply: optional(raw.reply, item => text(item, "reply", 300, true) || undefined),
  });
}
