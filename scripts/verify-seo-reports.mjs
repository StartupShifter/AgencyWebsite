import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

// Changes fixture data and two environment values, so it only runs against this app's anonymous local Convex.
const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const siteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
for (const url of [convexUrl, siteUrl]) assert.equal(new URL(url).hostname, "127.0.0.1", "Only local Convex may be tested.");
assert.match(process.env.CONVEX_DEPLOYMENT ?? "", /^anonymous:/, "Cloud deployments are excluded.");

const run = randomBytes(5).toString("hex");
const slugs = [`seo-smoke-${run}0`, `seo-smoke-${run}1`];
const token = randomBytes(32).toString("hex");
const DAY = 86_400_000;
const now = Date.now();
const users = [];
const originals = new Map();
const ref = name => makeFunctionReference(name);

function cli(args, missingAllowed = false) {
  const result = spawnSync("bunx", ["convex", ...args], { encoding: "utf8" });
  // `env get` reports an unset variable on stderr but still exits with 0.
  if (missingAllowed && /not found/.test(result.stderr)) return undefined;
  assert.equal(result.status, 0, `Convex ${args.slice(0, 2).join(" ")} failed`);
  return result.stdout.replace(/\n$/, "");
}

async function signIn(user) {
  const headers = { Origin: "http://localhost:3000", "Content-Type": "application/json" };
  const response = await fetch(`${siteUrl}/api/auth/sign-in/email`, { method: "POST", headers, body: JSON.stringify({ email: user.email, password: user.password }) });
  assert.equal(response.status, 200, "Fixture sign-in failed.");
  const Cookie = response.headers.getSetCookie().map(cookie => cookie.split(";", 1)[0]).join("; ");
  const { token: jwt } = await (await fetch(`${siteUrl}/api/auth/convex/token`, { headers: { Origin: headers.Origin, Cookie } })).json();
  assert.ok(jwt, "Fixture session has no Convex token.");
  user.convex = new ConvexHttpClient(convexUrl);
  user.convex.setAuth(jwt);
}
async function createUser(role) {
  const user = { email: `onboarding-smoke-${randomBytes(6).toString("hex")}@example.test`, password: randomBytes(24).toString("base64url") };
  if (role === "admin") cli(["env", "set", "ADMIN_EMAILS", [originals.get("ADMIN_EMAILS"), user.email].filter(Boolean).join(",")]);
  const created = JSON.parse(role === "admin"
    ? cli(["run", "provision:createAdmin", JSON.stringify({ name: "SEO Fixture Admin", username: `seo_${run}`, email: user.email, password: user.password })])
    : cli(["run", "provision:createUser", JSON.stringify({ name: "SEO Fixture Client", email: user.email, password: user.password })]));
  users.push(Object.assign(user, { id: created.id, role }));
  await signIn(user);
  return user;
}

const issue = (key, status, extra = {}) => ({ key, kind: key, title: "Page titles", why: "Google shows them in results.", severity: "major", status, pages: 3, ...extra });
function payload({ slug = slugs[0], plan = "premium", source = "weekly", id = "weekly-2026-W50", at = now - 7 * DAY, issues = [issue("page_titles", "open")], ...rest } = {}) {
  const total = status => issues.filter(item => item.status === status).length;
  return {
    schema: "seo-report/1",
    client: { slug, domain: "shop.example.test", plan },
    report: {
      id, source, generatedAt: at, status: "attention", headline: `Headline ${id}`,
      totals: { fixed: total("fixed"), inProgress: total("in_progress"), open: total("open") },
      metrics: [{ key: "clicks", label: "Visits from Google", value: 12, previous: 9, unit: "count", better: "up" }],
      issues,
      internal: { agent: "seo_agent_premium", runId: "private-run", sources: [{ name: "Live site", state: "ok" }], notes: ["private note"] },
      ...rest,
    },
  };
}
async function post(body, authorization = `Bearer ${token}`) {
  const response = await fetch(`${siteUrl}/seo-report`, { method: "POST", headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function accepted(body, expected) {
  assert.deepEqual(await post(body), { status: 200, body: { ok: true, ...expected } });
}
async function rejected(body, status, message) {
  const result = await post(body);
  assert.equal(result.status, status, JSON.stringify(result.body));
  assert.match(result.body.error, message);
}
const mine = user => user.convex.query(ref("seo:getMine"), {});
const seoActivity = user => {
  const rows = cli(["data", "projectActivity", "--format", "jsonArray", "--limit", "50"]);
  return rows ? JSON.parse(rows).filter(row => row.authUserId === user.id && row.view === "seo") : [];
};
let admin;

try {
  for (const key of ["SEO_INGEST_TOKEN", "ADMIN_EMAILS"]) originals.set(key, cli(["env", "get", key], true));

  cli(["env", "set", "SEO_INGEST_TOKEN", "too-short"]);
  assert.equal((await post(payload(), "Bearer too-short")).status, 401);
  cli(["env", "set", "SEO_INGEST_TOKEN", token]);
  for (const header of [null, "Bearer wrong", token, `Bearer ${token}x`]) {
    assert.deepEqual(await post(payload(), header), { status: 401, body: { error: "Unauthorized." } });
  }
  console.log("PASS missing, wrong and too-short tokens are refused");

  await rejected("{", 400, /not valid JSON/);
  await rejected({ ...payload(), extra: 1 }, 400, /unknown field "extra"/);
  await rejected(payload({ issues: [issue("a", "open", { file: "x" })] }), 400, /report\.issues\[0\] has an unknown field "file"/);
  await rejected(payload({ headline: "x".repeat(161) }), 400, /report\.headline is longer than 160/);
  await rejected(payload({ headline: "   " }), 400, /must not be empty/);
  await rejected(payload({ issues: Array.from({ length: 13 }, (_, index) => issue(`k${index}`, "open")) }), 400, /more than 12/);
  await rejected(payload({ metrics: Array(5).fill(payload().report.metrics[0]) }), 400, /more than 4/);
  await rejected(payload({ issues: [issue("a", "open", { pages: 1.5 })] }), 400, /pages must be a whole number/);
  await rejected(payload({ issues: [issue("a", "done")] }), 400, /status must be one of/);
  await rejected(payload({ periodStart: "2026-02-30" }), 400, /periodStart must be a date/);
  await rejected(payload({ id: "monthly-1" }), 400, /report\.id/);
  await rejected(payload({ at: now + 3 * DAY }), 400, /in the future/);
  await rejected(payload({ slug: "Bad Slug" }), 400, /client\.slug/);
  await rejected(payload({ plan: "one-time" }), 400, /one-time plan/);
  await rejected(JSON.stringify({ ...payload(), pad: "é".repeat(33_000) }), 413, /64 KB/);
  console.log("PASS invalid, unknown, oversized and weekly one-time payloads are refused with a useful message");

  admin = await createUser("admin");
  const first = await createUser("client");
  const second = await createUser("client");

  await accepted(payload({ headline: "  First week  " }), { linked: false, replaced: false });
  await accepted(payload({ headline: "First week" }), { linked: false, replaced: true });
  const before = await admin.convex.query(ref("seo:getForClient"), { authUserId: first.id });
  assert.equal(before.site, null);
  assert.deepEqual(before.reports, []);
  assert.deepEqual(before.unlinkedSites.find(site => site.slug === slugs[0]), { slug: slugs[0], domain: "shop.example.test", plan: "premium", lastReportAt: now - 7 * DAY });
  assert.equal(await mine(first), null);
  console.log("PASS an unlinked report is stored once and stays invisible to clients");

  for (const caller of [first.convex, new ConvexHttpClient(convexUrl)]) {
    await assert.rejects(caller.query(ref("seo:getForClient"), { authUserId: first.id }), /Administrator access/);
    await assert.rejects(caller.mutation(ref("seo:linkSite"), { authUserId: first.id, slug: slugs[0] }), /Administrator access/);
    await assert.rejects(caller.mutation(ref("seo:unlinkSite"), { authUserId: first.id }), /Administrator access/);
  }
  await assert.rejects(first.convex.mutation(ref("seo:ingestReport"), {}));
  assert.equal(await mine({ convex: new ConvexHttpClient(convexUrl) }), null);
  console.log("PASS admin functions refuse clients and signed-out callers");

  const link = (user, slug) => admin.convex.mutation(ref("seo:linkSite"), { authUserId: user.id, slug });
  await assert.rejects(link(first, "seo-smoke-none"), /No SEO report/);
  await link(first, slugs[0]);
  await link(first, slugs[0]);
  await assert.rejects(link(second, slugs[0]), /already linked to another client/);
  await accepted(payload({ slug: slugs[1], plan: "one-time", source: "setup", id: "setup-1", at: now - 9 * DAY }), { linked: false, replaced: false });
  await assert.rejects(link(first, slugs[1]), /already has a linked site/);
  const view = await mine(first);
  assert.deepEqual(view.site, { domain: "shop.example.test", plan: "premium" });
  assert.equal(view.latest.headline, "First week");
  assert.equal(view.setup, null);
  assert.ok(!/internal|private|visible|slug/.test(JSON.stringify(view)), "Agency-only data reached the client.");
  assert.equal(await mine(second), null);
  await link(second, slugs[1]);
  assert.equal((await mine(second)).latest.reportId, "setup-1");
  assert.equal((await mine(first)).latest.reportId, "weekly-2026-W50");
  console.log("PASS each linked client reads only their own site, without agency notes");

  const fixedReport = payload({ id: "weekly-2026-W51", at: now, issues: [issue("page_titles", "fixed", { change: "New titles are live." }), issue("speed", "open")] });
  await accepted(fixedReport, { linked: true, replaced: false });
  await accepted(fixedReport, { linked: true, replaced: true });
  const activity = seoActivity(first);
  assert.equal(activity.length, 1);
  assert.equal(activity[0].type, "system");
  assert.equal(activity[0].detail, "1 SEO issue was fixed on your site.");
  assert.equal(seoActivity(second).length, 0);
  console.log("PASS newly fixed issues add one activity entry, a re-send adds none");

  const late = payload({ id: "weekly-2026-W49", at: now - 14 * DAY });
  late.client.domain = "old.example.test";
  await accepted(late, { linked: true, replaced: false });
  await accepted({ ...fixedReport, report: { ...fixedReport.report, headline: "Stale copy", generatedAt: now - DAY } }, { linked: true, replaced: false });
  let current = await mine(first);
  assert.equal(current.latest.reportId, "weekly-2026-W51");
  assert.equal(current.latest.headline, "Headline weekly-2026-W51");
  assert.equal(current.site.domain, "shop.example.test");
  assert.deepEqual(current.history.map(item => item.reportId), ["weekly-2026-W51", "weekly-2026-W50", "weekly-2026-W49"]);
  console.log("PASS late and stale reports never become the latest");

  const latestRow = (await admin.convex.query(ref("seo:getForClient"), { authUserId: first.id })).reports[0];
  assert.equal(latestRow.internal.runId, "private-run");
  await assert.rejects(first.convex.mutation(ref("seo:setReportVisibility"), { reportId: latestRow._id, visible: true }), /Administrator access/);
  await admin.convex.mutation(ref("seo:setReportVisibility"), { reportId: latestRow._id, visible: false });
  assert.equal((await mine(first)).latest.reportId, "weekly-2026-W50");
  await accepted(fixedReport, { linked: true, replaced: true });
  assert.equal((await mine(first)).latest.reportId, "weekly-2026-W50", "A re-send must keep the report hidden.");
  await admin.convex.mutation(ref("seo:setReportVisibility"), { reportId: latestRow._id, visible: true });
  console.log("PASS hidden reports leave the client view and stay hidden after a re-send");

  const setup = payload({ plan: "one-time", source: "setup", id: "setup-final", at: now + 1000 });
  await accepted(setup, { linked: true, replaced: false });
  current = await mine(first);
  assert.equal(current.site.plan, "one-time");
  assert.deepEqual(current.history.map(item => item.reportId), ["setup-final"]);
  assert.equal(current.setup.reportId, "setup-final");
  console.log("PASS a one-time client never receives weekly reports");

  await admin.convex.mutation(ref("seo:unlinkSite"), { authUserId: first.id });
  assert.equal(await mine(first), null);
  await link(first, slugs[0]);
  assert.equal((await mine(first)).latest.reportId, "setup-final");
  console.log("PASS unlinking hides the results and linking again restores them");
} finally {
  for (const [key, value] of originals) cli(value === undefined ? ["env", "remove", key] : ["env", "set", key, value], true);
  for (const slug of slugs) cli(["run", "testing:cleanupSeoFixture", JSON.stringify({ slug })]);
  for (const user of users) {
    if (user.role === "admin") cli(["run", "adminAccounts:revoke", JSON.stringify({ authUserId: user.id })]);
    cli(["run", "testing:cleanupOnboardingFixture", JSON.stringify({ authUserId: user.id })]);
    for (const model of ["session", "account", "user"]) cli(["run", "--component", "betterAuth", "adapter:deleteMany", JSON.stringify({
      input: { model, where: [{ field: model === "user" ? "_id" : "userId", value: user.id }] },
      paginationOpts: { numItems: 100, cursor: null },
    })]);
  }
  console.log("Removed the SEO fixtures and restored the environment.");
}
