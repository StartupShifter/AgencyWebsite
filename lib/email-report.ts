import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Content } from "@/context/content";
import { formatMetric, getMetricChange } from "./seo-report";

export type EmailOverview = NonNullable<FunctionReturnType<typeof api.email.getMine>>;
export type EmailReport = NonNullable<EmailOverview["report"]>;
export type EmailMetric = EmailReport["metrics"][number];
export type EmailAction = EmailReport["actions"][number];
export type EmailWorkflows = NonNullable<EmailOverview["workflows"]>;
export type EmailFlow = EmailWorkflows["flows"][number];
export type EmailStep = EmailFlow["nodes"][number];
export type EmailRequest = EmailOverview["requests"][number];
export type EmailChange = Pick<EmailRequest, "kind" | "flowKey" | "nodeId" | "message">;
export type EmailState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; overview: EmailOverview | null };

type EmailCopy = Content["dashboard"]["email"];
type ChangeCopy = Content["dashboard"]["seo"]["change"];

/** The same limit as convex/email.ts. */
export const MAX_OPEN_REQUESTS = 10;
export const MAX_MESSAGE = 1000;

const actionOrder = { needs_you: 0, testing: 1, suggested: 2, done: 3 };

export function sortActions(actions: EmailAction[]) {
  return [...actions].sort((a, b) => actionOrder[a.status] - actionOrder[b.status]);
}

/** An approval counts only for the exact version it names. */
export function getApproval({ workflows, approval }: Pick<EmailOverview, "workflows" | "approval">) {
  const approvedAt = workflows && approval?.version === workflows.version ? approval.approvedAt : null;
  const waiting = Boolean(workflows) && approvedAt === null &&
    (workflows!.state === "awaiting_approval" || workflows!.flows.some(flow => flow.state === "proposed"));
  return { approvedAt, waiting };
}

/** The agent keeps "proposed" until its next run, so an approval given here shows at once. */
export function flowState(flow: EmailFlow, approved: boolean) {
  return flow.state === "proposed" && approved ? "approved" : flow.state;
}

export function formatEmailMetric({ value, unit, currency }: EmailMetric, locale: string) {
  if (unit !== "money") return formatMetric({ value, unit }, locale);
  return new Intl.NumberFormat(locale, {
    ...(currency && { style: "currency", currency }),
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
}

/** The change since the period before, for weekly reports only: a setup has nothing to compare with. */
export function getEmailMetricChange(metric: EmailMetric, source: EmailReport["source"], copy: ChangeCopy, locale: string) {
  if (source === "setup") return null;
  const { value, previous, better, unit } = metric;
  // A small sum has no useful percentage, and a bare number would lose its currency.
  if (unit === "money" && (previous === undefined || previous < 10)) return null;
  return getMetricChange({ key: "clicks", label: "", value, previous, better, unit: unit === "money" ? "count" : unit }, copy, locale);
}

/** Only numbers that were measured, or null when there are none. */
export function formatStats(stats: EmailStep["stats"], copy: EmailCopy["stats"], locale: string) {
  if (!stats) return null;
  const number = new Intl.NumberFormat(locale);
  return ([[copy.sent, stats.sent], [copy.clicked, stats.clicked], [copy.orders, stats.orders]] as const)
    .filter((entry): entry is [string, number] => entry[1] !== undefined)
    .map(([template, value]) => template.replace("{count}", number.format(value)))
    .join(" · ");
}
