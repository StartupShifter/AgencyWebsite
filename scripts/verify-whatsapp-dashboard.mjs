import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

// Checks the WhatsApp contract (agents/whatsapp_contract) end to end.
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
    ? cli(["run", "provision:createAdmin", JSON.stringify({ name: "WhatsApp Fixture Admin", username: `wa_${run}`, email: user.email, password: user.password })])
    : cli(["run", "provision:createUser", JSON.stringify({ name: "WhatsApp Fixture Client", email: user.email, password: user.password })]));
  users.push(Object.assign(user, { id: created.id, role }));
  await signIn(user);
  return user;
}

// Copies of agents/whatsapp_contract/examples, so the test follows the documents the agents really send.
const EXAMPLES = process.env.WHATSAPP_CONTRACT_EXAMPLES ?? new URL("../../../agents/whatsapp_contract/examples/", import.meta.url).pathname;
const example = async name => JSON.parse(await readFile(`${EXAMPLES}/${name}.json`, "utf8"));
const weeklyExample = await example("weekly-report");
const setupExample = await example("setup-report");
const workflowsExample = await example("workflows");
const notConnectedExample = await example("workflows-not-connected");
function report(base, { slug = slugs[0], plan, ...rest } = {}) {
  const copy = structuredClone(base);
  Object.assign(copy.client, { slug, domain: "shop.example.test" }, plan && { plan });
  Object.assign(copy.report, { generatedAt: now - DAY }, rest);
  return copy;
}
function workflows({ slug = slugs[0], ...rest } = {}, edit = () => {}) {
  const copy = structuredClone(workflowsExample);
  Object.assign(copy.client, { slug, domain: "shop.example.test" });
  Object.assign(copy.workflows, { updatedAt: now - DAY }, rest);
  edit(copy.workflows.flows[0], copy.workflows);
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
const requests = async slug => (await call(`/whatsapp-requests?slug=${slug}`, { method: "GET" })).body;
const mine = user => user.convex.query(ref("whatsapp:getMine"), {});
const activity = user => {
  const rows = cli(["data", "projectActivity", "--format", "jsonArray", "--limit", "50"]);
  return rows ? JSON.parse(rows).filter(row => row.authUserId === user.id && row.view === "whatsapp") : [];
};
let admin;

try {
  for (const key of ["SEO_INGEST_TOKEN", "ADMIN_EMAILS"]) originals.set(key, cli(["env", "get", key], true));
  cli(["env", "set", "SEO_INGEST_TOKEN", token]);
  for (const authorization of [null, "Bearer wrong", token, `Bearer ${token}x`]) {
    for (const [path, method, body] of [
      ["/whatsapp-report", "POST", report(weeklyExample)],
      ["/whatsapp-workflows", "POST", workflows()],
      ["/whatsapp-requests", "POST", {}],
      [`/whatsapp-requests?slug=${slugs[0]}`, "GET"],
    ]) assert.deepEqual(await call(path, { method, body, authorization }), { status: 401, body: { error: "Unauthorized." } });
  }
  console.log("PASS missing and wrong tokens are refused on all four routes");

  const bad = (edit, message) => rejected("/whatsapp-workflows", workflows({}, edit), 400, message);
  await rejected("/whatsapp-report", "{", 400, /not valid JSON/);
  await rejected("/whatsapp-report", { ...report(weeklyExample), extra: 1 }, 400, /unknown field "extra"/);
  await rejected("/whatsapp-report", report(weeklyExample, { plan: "one-time" }), 400, /one-time plan/);
  const cost = { key: "message_cost", label: "Message cost", value: 2.5, unit: "money", currency: "INR", better: "neutral" };
  const priceSource = { name: "Price list", url: "https://example.test/prices", effectiveFrom: "2026-10-01", readOn: "2026-12-20" };
  await rejected("/whatsapp-report", report(weeklyExample, { metrics: [{ ...cost, currency: undefined }], priceSource }), 400, /currency is required/);
  await rejected("/whatsapp-report", report(weeklyExample, { metrics: [cost] }), 400, /priceSource is required/);
  await rejected("/whatsapp-report", report(weeklyExample, { metrics: [cost], priceSource: { ...priceSource, url: "http://example.test" } }), 400, /https address/);
  await rejected("/whatsapp-report", report(weeklyExample, { missing: [{ label: "Orders", why: "" }] }), 400, /must not be empty/);
  await rejected("/whatsapp-report", report(weeklyExample, { generatedAt: now + 3 * DAY }), 400, /in the future/);
  await rejected("/whatsapp-report", JSON.stringify({ pad: "é".repeat(33_000) }), 413, /64 KB/);
  await rejected("/whatsapp-workflows", JSON.stringify({ pad: "é".repeat(263_000) }), 413, /512 KB/);
  await bad(flow => flow.nodes.push({ id: "start_2", type: "trigger", title: "Again" }), /exactly one trigger/);
  await bad(flow => { flow.edges[0].to = "nowhere"; }, /two existing steps/);
  await bad(flow => { delete flow.edges[2].label; }, /each needs a label/);
  await bad(flow => flow.edges.push({ from: "order_found", to: "main", label: "Again" }), /only a condition, menu, question or lookup/);
  await bad(flow => flow.edges.push({ from: "done", to: "main" }), /is an end \(exit\)/);
  await bad(flow => flow.edges.push({ from: "person", to: "main" }), /is an end \(handover\)/);
  await bad(flow => { flow.nodes.push({ id: "round", type: "message", title: "Round" }); flow.edges.push({ from: "round", to: "round" }, { from: "main", to: "round", label: "Round" }); }, /no end .* from "round"/);
  await bad(flow => { flow.edges = flow.edges.filter(edge => edge.from !== "order_found"); }, /no end .* from "order_found"/);
  await bad(flow => flow.nodes.push({ id: "alone", type: "exit", title: "Alone" }), /cannot be reached/);
  await bad(flow => { flow.nodes[3].text = ["Hi"]; }, /not allowed on a lookup step/);
  await bad(flow => { flow.nodes[1].templateKey = "cod_confirm"; }, /only allowed on a message step/);
  await bad(flow => { flow.nodes[1].id = "start"; }, /different ids/);
  await bad(flow => { flow.stats = {}; }, /at least one number/);
  await bad(flow => { flow.stats.read = -1; }, /0 or more/);
  await bad((flow, doc) => doc.flows.push(flow), /different keys/);
  await bad((flow, doc) => { doc.flows[1].anytime = []; }, /only allowed on a chatbot/);
  await bad((flow, doc) => { doc.templates = []; }, /not in workflows.templates/);
  await bad((flow, doc) => doc.templates.push(doc.templates[0]), /different keys/);
  await bad((flow, doc) => { doc.connection = { state: "not_connected", live: true }; }, /live may only be true/);
  await bad((flow, doc) => { doc.connection.live = false; }, /may only be live/);
  await bad((flow, doc) => { doc.state = "approved"; doc.connection = { state: "pending", live: false }; }, /"support_chat" may only be on/);
  console.log("PASS invalid, oversized, weekly one-time, costs without a price list, states that claim to be on and malformed graphs are refused with a useful message");

  admin = await createUser("admin");
  const first = await createUser("client");
  const second = await createUser("client");
  const outsider = new ConvexHttpClient(convexUrl);

  await accepted("/whatsapp-report", report(weeklyExample), { linked: false, replaced: false });
  await accepted("/whatsapp-workflows", workflows(), { linked: false, replaced: false });
  await accepted("/whatsapp-report", report(setupExample, { slug: slugs[1] }), { linked: false, replaced: false });
  const unlinked = (await admin.convex.query(ref("seo:getForClient"), { authUserId: first.id })).unlinkedSites;
  assert.equal(unlinked.find(site => site.slug === slugs[0]).lastReportAt, null, "A WhatsApp document must not count as an SEO report.");
  assert.equal(await mine(first), null);
  await admin.convex.mutation(ref("seo:linkSite"), { authUserId: first.id, slug: slugs[0] });
  await admin.convex.mutation(ref("seo:linkSite"), { authUserId: second.id, slug: slugs[1] });
  assert.equal(await first.convex.query(ref("seo:getMine"), {}), null);
  assert.equal(await first.convex.query(ref("email:getMine"), {}), null, "WhatsApp documents must not open the Email tab.");
  let view = await mine(first);
  assert.equal(view.report.headline, weeklyExample.report.headline);
  assert.equal(view.workflows.version, workflowsExample.workflows.version);
  assert.deepEqual(view.workflows.flows, workflowsExample.workflows.flows, "The flows must arrive unchanged.");
  assert.deepEqual([view.workflows.connection, view.workflows.templates], [workflowsExample.workflows.connection, workflowsExample.workflows.templates]);
  assert.deepEqual(view.report.missing, weeklyExample.report.missing);
  assert.ok(!/internal|runId|"visible"|slug|authUserId/.test(JSON.stringify(view)), "Agency-only data reached the client.");
  view = await mine(second);
  assert.equal(view.site.plan, "one-time");
  assert.equal(view.workflows, null);
  assert.equal(await mine({ convex: outsider }), null);
  console.log("PASS the contract examples are stored, share the SEO link and reach only their own client without agency notes");

  await accepted("/whatsapp-workflows", workflows({ updatedAt: now - 2 * DAY, version: "v2-old" }), { linked: true, replaced: false });
  await accepted("/whatsapp-report", report(weeklyExample, { generatedAt: now - 2 * DAY, headline: "Stale" }), { linked: true, replaced: false });
  view = await mine(first);
  assert.equal(view.workflows.version, workflowsExample.workflows.version);
  assert.equal(view.report.headline, weeklyExample.report.headline);
  const changed = (edit, message) => rejected("/whatsapp-workflows", workflows({}, edit), 400, message);
  await changed(flow => { flow.nodes[1].text = ["Hello."]; }, /the flow "support_chat" changed .* new version/);
  await changed(flow => { flow.nodes[1].buttons[0] = "My order"; }, /the flow "support_chat"/);
  await changed(flow => { flow.anytime[0].text = ["Bye."]; }, /the flow "support_chat"/);
  await changed((flow, doc) => { doc.templates[0].body = ["Hello."]; }, /the template "cod_confirm"/);
  await accepted("/whatsapp-workflows", workflows({}, (flow, doc) => {
    flow.state = "paused"; flow.nodes[1].stats.started = 70; Object.assign(doc.templates[0], { status: "paused", category: "marketing" });
  }), { linked: true, replaced: true });
  await accepted("/whatsapp-workflows", workflows(), { linked: true, replaced: true });
  console.log("PASS older documents are ignored; changed words need a new version, numbers and states do not");

  const approve = (user, version) => user.convex.mutation(ref("whatsapp:approve"), { version });
  const ask = (user, args) => user.convex.mutation(ref("whatsapp:requestChange"), { version: workflowsExample.workflows.version, ...args });
  await assert.rejects(approve({ convex: outsider }, workflowsExample.workflows.version));
  await assert.rejects(approve(second, workflowsExample.workflows.version), /not ready yet/);
  await assert.rejects(approve(first, "v2-old"), /just updated/);
  await approve(first, workflowsExample.workflows.version);
  await approve(first, workflowsExample.workflows.version);
  assert.equal((await mine(first)).approval.version, workflowsExample.workflows.version);
  assert.equal(activity(first).length, 1, "Approving twice writes one line.");
  console.log("PASS only the current version can be approved, once");

  await assert.rejects(ask({ convex: outsider }, { kind: "other", message: "x" }));
  await assert.rejects(ask(first, { kind: "timing", flowKey: "none", message: "x" }), /no longer exists/);
  await assert.rejects(ask(first, { kind: "timing", nodeId: "delivery", message: "x" }), /no longer exists/);
  await assert.rejects(ask(first, { kind: "other", version: "not a version", message: "x" }), /reload the page/);
  await assert.rejects(ask(first, { kind: "other", message: "   " }), /must not be empty/);
  await assert.rejects(ask(first, { kind: "other", message: "x".repeat(1001) }), /longer than 1000/);
  await ask(first, { kind: "timing", flowKey: "support_chat", nodeId: "delivery", message: " Please add the days. " });
  let open = await requests(slugs[0]);
  assert.equal(open.schema, "whatsapp-requests/1");
  const { id, createdAt, ...asked } = open.requests[0];
  assert.deepEqual(asked, { kind: "timing", flowKey: "support_chat", nodeId: "delivery", version: workflowsExample.workflows.version, message: "Please add the days." });
  assert.ok(createdAt >= now);
  assert.equal(open.approval.version, workflowsExample.workflows.version);
  assert.deepEqual(await requests(slugs[1]), { schema: "whatsapp-requests/1", requests: [], approval: null });
  assert.equal((await call("/whatsapp-requests", { method: "GET" })).status, 400);
  const answer = { schema: "whatsapp-answer/1", slug: slugs[0], id, status: "planned", reply: "The next version names the days." };
  await rejected("/whatsapp-requests", { ...answer, slug: slugs[1] }, 404, /does not exist/);
  await rejected("/whatsapp-requests", { ...answer, id: "nope" }, 404, /does not exist/);
  await rejected("/whatsapp-requests", { ...answer, status: "open" }, 400, /status must be one of/);
  await accepted("/whatsapp-requests", answer, {});
  assert.deepEqual((await requests(slugs[0])).requests, []);
  const answered = (await mine(first)).requests[0];
  assert.deepEqual([answered.status, answered.reply], ["planned", answer.reply]);
  for (let index = 0; index < 10; index += 1) await ask(first, { kind: "other", message: `Question ${index}` });
  await assert.rejects(ask(first, { kind: "other", message: "One too many" }), /10 open requests/);
  open = await requests(slugs[0]);
  assert.equal(open.requests.length, 10);
  console.log("PASS request, GET, answer and the limit of 10 open requests");

  const forClient = () => admin.convex.query(ref("whatsapp:getForClient"), { authUserId: first.id });
  for (const caller of [first.convex, outsider]) {
    await assert.rejects(caller.query(ref("whatsapp:getForClient"), { authUserId: first.id }), /Administrator access/);
    await assert.rejects(caller.mutation(ref("whatsapp:answerRequest"), { requestId: open.requests[0].id, status: "done", reply: "" }), /Administrator access/);
  }
  let agency = await forClient();
  assert.equal(agency.workflows.internal.agent, "whatsapp_agent_premium");
  await assert.rejects(first.convex.mutation(ref("whatsapp:setReportVisibility"), { reportId: agency.reports[0]._id, visible: false }), /Administrator access/);
  await admin.convex.mutation(ref("whatsapp:answerRequest"), { requestId: open.requests[0].id, status: "done", reply: "Changed." });
  assert.equal((await requests(slugs[0])).requests.length, 9);
  await admin.convex.mutation(ref("whatsapp:setReportVisibility"), { reportId: agency.reports[0]._id, visible: false });
  assert.equal((await mine(first)).report, null);
  await accepted("/whatsapp-report", report(weeklyExample), { linked: true, replaced: true });
  assert.equal((await mine(first)).report, null, "A re-send must keep the report hidden.");
  await admin.convex.mutation(ref("whatsapp:setReportVisibility"), { reportId: agency.reports[0]._id, visible: true });
  console.log("PASS administrators answer and hide; clients cannot");

  // SEO and WhatsApp share one site row, but each keeps its own plan and its own latest report.
  const seo = { schema: "seo-report/1", client: { slug: slugs[0], domain: "shop.example.test", plan: "premium" }, report: {
    id: "weekly-1", source: "weekly", generatedAt: now - 5 * DAY, status: "good", headline: "SEO", totals: { fixed: 0, inProgress: 0, open: 0 },
    metrics: [], issues: [], internal: { agent: "seo_agent_premium", runId: "", sources: [], notes: [] } } };
  await accepted("/seo-report", seo, { linked: true, replaced: false });
  await accepted("/whatsapp-report", report(setupExample, { id: "setup-later", generatedAt: now }), { linked: true, replaced: false });
  view = await mine(first);
  assert.equal(view.site.plan, "one-time");
  assert.equal(view.report.reportId, "setup-later", "A one-time client never receives weekly reports.");
  assert.equal((await first.convex.query(ref("seo:getMine"), {})).site.plan, "premium");
  assert.equal(activity(second).length, 0);

  // A one-time client approves before there is a number: the answer says when it starts.
  const waiting = structuredClone(notConnectedExample);
  Object.assign(waiting.client, { slug: slugs[1], domain: "shop.example.test" });
  Object.assign(waiting.workflows, { updatedAt: now - DAY });
  await accepted("/whatsapp-workflows", waiting, { linked: true, replaced: false });
  await approve(second, waiting.workflows.version);
  view = await mine(second);
  assert.equal(view.workflows.connection.state, "not_connected");
  assert.equal(view.approval.version, waiting.workflows.version);
  assert.match(activity(second)[0].detail, /starts after the number is connected/);
  console.log("PASS WhatsApp documents leave the SEO and Email tabs alone, and a one-time client never receives weekly reports");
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
  console.log("Removed the WhatsApp fixtures and restored the environment.");
}
