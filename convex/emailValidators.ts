import { v, type Infer } from "convex/values";
import {
  compact,
  count,
  fail,
  list,
  number,
  object,
  oneOf,
  optionalDay,
  optionalText,
  seoClientValidator,
  seoPlanValidator,
  seoSourceValidator,
  seoStatusValidator,
  text,
} from "./seoValidators";

// Mirrors agents/email_contract (email-report/1, email-workflows/1, email-answer/1). Change both together.

const METRIC_KEYS = ["flows_ready", "emails_ready", "emails_sent", "delivered_rate", "click_rate", "orders", "revenue", "unsubscribe_rate"] as const;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const emailMetricValidator = v.object({
  key: v.union(
    v.literal("flows_ready"),
    v.literal("emails_ready"),
    v.literal("emails_sent"),
    v.literal("delivered_rate"),
    v.literal("click_rate"),
    v.literal("orders"),
    v.literal("revenue"),
    v.literal("unsubscribe_rate"),
  ),
  label: v.string(),
  value: v.number(),
  previous: v.optional(v.number()),
  unit: v.union(v.literal("count"), v.literal("percent"), v.literal("money")),
  currency: v.optional(v.string()),
  better: v.union(v.literal("up"), v.literal("down"), v.literal("neutral")),
});

export const emailActionValidator = v.object({
  key: v.string(),
  flowKey: v.optional(v.string()),
  title: v.string(),
  why: v.string(),
  result: v.optional(v.string()),
  status: v.union(v.literal("done"), v.literal("testing"), v.literal("suggested"), v.literal("needs_you")),
});

const agentValidator = v.union(v.literal("email_agent"), v.literal("email_agent_premium"));

/** Agency only. Never part of a client-facing return value. */
export const emailReportInternalValidator = v.object({
  agent: agentValidator,
  runId: v.string(),
  sources: v.array(v.object({
    name: v.string(),
    state: v.union(v.literal("ok"), v.literal("not_connected"), v.literal("failed"), v.literal("partial")),
    detail: v.optional(v.string()),
  })),
  notes: v.array(v.string()),
});
export const emailWorkflowsInternalValidator = v.object({ agent: agentValidator, runId: v.string(), notes: v.array(v.string()) });

/** The report fields a client may see. */
export const clientEmailReportFields = {
  reportId: v.string(),
  source: seoSourceValidator,
  generatedAt: v.number(),
  periodStart: v.optional(v.string()),
  periodEnd: v.optional(v.string()),
  status: seoStatusValidator,
  headline: v.string(),
  metrics: v.array(emailMetricValidator),
  actions: v.array(emailActionValidator),
};
export const clientEmailReportValidator = v.object(clientEmailReportFields);
export const emailIngestReportValidator = v.object({ ...clientEmailReportFields, internal: emailReportInternalValidator });

const statsValidator = v.object({
  sent: v.number(),
  delivered: v.optional(v.number()),
  clicked: v.optional(v.number()),
  orders: v.optional(v.number()),
  unsubscribed: v.optional(v.number()),
});
export const emailNodeValidator = v.object({
  id: v.string(),
  type: v.union(v.literal("trigger"), v.literal("wait"), v.literal("condition"), v.literal("email"), v.literal("exit")),
  title: v.string(),
  detail: v.optional(v.string()),
  subject: v.optional(v.string()),
  preview: v.optional(v.string()),
  body: v.optional(v.array(v.string())),
  stats: v.optional(statsValidator),
});
export const emailEdgeValidator = v.object({ from: v.string(), to: v.string(), label: v.optional(v.string()) });
export const emailFlowValidator = v.object({
  key: v.string(),
  name: v.string(),
  goal: v.string(),
  state: v.union(v.literal("on"), v.literal("off"), v.literal("paused"), v.literal("proposed")),
  stateReason: v.optional(v.string()),
  why: v.optional(v.string()),
  nodes: v.array(emailNodeValidator),
  edges: v.array(emailEdgeValidator),
  stats: v.optional(statsValidator),
});

/** The workflow fields a client may see. */
export const clientEmailWorkflowsFields = {
  version: v.string(),
  state: v.union(v.literal("awaiting_approval"), v.literal("approved"), v.literal("live"), v.literal("paused")),
  updatedAt: v.number(),
  sending: v.object({
    route: v.union(v.literal("resend"), v.literal("mailbox"), v.literal("none")),
    live: v.boolean(),
    from: v.optional(v.string()),
  }),
  summary: v.optional(v.string()),
  flows: v.array(emailFlowValidator),
};
export const clientEmailWorkflowsValidator = v.object(clientEmailWorkflowsFields);
export const emailIngestWorkflowsValidator = v.object({ ...clientEmailWorkflowsFields, internal: emailWorkflowsInternalValidator });

export const emailRequestKindValidator = v.union(
  v.literal("timing"),
  v.literal("wording"),
  v.literal("fewer_emails"),
  v.literal("stop_flow"),
  v.literal("new_flow"),
  v.literal("other"),
);
export const emailAnswerStatusValidator = v.union(v.literal("planned"), v.literal("done"), v.literal("declined"));
const requestFields = {
  kind: emailRequestKindValidator,
  flowKey: v.optional(v.string()),
  nodeId: v.optional(v.string()),
  version: v.string(),
  message: v.string(),
  createdAt: v.number(),
};
/** What the premium agent and the agency CLI read. */
export const openEmailRequestValidator = v.object({ id: v.id("emailRequests"), ...requestFields });
export const emailRequestValidator = v.object({
  id: v.id("emailRequests"),
  ...requestFields,
  status: v.union(v.literal("open"), emailAnswerStatusValidator),
  reply: v.optional(v.string()),
  answeredAt: v.optional(v.number()),
});
export const emailApprovalValidator = v.object({ version: v.string(), approvedAt: v.number() });

/** Each email document carries its own plan, so an email run never changes what the SEO tab shows. */
export const emailReportTableValidator = v.object({
  slug: v.string(),
  plan: seoPlanValidator,
  ...clientEmailReportFields,
  internal: emailReportInternalValidator,
  visible: v.boolean(),
});
export const emailWorkflowsTableValidator = v.object({
  slug: v.string(),
  plan: seoPlanValidator,
  ...clientEmailWorkflowsFields,
  internal: emailWorkflowsInternalValidator,
});
export const emailRequestTableValidator = v.object({
  slug: v.string(),
  ...requestFields,
  status: v.union(v.literal("open"), emailAnswerStatusValidator),
  reply: v.optional(v.string()),
  answeredAt: v.optional(v.number()),
});
export const emailApprovalTableValidator = v.object({ slug: v.string(), version: v.string(), approvedAt: v.number(), authUserId: v.string() });

type Client = Infer<typeof seoClientValidator>;
type IngestReport = Infer<typeof emailIngestReportValidator>;
type IngestWorkflows = Infer<typeof emailIngestWorkflowsValidator>;
type EmailNode = Infer<typeof emailNodeValidator>;
type EmailEdge = Infer<typeof emailEdgeValidator>;

export function parseSlug(value: unknown, path = "client.slug") {
  const slug = text(value, path, 64);
  if (!SLUG.test(slug)) fail(`${path} may only use lowercase letters, numbers and dashes.`);
  return slug;
}
export function parseClient(value: unknown): Client {
  const raw = object(value, "client", ["slug", "domain", "plan"]);
  const slug = parseSlug(raw.slug);
  const domain = text(raw.domain, "client.domain", 253).toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(domain)) fail("client.domain must be a host name such as shop.example.com, without https:// or a path.");
  return { slug, domain, plan: oneOf(raw.plan, "client.plan", ["one-time", "premium"]) };
}
export function parseTime(value: unknown, path: string, now: number) {
  const time = count(value, path);
  // One wrong clock would otherwise pin a document as the latest for good.
  if (time > now + 24 * 60 * 60 * 1000) fail(`${path} is in the future. Use epoch milliseconds.`);
  if (time < Date.UTC(2020, 0, 1)) fail(`${path} is too old. Use epoch milliseconds.`);
  return time;
}
export function matching(value: unknown, path: string, max: number, pattern: RegExp, rule: string) {
  const result = text(value, path, max);
  if (!pattern.test(result)) fail(`${path} ${rule}`);
  return result;
}
export const parseNotes = (value: unknown, path: string) =>
  list(value, path, 8, (note, notePath) => text(note, notePath, 240, true)).filter(Boolean);
const parseAgent = (value: unknown, path: string) => oneOf(value, path, ["email_agent", "email_agent_premium"]);

/** Strict, whole-payload check of an `email-report/1` document. Throws a ConvexError that names the first problem. */
export function parseEmailReport(input: unknown, now: number): { client: Client; report: IngestReport } {
  const root = object(input, "body", ["schema", "client", "report"]);
  if (root.schema !== "email-report/1") fail("schema must be email-report/1.");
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
  const generatedAt = parseTime(raw.generatedAt, "report.generatedAt", now);
  const internal = object(raw.internal, "report.internal", ["agent", "runId", "sources", "notes"]);
  return {
    client,
    report: compact({
      reportId,
      source,
      generatedAt,
      periodStart: optionalDay(raw.periodStart, "report.periodStart"),
      periodEnd: optionalDay(raw.periodEnd, "report.periodEnd"),
      status: oneOf(raw.status, "report.status", ["good", "attention", "action"]),
      headline: text(raw.headline, "report.headline", 160),
      metrics: list(raw.metrics, "report.metrics", 4, (value, path) => {
        const metric = object(value, path, ["key", "label", "value", "unit", "better"], ["previous", "currency"]);
        const unit = oneOf(metric.unit, `${path}.unit`, ["count", "percent", "money"]);
        if (unit === "money" && metric.currency === undefined) fail(`${path}.currency is required for unit money.`);
        return compact({
          key: oneOf(metric.key, `${path}.key`, METRIC_KEYS),
          label: text(metric.label, `${path}.label`, 40),
          value: number(metric.value, `${path}.value`),
          previous: metric.previous === undefined ? undefined : number(metric.previous, `${path}.previous`),
          unit,
          currency: metric.currency === undefined
            ? undefined
            : matching(metric.currency, `${path}.currency`, 3, /^[A-Z]{3}$/, "must be a currency code such as EUR."),
          better: oneOf(metric.better, `${path}.better`, ["up", "down", "neutral"]),
        });
      }),
      actions: list(raw.actions, "report.actions", 12, (value, path) => {
        const action = object(value, path, ["key", "title", "why", "status"], ["flowKey", "result"]);
        return compact({
          key: text(action.key, `${path}.key`, 80),
          flowKey: optionalText(action.flowKey, `${path}.flowKey`, 60),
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
  if (value === undefined) return undefined;
  const raw = object(value, path, ["sent"], ["delivered", "clicked", "orders", "unsubscribed"]);
  const optional = (key: string) => (raw[key] === undefined ? undefined : count(raw[key], `${path}.${key}`));
  return compact({
    sent: count(raw.sent, `${path}.sent`),
    delivered: optional("delivered"),
    clicked: optional("clicked"),
    orders: optional("orders"),
    unsubscribed: optional("unsubscribed"),
  });
}

function parseNode(value: unknown, path: string): EmailNode {
  const raw = object(value, path, ["id", "type", "title"], ["detail", "subject", "preview", "body", "stats"]);
  const type = oneOf(raw.type, `${path}.type`, ["trigger", "wait", "condition", "email", "exit"]);
  if (type !== "email") {
    for (const key of ["subject", "preview", "body"]) if (raw[key] !== undefined) fail(`${path}.${key} is only allowed on an email step.`);
  }
  return compact({
    id: matching(raw.id, `${path}.id`, 40, /^[a-z][a-z0-9_]{0,39}$/, "may only use lowercase letters, numbers and underscores."),
    type,
    title: text(raw.title, `${path}.title`, 80),
    detail: optionalText(raw.detail, `${path}.detail`, 200),
    subject: optionalText(raw.subject, `${path}.subject`, 200),
    preview: optionalText(raw.preview, `${path}.preview`, 250),
    body: raw.body === undefined
      ? undefined
      : list(raw.body, `${path}.body`, 12, (item, itemPath) => text(item, itemPath, 600, true)).filter(Boolean),
    stats: parseStats(raw.stats, `${path}.stats`),
  });
}

/** Contract rule 6, shared with Pinterest. Ids and labels are only named when they already passed their own check. */
export function checkGraph(nodes: { id: string; type: string }[], edges: EmailEdge[], path: string) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  if (byId.size !== nodes.length) fail(`${path}.nodes must have different ids.`);
  const triggers = nodes.filter(node => node.type === "trigger");
  if (triggers.length !== 1) fail(`${path} must have exactly one trigger.`);
  const next = new Map<string, EmailEdge[]>(nodes.map(node => [node.id, []]));
  edges.forEach((edge, index) => {
    if (!byId.has(edge.from) || !byId.has(edge.to)) fail(`${path}.edges[${index}] must connect two existing steps.`);
    next.get(edge.from)!.push(edge);
  });
  for (const node of nodes) {
    const out = next.get(node.id)!;
    if (node.type === "exit") {
      if (out.length) fail(`${path}: the exit "${node.id}" must not lead to another step.`);
    } else if (node.type === "condition") {
      if (out.length !== 2 || out.some(edge => !edge.label)) fail(`${path}: the condition "${node.id}" needs two outgoing edges, both labelled.`);
    } else if (out.length !== 1) {
      fail(out.length ? `${path}: only a condition may have two outgoing edges, not "${node.id}".` : `${path}: the path through "${node.id}" does not end in an exit.`);
    }
  }
  // Depth first from the trigger: a step met again on its own path is a loop, so that path never reaches an exit.
  const done = new Set<string>(), open = new Set<string>();
  const visit = (id: string) => {
    if (open.has(id)) fail(`${path}: the steps go round in a loop at "${id}", so a path never ends in an exit.`);
    if (done.has(id)) return;
    open.add(id);
    for (const edge of next.get(id)!) visit(edge.to);
    open.delete(id);
    done.add(id);
  };
  visit(triggers[0].id);
  const lost = nodes.find(node => !done.has(node.id));
  if (lost) fail(`${path}: the step "${lost.id}" cannot be reached from the trigger.`);
}

/** Strict, whole-payload check of an `email-workflows/1` document. */
export function parseEmailWorkflows(input: unknown, now: number): { client: Client; workflows: IngestWorkflows } {
  const root = object(input, "body", ["schema", "client", "workflows"]);
  if (root.schema !== "email-workflows/1") fail("schema must be email-workflows/1.");
  const client = parseClient(root.client);
  const raw = object(root.workflows, "workflows", ["version", "state", "updatedAt", "sending", "flows", "internal"], ["summary"]);
  const sending = object(raw.sending, "workflows.sending", ["route", "live"], ["from"]);
  if (typeof sending.live !== "boolean") fail("workflows.sending.live must be true or false.");
  const internal = object(raw.internal, "workflows.internal", ["agent", "runId", "notes"]);
  const flows = list(raw.flows, "workflows.flows", 12, (value, path) => {
    const flow = object(value, path, ["key", "name", "goal", "state", "nodes", "edges"], ["stateReason", "why", "stats"]);
    const nodes = list(flow.nodes, `${path}.nodes`, 20, parseNode);
    if (nodes.length < 2) fail(`${path}.nodes needs at least 2 entries.`);
    const edges = list(flow.edges, `${path}.edges`, 30, (item, edgePath) => {
      const edge = object(item, edgePath, ["from", "to"], ["label"]);
      return compact({
        from: text(edge.from, `${edgePath}.from`, 40),
        to: text(edge.to, `${edgePath}.to`, 40),
        label: optionalText(edge.label, `${edgePath}.label`, 40),
      });
    });
    checkGraph(nodes, edges, path);
    return compact({
      key: matching(flow.key, `${path}.key`, 60, /^[a-z][a-z0-9_]{0,59}$/, "may only use lowercase letters, numbers and underscores."),
      name: text(flow.name, `${path}.name`, 60),
      goal: text(flow.goal, `${path}.goal`, 200),
      state: oneOf(flow.state, `${path}.state`, ["on", "off", "paused", "proposed"]),
      stateReason: optionalText(flow.stateReason, `${path}.stateReason`, 200),
      why: optionalText(flow.why, `${path}.why`, 200),
      nodes,
      edges,
      stats: parseStats(flow.stats, `${path}.stats`),
    });
  });
  if (!flows.length) fail("workflows.flows needs at least 1 entry.");
  if (new Set(flows.map(flow => flow.key)).size !== flows.length) fail("workflows.flows must have different keys.");
  return {
    client,
    workflows: compact({
      version: matching(raw.version, "workflows.version", 80, /^[A-Za-z0-9._-]{1,80}$/, "may only use letters, numbers, dots, dashes and underscores."),
      state: oneOf(raw.state, "workflows.state", ["awaiting_approval", "approved", "live", "paused"]),
      updatedAt: parseTime(raw.updatedAt, "workflows.updatedAt", now),
      sending: compact({
        route: oneOf(sending.route, "workflows.sending.route", ["resend", "mailbox", "none"]),
        live: sending.live as boolean,
        from: optionalText(sending.from, "workflows.sending.from", 200),
      }),
      summary: optionalText(raw.summary, "workflows.summary", 300),
      flows,
      internal: {
        agent: parseAgent(internal.agent, "workflows.internal.agent"),
        runId: text(internal.runId, "workflows.internal.runId", 120, true),
        notes: parseNotes(internal.notes, "workflows.internal.notes"),
      },
    }),
  };
}

/** Contract rule 5: the parts a client approves, without numbers and states. */
export function approvedContent(flows: { key: string; nodes: EmailNode[]; edges: EmailEdge[] }[]) {
  return new Map(flows.map(flow => [flow.key, JSON.stringify([
    flow.nodes.map(node => [node.id, node.type, node.title, node.detail ?? "", node.subject ?? "", node.preview ?? "", node.body ?? []])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
    flow.edges.map(edge => [edge.from, edge.to, edge.label ?? ""].join(" ")).sort(),
  ])]));
}

/** Strict check of an `email-answer/1` document. */
export function parseEmailAnswer(input: unknown) {
  const raw = object(input, "body", ["schema", "slug", "id", "status"], ["reply"]);
  if (raw.schema !== "email-answer/1") fail("schema must be email-answer/1.");
  return compact({
    slug: parseSlug(raw.slug, "slug"),
    id: text(raw.id, "id", 80),
    status: oneOf(raw.status, "status", ["planned", "done", "declined"]),
    reply: optionalText(raw.reply, "reply", 300),
  });
}

export function parseRequestMessage(value: string) {
  return text(value, "Your message", 1000);
}
