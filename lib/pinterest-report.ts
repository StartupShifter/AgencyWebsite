import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Content } from "@/context/content";
import { formatEmailMetric, getEmailMetricChange } from "./email-report";

export type PinterestOverview = NonNullable<FunctionReturnType<typeof api.pinterest.getMine>>;
export type PinterestReport = NonNullable<PinterestOverview["report"]>;
export type PinterestMetric = PinterestReport["metrics"][number];
export type PinterestAction = PinterestReport["actions"][number];
export type PinterestWorkflows = NonNullable<PinterestOverview["workflows"]>;
export type PinterestFlow = PinterestWorkflows["flows"][number];
export type PinterestStep = PinterestFlow["nodes"][number];
export type PinterestPin = PinterestWorkflows["pins"][number];
export type PinterestRequest = PinterestOverview["requests"][number];
export type PinterestChange = Pick<PinterestRequest, "kind" | "flowKey" | "pinId" | "message">;
export type PinterestState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; overview: PinterestOverview | null };

type PinterestCopy = Content["dashboard"]["pinterest"];
type ChangeCopy = Content["dashboard"]["seo"]["change"];

/** An approval counts only for the exact version it names. */
export function getPinApproval({ workflows, approval }: Pick<PinterestOverview, "workflows" | "approval">) {
  const approvedAt = workflows && approval?.version === workflows.version ? approval.approvedAt : null;
  const waiting = workflows !== null && approvedAt === null && (
    workflows.state === "awaiting_approval" ||
    workflows.flows.some(flow => flow.state === "proposed") ||
    workflows.pins.some(pin => pin.state === "draft")
  );
  return { approvedAt, waiting };
}

/** The agent keeps "proposed" and "draft" until its next run, so an approval given here shows at once. */
export const pinFlowState = (flow: Pick<PinterestFlow, "state">, approved: boolean) => (flow.state === "proposed" && approved ? "approved" : flow.state);
export type PinState = PinterestPin["state"] | "approved";
export const pinState = (pin: Pick<PinterestPin, "state">, approved: boolean): PinState => (pin.state === "draft" && approved ? "approved" : pin.state);
export const PIN_STATES: PinState[] = ["draft", "approved", "held", "failed", "scheduled", "published", "removed"];

type StatusKey = keyof PinterestCopy["status"];
/** The agent sends its document at least once a day. After two days without one, "going out" is no longer known. */
export const STALE_AFTER = 48 * 60 * 60 * 1000;
/**
 * What is really happening, in one line. Something that stops the Pins always comes first, and nothing is
 * called "going out" unless the agent said so recently. `reason` is the agent's own explanation.
 */
export function getPinStatus(overview: Pick<PinterestOverview, "approval"> & { workflows: PinterestWorkflows }, now: number) {
  const { state, connection, publishing, updatedAt } = overview.workflows;
  const { approvedAt, waiting } = getPinApproval(overview);
  const status = (tone: "good" | "waiting" | "problem", key: StatusKey, reason?: string) => ({ tone, key, reason });
  const moving = (tone: "good" | "waiting", key: "live" | "earlier" | "approved") => (now - updatedAt > STALE_AFTER ? status("problem", "stale") : status(tone, key));
  if (connection.state === "needs_connection" || connection.state === "refused") return status("problem", connection.state);
  if (connection.state === "expired" || (connection.expiresAt !== undefined && connection.expiresAt <= now)) return status("problem", "expired");
  if (state === "paused") return status("problem", "paused", publishing.reason);
  if (waiting && !overview.approval) return status("waiting", "first");
  // Until its next run the agent still says that the yes is missing, so its reason is out of date.
  if (approvedAt !== null && state === "awaiting_approval") return moving("waiting", "approved");
  if (!publishing.on) return status("waiting", "held", publishing.reason);
  if (waiting) return moving("good", "earlier");
  return state === "live" ? moving("good", "live") : approvedAt === null ? status("waiting", "held") : moving("waiting", "approved");
}

const NUMBERS = ["impressions", "saves", "clicks", "visits", "orders", "revenue"] as const;
export type NumberKey = (typeof NUMBERS)[number];

export function formatAmount(key: NumberKey, value: number, currency: string | undefined, locale: string) {
  return formatEmailMetric({ key: "orders", label: "", better: "up", value, unit: key === "revenue" ? "money" : "count", currency }, locale);
}

/** Every number is either measured or missing with a reason. A missing one is never shown as 0. */
export function getNumbers({ totals, missing = [] }: Pick<PinterestWorkflows, "totals" | "missing">) {
  return NUMBERS.map(key => ({
    key,
    value: totals[key] ?? null,
    why: totals[key] === undefined ? (missing.find(({ what }) => what === key)?.why ?? null) : null,
  }));
}

/** Only numbers that were measured, or null when there are none. */
export function formatPinStats(stats: PinterestStep["stats"], copy: PinterestCopy["stats"], locale: string) {
  if (!stats) return null;
  const number = new Intl.NumberFormat(locale);
  return (["impressions", "saves", "clicks", "orders"] as const)
    .flatMap(key => (stats[key] === undefined ? [] : [copy[key].replace("{count}", number.format(stats[key]))]))
    .join(" · ") || null;
}

export function getPinMetricChange(metric: PinterestMetric, source: PinterestReport["source"], copy: ChangeCopy, locale: string) {
  return getEmailMetricChange({ ...metric, key: "orders" }, source, copy, locale);
}

/** A calendar day such as 2027-03-22, whatever time zone the reader is in. */
export function formatDay(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(day));
}
export function formatDays(from: string, to: string, locale: string) {
  const [start, end] = [from, to].sort().map(day => new Date(day));
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    // Servers and browsers disagree about the kind of space around the dash.
    .formatRange(start, end).replace(/[\u2009\u202f]/g, " ");
}

/** The product page without the tags that count a visit from Pinterest, so looking at it here is not counted. */
export function cleanLink(link: string) {
  const url = new URL(link);
  for (const key of [...url.searchParams.keys()]) if (key.startsWith("utm_")) url.searchParams.delete(key);
  return url.toString();
}
