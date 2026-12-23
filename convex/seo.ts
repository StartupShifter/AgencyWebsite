import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { authComponent } from "./auth";
import { getClientUser, requireAdmin } from "./clients";
import {
  clientSeoReportFields,
  clientSeoReportValidator,
  seoClientValidator,
  seoIngestReportValidator,
  seoInternalValidator,
  seoPlanValidator,
  seoSourceValidator,
  seoStatusValidator,
} from "./seoValidators";

const CLIENT_HISTORY = 8;
const ADMIN_HISTORY = 12;
const UNLINKED_LIMIT = 100;

function siteForUser(ctx: QueryCtx, authUserId: string) {
  return ctx.db.query("seoSites").withIndex("by_authUserId", q => q.eq("authUserId", authUserId)).unique();
}
function siteForSlug(ctx: QueryCtx, slug: string) {
  return ctx.db.query("seoSites").withIndex("by_slug", q => q.eq("slug", slug)).unique();
}
function newestVisible(ctx: QueryCtx, slug: string, source: "setup" | "weekly") {
  return ctx.db.query("seoReports")
    .withIndex("by_slug_visible_source_generatedAt", q => q.eq("slug", slug).eq("visible", true).eq("source", source))
    .order("desc").take(CLIENT_HISTORY);
}
/** Names every field on purpose: a new column stays private until it is added here. */
function clientReport(report: Doc<"seoReports">) {
  return {
    reportId: report.reportId,
    source: report.source,
    generatedAt: report.generatedAt,
    ...(report.periodStart === undefined ? {} : { periodStart: report.periodStart }),
    ...(report.periodEnd === undefined ? {} : { periodEnd: report.periodEnd }),
    status: report.status,
    headline: report.headline,
    totals: report.totals,
    metrics: report.metrics,
    issues: report.issues,
  };
}
const fixedKeys = (report: { issues: { key: string; status: string }[] } | null) =>
  new Set(report?.issues.filter(issue => issue.status === "fixed").map(issue => issue.key));

/** The signed-in client's own SEO results. Takes no argument, so no other client can be asked for. */
export const getMine = query({
  args: {},
  returns: v.union(v.null(), v.object({
    site: v.object({ domain: v.string(), plan: seoPlanValidator }),
    latest: clientSeoReportValidator,
    setup: v.union(clientSeoReportValidator, v.null()),
    history: v.array(v.object({
      reportId: v.string(),
      source: seoSourceValidator,
      generatedAt: v.number(),
      status: seoStatusValidator,
      fixed: v.number(),
      open: v.number(),
    })),
  })),
  handler: async (ctx) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return null;
    const site = await siteForUser(ctx, user._id);
    if (!site) return null;
    const setups = await newestVisible(ctx, site.slug, "setup");
    // A client who moved back to the one-time plan no longer sees earlier weekly checks.
    const weeklies = site.plan === "premium" ? await newestVisible(ctx, site.slug, "weekly") : [];
    const reports = [...setups, ...weeklies].sort((a, b) => b.generatedAt - a.generatedAt).slice(0, CLIENT_HISTORY);
    if (!reports.length) return null;
    return {
      site: { domain: site.domain, plan: site.plan },
      latest: clientReport(reports[0]),
      setup: setups[0] ? clientReport(setups[0]) : null,
      history: reports.map(report => ({
        reportId: report.reportId,
        source: report.source,
        generatedAt: report.generatedAt,
        status: report.status,
        fixed: report.totals.fixed,
        open: report.totals.open,
      })),
    };
  },
});

export const getForClient = query({
  args: { authUserId: v.string() },
  returns: v.object({
    site: v.union(v.null(), v.object({ slug: v.string(), domain: v.string(), plan: seoPlanValidator, linkedAt: v.number() })),
    reports: v.array(v.object({
      _id: v.id("seoReports"),
      ...clientSeoReportFields,
      visible: v.boolean(),
      internal: seoInternalValidator,
    })),
    unlinkedSites: v.array(v.object({
      slug: v.string(),
      domain: v.string(),
      plan: seoPlanValidator,
      lastReportAt: v.union(v.number(), v.null()),
    })),
  }),
  handler: async (ctx, { authUserId }) => {
    await requireAdmin(ctx);
    const site = await siteForUser(ctx, authUserId);
    const reports = site
      ? await ctx.db.query("seoReports")
        .withIndex("by_slug_generatedAt", q => q.eq("slug", site.slug)).order("desc").take(ADMIN_HISTORY)
      : [];
    const unlinked = await ctx.db.query("seoSites")
      .withIndex("by_authUserId", q => q.eq("authUserId", undefined)).order("desc").take(UNLINKED_LIMIT);
    return {
      site: site
        ? { slug: site.slug, domain: site.domain, plan: site.plan, linkedAt: site.linkedAt ?? site._creationTime }
        : null,
      reports: reports.map(report => ({
        _id: report._id,
        ...clientReport(report),
        visible: report.visible,
        internal: report.internal,
      })),
      unlinkedSites: unlinked
        .map(({ slug, domain, plan, lastReportAt }) => ({ slug, domain, plan, lastReportAt: lastReportAt ?? null }))
        .sort((a, b) => (b.lastReportAt ?? 0) - (a.lastReportAt ?? 0)),
    };
  },
});

export const linkSite = mutation({
  args: { authUserId: v.string(), slug: v.string() },
  returns: v.null(),
  handler: async (ctx, { authUserId, slug }) => {
    await requireAdmin(ctx);
    const site = await siteForSlug(ctx, slug);
    if (!site) throw new ConvexError("No SEO report has arrived for this site yet.");
    if (site.authUserId === authUserId) return null;
    if (site.authUserId) throw new ConvexError("This site is already linked to another client. Unlink it there first.");
    if (await siteForUser(ctx, authUserId)) throw new ConvexError("This client already has a linked site. Unlink it first.");
    const draft = await ctx.db.query("onboarding").withIndex("by_authUserId", q => q.eq("authUserId", authUserId)).unique();
    if (!draft && !(await getClientUser(ctx, authUserId))) throw new ConvexError("This client account no longer exists.");
    await ctx.db.patch(site._id, { authUserId, linkedAt: Date.now() });
    return null;
  },
});

export const unlinkSite = mutation({
  args: { authUserId: v.string() },
  returns: v.null(),
  handler: async (ctx, { authUserId }) => {
    await requireAdmin(ctx);
    const site = await siteForUser(ctx, authUserId);
    if (site) await ctx.db.patch(site._id, { authUserId: undefined, linkedAt: undefined });
    return null;
  },
});

export const setReportVisibility = mutation({
  args: { reportId: v.id("seoReports"), visible: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { reportId, visible }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(reportId))) throw new ConvexError("This report no longer exists.");
    await ctx.db.patch(reportId, { visible });
    return null;
  },
});

/** Called only by the token-protected POST /seo-report route, after the payload passed parseSeoReport. */
export const ingestReport = internalMutation({
  args: { client: seoClientValidator, report: seoIngestReportValidator },
  returns: v.object({ linked: v.boolean(), replaced: v.boolean() }),
  handler: async (ctx, { client, report }) => {
    const site = await siteForSlug(ctx, client.slug);
    const earlierCopy = await ctx.db.query("seoReports")
      .withIndex("by_slug_reportId", q => q.eq("slug", client.slug).eq("reportId", report.reportId)).unique();
    const linked = Boolean(site?.authUserId);
    // A delayed retry must not put an older copy back over a newer one.
    if (earlierCopy && report.generatedAt < earlierCopy.generatedAt) return { linked, replaced: false };

    const isNewest = !site?.lastReportAt || report.generatedAt >= site.lastReportAt;
    const before = await ctx.db.query("seoReports")
      .withIndex("by_slug_source_generatedAt", q => q.eq("slug", client.slug).eq("source", report.source).lt("generatedAt", report.generatedAt))
      .order("desc").take(2);
    const previous = before.find(item => item.reportId !== report.reportId) ?? null;

    const visible = earlierCopy?.visible ?? true;
    const row = { slug: client.slug, ...report, visible };
    if (earlierCopy) await ctx.db.replace(earlierCopy._id, row);
    else await ctx.db.insert("seoReports", row);

    if (!site) await ctx.db.insert("seoSites", { ...client, lastReportAt: report.generatedAt });
    else if (isNewest) await ctx.db.patch(site._id, { domain: client.domain, plan: client.plan, lastReportAt: report.generatedAt });

    // One line in the client's activity, only for fixes that neither the earlier copy nor the report before it had.
    const known = new Set([...fixedKeys(earlierCopy), ...fixedKeys(previous)]);
    const newlyFixed = [...fixedKeys(report)].filter(key => !known.has(key)).length;
    if (site?.authUserId && isNewest && visible && newlyFixed) {
      await ctx.db.insert("projectActivity", {
        authUserId: site.authUserId,
        type: "system",
        title: "SEO update",
        detail: newlyFixed === 1 ? "1 SEO issue was fixed on your site." : `${newlyFixed} SEO issues were fixed on your site.`,
        actor: "agency",
        view: "seo",
        createdAt: Date.now(),
      });
    }
    return { linked, replaced: Boolean(earlierCopy) };
  },
});
