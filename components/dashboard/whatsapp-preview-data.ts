import type { WhatsappFlow, WhatsappOverview, WhatsappReport, WhatsappState, WhatsappStep, WhatsappTemplate, WhatsappWorkflows } from "@/lib/whatsapp-report";

/** Made-up WhatsApp flows for /dashboard/preview?view=whatsapp&whatsapp=<name>, in the shape of agents/whatsapp_contract/examples. */
const day = 24 * 60 * 60 * 1000;
const at = 1797930000000;

type Links = [from: string, to: string, label?: string][];
const edges = (links: Links) => links.map(([from, to, label]) => ({ from, to, ...(label && { label }) }));
const step = (id: string, type: WhatsappStep["type"], title: string, rest: Partial<WhatsappStep> = {}): WhatsappStep => ({ id, type, title, ...rest });
const say = (...text: string[]) => ({ text });

const BACK = ["Main menu", "Finish"];
/** A full support chat: a list menu with 10 choices, an order lookup, a handover and ways back to the menu. 24 steps. */
export const supportChat = (measured: boolean): WhatsappFlow => {
  const stats = (value: WhatsappStep["stats"]) => (measured ? { stats: value } : {});
  return {
    key: "support_chat",
    kind: "chatbot",
    name: "Support chat",
    goal: "Answer common questions at once and bring in a person when needed.",
    state: measured ? "on" : "proposed",
    why: "Most questions to the shop are about delivery times and open orders.",
    nodes: [
      step("start", "trigger", "A shopper writes to the shop", stats({ started: 64 })),
      step("main", "menu", "Main menu", {
        ...say("Hi! This is the automated assistant of Acme.", "What can we do for you?"),
        buttons: ["Track my order", "Delivery times", "Returns", "Sizes", "Payment", "Change my order", "Is it in stock?", "Gift cards", "Opening hours", "Talk to a person"],
        ...stats({ sent: 64, replied: 58 }),
      }),
      step("order_number", "question", "Asks for the order number", say("Please send your order number. You find it in the email we sent you.")),
      step("order_email", "question", "Asks for the email address", say("Thanks. Which email address did you use for the order?")),
      step("order_lookup", "lookup", "Looks up the order", { detail: "Shows the order only when the number and the email address belong together." }),
      step("order_found", "message", "Shows the order status", say("Your order 1042 is packed and leaves tomorrow.")),
      step("order_more", "menu", "Anything else about this order?", { ...say("Can we help with anything else?"), buttons: BACK }),
      step("order_retry", "menu", "Order not found", {
        ...say("We could not find an order with this number and email address."), buttons: ["Try again", "Talk to a person"],
      }),
      step("delivery", "menu", "Delivery times", { ...say("Orders leave within 2 working days and arrive 3 to 5 days later."), buttons: BACK }),
      step("returns", "menu", "Returns", { ...say("You can send things back within 14 days."), buttons: ["Start a return", "Return rules", "Main menu"] }),
      step("return_start", "question", "Asks what to return", say("Which product do you want to return, and why?")),
      step("return_rules", "menu", "Return rules", { ...say("The product must be unused and in its own box. We pay the return within 7 days."), buttons: BACK }),
      step("sizes", "menu", "Which product?", { ...say("Which size guide do you need?"), buttons: ["Rings", "Bracelets"] }),
      step("size_rings", "menu", "Ring sizes", { ...say("Measure the inside of a ring that fits. 17 mm is size 54."), buttons: BACK }),
      step("size_bracelets", "menu", "Bracelet sizes", { ...say("Measure your wrist and add 1.5 cm."), buttons: BACK }),
      step("payment", "menu", "Ways to pay", { ...say("You can pay by card, by bank transfer or when the order arrives."), buttons: BACK }),
      step("change_order", "condition", "Is a person available now?", { detail: "Uses the opening hours of the shop." }),
      step("change_later", "message", "Leave a message", say("We are closed now. Please write what should change. We answer tomorrow from 10:00.")),
      step("stock_name", "question", "Asks for the product name", say("Which product are you looking for?")),
      step("stock_lookup", "lookup", "Looks up the stock"),
      step("gift_cards", "menu", "Gift cards", { ...say("Gift cards start at 20 euros and never run out."), buttons: BACK }),
      step("hours", "menu", "Opening hours", { ...say("We are here Monday to Saturday from 10:00 to 18:00."), buttons: BACK }),
      step("person", "handover", "A person takes over", { ...say("Thanks. A person from our team answers here."), ...stats({ handedOver: 9 }) }),
      step("done", "exit", "Finished", say("Thank you for writing to us.")),
    ],
    edges: edges([
      ["start", "main"],
      ["main", "order_number", "Track my order"], ["main", "delivery", "Delivery times"], ["main", "returns", "Returns"],
      ["main", "sizes", "Sizes"], ["main", "payment", "Payment"], ["main", "change_order", "Change my order"],
      ["main", "stock_name", "Is it in stock?"], ["main", "gift_cards", "Gift cards"], ["main", "hours", "Opening hours"],
      ["main", "person", "Talk to a person"],
      ["order_number", "order_email"], ["order_email", "order_lookup"],
      ["order_lookup", "order_found", "Found"], ["order_lookup", "order_retry", "Not found"],
      ["order_found", "order_more"], ["order_more", "main", "Main menu"], ["order_more", "done", "Finish"],
      ["order_retry", "order_number", "Try again"], ["order_retry", "person", "Talk to a person"],
      ["delivery", "main", "Main menu"], ["delivery", "done", "Finish"],
      ["returns", "return_start", "Start a return"], ["returns", "return_rules", "Return rules"], ["returns", "main", "Main menu"],
      ["return_start", "person"], ["return_rules", "main", "Main menu"], ["return_rules", "done", "Finish"],
      ["sizes", "size_rings", "Rings"], ["sizes", "size_bracelets", "Bracelets"],
      ["size_rings", "main", "Main menu"], ["size_rings", "done", "Finish"],
      ["size_bracelets", "main", "Main menu"], ["size_bracelets", "done", "Finish"],
      ["payment", "main", "Main menu"], ["payment", "done", "Finish"],
      ["change_order", "person", "Yes"], ["change_order", "change_later", "No"], ["change_later", "done"],
      ["stock_name", "stock_lookup"], ["stock_lookup", "main", "In stock"], ["stock_lookup", "person", "Not in stock"],
      ["gift_cards", "main", "Main menu"], ["gift_cards", "done", "Finish"],
      ["hours", "main", "Main menu"], ["hours", "done", "Finish"],
    ]),
    anytime: [
      { title: "The shopper writes STOP", text: ["You will not get any more messages from us. Write START to change that."] },
      { title: "The answer is not understood", text: ["Sorry, I did not get that. Please pick one of the choices, or write MENU."] },
      { title: "A person is asked for outside opening hours", text: ["We are closed now. A person answers tomorrow from 10:00."] },
    ],
    ...(measured && { stats: { started: 64, handedOver: 9, optedOut: 1 } }),
  };
};

const cashOrders = (measured: boolean): WhatsappFlow => ({
  key: "cod_confirmation",
  kind: "automation",
  name: "Confirm cash on delivery",
  goal: "Ask for a yes before a cash order is packed.",
  state: measured ? "on" : "proposed",
  why: "31 of the last 40 orders were cash on delivery.",
  nodes: [
    step("start", "trigger", "A cash on delivery order is placed"),
    step("may_send", "condition", "Agreed to WhatsApp messages?"),
    step("message_1", "message", "Please confirm your order", {
      ...say("Hi Asha, please confirm your cash on delivery order 1042."), buttons: ["Confirm", "Talk to us"], templateKey: "cod_confirm",
      ...(measured && { stats: { sent: 22, delivered: 22, read: 19, replied: 17 } }),
    }),
    step("answer", "condition", "Which answer?"),
    step("wait_1", "wait", "Wait 4 hours"),
    step("confirmed", "exit", "Order confirmed"),
    step("person", "handover", "A person takes over"),
    step("no", "exit", "No message"),
  ],
  edges: edges([
    ["start", "may_send"], ["may_send", "message_1", "Yes"], ["may_send", "no", "No"], ["message_1", "answer"],
    ["answer", "confirmed", "Confirm"], ["answer", "person", "Talk to us"], ["answer", "wait_1", "No answer"], ["wait_1", "person"],
  ]),
  ...(measured && { stats: { sent: 22, delivered: 22, read: 19, replied: 17 } }),
});

const backInStock: WhatsappFlow = {
  key: "back_in_stock",
  kind: "automation",
  name: "Back in stock",
  goal: "Tell people who asked when a product can be bought again.",
  state: "proposed",
  why: "14 people asked about a sold-out product this month.",
  nodes: [
    step("start", "trigger", "A product can be bought again"),
    step("asked", "condition", "Asked for this message?"),
    step("message_1", "message", "It is back", {
      ...say("Hi Asha, the product you asked about can be bought again."), buttons: ["View it", "No more messages"], templateKey: "back_in_stock",
    }),
    step("sent", "exit", "Finished"),
    step("no", "exit", "No message"),
  ],
  edges: edges([["start", "asked"], ["asked", "message_1", "Yes"], ["asked", "no", "No"], ["message_1", "sent"]]),
};

const template = (key: string, name: string, category: WhatsappTemplate["category"], status: WhatsappTemplate["status"], body: string[], buttons: string[], rest = {}): WhatsappTemplate =>
  ({ key, name, category, language: "en", status, body, buttons, ...rest });
const cashTemplate = (status: WhatsappTemplate["status"]) =>
  template("cod_confirm", "Confirm a cash on delivery order", "utility", status, ["Hi Asha, please confirm your cash on delivery order 1042."], ["Confirm", "Talk to us"]);

const connected: WhatsappWorkflows["connection"] = { state: "connected", live: true, number: "+00 000 000 0000", quality: "good" };

const weekly: WhatsappReport = {
  reportId: "weekly-2026-W52",
  source: "weekly",
  generatedAt: at,
  periodStart: "2026-12-14",
  periodEnd: "2026-12-20",
  status: "attention",
  headline: "64 conversations this week; 9 went to a person.",
  metrics: [
    { key: "conversations", label: "Conversations", value: 64, previous: 51, unit: "count", better: "neutral" },
    { key: "handed_over", label: "Passed to a person", value: 9, previous: 11, unit: "count", better: "neutral" },
    { key: "messages_sent", label: "Messages sent first by the shop", value: 22, previous: 18, unit: "count", better: "neutral" },
    { key: "reply_rate", label: "Replied", value: 77.3, previous: 72, unit: "percent", better: "up" },
    { key: "message_cost", label: "Message cost", value: 2.53, unit: "money", currency: "INR", better: "neutral" },
  ],
  missing: [{ label: "Orders because of a message", why: "This needs a group of people who get no message. Your shop is too new for that." }],
  priceSource: { name: "WhatsApp price list for India", url: "https://business.whatsapp.com/products/platform-pricing", effectiveFrom: "2026-10-01", readOn: "2026-12-20" },
  actions: [
    { key: "cod_reminder", flowKey: "cod_confirmation", title: "One reminder when a cash order is not confirmed", why: "5 of 22 people did not answer.", status: "suggested" },
    { key: "approve_back_in_stock", flowKey: "back_in_stock", title: "Check the message for products that are back", why: "It can only be used after your OK.", status: "needs_you" },
    { key: "delivery_answer", flowKey: "support_chat", title: "Shorter answer about delivery", why: "Many people asked a second time.", result: "Fewer people now ask twice: 3 instead of 9.", status: "done" },
  ],
};
const setup: WhatsappReport = {
  reportId: "setup-20261224",
  source: "setup",
  generatedAt: at,
  status: "good",
  headline: "Your WhatsApp is set up: 2 workflows are ready.",
  metrics: [
    { key: "flows_ready", label: "Workflows ready", value: 2, unit: "count", better: "neutral" },
    { key: "templates_ready", label: "Messages written", value: 1, unit: "count", better: "neutral" },
  ],
  actions: [{ key: "check", title: "Check the steps", why: "Nothing is switched on before your OK.", status: "needs_you" }],
};

const premium: WhatsappOverview = {
  site: { domain: "acme.example", plan: "premium" },
  report: weekly,
  workflows: {
    version: "v4-1b2c3d4e",
    state: "awaiting_approval",
    updatedAt: at,
    connection: connected,
    summary: "New: a message when a sold-out product can be bought again. Nothing else changed.",
    languages: ["English", "Hindi"],
    flows: [supportChat(true), cashOrders(true), backInStock],
    templates: [
      cashTemplate("approved"),
      template("back_in_stock", "A product is back", "marketing", "rejected", ["Hi Asha, the product you asked about can be bought again."], ["View it", "No more messages"],
        { reason: "WhatsApp asked for the name of the shop in the text. We are changing that." }),
    ],
  },
  approval: { version: "v3-8f1c2a90", approvedAt: at - 9 * day },
  requests: [
    { id: "preview-a" as WhatsappOverview["requests"][number]["id"], kind: "wording", flowKey: "support_chat", nodeId: "main", version: "v3-8f1c2a90", message: "Please greet people in Hindi as well.", createdAt: at - day, status: "open" },
    { id: "preview-b" as WhatsappOverview["requests"][number]["id"], kind: "timing", flowKey: "cod_confirmation", version: "v2-0a0b0c0d", message: "Can the first message wait a few minutes?", createdAt: at - 12 * day, status: "planned", reply: "The next version waits 10 minutes.", answeredAt: at - 11 * day },
  ],
};
const workflows = premium.workflows!;
const running: WhatsappOverview = {
  ...premium,
  workflows: { ...workflows, state: "live", flows: workflows.flows.slice(0, 2), templates: workflows.templates.slice(0, 1) },
  approval: { version: workflows.version, approvedAt: at - 2 * day },
};
const withConnection = (overview: WhatsappOverview, connection: WhatsappWorkflows["connection"], change: Partial<WhatsappWorkflows> = {}): WhatsappOverview =>
  ({ ...overview, workflows: { ...overview.workflows!, connection, ...change } });
const halted = (reason: string) => running.workflows!.flows.map((flow) => ({ ...flow, state: "paused" as const, stateReason: reason }));

const oneTime: WhatsappOverview = {
  site: { domain: "acme.example", plan: "one-time" },
  report: setup,
  workflows: {
    version: "v1-5e6f7a8b",
    state: "awaiting_approval",
    updatedAt: at,
    connection: { state: "connected", live: false, number: "+00 000 000 0000" },
    summary: "A support chat, and a question before a cash order is packed.",
    languages: ["English"],
    flows: [supportChat(false), cashOrders(false)],
    templates: [cashTemplate("pending")],
  },
  approval: null,
  requests: [],
};
const notConnected: WhatsappOverview = {
  ...withConnection(oneTime, {
    state: "not_connected",
    live: false,
    needs: ["A phone number that is not used in the WhatsApp app", "Your company’s registration document", "A payment card in your WhatsApp account"],
  }, { templates: [cashTemplate("not_submitted")] }),
  report: {
    ...setup,
    status: "attention",
    headline: "Your WhatsApp workflows are ready and wait for a WhatsApp number.",
    missing: [{ label: "Conversations", why: "No WhatsApp number is connected yet." }],
    actions: [{ key: "connect_number", title: "Connect a WhatsApp number", why: "Nothing can be sent or answered before that.", status: "needs_you" }],
  },
};

const samples: Record<string, WhatsappState> = {
  premium: { status: "ready", overview: premium },
  "one-time": { status: "ready", overview: oneTime },
  "not-connected": { status: "ready", overview: notConnected },
  empty: { status: "ready", overview: null },
  loading: { status: "loading" },
  error: { status: "error" },
  // The other states of the line at the top.
  on: { status: "ready", overview: running },
  "not-connected-approved": { status: "ready", overview: { ...notConnected, approval: { version: "v1-5e6f7a8b", approvedAt: at } } },
  approved: { status: "ready", overview: { ...oneTime, approval: { version: "v1-5e6f7a8b", approvedAt: at } } },
  paused: { status: "ready", overview: withConnection(running, connected, { state: "paused", flows: halted("Stopped on your request.") }) },
  problem: {
    status: "ready",
    overview: withConnection(running, { state: "problem", live: false, number: "+00 000 000 0000", reason: "WhatsApp no longer accepts our access. We are renewing it.", needs: ["A new access key from your WhatsApp account"] },
      { state: "paused", flows: halted("Stopped until the number works again.") }),
  },
};
export const whatsappSampleNames = Object.keys(samples);

export function getWhatsappSample(name: string | null): WhatsappState {
  return samples[name ?? ""] ?? samples.premium;
}
