import { ConvexError, v, type Infer } from "convex/values";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { authComponent } from "./auth";
import { requireAdmin } from "./clients";
import { parseRequestMessage } from "./emailValidators";
import { compact, seoClientValidator, seoPlanValidator } from "./seoValidators";
import {
  changedPinterestContent,
  clientPinterestReportFields,
  clientPinterestReportValidator,
  clientPinterestWorkflowsFields,
  clientPinterestWorkflowsValidator,
  openPinterestRequestValidator,
  pinterestAnswerStatusValidator,
  pinterestApprovalValidator,
  pinterestIngestReportValidator,
  pinterestIngestWorkflowsValidator,
  pinterestReportInternalValidator,
  pinterestRequestKindValidator,
  pinterestRequestValidator,
  pinterestWorkflowsInternalValidator,
} from "./pinterestValidators";

const ADMIN_HISTORY = 12;
const ADMIN_APPROVALS = 5;
const CLIENT_REQUESTS = 20;
const ADMIN_REQUESTS = 50;
export const MAX_OPEN_REQUESTS = 10;

type Plan = Doc<"seoSites">["plan"];
type ClientReport = Infer<typeof clientPinterestReportValidator>;
type ClientWorkflows = Infer<typeof clientPinterestWorkflowsValidator>;

// The link between a site and an account is the SEO one (seoSites): one link serves every tab.
function siteForUser(ctx: QueryCtx, authUserId: string) {
  return ctx.db.query("seoSites").withIndex("by_authUserId", q => q.eq("authUserId", authUserId)).unique();
}
function siteForSlug(ctx: QueryCtx, slug: string) {
  return ctx.db.query("seoSites").withIndex("by_slug", q => q.eq("slug", slug)).unique();
}
function workflowsForSlug(ctx: QueryCtx, slug: string) {
  return ctx.db.query("pinterestWorkflows").withIndex("by_slug", q => q.eq("slug", slug)).unique();
}
function newestReport(ctx: QueryCtx, slug: string) {
  return ctx.db.query("pinterestReports").withIndex("by_slug_generatedAt", q => q.eq("slug", slug)).order("desc").first();
}
function newestVisible(ctx: QueryCtx, slug: string, source: "setup" | "weekly") {
  return ctx.db.query("pinterestReports")
    .withIndex("by_slug_visible_source_generatedAt", q => q.eq("slug", slug).eq("visible", true).eq("source", source))
    .order("desc").first();
}
async function newestApprovals(ctx: QueryCtx, slug: string, limit: number) {
  const rows = await ctx.db.query("pinterestApprovals").withIndex("by_slug", q => q.eq("slug", slug)).order("desc").take(limit);
  return rows.map(({ version, approvedAt }) => ({ version, approvedAt }));
}
const newestApproval = async (ctx: QueryCtx, slug: string) => (await newestApprovals(ctx, slug, 1)).at(0) ?? null;
function openForSlug(ctx: QueryCtx, slug: string, limit: number) {
  return ctx.db.query("pinterestRequests").withIndex("by_slug_status", q => q.eq("slug", slug).eq("status", "open")).take(limit);
}
async function newestRequests(ctx: QueryCtx, slug: string, limit: number): Promise<Infer<typeof pinterestRequestValidator>[]> {
  const rows = await ctx.db.query("pinterestRequests").withIndex("by_slug", q => q.eq("slug", slug)).order("desc").take(limit);
  return rows.map(row => ({ ...openRequest(row), status: row.status, reply: row.reply, answeredAt: row.answeredAt }));
}
/** The plan named by the newest Pinterest document. */
function pinterestPlan(site: Doc<"seoSites">, report: Doc<"pinterestReports"> | null, workflows: Doc<"pinterestWorkflows"> | null): Plan {
  if (report && workflows) return report.generatedAt >= workflows.updatedAt ? report.plan : workflows.plan;
  return report?.plan ?? workflows?.plan ?? site.plan;
}

/** These name every field on purpose: a new column stays private until it is added here. */
function clientReport(report: Doc<"pinterestReports">): ClientReport {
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
function clientWorkflows(row: Doc<"pinterestWorkflows">): ClientWorkflows {
  return {
    version: row.version,
    state: row.state,
    updatedAt: row.updatedAt,
    connection: row.connection,
    publishing: row.publishing,
    summary: row.summary,
    suggestion: row.suggestion,
    totals: row.totals,
    missing: row.missing,
    flows: row.flows,
    boards: row.boards,
    calendar: row.calendar,
    pins: row.pins,
  };
}
/** One-time clients see every result, but no comparison with an earlier period and no suggestion, whatever the agent sent. */
function oneTimeReport(report: ClientReport): ClientReport {
  return { ...report, metrics: report.metrics.map(metric => compact({ ...metric, previous: undefined })) };
}
function oneTimeWorkflows(workflows: ClientWorkflows): ClientWorkflows {
  return compact({ ...workflows, suggestion: undefined });
}
function openRequest(row: Doc<"pinterestRequests">): Infer<typeof openPinterestRequestValidator> {
  return {
    id: row._id,
    kind: row.kind,
    flowKey: row.flowKey,
    pinId: row.pinId,
    version: row.version,
    message: row.message,
    createdAt: row.createdAt,
  };
}

/** The signed-in client's own Pins, boards and results. Takes no argument, so no other client can be asked for. */
export const getMine = query({
  args: {},
  returns: v.union(v.null(), v.object({
    site: v.object({ domain: v.string(), plan: seoPlanValidator }),
    report: v.union(clientPinterestReportValidator, v.null()),
    workflows: v.union(clientPinterestWorkflowsValidator, v.null()),
    approval: v.union(pinterestApprovalValidator, v.null()),
    requests: v.array(pinterestRequestValidator),
  })),
  handler: async (ctx) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return null;
    const site = await siteForUser(ctx, user._id);
    if (!site) return null;
    const row = await workflowsForSlug(ctx, site.slug);
    const plan = pinterestPlan(site, await newestReport(ctx, site.slug), row);
    const setup = await newestVisible(ctx, site.slug, "setup");
    // A client who moved back to the one-time plan no longer sees earlier weekly reports.
    const weekly = plan === "premium" ? await newestVisible(ctx, site.slug, "weekly") : null;
    const latest = weekly && (!setup || weekly.generatedAt >= setup.generatedAt) ? weekly : setup;
    if (!latest && !row) return null;
    const report = latest && clientReport(latest);
    const workflows = row && clientWorkflows(row);
    const premium = plan === "premium";
    return {
      site: { domain: site.domain, plan },
      report: report && !premium ? oneTimeReport(report) : report,
      workflows: workflows && !premium ? oneTimeWorkflows(workflows) : workflows,
      approval: await newestApproval(ctx, site.slug),
      requests: await newestRequests(ctx, site.slug, CLIENT_REQUESTS),
    };
  },
});

async function requireMine(ctx: MutationCtx) {
  const user = await authComponent.getAuthUser(ctx);
  const site = await siteForUser(ctx, user._id);
  const workflows = site && await workflowsForSlug(ctx, site.slug);
  if (!workflows) throw new ConvexError("Your Pins are not ready yet.");
  return { authUserId: user._id, slug: site.slug, workflows };
}

/**
 * The client says the shown version may go out, and that the photos are theirs to use. Publishing itself still
 * needs a working Pinterest login and the agency's switch.
 */
export const approve = mutation({
  args: { version: v.string() },
  returns: v.null(),
  handler: async (ctx, { version }) => {
    const { authUserId, slug, workflows } = await requireMine(ctx);
    if (version !== workflows.version) throw new ConvexError("These Pins were just updated. Please look at the new version first.");
    if ((await newestApproval(ctx, slug))?.version === version) return null;
    const now = Date.now();
    await ctx.db.insert("pinterestApprovals", { slug, version, approvedAt: now, authUserId });
    const waiting = workflows.pins.filter(pin => pin.state === "draft").length;
    const what = waiting === 1 ? "1 Pin" : waiting ? `${waiting} Pins` : "your Pins and boards";
    await ctx.db.insert("projectActivity", {
      authUserId,
      type: "system",
      title: "Pins approved",
      detail: `You approved ${what} and confirmed that you may use the photos.`,
      actor: "client",
      view: "pinterest",
      createdAt: now,
    });
    return null;
  },
});

export const requestChange = mutation({
  args: {
    kind: pinterestRequestKindValidator,
    flowKey: v.optional(v.string()),
    pinId: v.optional(v.string()),
    message: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { kind, flowKey, pinId, message }) => {
    const { authUserId, slug, workflows } = await requireMine(ctx);
    const pin = workflows.pins.find(item => item.id === pinId);
    if (pinId !== undefined && !pin) throw new ConvexError("This Pin no longer exists. Please reload the page.");
    if (flowKey !== undefined && !workflows.flows.some(item => item.key === flowKey)) {
      throw new ConvexError("This part no longer exists. Please reload the page.");
    }
    if (pin && flowKey !== undefined && pin.flowKey !== flowKey) throw new ConvexError("This Pin belongs to another part. Please reload the page.");
    // A Pin always names its flow, so whoever answers finds it.
    const flow = workflows.flows.find(item => item.key === (pin?.flowKey ?? flowKey));
    const checked = parseRequestMessage(message);
    if ((await openForSlug(ctx, slug, MAX_OPEN_REQUESTS)).length >= MAX_OPEN_REQUESTS) {
      throw new ConvexError(`You have ${MAX_OPEN_REQUESTS} open requests. We answer those first.`);
    }
    const now = Date.now();
    await ctx.db.insert("pinterestRequests", {
      slug, kind, flowKey: flow?.key, pinId, version: workflows.version, message: checked, createdAt: now, status: "open",
    });
    const about = pin?.title ?? flow?.name;
    await ctx.db.insert("projectActivity", {
      authUserId,
      type: "system",
      title: "Pinterest change requested",
      detail: about ? `You asked for a change to “${about}”.` : "You asked for a change to your Pins.",
      actor: "client",
      view: "pinterest",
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
      _id: v.id("pinterestReports"),
      ...clientPinterestReportFields,
      visible: v.boolean(),
      internal: pinterestReportInternalValidator,
    })),
    workflows: v.union(v.null(), v.object({ ...clientPinterestWorkflowsFields, internal: pinterestWorkflowsInternalValidator })),
    /** Newest first. */
    approvals: v.array(pinterestApprovalValidator),
    requests: v.array(pinterestRequestValidator),
  }),
  handler: async (ctx, { authUserId }) => {
    await requireAdmin(ctx);
    const site = await siteForUser(ctx, authUserId);
    if (!site) return { site: null, reports: [], workflows: null, approvals: [], requests: [] };
    const workflows = await workflowsForSlug(ctx, site.slug);
    const reports = await ctx.db.query("pinterestReports")
      .withIndex("by_slug_generatedAt", q => q.eq("slug", site.slug)).order("desc").take(ADMIN_HISTORY);
    return {
      site: { slug: site.slug, domain: site.domain, plan: pinterestPlan(site, reports[0] ?? null, workflows) },
      reports: reports.map(report => ({ _id: report._id, ...clientReport(report), visible: report.visible, internal: report.internal })),
      workflows: workflows ? { ...clientWorkflows(workflows), internal: workflows.internal } : null,
      approvals: await newestApprovals(ctx, site.slug, ADMIN_APPROVALS),
      requests: await newestRequests(ctx, site.slug, ADMIN_REQUESTS),
    };
  },
});

async function saveAnswer(ctx: MutationCtx, id: Id<"pinterestRequests">, status: "planned" | "done" | "declined", reply: string | undefined) {
  await ctx.db.patch(id, { status, reply, answeredAt: Date.now() });
}

export const answerRequest = mutation({
  args: { requestId: v.id("pinterestRequests"), status: pinterestAnswerStatusValidator, reply: v.string() },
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
  args: { reportId: v.id("pinterestReports"), visible: v.boolean() },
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

/** Called only by the token-protected POST /pinterest-report route, after the payload passed parsePinterestReport. */
export const ingestReport = internalMutation({
  args: { client: seoClientValidator, report: pinterestIngestReportValidator },
  returns: v.object({ linked: v.boolean(), replaced: v.boolean() }),
  handler: async (ctx, { client, report }) => {
    const earlierCopy = await ctx.db.query("pinterestReports")
      .withIndex("by_slug_reportId", q => q.eq("slug", client.slug).eq("reportId", report.reportId)).unique();
    const newest = await newestReport(ctx, client.slug);
    const linked = await touchSite(ctx, client, !newest || report.generatedAt >= newest.generatedAt);
    // A delayed retry must not put an older copy back over a newer one.
    if (earlierCopy && report.generatedAt < earlierCopy.generatedAt) return { linked, replaced: false };
    const row = { slug: client.slug, plan: client.plan, ...report, visible: earlierCopy?.visible ?? true };
    if (earlierCopy) await ctx.db.replace(earlierCopy._id, row);
    else await ctx.db.insert("pinterestReports", row);
    return { linked, replaced: Boolean(earlierCopy) };
  },
});

/** Called only by the token-protected POST /pinterest-workflows route, after the payload passed parsePinterestWorkflows. */
export const ingestWorkflows = internalMutation({
  args: { client: seoClientValidator, workflows: pinterestIngestWorkflowsValidator },
  returns: v.object({ linked: v.boolean(), replaced: v.boolean() }),
  handler: async (ctx, { client, workflows }) => {
    const current = await workflowsForSlug(ctx, client.slug);
    // Only the time decides. A withdrawn suggestion makes an older version current again.
    const isNewest = !current || workflows.updatedAt >= current.updatedAt;
    if (isNewest && current?.version === workflows.version) {
      // An approval names a version, so what was approved must not change underneath it.
      const changed = changedPinterestContent(current, workflows);
      if (changed) throw new ConvexError(`${changed} changed but workflows.version did not. Send a new version.`);
    }
    const linked = await touchSite(ctx, client, isNewest);
    if (!isNewest) return { linked, replaced: false };
    const row = { slug: client.slug, plan: client.plan, ...workflows };
    if (current) await ctx.db.replace(current._id, row);
    else await ctx.db.insert("pinterestWorkflows", row);
    return { linked, replaced: Boolean(current) };
  },
});

/** For GET /pinterest-requests. */
export const openRequests = internalQuery({
  args: { slug: v.string() },
  returns: v.object({ requests: v.array(openPinterestRequestValidator), approval: v.union(pinterestApprovalValidator, v.null()) }),
  handler: async (ctx, { slug }) => ({
    requests: (await openForSlug(ctx, slug, MAX_OPEN_REQUESTS)).map(openRequest),
    approval: await newestApproval(ctx, slug),
  }),
});

/** For POST /pinterest-requests. False when the request does not belong to this client. */
export const storeAnswer = internalMutation({
  args: { slug: v.string(), id: v.string(), status: pinterestAnswerStatusValidator, reply: v.optional(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, { slug, id, status, reply }) => {
    const requestId = ctx.db.normalizeId("pinterestRequests", id);
    const request = requestId && await ctx.db.get(requestId);
    if (!request || request.slug !== slug) return false;
    await saveAnswer(ctx, request._id, status, reply);
    return true;
  },
});
