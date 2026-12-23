import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

// Checks the Pinterest contract (agents/pinterest_contract) end to end.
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
    ? cli(["run", "provision:createAdmin", JSON.stringify({ name: "Pinterest Fixture Admin", username: `pins_${run}`, email: user.email, password: user.password })])
    : cli(["run", "provision:createUser", JSON.stringify({ name: "Pinterest Fixture Client", email: user.email, password: user.password })]));
  users.push(Object.assign(user, { id: created.id, role }));
  await signIn(user);
  return user;
}

// Copies of agents/pinterest_contract/examples, so the test follows the documents the agents really send.
const EXAMPLES = process.env.PINTEREST_CONTRACT_EXAMPLES ?? new URL("../../../agents/pinterest_contract/examples/", import.meta.url).pathname;
const example = async name => JSON.parse(await readFile(`${EXAMPLES}/${name}.json`, "utf8"));
const weeklyExample = await example("weekly-report");
const setupExample = await example("setup-report");
const workflowsExample = await example("workflows");
const oneTimeExample = await example("workflows-one-time");
const VERSION = workflowsExample.workflows.version;
function report(base, { slug = slugs[0], plan, ...rest } = {}) {
  const copy = structuredClone(base);
  Object.assign(copy.client, { slug, domain: "shop.example.test" }, plan && { plan });
  Object.assign(copy.report, { generatedAt: now - DAY }, rest);
  return copy;
}
function workflows({ slug = slugs[0], base = workflowsExample, ...rest } = {}, edit = () => {}) {
  const copy = structuredClone(base);
  Object.assign(copy.client, { slug, domain: "shop.example.test" });
  Object.assign(copy.workflows, { updatedAt: now - DAY }, rest);
  edit(copy.workflows, copy);
  return copy;
}
async function call(path, { method = "POST", body, authorization = `Bearer ${token}` } = {}) {
  const response = await fetch(`${siteUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}
async function accepted(path, body, expected) {
  assert.deepEqual(await call(path, { body }), { status: 200, body: { ok: true, ...expected } });
}
async function rejected(path, body, status, message) {
  const result = await call(path, { body });
  assert.equal(result.status, status, JSON.stringify(result.body));
  assert.match(result.body.error, message);
}
const requests = async slug => (await call(`/pinterest-requests?slug=${slug}`, { method: "GET" })).body;
const mine = user => user.convex.query(ref("pinterest:getMine"), {});
const activity = user => {
  const rows = cli(["data", "projectActivity", "--format", "jsonArray", "--limit", "50"]);
  return rows ? JSON.parse(rows).filter(row => row.authUserId === user.id && row.view === "pinterest") : [];
};
let admin;

try {
  for (const key of ["SEO_INGEST_TOKEN", "ADMIN_EMAILS"]) originals.set(key, cli(["env", "get", key], true));
  cli(["env", "set", "SEO_INGEST_TOKEN", token]);
  for (const authorization of [null, "Bearer wrong", token, `Bearer ${token}x`]) {
    for (const [path, method, body] of [
      ["/pinterest-report", "POST", report(weeklyExample)],
      ["/pinterest-workflows", "POST", workflows()],
      ["/pinterest-requests", "POST", {}],
      [`/pinterest-requests?slug=${slugs[0]}`, "GET"],
    ]) assert.deepEqual(await call(path, { method, body, authorization }), { status: 401, body: { error: "Unauthorized." } });
  }
  console.log("PASS missing and wrong tokens are refused on all four routes");

  const bad = (edit, message) => rejected("/pinterest-workflows", workflows({}, edit), 400, message);
  await rejected("/pinterest-report", "{", 400, /not valid JSON/);
  await rejected("/pinterest-report", { ...report(weeklyExample), extra: 1 }, 400, /unknown field "extra"/);
  await rejected("/pinterest-report", report(weeklyExample, { plan: "one-time" }), 400, /one-time plan/);
  await rejected("/pinterest-report", report(weeklyExample, { generatedAt: now + 3 * DAY }), 400, /in the future/);
  await rejected("/pinterest-report", JSON.stringify({ pad: "é".repeat(33_000) }), 413, /64 KB/);
  await rejected("/pinterest-workflows", JSON.stringify({ pad: "é".repeat(263_000) }), 413, /512 KB/);
  await bad((_, copy) => { copy.client.plan = "one-time"; }, /one-time plan/);
  await bad(w => { w.state = "live"; w.publishing = { on: false, reason: "x" }; }, /may only be live when/);
  await bad(w => { w.connection.state = "needs_connection"; }, /needs a working Pinterest login/);
  await bad(w => { w.pins[0].imageUrl = "http://shop.example.test/a.jpg"; }, /imageUrl must be an https/);
  await bad(w => { w.pins[0].link = "javascript:alert(1)"; }, /link must be an https/);
  await bad(w => { w.pins[0].boardKey = "gone"; }, /names a board that is not/);
  await bad(w => { w.pins[0].flowKey = "gone"; }, /names a flow that is not/);
  await bad(w => { w.pins[1].id = w.pins[0].id; }, /different ids/);
  await bad(w => { w.flows[0].edges[0].to = "nowhere"; }, /two existing steps/);
  await bad(w => { w.flows[0].edges.find(edge => edge.from === "results").to = "make"; }, /loop/);
  await bad(w => { w.pins[0].customer = "x"; }, /unknown field "customer"/);
  console.log("PASS invalid, oversized, dishonest and malformed documents are refused with a useful message");

  admin = await createUser("admin");
  const first = await createUser("client");
  const second = await createUser("client");
  const outsider = new ConvexHttpClient(convexUrl);

  await accepted("/pinterest-report", report(weeklyExample), { linked: false, replaced: false });
  await accepted("/pinterest-workflows", workflows(), { linked: false, replaced: false });
  await accepted("/pinterest-report", report(setupExample, { slug: slugs[1] }), { linked: false, replaced: false });
  const unlinked = (await admin.convex.query(ref("seo:getForClient"), { authUserId: first.id })).unlinkedSites;
  assert.equal(unlinked.find(site => site.slug === slugs[0]).lastReportAt, null, "A Pinterest document must not count as an SEO report.");
  assert.equal(await mine(first), null);
  await admin.convex.mutation(ref("seo:linkSite"), { authUserId: first.id, slug: slugs[0] });
  await admin.convex.mutation(ref("seo:linkSite"), { authUserId: second.id, slug: slugs[1] });
  assert.equal(await first.convex.query(ref("seo:getMine"), {}), null);
  assert.equal(await first.convex.query(ref("email:getMine"), {}), null);
  let view = await mine(first);
  assert.equal(view.report.headline, weeklyExample.report.headline);
  const { internal, ...shown } = workflowsExample.workflows;
  assert.deepEqual(view.workflows, { ...shown, updatedAt: now - DAY }, "The document must arrive unchanged.");
  assert.ok(internal && !/"internal"|runId|"visible"|"slug"|authUserId/.test(JSON.stringify(view)), "Agency-only data reached the client.");
  assert.equal(await mine({ convex: outsider }), null);
  console.log("PASS the premium examples are stored, share the site link and reach only their own client without agency notes");

  // One-time: every result arrives; a comparison with an earlier period and a suggestion do not.
  const oneTime = (edit, rest) => workflows({ slug: slugs[1], base: oneTimeExample, ...rest }, edit);
  await accepted("/pinterest-workflows", oneTime(), { linked: true, replaced: false });
  view = await mine(second);
  assert.equal(view.site.plan, "one-time");
  assert.equal(view.report.reportId, setupExample.report.id);
  assert.deepEqual(view.workflows.missing, oneTimeExample.workflows.missing);
  const stats = { impressions: 5, saves: 1, clicks: 2, visits: 2, orders: 0 };
  await accepted("/pinterest-workflows", oneTime(w => {
    Object.assign(w.totals, stats);
    delete w.missing;
    w.flows[0].stats = stats;
    w.flows[0].nodes.find(node => node.type === "results").stats = stats;
    w.pins[0].stats = stats;
  }), { linked: true, replaced: true });
  view = await mine(second);
  const [flow] = view.workflows.flows;
  for (const shown of [flow.stats, flow.nodes.find(node => node.type === "results").stats, view.workflows.pins[0].stats]) assert.deepEqual(shown, stats);
  assert.deepEqual(view.workflows.totals, { ...oneTimeExample.workflows.totals, ...stats });
  await rejected("/pinterest-workflows", oneTime(w => { w.suggestion = workflowsExample.workflows.suggestion; }), 400, /one-time plan/);
  await accepted("/pinterest-report", { ...report(setupExample, { slug: slugs[1], id: "setup-results", generatedAt: now - DAY / 2, metrics: [
    { key: "saves", label: "Saves", value: 5, previous: 2, unit: "count", better: "up" },
  ] }) }, { linked: true, replaced: false });
  assert.deepEqual((await mine(second)).report.metrics, [{ key: "saves", label: "Saves", value: 5, unit: "count", better: "up" }]);

  // Approved, but held back: stored and shown with its reason.
  await accepted("/pinterest-workflows", oneTime(w => {
    w.state = "approved"; w.connection = { state: "connected" }; w.publishing = { on: false, reason: "The safety switch is off." };
    for (const item of w.flows) item.state = "off";
    for (const pin of w.pins) pin.state = "scheduled";
  }), { linked: true, replaced: true });
  view = await mine(second);
  assert.deepEqual([view.workflows.state, view.workflows.publishing], ["approved", { on: false, reason: "The safety switch is off." }]);
  await rejected("/pinterest-workflows", oneTime(w => { w.state = "approved"; w.connection = { state: "connected" }; w.publishing = { on: false }; }), 400, /reason/);
  console.log("PASS a one-time client sees results, and no comparison, suggestion or weekly report");

  // A full document: 120 Pins with the longest texts.
  const large = workflows({ slug: slugs[1], base: oneTimeExample, version: "v-large" }, w => {
    w.pins = Array.from({ length: 120 }, (_, index) => ({
      ...w.pins[0], id: index.toString(16).padStart(24, "0"), title: "é".repeat(100), description: "é".repeat(800), altText: "é".repeat(500),
      link: `https://shop.example.test/${"p".repeat(300)}`,
    }));
  });
  assert.ok(JSON.stringify(large).length > 200_000);
  await accepted("/pinterest-workflows", large, { linked: true, replaced: true });
  assert.equal((await mine(second)).workflows.pins.length, 120);
  await accepted("/pinterest-workflows", workflows({ slug: slugs[1], base: oneTimeExample }), { linked: true, replaced: true });
  console.log("PASS a document with 120 long Pins is stored and read");

  await accepted("/pinterest-workflows", workflows({ updatedAt: now - 2 * DAY, version: "v2-old" }), { linked: true, replaced: false });
  await accepted("/pinterest-report", report(weeklyExample, { generatedAt: now - 2 * DAY, headline: "Stale" }), { linked: true, replaced: false });
  view = await mine(first);
  assert.equal(view.workflows.version, VERSION);
  assert.equal(view.report.headline, weeklyExample.report.headline);
  for (const [edit, name] of [
    [w => { w.pins[0].imageUrl = "https://shop.example.test/other.jpg"; }, /The Pin/],
    [w => { w.pins[5].plannedAt += DAY; }, /The Pin/],
    [w => { w.boards[0].description = "Swapped"; }, /The board/],
    [w => { w.flows[0].nodes[1].title = "Swapped"; }, /The flow/],
    [w => { w.pins.pop(); }, /The Pin/],
  ]) {
    const { status, body } = await call("/pinterest-workflows", { body: workflows({}, edit) });
    assert.equal(status, 400);
    assert.match(body.error, name);
    assert.match(body.error, /changed but workflows\.version did not/);
  }
  await accepted("/pinterest-workflows", workflows({}, w => {
    w.pins[2].state = "held"; w.pins[2].stateReason = "Sold out."; w.pins[0].stats.saves = 40; w.boards[1].state = "created"; w.flows[0].state = "paused";
  }), { linked: true, replaced: true });
  await accepted("/pinterest-workflows", workflows(), { linked: true, replaced: true });
  console.log("PASS older documents are ignored, and a changed Pin, board or flow needs a new version");

  // v2 waits for a yes. Meanwhile a Pin of v1 goes out and appears in the same version of the document.
  const earlierPin = { ...workflowsExample.workflows.pins[0], id: "a".repeat(24), boardKey: "earlier_board" };
  const history = state => w => {
    w.boards.push({ ...w.boards[0], key: "earlier_board", name: "Earlier board" });
    w.pins.push({ ...earlierPin, state });
  };
  await rejected("/pinterest-workflows", workflows({}, history("scheduled")), 400, /changed but workflows\.version did not/);
  await accepted("/pinterest-workflows", workflows({}, history("published")), { linked: true, replaced: true });
  assert.ok((await mine(first)).workflows.pins.some(pin => pin.id === earlierPin.id));
  await accepted("/pinterest-workflows", workflows(), { linked: true, replaced: true });
  console.log("PASS while v2 waits, a v1 Pin that goes out may join the document, and a new unapproved one may not");

  const approve = (user, version) => user.convex.mutation(ref("pinterest:approve"), { version });
  const ask = (user, args) => user.convex.mutation(ref("pinterest:requestChange"), args);
  await assert.rejects(approve({ convex: outsider }, VERSION));
  await assert.rejects(approve(second, VERSION), /just updated/);
  await assert.rejects(approve(first, "v2-old"), /just updated/);
  await approve(first, VERSION);
  await approve(first, VERSION);
  assert.equal((await mine(first)).approval.version, VERSION);
  assert.equal((await mine(second)).approval, null, "An approval belongs to one client.");
  const lines = activity(first);
  assert.equal(lines.length, 1, "Approving twice writes one line.");
  assert.match(lines[0].detail, /1 Pin and confirmed that you may use the photos/);
  await accepted("/pinterest-workflows", workflows({ version: "v4", updatedAt: now - DAY / 2 }, w => { w.pins[5].title = "New words"; }), { linked: true, replaced: true });
  await assert.rejects(approve(first, VERSION), /just updated/);
  assert.equal((await requests(slugs[0])).approval.version, VERSION, "The agent still sees the older approval and compares it.");
  await approve(first, "v4");
  assert.equal((await requests(slugs[0])).approval.version, "v4");
  console.log("PASS only the current version can be approved, once, by its own client");

  // v4 is followed by a suggestion nobody accepts; withdrawn, v4 is current again and its yes still counts.
  const v4 = (rest, edit = () => {}) => workflows({ version: "v4", ...rest }, w => { w.pins[5].title = "New words"; edit(w); });
  await accepted("/pinterest-workflows", v4({ version: "v5", updatedAt: now - DAY / 4 }, w => { w.pins[5].title = "Declined words"; }), { linked: true, replaced: true });
  await accepted("/pinterest-workflows", v4({ updatedAt: now - DAY / 3 }), { linked: true, replaced: false });
  assert.equal((await mine(first)).workflows.version, "v5", "An older time never brings a version back.");
  await accepted("/pinterest-workflows", v4({ updatedAt: now - DAY / 5 }), { linked: true, replaced: true });
  view = await mine(first);
  assert.deepEqual([view.workflows.version, view.workflows.pins[5].title, view.approval.version], ["v4", "New words", "v4"]);
  await assert.rejects(approve(first, "v5"), /just updated/);
  console.log("PASS an older version may return with a newer time, and keeps its approval");

  const pinId = workflowsExample.workflows.pins[4].id;
  await assert.rejects(ask({ convex: outsider }, { kind: "other", message: "x" }));
  await assert.rejects(ask(first, { kind: "timing", flowKey: "none", message: "x" }), /no longer exists/);
  await assert.rejects(ask(first, { kind: "timing", pinId: "b".repeat(24), message: "x" }), /no longer exists/);
  await assert.rejects(ask(first, { kind: "timing", pinId, flowKey: "season_holi", message: "x" }), /belongs to another part/);
  await assert.rejects(ask(first, { kind: "other", message: "   " }), /must not be empty/);
  await assert.rejects(ask(first, { kind: "other", message: "x".repeat(1001) }), /longer than 1000/);
  await assert.rejects(ask(first, { kind: "fewer_emails", message: "x" }));
  await ask(first, { kind: "remove_pin", pinId, message: " Please leave the cat bow tie out. " });
  let open = await requests(slugs[0]);
  assert.equal(open.schema, "pinterest-requests/1");
  const { id, createdAt, ...asked } = open.requests[0];
  assert.deepEqual(asked, { kind: "remove_pin", flowKey: "product_showcase", pinId, version: "v4", message: "Please leave the cat bow tie out." });
  assert.ok(createdAt >= now);
  assert.deepEqual(await requests(slugs[1]), { schema: "pinterest-requests/1", requests: [], approval: null });
  assert.equal((await call("/pinterest-requests", { method: "GET" })).status, 400);
  const answer = { schema: "pinterest-answer/1", slug: slugs[0], id, status: "planned", reply: "The next version leaves this Pin out." };
  await rejected("/pinterest-requests", { ...answer, slug: slugs[1] }, 404, /does not exist/);
  await rejected("/pinterest-requests", { ...answer, id: "nope" }, 404, /does not exist/);
  await rejected("/pinterest-requests", { ...answer, status: "open" }, 400, /status must be one of/);
  await rejected("/pinterest-requests", { ...answer, schema: "email-answer/1" }, 400, /schema must be/);
  await accepted("/pinterest-requests", answer, {});
  assert.deepEqual((await requests(slugs[0])).requests, []);
  const answered = (await mine(first)).requests[0];
  assert.deepEqual([answered.status, answered.reply], ["planned", answer.reply]);
  for (let index = 0; index < 10; index += 1) await ask(first, { kind: "other", message: `Question ${index}` });
  await assert.rejects(ask(first, { kind: "other", message: "One too many" }), /10 open requests/);
  open = await requests(slugs[0]);
  assert.equal(open.requests.length, 10);
  console.log("PASS request, GET, answer and the limit of 10 open requests");

  const forClient = () => admin.convex.query(ref("pinterest:getForClient"), { authUserId: first.id });
  for (const caller of [first.convex, outsider]) {
    await assert.rejects(caller.query(ref("pinterest:getForClient"), { authUserId: first.id }), /Administrator access/);
    await assert.rejects(caller.mutation(ref("pinterest:answerRequest"), { requestId: open.requests[0].id, status: "done", reply: "" }), /Administrator access/);
  }
  const agency = await forClient();
  assert.equal(agency.workflows.internal.agent, "pinterest_agent_premium");
  assert.deepEqual(agency.approvals.map(item => item.version), ["v4", VERSION]);
  const visibility = (user, visible) => user.convex.mutation(ref("pinterest:setReportVisibility"), { reportId: agency.reports[0]._id, visible });
  await assert.rejects(visibility(first, false), /Administrator access/);
  await admin.convex.mutation(ref("pinterest:answerRequest"), { requestId: open.requests[0].id, status: "done", reply: "Changed." });
  assert.equal((await requests(slugs[0])).requests.length, 9);
  await visibility(admin, false);
  assert.equal((await mine(first)).report, null);
  await accepted("/pinterest-report", report(weeklyExample), { linked: true, replaced: true });
  assert.equal((await mine(first)).report, null, "A re-send must keep the report hidden.");
  await visibility(admin, true);
  console.log("PASS administrators answer and hide; clients cannot");

  // Back to one-time: the earlier weekly report, the suggestion and the results are gone, for the client only.
  await accepted("/pinterest-report", report(setupExample, { id: "setup-later", generatedAt: now }), { linked: true, replaced: false });
  view = await mine(first);
  assert.equal(view.site.plan, "one-time");
  assert.equal(view.report.reportId, "setup-later", "A one-time client never receives weekly reports.");
  assert.equal(view.workflows.suggestion, undefined);
  assert.equal(view.workflows.totals.impressions, workflowsExample.workflows.totals.impressions);
  assert.ok((await forClient()).workflows.suggestion, "The agency still sees it.");
  console.log("PASS a client who moves back to one-time keeps the results, without suggestions or weekly reports");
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
  console.log("Removed the Pinterest fixtures and restored the environment.");
}
