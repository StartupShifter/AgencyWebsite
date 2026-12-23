import type { PinterestFlow, PinterestOverview, PinterestPin, PinterestReport, PinterestState, PinterestStep, PinterestWorkflows } from "@/lib/pinterest-report";

/** Sample Pins for /dashboard/preview?view=pinterest&pinterest=<name>, in the shape of agents/pinterest_contract/examples. */
const day = 24 * 60 * 60 * 1000;
/** Always today, because news older than two days is shown as a problem. Whole days, so server and browser agree. */
const at = Math.floor(Date.now() / day) * day;
const date = (daysAgo: number) => new Date(at - daysAgo * day).toISOString().slice(0, 10);

type Links = [from: string, to: string, label?: string][];
const edges = (links: Links) => links.map(([from, to, label]) => ({ from, to, ...(label && { label }) }));
const counted = (value: number | undefined, label: string) => (value === undefined ? {} : { count: { value, label } });

type Amounts = { products?: number; made?: number; leftOut?: number; published?: number };
/** Both plans run the same steps. */
function showcase(state: PinterestFlow["state"], amounts: Amounts = {}, stats?: PinterestStep["stats"]): PinterestFlow {
  const nodes: PinterestStep[] = [
    { id: "start", type: "trigger", title: "Product chosen", ...counted(amounts.products, "products") },
    { id: "make", type: "make", title: "Picture and text made", ...counted(amounts.made, "Pins") },
    { id: "checks", type: "condition", title: "Passes every check?", detail: "Stock, price, link, picture, duplicates" },
    { id: "left_out", type: "exit", title: "Left out for now", ...counted(amounts.leftOut, "Pins") },
    { id: "yes", type: "approval", title: "You say yes" },
    { id: "day", type: "wait", title: "Waits for its day", detail: "At most one Pin a day" },
    { id: "again", type: "condition", title: "Still correct on the day?", detail: "Checked again just before it goes out" },
    { id: "held", type: "exit", title: "Held back" },
    { id: "publish", type: "publish", title: "Published on Pinterest", ...counted(amounts.published, "Pins") },
    { id: "results", type: "results", title: "Results come in", detail: "Pinterest needs a few days", ...(stats && { stats }) },
    { id: "worth", type: "condition", title: "Do people react?", detail: "Judged after 30 days or more" },
    { id: "keep", type: "exit", title: "Stays up" },
    { id: "fresh", type: "exit", title: "Gets a new picture or stops" },
  ];
  return {
    key: "product_showcase",
    name: "Your products",
    goal: "Give every product that suits Pinterest its own Pin.",
    state,
    why: "Eight products are in stock with a good photo.",
    nodes,
    edges: edges([
      ["start", "make"], ["make", "checks"], ["checks", "left_out", "No"], ["checks", "yes", "Yes"], ["yes", "day"], ["day", "again"],
      ["again", "held", "No"], ["again", "publish", "Yes"],
      ["publish", "results"], ["results", "worth"], ["worth", "keep", "Yes"], ["worth", "fresh", "No"],
    ]),
    ...(stats && { stats }),
  };
}

const products: [name: string, board: string, about: string][] = [
  ["Rust linen dog bandana", "matching_sets", "Soft rust linen that ties once and stays put on a walk."],
  ["Rust linen owner shirt", "matching_sets", "A loose linen shirt in the same rust as the dog bandana."],
  ["Checked winter dog coat", "matching_sets", "Warm checked wool with a belly strap that opens at the side."],
  ["Checked winter scarf", "matching_sets", "A long scarf cut from the same wool as the winter dog coat."],
  ["Indigo cat bow tie", "festive", "A small indigo bow that clips to any cat collar and opens under pull."],
  ["Marigold festive dog kurta", "festive", "A light cotton kurta for dogs, with room at the shoulders."],
];
const id = (index: number) => (index + 1).toString(16).padStart(24, "0");
function pin(index: number, flowKey: string, plannedAt: number, extra: Partial<PinterestPin> & Pick<PinterestPin, "state">): PinterestPin {
  const [product, boardKey, about] = products[index % products.length];
  return {
    id: id(index),
    flowKey,
    boardKey,
    product,
    title: `${product} for easy matching days`,
    description: `${about} See sizes and colours in the shop.`,
    altText: `Photo of the ${product.toLowerCase()} on a plain background.`,
    link: `https://acme.com/product/${product.toLowerCase().replaceAll(" ", "-")}?utm_source=pinterest&utm_medium=organic_social&utm_campaign=${flowKey}&utm_content=${id(index)}`,
    imageUrl: `https://pinterest.acme.com/v1/pictures/${(index + 1).toString(16).padStart(64, "0")}.jpg`,
    plannedAt,
    ...extra,
  };
}
const published = (index: number, daysAgo: number, stats?: PinterestPin["stats"]) => pin(index, "product_showcase", at - daysAgo * day, {
  state: "published", publishedAt: at - daysAgo * day, url: `https://www.pinterest.com/pin/${813744226420795884 + index}/`, ...(stats && { stats }),
});

const boards = (created: boolean): PinterestWorkflows["boards"] => [
  { key: "matching_sets", name: "Matching dog and owner outfits", description: "Matching outfits for dogs and their people, from Acme.", state: created ? "created" : "planned", pins: 4 },
  { key: "festive", name: "Festive outfits for pets", description: "Festive clothes for dogs and cats, from Acme.", state: "planned", pins: 2 },
];
const calendar = (flowKey?: string): PinterestWorkflows["calendar"] => [
  { key: "holi", title: "Holi", from: "2027-01-25", to: "2027-03-20", date: "2027-03-22", pins: 1, ...(flowKey && { flowKey }), note: "Keep colour powder away from pets: these Pins show clothes only." },
  { key: "monsoon", title: "Monsoon walks", from: "2027-05-10", to: "2027-07-31", pins: 3 },
];

const premiumPins: PinterestPin[] = [
  published(0, 4, { impressions: 920, saves: 16, clicks: 11, visits: 9, orders: 1 }),
  published(1, 2, { impressions: 620, saves: 11, clicks: 8, visits: 7, orders: 0 }),
  pin(2, "product_showcase", at, { state: "scheduled" }),
  pin(3, "product_showcase", at + 2 * day, { state: "scheduled" }),
  pin(4, "product_showcase", at + 4 * day, { state: "held", stateReason: "Sold out. It goes out when the product is back." }),
  pin(5, "season_holi", at + 34 * day, { state: "draft" }),
];
const premiumWorkflows: PinterestWorkflows = {
  version: "v3-8f1c2a90",
  state: "awaiting_approval",
  updatedAt: at,
  connection: { state: "expires_soon", account: "acmepets", checkedAt: at, expiresAt: at + 9 * day },
  publishing: { on: true },
  summary: "New: a set of Pins for Holi. People start looking for it about six weeks before.",
  suggestion: { key: "season_holi", title: "Add Pins for Holi", why: "Holi is on 22 March 2027 and five of your products suit it.", flowKey: "season_holi" },
  totals: { live: 2, scheduled: 2, waiting: 1, impressions: 1540, saves: 27, clicks: 19, visits: 16, orders: 1, revenue: 2400, currency: "INR", resultsUntil: date(3) },
  flows: [
    showcase("on", { products: 8, made: 8, leftOut: 1, published: 2 }, { impressions: 1540, saves: 27, clicks: 19, visits: 16, orders: 1 }),
    { ...showcase("proposed"), key: "season_holi", name: "Holi", goal: "Be there when people start looking for Holi ideas.", why: "Five of your products suit it." },
  ],
  boards: boards(true),
  calendar: calendar("season_holi"),
  pins: premiumPins,
};

const weekly: PinterestReport = {
  reportId: "weekly-2026-W52",
  source: "weekly",
  generatedAt: at,
  periodStart: date(10),
  periodEnd: date(4),
  status: "attention",
  headline: "2 Pins are live and were shown 1,540 times. One idea waits for your yes.",
  metrics: [
    { key: "impressions", label: "Times shown", value: 1540, previous: 1100, unit: "count", better: "up" },
    { key: "saves", label: "Saves", value: 27, previous: 19, unit: "count", better: "up" },
    { key: "clicks", label: "Clicks to your shop", value: 19, previous: 22, unit: "count", better: "up" },
    { key: "orders", label: "Orders after a visit from a Pin", value: 1, previous: 0, unit: "count", better: "up" },
  ],
  actions: [
    { key: "season_holi", flowKey: "season_holi", title: "Add Pins for Holi", why: "Five of your products suit it.", status: "needs_you" },
    { key: "sold_out", pinId: id(4), title: "Indigo cat bow tie is on hold", why: "It is sold out. The Pin waits until it is back.", status: "done" },
  ],
};
const requestId = (name: string) => name as PinterestOverview["requests"][number]["id"];
const premium: PinterestOverview = {
  site: { domain: "acme.com", plan: "premium" },
  report: weekly,
  workflows: premiumWorkflows,
  approval: { version: "v2-1a2b3c4d", approvedAt: at - 20 * day },
  requests: [
    { id: requestId("r3"), kind: "remove_pin", flowKey: "product_showcase", pinId: id(4), version: "v3-8f1c2a90", message: "Please leave the cat bow tie out.", createdAt: at - day, status: "open" },
    { id: requestId("r2"), kind: "wording", flowKey: "product_showcase", pinId: id(0), version: "v1-0c7d11aa", message: "Can the text mention that it is washable?", createdAt: at - 24 * day, status: "done", reply: "Your product page does not say so yet. Add it there and we use it.", answeredAt: at - 23 * day },
    { id: requestId("r1"), kind: "fewer_pins", version: "v1-0c7d11aa", message: "One Pin a day is enough for us.", createdAt: at - 26 * day, status: "planned", reply: "At most one Pin goes out a day.", answeredAt: at - 25 * day },
  ],
};

function without<T extends object, K extends keyof T>(value: T, ...keys: K[]) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key as K))) as Omit<T, K>;
}
const noShopCount = "Your shop does not count visits from Pinterest yet.";
/** Everything approved and going out, with a shop that cannot count visits. */
const live: PinterestOverview = {
  ...premium,
  report: { ...weekly, status: "good", headline: "2 Pins are live and were shown 1,540 times.", metrics: weekly.metrics.slice(0, 3), actions: weekly.actions.slice(1) },
  workflows: {
    ...without(premiumWorkflows, "suggestion", "summary"),
    state: "live",
    connection: { state: "connected", account: "acmepets", checkedAt: at, expiresAt: at + 40 * day },
    totals: { live: 2, scheduled: 3, waiting: 0, impressions: 1540, saves: 27, clicks: 19, resultsUntil: date(3) },
    missing: [{ what: "visits", why: noShopCount }, { what: "orders", why: noShopCount }, { what: "revenue", why: noShopCount }],
    flows: premiumWorkflows.flows.map(flow => ({ ...flow, state: "on" })),
    pins: premiumPins.map(({ stats, ...item }) => ({
      ...item,
      ...(item.state === "draft" && { state: "scheduled" as const }),
      ...(stats && { stats: { impressions: stats.impressions, saves: stats.saves, clicks: stats.clicks } }),
    })),
  },
  approval: { version: premiumWorkflows.version, approvedAt: at - day },
};
/** The login ended: nothing goes out and nothing can be measured. */
const expired: PinterestOverview = {
  ...live,
  report: { ...weekly, status: "action", headline: "Pinterest has to be connected again before new Pins can go out.", metrics: [], actions: [] },
  workflows: {
    ...live.workflows!,
    state: "approved",
    connection: { state: "expired", account: "acmepets", checkedAt: at, expiresAt: at - 2 * day },
    publishing: { on: false, reason: "The connection to Pinterest has ended." },
    totals: { live: 2, scheduled: 3, waiting: 0 },
    missing: (["impressions", "saves", "clicks", "visits", "orders", "revenue"] as const).map(what => ({ what, why: "Pinterest has to be connected again first." })),
    pins: live.workflows!.pins.map(item => without(item, "stats")),
  },
};
const paused: PinterestOverview = {
  ...live,
  workflows: { ...live.workflows!, state: "paused", publishing: { on: false, reason: "Paused because your shop is closed for the holidays." } },
};
const busyStates: PinterestPin["state"][] = ["published", "published", "scheduled", "scheduled", "draft", "held", "failed", "removed"];
/** As many Pins as one document may hold, with long texts and a few that have no picture. */
const busy: PinterestOverview = {
  ...premium,
  workflows: {
    ...premiumWorkflows,
    pins: Array.from({ length: 120 }, (_, index) => {
      const state = busyStates[index % busyStates.length];
      const item = pin(index, "product_showcase", at + (index - 40) * day, {
        state,
        ...(state === "held" && { stateReason: "The photo is smaller than Pinterest needs. A larger one in your shop solves it." }),
        ...(state === "failed" && { stateReason: "Pinterest did not accept this picture." }),
        ...(state === "published" && { publishedAt: at - (index + 1) * day, stats: { impressions: 1000 - index * 7, saves: index % 9 } }),
        description: "Made in small batches from fabric that is left over from the owner collection, so every set matches. ".repeat(7).trim(),
      });
      if (index % 15 === 5) delete item.imageUrl;
      return item;
    }),
    totals: { ...premiumWorkflows.totals, live: 30, scheduled: 30, waiting: 15, impressions: 1284300, saves: 20411, revenue: 1249500 },
  },
};

const oneTimePins = products.map((_, index) => pin(index, "product_showcase", at + (index + 3) * 2 * day, { state: "draft" }));
const setup: PinterestReport = {
  reportId: "setup-v1-0c7d11aa",
  source: "setup",
  generatedAt: at,
  status: "action",
  headline: "6 Pins and 2 boards are ready for you to look at.",
  metrics: [
    { key: "pins_ready", label: "Pins ready", value: 6, unit: "count", better: "neutral" },
    { key: "boards_ready", label: "Boards ready", value: 2, unit: "count", better: "neutral" },
  ],
  actions: [
    { key: "approve", title: "Look at your Pins", why: "Nothing goes out before you say yes.", status: "needs_you" },
    { key: "connect", title: "Connect Pinterest", why: "We need access to your Pinterest account to publish.", status: "needs_you" },
  ],
};
const oneTime: PinterestOverview = {
  site: { domain: "acme.com", plan: "one-time" },
  report: setup,
  workflows: {
    version: "v1-0c7d11aa",
    state: "awaiting_approval",
    updatedAt: at,
    connection: { state: "needs_connection" },
    publishing: { on: false, reason: "Pinterest needs to be connected." },
    summary: "The first set of Pins from your own products.",
    totals: { live: 0, scheduled: 0, waiting: 6 },
    missing: (["impressions", "saves", "clicks", "visits", "orders", "revenue"] as const).map(what => ({ what, why: "Pinterest is not connected yet." })),
    flows: [showcase("proposed", { products: 6, made: 6 })],
    boards: boards(false),
    calendar: calendar(),
    pins: oneTimePins,
  },
  approval: null,
  requests: [],
};

/** The same shop later: approved, connected and with results, still without a comparison or a suggestion. */
const oneTimeLive: PinterestOverview = {
  ...oneTime,
  report: null,
  workflows: { ...live.workflows!, version: "v1-0c7d11aa" },
  approval: { version: "v1-0c7d11aa", approvedAt: at - 12 * day },
};

/** The agent said "live" five days ago and has been silent since. */
const stale: PinterestOverview = { ...live, workflows: { ...live.workflows!, updatedAt: at - 5 * day }, approval: { ...live.approval!, approvedAt: at - 6 * day } };

const samples: Record<string, PinterestState> = {
  premium: { status: "ready", overview: premium },
  live: { status: "ready", overview: live },
  paused: { status: "ready", overview: paused },
  expired: { status: "ready", overview: expired },
  stale: { status: "ready", overview: stale },
  busy: { status: "ready", overview: busy },
  "one-time": { status: "ready", overview: oneTime },
  "one-time-live": { status: "ready", overview: oneTimeLive },
  empty: { status: "ready", overview: null },
  loading: { status: "loading" },
  error: { status: "error" },
};

export function getPinterestSample(name: string | null): PinterestState {
  return samples[name ?? ""] ?? samples.premium;
}
