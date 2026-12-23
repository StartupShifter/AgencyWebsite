import type { EmailFlow, EmailOverview, EmailReport, EmailState, EmailStep, EmailWorkflows } from "@/lib/email-report";

/** Sample emails for /dashboard/preview?view=email&email=<name>, in the shape of agents/email_contract/examples. */
const day = 24 * 60 * 60 * 1000;
const at = 1797930000000;

type Links = [from: string, to: string, label?: string][];
const edges = (links: Links) => links.map(([from, to, label]) => ({ from, to, ...(label && { label }) }));
const email = (id: string, title: string, subject: string, preview: string, body: string[], stats?: EmailStep["stats"]): EmailStep =>
  ({ id, type: "email", title, subject, preview, body, ...(stats && { stats }) });

const cart = (measured: boolean): EmailFlow => ({
  key: "cart_recovery",
  name: "Left something in the cart",
  goal: "Bring back shoppers who added a product and left.",
  state: measured ? "on" : "proposed",
  why: measured ? "41 carts were left behind in the last 30 days." : "Your shop shows a cart before checkout, so we can tell when someone leaves.",
  nodes: [
    { id: "start", type: "trigger", title: "Leaves with products in the cart" },
    { id: "wait_1", type: "wait", title: "Wait 1 hour" },
    { id: "bought_1", type: "condition", title: "Bought in the meantime?" },
    email("email_1", "Your cart is still here", "Your cart is saved", "The pieces you chose are still available.",
      ["Hi there,", "The pieces you chose are still in your cart. You can pick up where you left off whenever it suits you.", "If a question about size or delivery held you back, reply to this email and a person answers.", "Acme"],
      measured ? { sent: 38, delivered: 37, clicked: 6, orders: 3 } : undefined),
    { id: "wait_2", type: "wait", title: "Wait 1 day" },
    { id: "bought_2", type: "condition", title: "Bought in the meantime?" },
    email("email_2", "Can we help?", "Any questions about your order?", "Reply to this email and a person answers.",
      ["Hi there,", "If something held you back, just reply. We are happy to help you choose.", "Acme"],
      measured ? { sent: 30, delivered: 30, clicked: 2, orders: 1 } : undefined),
    { id: "done", type: "exit", title: "Finished" },
    { id: "stop", type: "exit", title: "Stop: they ordered" },
  ],
  edges: edges([
    ["start", "wait_1"], ["wait_1", "bought_1"], ["bought_1", "stop", "Yes"], ["bought_1", "email_1", "No"], ["email_1", "wait_2"],
    ["wait_2", "bought_2"], ["bought_2", "stop", "Yes"], ["bought_2", "email_2", "No"], ["email_2", "done"],
  ]),
});

const thanks = (state: EmailFlow["state"]): EmailFlow => ({
  key: "after_purchase",
  name: "Thank you after an order",
  goal: "Welcome new customers and help them look after what they bought.",
  state,
  why: "Most of your orders come from people who buy for the first time.",
  nodes: [
    { id: "start", type: "trigger", title: "An order is paid" },
    { id: "wait_1", type: "wait", title: "Wait 2 days" },
    { id: "first", type: "condition", title: "Is it their first order?" },
    email("email_new", "Welcome to Acme", "A few words about your order", "Who made it and how to look after it.",
      ["Hi there,", "Thank you for your first order. Here is who made it, and how to keep it looking good for years.", "Acme"]),
    email("email_again", "Good to see you again", "Thank you for coming back", "A short note from the workshop.",
      ["Hi there,", "It means a lot that you came back. Your order is on its way.", "Acme"]),
    { id: "wait_2", type: "wait", title: "Wait 10 days", detail: "Long enough for the parcel to arrive." },
    { id: "returned", type: "condition", title: "Sent the order back?" },
    email("email_care", "How is it so far?", "Is everything as you hoped?", "Tell us if anything is not right.",
      ["Hi there,", "Your order should have been with you for about a week. If anything is not right, reply and we sort it out.", "Acme"]),
    { id: "done", type: "exit", title: "Finished" },
    { id: "stop", type: "exit", title: "Stop: they returned it" },
  ],
  edges: edges([
    ["start", "wait_1"], ["wait_1", "first"], ["first", "email_new", "Yes"], ["first", "email_again", "No"], ["email_new", "wait_2"],
    ["email_again", "wait_2"], ["wait_2", "returned"], ["returned", "stop", "Yes"], ["returned", "email_care", "No"], ["email_care", "done"],
  ]),
});

const review: EmailFlow = {
  key: "review_request",
  name: "Ask for a review",
  goal: "Ask happy customers to say what they think.",
  state: "paused",
  stateReason: "Paused on 21 December: the link to your review page no longer opens.",
  nodes: [
    { id: "start", type: "trigger", title: "An order is delivered" },
    { id: "wait_1", type: "wait", title: "Wait 7 days" },
    email("email_1", "What do you think?", "How do you like it?", "Two minutes of your time would help us.",
      ["Hi there,", "You have had your order for a week now. Would you tell other shoppers what you think?", "Acme"], { sent: 12, clicked: 3 }),
    { id: "done", type: "exit", title: "Finished" },
  ],
  edges: edges([["start", "wait_1"], ["wait_1", "email_1"], ["email_1", "done"]]),
};

const welcome: EmailFlow = {
  key: "welcome",
  name: "Welcome to the newsletter",
  goal: "Greet people who sign up and show them where to start.",
  state: "off",
  nodes: [
    { id: "start", type: "trigger", title: "Signs up for the newsletter" },
    email("email_1", "Nice to meet you", "Welcome to Acme", "What we make and where to start.",
      ["Hi there,", "Thank you for signing up. Here is what we make, and three pieces people often start with.", "Acme"]),
    { id: "done", type: "exit", title: "Finished" },
  ],
  edges: edges([["start", "email_1"], ["email_1", "done"]]),
};

const weekly: EmailReport = {
  reportId: "weekly-2026-W52",
  source: "weekly",
  generatedAt: at,
  periodStart: "2026-12-14",
  periodEnd: "2026-12-20",
  status: "attention",
  headline: "68 emails went out and 4 orders followed. One flow needs a decision from you.",
  metrics: [
    { key: "emails_sent", label: "Emails sent", value: 68, previous: 51, unit: "count", better: "neutral" },
    { key: "click_rate", label: "Clicked a link", value: 11.9, previous: 9.8, unit: "percent", better: "up" },
    { key: "orders", label: "Orders after an email", value: 4, previous: 3, unit: "count", better: "up" },
    { key: "revenue", label: "Sales after an email", value: 9600, previous: 7100, unit: "money", currency: "INR", better: "up" },
  ],
  actions: [
    { key: "review_link", flowKey: "review_request", title: "Review emails need your review link", why: "We only write what you have confirmed.", status: "needs_you" },
    { key: "cart_timing", flowKey: "cart_recovery", title: "Second cart email goes out sooner", why: "Most late orders came within a day.", status: "testing" },
    { key: "win_back", title: "A note for customers who have not been back", why: "26 people last ordered more than six months ago.", status: "suggested" },
    { key: "subject", flowKey: "cart_recovery", title: "Shorter subject for the first cart email", why: "Long subjects are cut off on phones.", result: "6 of 37 people clicked, up from 4 of 35.", status: "done" },
  ],
};

const setup: EmailReport = {
  reportId: "setup-20261223",
  source: "setup",
  generatedAt: at,
  status: "good",
  headline: "2 email flows with 3 emails are ready for your shop.",
  metrics: [
    { key: "flows_ready", label: "Email flows ready", value: 2, unit: "count", better: "neutral" },
    { key: "emails_ready", label: "Emails written", value: 3, unit: "count", better: "neutral" },
  ],
  actions: [],
};

const premiumWorkflows: EmailWorkflows = {
  version: "v4-51be07c2",
  state: "awaiting_approval",
  updatedAt: at,
  sending: { route: "resend", live: true, from: "Acme <hello@mail.acme.com>" },
  summary: "New: a thank you after every order. The cart emails stay as they are.",
  flows: [cart(true), thanks("proposed"), review, welcome],
};
const requestId = (id: string) => id as EmailOverview["requests"][number]["id"];
const premium: EmailOverview = {
  site: { domain: "acme.com", plan: "premium" },
  report: weekly,
  workflows: premiumWorkflows,
  approval: { version: "v3-8f1c2a90", approvedAt: at - 9 * day },
  requests: [
    { id: requestId("r3"), kind: "wording", flowKey: "cart_recovery", nodeId: "email_2", version: "v3-8f1c2a90", message: "Can this sound a little less formal?", createdAt: at - day, status: "open" },
    { id: requestId("r2"), kind: "timing", flowKey: "cart_recovery", nodeId: "wait_1", version: "v2-13aa0c4f", message: "Please wait an hour, fifteen minutes feels pushy.", createdAt: at - 12 * day, status: "done", reply: "The first cart email now waits one hour.", answeredAt: at - 10 * day },
    { id: requestId("r1"), kind: "new_flow", version: "v2-13aa0c4f", message: "Could we write to people on their birthday?", createdAt: at - 14 * day, status: "declined", reply: "Your shop does not ask for birthdays, so there is no date to go by.", answeredAt: at - 13 * day },
  ],
};
const oneTime: EmailOverview = {
  site: { domain: "acme.com", plan: "one-time" },
  report: setup,
  workflows: {
    version: "v1-0c9d3e11",
    state: "awaiting_approval",
    updatedAt: at,
    sending: { route: "mailbox", live: false, from: "Acme <hello@acme.com>" },
    summary: "Two sets of emails, written for your shop.",
    flows: [cart(false), { ...welcome, state: "proposed" }],
  },
  approval: null,
  requests: [],
};

const samples: Record<string, EmailState> = {
  premium: { status: "ready", overview: premium },
  "one-time": { status: "ready", overview: oneTime },
  empty: { status: "ready", overview: null },
  loading: { status: "loading" },
  error: { status: "error" },
};

export function getEmailSample(name: string | null): EmailState {
  return samples[name ?? ""] ?? samples.premium;
}
