import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Content } from "@/context/content";
import { formatMetric, getMetricChange } from "./seo-report";

export type WhatsappOverview = NonNullable<FunctionReturnType<typeof api.whatsapp.getMine>>;
export type WhatsappReport = NonNullable<WhatsappOverview["report"]>;
export type WhatsappMetric = WhatsappReport["metrics"][number];
export type WhatsappAction = WhatsappReport["actions"][number];
export type WhatsappWorkflows = NonNullable<WhatsappOverview["workflows"]>;
export type WhatsappFlow = WhatsappWorkflows["flows"][number];
export type WhatsappStep = WhatsappFlow["nodes"][number];
export type WhatsappTemplate = WhatsappWorkflows["templates"][number];
export type WhatsappRequest = WhatsappOverview["requests"][number];
export type WhatsappChange = Pick<WhatsappRequest, "kind" | "flowKey" | "nodeId" | "version" | "message">;
export type WhatsappState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; overview: WhatsappOverview | null };

type WhatsappCopy = Content["dashboard"]["whatsapp"];
type ChangeCopy = Content["dashboard"]["seo"]["change"];
export type WhatsappStatus = "not_connected" | "pending" | "problem" | "paused" | "waiting" | "on" | "approved" | "off";

/** The same limits as convex/whatsapp.ts and convex/emailValidators.ts. */
export const MAX_OPEN_REQUESTS = 10;
export const MAX_MESSAGE = 1000;

const actionOrder = { needs_you: 0, testing: 1, suggested: 2, done: 3 };

/** Suggestions and trials belong to the monthly plan; a one-time client only sees what was set up and what we need. */
export function visibleActions(actions: WhatsappAction[], plan: WhatsappOverview["site"]["plan"]) {
  return actions
    .filter(({ status }) => plan === "premium" || (status !== "suggested" && status !== "testing"))
    .sort((a, b) => actionOrder[a.status] - actionOrder[b.status]);
}

/** An approval counts only for the exact version it names. */
export function getWhatsappApproval({ workflows, approval }: Pick<WhatsappOverview, "workflows" | "approval">) {
  const approvedAt = workflows && approval?.version === workflows.version ? approval.approvedAt : null;
  const waiting = Boolean(workflows) && approvedAt === null &&
    (workflows!.state === "awaiting_approval" || workflows!.flows.some(flow => flow.state === "proposed"));
  return { approvedAt, waiting };
}

/** Nothing counts as running unless the number is connected, real messages are on, and the whole is not paused. */
const isLive = ({ connection, state }: WhatsappWorkflows) => connection.state === "connected" && connection.live && state !== "paused";

/** The one line at the top. What holds WhatsApp back comes first, so "on" is only said when nothing does. */
export function getWhatsappStatus(overview: Pick<WhatsappOverview, "workflows" | "approval">): WhatsappStatus {
  const workflows = overview.workflows!;
  const { connection } = workflows;
  if (connection.state !== "connected") return connection.state;
  if (workflows.state === "paused") return "paused";
  const { approvedAt, waiting } = getWhatsappApproval(overview);
  if (waiting) return "waiting";
  if (isRunning(workflows)) return "on";
  return approvedAt !== null || workflows.state === "approved" ? "approved" : "off";
}
export const isRunning = (workflows: WhatsappWorkflows) => isLive(workflows) && workflows.flows.some(flow => flow.state === "on");

/** The agent keeps "proposed" until its next run, so an approval given here shows at once. */
export function whatsappFlowState(flow: WhatsappFlow, workflows: WhatsappWorkflows, approved: boolean) {
  if (flow.state === "proposed" && approved) return "approved";
  if (flow.state === "on" && !isLive(workflows)) return workflows.state === "paused" ? "paused" : "off";
  return flow.state;
}

/** Without a number nothing can have been measured, so only what was prepared is shown. */
export function visibleMetrics({ report, workflows }: Pick<WhatsappOverview, "report" | "workflows">) {
  const metrics = report?.metrics ?? [];
  return workflows?.connection.state === "not_connected"
    ? metrics.filter(({ key }) => key === "flows_ready" || key === "templates_ready")
    : metrics;
}

export function formatWhatsappMetric({ value, unit, currency }: Pick<WhatsappMetric, "value" | "unit" | "currency">, locale: string) {
  if (unit !== "money") return formatMetric({ value, unit }, locale);
  return new Intl.NumberFormat(locale, {
    ...(currency && { style: "currency", currency }),
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
}

/** The change since the period before, for weekly reports only: a setup has nothing to compare with. */
export function getWhatsappMetricChange(metric: WhatsappMetric, source: WhatsappReport["source"], copy: ChangeCopy, locale: string) {
  if (source === "setup") return null;
  const { value, previous, better, unit } = metric;
  // A small sum has no useful percentage, and a bare number would lose its currency.
  if (unit === "money" && (previous === undefined || previous < 10)) return null;
  return getMetricChange({ key: "clicks", label: "", value, previous, better, unit: unit === "money" ? "count" : unit }, copy, locale);
}

const STAT_ORDER = ["started", "sent", "delivered", "read", "replied", "clicked", "orders", "handedOver", "optedOut", "failed"] as const;
/** A card has room for the numbers that say most; the step's own page shows all of them. */
const CARD_STATS: readonly (typeof STAT_ORDER)[number][] = ["started", "sent", "read", "replied", "orders", "handedOver"];

/** Only numbers that were measured, or null when there are none. */
export function formatWhatsappStats(stats: WhatsappStep["stats"], copy: WhatsappCopy["stats"], locale: string, all = false) {
  if (!stats) return null;
  const number = new Intl.NumberFormat(locale);
  return STAT_ORDER
    .flatMap(key => (stats[key] === undefined || (!all && !CARD_STATS.includes(key)) ? [] : [copy[key].replace("{count}", number.format(stats[key]))]))
    .join(" · ") || null;
}

/** "en_US" in the reader's language, or the code itself when the browser does not know it. */
export function languageName(code: string, locale: string) {
  return new Intl.DisplayNames(locale, { type: "language", fallback: "code" }).of(code.replace("_", "-")) ?? code;
}
