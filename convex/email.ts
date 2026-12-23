import { ConvexError, v, type Infer } from "convex/values";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { authComponent } from "./auth";
import { requireAdmin } from "./clients";
import { seoClientValidator, seoPlanValidator } from "./seoValidators";
import {
  approvedContent,
  clientEmailReportFields,
  clientEmailReportValidator,
  clientEmailWorkflowsFields,
  clientEmailWorkflowsValidator,
  emailAnswerStatusValidator,
  emailApprovalValidator,
  emailIngestReportValidator,
  emailIngestWorkflowsValidator,
  emailReportInternalValidator,
  emailRequestKindValidator,
  emailRequestValidator,
  emailWorkflowsInternalValidator,
  openEmailRequestValidator,
  parseRequestMessage,
} from "./emailValidators";

const ADMIN_HISTORY = 12;
const CLIENT_REQUESTS = 20;
const ADMIN_REQUESTS = 50;
export const MAX_OPEN_REQUESTS = 10;

type Plan = Doc<"seoSites">["plan"];

// The link between a site and an account is the SEO one (seoSites): one link serves both tabs.
function siteForUser(ctx: QueryCtx, authUserId: string) {
  return ctx.db.query("seoSites").withIndex("by_authUserId", q => q.eq("authUserId", authUserId)).unique();
}
function siteForSlug(ctx: QueryCtx, slug: string) {
  return ctx.db.query("seoSites").withIndex("by_slug", q => q.eq("slug", slug)).unique();
}
function workflowsForSlug(ctx: QueryCtx, slug: string) {
  return ctx.db.query("emailWorkflows").withIndex("by_slug", q => q.eq("slug", slug)).unique();
}
function newestReport(ctx: QueryCtx, slug: string) {
  return ctx.db.query("emailReports").withIndex("by_slug_generatedAt", q => q.eq("slug", slug)).order("desc").first();
}
function newestVisible(ctx: QueryCtx, slug: string, source: "setup" | "weekly") {
  return ctx.db.query("emailReports")
    .withIndex("by_slug_visible_source_generatedAt", q => q.eq("slug", slug).eq("visible", true).eq("source", source))
    .order("desc").first();
}
async function newestApproval(ctx: QueryCtx, slug: string) {
  const row = await ctx.db.query("emailApprovals").withIndex("by_slug", q => q.eq("slug", slug)).order("desc").first();
  return row ? { version: row.version, approvedAt: row.approvedAt } : null;
}
function openForSlug(ctx: QueryCtx, slug: string, limit: number) {
  return ctx.db.query("emailRequests").withIndex("by_slug_status", q => q.eq("slug", slug).eq("status", "open")).take(limit);
}
async function newestRequests(ctx: QueryCtx, slug: string, limit: number): Promise<Infer<typeof emailRequestValidator>[]> {
  const rows = await ctx.db.query("emailRequests").withIndex("by_slug", q => q.eq("slug", slug)).order("desc").take(limit);
  return rows.map(row => ({ ...openRequest(row), status: row.status, reply: row.reply, answeredAt: row.answeredAt }));
}
/** The plan named by the newest email document. The SEO tab keeps using the plan of the SEO reports. */
function emailPlan(site: Doc<"seoSites">, report: Doc<"emailReports"> | null, workflows: Doc<"emailWorkflows"> | null): Plan {
  if (report && workflows) return report.generatedAt >= workflows.updatedAt ? report.plan : workflows.plan;
  return report?.plan ?? workflows?.plan ?? site.plan;
}

/** These name every field on purpose: a new column stays private until it is added here. */
function clientReport(report: Doc<"emailReports">): Infer<typeof clientEmailReportValidator> {
  return {
    reportId: report.reportId,
    source: report.source,
    generatedAt: report.generatedAt,
    periodStart: report.periodStart,
    periodEnd: report.periodEnd,
    status: report.status,
    headline: report.headline,
    metrics: report.metrics,
    actions: report.actions,
  };
}
function clientWorkflows(row: Doc<"emailWorkflows">): Infer<typeof clientEmailWorkflowsValidator> {
  return {
    version: row.version,
    state: row.state,
    updatedAt: row.updatedAt,
    sending: row.sending,
    summary: row.summary,
    flows: row.flows,
  };
}
function openRequest(row: Doc<"emailRequests">): Infer<typeof openEmailRequestValidator> {
  return {
    id: row._id,
    kind: row.kind,
    flowKey: row.flowKey,
    nodeId: row.nodeId,
    version: row.version,
    message: row.message,
    createdAt: row.createdAt,
  };
}

/** The signed-in client's own email flows and results. Takes no argument, so no other client can be asked for. */
export const getMine = query({
  args: {},
  returns: v.union(v.null(), v.object({
    site: v.object({ domain: v.string(), plan: seoPlanValidator }),
    report: v.union(clientEmailReportValidator, v.null()),
    workflows: v.union(clientEmailWorkflowsValidator, v.null()),
    approval: v.union(emailApprovalValidator, v.null()),
    requests: v.array(emailRequestValidator),
  })),
  handler: async (ctx) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return null;
    const site = await siteForUser(ctx, user._id);
    if (!site) return null;
    const workflows = await workflowsForSlug(ctx, site.slug);
    const plan = emailPlan(site, await newestReport(ctx, site.slug), workflows);
    const setup = await newestVisible(ctx, site.slug, "setup");
    // A client who moved back to the one-time plan no longer sees earlier weekly reports.
    const weekly = plan === "premium" ? await newestVisible(ctx, site.slug, "weekly") : null;
    const report = weekly && (!setup || weekly.generatedAt >= setup.generatedAt) ? weekly : setup;
    if (!report && !workflows) return null;
    return {
      site: { domain: site.domain, plan },
      report: report ? clientReport(report) : null,
      workflows: workflows ? clientWorkflows(workflows) : null,
      approval: await newestApproval(ctx, site.slug),
      requests: await newestRequests(ctx, site.slug, CLIENT_REQUESTS),
    };
  },
});

async function requireMine(ctx: MutationCtx) {
  const user = await authComponent.getAuthUser(ctx);
  const site = await siteForUser(ctx, user._id);
  const workflows = site && await workflowsForSlug(ctx, site.slug);
  if (!workflows) throw new ConvexError("Your email flows are not ready yet.");
  return { authUserId: user._id, slug: site.slug, workflows };
}

/** The client says the shown version may be sent. Sending itself is still switched on by the agency. */
export const approve = mutation({
  args: { version: v.string() },
  returns: v.null(),
  handler: async (ctx, { version }) => {
    const { authUserId, slug, workflows } = await requireMine(ctx);
    if (version !== workflows.version) throw new ConvexError("These emails were just updated. Please look at the new version first.");
    if ((await newestApproval(ctx, slug))?.version === version) return null;
    const now = Date.now();
    await ctx.db.insert("emailApprovals", { slug, version, approvedAt: now, authUserId });
    await ctx.db.insert("projectActivity", {
      authUserId,
      type: "system",
      title: "Emails approved",
      detail: workflows.flows.length === 1 ? "You approved 1 email flow." : `You approved ${workflows.flows.length} email flows.`,
      actor: "client",
      view: "email",
      createdAt: now,
    });
    return null;
  },
});

export const requestChange = mutation({
  args: {
    kind: emailRequestKindValidator,
    flowKey: v.optional(v.string()),
    nodeId: v.optional(v.string()),
    message: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { kind, flowKey, nodeId, message }) => {
    const { authUserId, slug, workflows } = await requireMine(ctx);
    const flow = workflows.flows.find(item => item.key === flowKey);
    if (flowKey !== undefined && !flow) throw new ConvexError("This email flow no longer exists. Please reload the page.");
    if (nodeId !== undefined && !flow?.nodes.some(node => node.id === nodeId)) throw new ConvexError("This step no longer exists. Please reload the page.");
    const checked = parseRequestMessage(message);
    if ((await openForSlug(ctx, slug, MAX_OPEN_REQUESTS)).length >= MAX_OPEN_REQUESTS) {
      throw new ConvexError(`You have ${MAX_OPEN_REQUESTS} open requests. We answer those first.`);
    }
    const now = Date.now();
    await ctx.db.insert("emailRequests", { slug, kind, flowKey, nodeId, version: workflows.version, message: checked, createdAt: now, status: "open" });
    await ctx.db.insert("projectActivity", {
      authUserId,
      type: "system",
      title: "Email change requested",
      detail: flow ? `You asked for a change to “${flow.name}”.` : "You asked for a change to your emails.",
      actor: "client",
      view: "email",
      createdAt: now,
    });
    return null;
  },
});

export const getForClient = query({
  args: { authUserId: v.string() },
  returns: v.object({
    site: v.union(v.null(), v.object({ slug: v.string(), domain: v.string(), plan: seoPlanValidator })),
    reports: v.array(v.object({
      _id: v.id("emailReports"),
      ...clientEmailReportFields,
      visible: v.boolean(),
      internal: emailReportInternalValidator,
    })),
    workflows: v.union(v.null(), v.object({ ...clientEmailWorkflowsFields, internal: emailWorkflowsInternalValidator })),
    approval: v.union(emailApprovalValidator, v.null()),
    requests: v.array(emailRequestValidator),
  }),
  handler: async (ctx, { authUserId }) => {
    await requireAdmin(ctx);
    const site = await siteForUser(ctx, authUserId);
    if (!site) return { site: null, reports: [], workflows: null, approval: null, requests: [] };
    const workflows = await workflowsForSlug(ctx, site.slug);
    const reports = await ctx.db.query("emailReports")
      .withIndex("by_slug_generatedAt", q => q.eq("slug", site.slug)).order("desc").take(ADMIN_HISTORY);
    return {
      site: { slug: site.slug, domain: site.domain, plan: emailPlan(site, reports[0] ?? null, workflows) },
      reports: reports.map(report => ({ _id: report._id, ...clientReport(report), visible: report.visible, internal: report.internal })),
      workflows: workflows ? { ...clientWorkflows(workflows), internal: workflows.internal } : null,
      approval: await newestApproval(ctx, site.slug),
      requests: await newestRequests(ctx, site.slug, ADMIN_REQUESTS),
    };
  },
});

async function saveAnswer(ctx: MutationCtx, id: Id<"emailRequests">, status: "planned" | "done" | "declined", reply: string | undefined) {
  await ctx.db.patch(id, { status, reply, answeredAt: Date.now() });
}

export const answerRequest = mutation({
  args: { requestId: v.id("emailRequests"), status: emailAnswerStatusValidator, reply: v.string() },
  returns: v.null(),
  handler: async (ctx, { requestId, status, reply }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(requestId))) throw new ConvexError("This request no longer exists.");
    const text = reply.trim();
    if ([...text].length > 300) throw new ConvexError("The reply is longer than 300 characters.");
    await saveAnswer(ctx, requestId, status, text || undefined);
    return null;
  },
});

export const setReportVisibility = mutation({
  args: { reportId: v.id("emailReports"), visible: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { reportId, visible }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(reportId))) throw new ConvexError("This report no longer exists.");
    await ctx.db.patch(reportId, { visible });
    return null;
  },
});

/**
 * Makes sure the shared site row exists. Never sets lastReportAt, which belongs to SEO, and leaves
 * the domain and plan alone once an SEO report has set them.
 */
async function touchSite(ctx: MutationCtx, client: { slug: string; domain: string; plan: Plan }, isNewest: boolean) {
  const site = await siteForSlug(ctx, client.slug);
  if (!site) await ctx.db.insert("seoSites", client);
  else if (isNewest && site.lastReportAt === undefined) await ctx.db.patch(site._id, { domain: client.domain, plan: client.plan });
  return Boolean(site?.authUserId);
}

/** Called only by the token-protected POST /email-report route, after the payload passed parseEmailReport. */
export const ingestReport = internalMutation({
  args: { client: seoClientValidator, report: emailIngestReportValidator },
  returns: v.object({ linked: v.boolean(), replaced: v.boolean() }),
  handler: async (ctx, { client, report }) => {
    const earlierCopy = await ctx.db.query("emailReports")
      .withIndex("by_slug_reportId", q => q.eq("slug", client.slug).eq("reportId", report.reportId)).unique();
    const newest = await newestReport(ctx, client.slug);
    const linked = await touchSite(ctx, client, !newest || report.generatedAt >= newest.generatedAt);
    // A delayed retry must not put an older copy back over a newer one.
    if (earlierCopy && report.generatedAt < earlierCopy.generatedAt) return { linked, replaced: false };
    const row = { slug: client.slug, plan: client.plan, ...report, visible: earlierCopy?.visible ?? true };
    if (earlierCopy) await ctx.db.replace(earlierCopy._id, row);
    else await ctx.db.insert("emailReports", row);
    return { linked, replaced: Boolean(earlierCopy) };
  },
});

/** Called only by the token-protected POST /email-workflows route, after the payload passed parseEmailWorkflows. */
export const ingestWorkflows = internalMutation({
  args: { client: seoClientValidator, workflows: emailIngestWorkflowsValidator },
  returns: v.object({ linked: v.boolean(), replaced: v.boolean() }),
  handler: async (ctx, { client, workflows }) => {
    const current = await workflowsForSlug(ctx, client.slug);
    const isNewest = !current || workflows.updatedAt >= current.updatedAt;
    if (isNewest && current?.version === workflows.version) {
      // An approval names a version, so its emails must not change underneath it.
      const before = approvedContent(current.flows);
      for (const [key, content] of approvedContent(workflows.flows)) {
        if (before.get(key) !== content) throw new ConvexError(`The steps of "${key}" changed but workflows.version did not. Send them as a new version.`);
      }
    }
    const linked = await touchSite(ctx, client, isNewest);
    if (!isNewest) return { linked, replaced: false };
    const row = { slug: client.slug, plan: client.plan, ...workflows };
    if (current) await ctx.db.replace(current._id, row);
    else await ctx.db.insert("emailWorkflows", row);
    return { linked, replaced: Boolean(current) };
  },
});

/** For GET /email-requests. */
export const openRequests = internalQuery({
  args: { slug: v.string() },
  returns: v.object({ requests: v.array(openEmailRequestValidator), approval: v.union(emailApprovalValidator, v.null()) }),
  handler: async (ctx, { slug }) => ({
    requests: (await openForSlug(ctx, slug, MAX_OPEN_REQUESTS)).map(openRequest),
    approval: await newestApproval(ctx, slug),
  }),
});

/** For POST /email-requests. False when the request does not belong to this client. */
export const storeAnswer = internalMutation({
  args: { slug: v.string(), id: v.string(), status: emailAnswerStatusValidator, reply: v.optional(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, { slug, id, status, reply }) => {
    const requestId = ctx.db.normalizeId("emailRequests", id);
    const request = requestId && await ctx.db.get(requestId);
    if (!request || request.slug !== slug) return false;
    await saveAnswer(ctx, request._id, status, reply);
    return true;
  },
});
