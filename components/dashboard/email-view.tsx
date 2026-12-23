"use client";

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, CircleAlert, CircleCheck, Mail, MessageSquare } from "lucide-react";
import { EmailGraph, EmailGraphLegend, EmailGraphList, StepIcon } from "@/components/email-graph";
import { LoadingRegion, SkeletonBlock } from "@/components/skeletons/loading";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/context/i18n-context";
import {
  MAX_MESSAGE,
  MAX_OPEN_REQUESTS,
  flowState,
  formatEmailMetric,
  formatStats,
  getApproval,
  getEmailMetricChange,
  sortActions,
  type EmailAction,
  type EmailFlow,
  type EmailOverview,
  type EmailReport,
  type EmailRequest,
  type EmailState,
  type EmailStep,
  type EmailWorkflows,
} from "@/lib/email-report";
import { fill, formatSeoDate } from "@/lib/seo-report";
import { ViewHeading } from "./dashboard-details";
import { panelClass } from "./dashboard-overview";
import { ReportText, headingClass, mutedClass, statusStyles, toneStyles } from "./seo-view";
import type { EmailControls } from "./use-email";

const ACTION_ROWS = 6;
const REQUEST_ROWS = 6;
export const stateStyles = {
  on: "bg-[var(--workspace-tint)] text-[var(--commerce-deep)]",
  approved: "bg-[var(--workspace-tint)] text-[var(--commerce-deep)]",
  off: "bg-[var(--workspace-soft)] text-[var(--workspace-muted)]",
  paused: "bg-red-50 text-red-800",
  proposed: "bg-[var(--workspace-warning-surface)] text-[var(--workspace-warning)]",
};
export const requestStyles: Record<EmailRequest["status"], string> = {
  open: stateStyles.proposed,
  planned: stateStyles.off,
  done: stateStyles.on,
  declined: stateStyles.off,
};
export const actionStyles: Record<EmailAction["status"], string> = {
  needs_you: stateStyles.proposed,
  testing: stateStyles.off,
  suggested: stateStyles.off,
  done: stateStyles.on,
};

export function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-medium leading-tight ${className}`}>{children}</span>;
}

/** What the open dialog is about: a whole flow, or one of its steps. */
type Target = { flow: EmailFlow; step: EmailStep | null };

export function EmailView({ state, approve, requestChange }: EmailControls) {
  const { content } = useI18n();
  const copy = content.dashboard.email;
  return (
    <>
      <ViewHeading title={copy.title} description={copy.description} />
      {state.status === "loading" ? (
        <EmailSkeleton label={copy.loading} />
      ) : state.status === "error" || !state.overview ? (
        <section
          role={state.status === "error" ? "alert" : undefined}
          className={`${panelClass} flex flex-col items-center py-16 text-center`}
        >
          <span className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-[var(--workspace-tint)] text-[var(--workspace-muted)]">
            <Mail size={27} aria-hidden="true" />
          </span>
          <p className="max-w-sm text-sm leading-relaxed text-[var(--workspace-muted)]">
            {state.status === "error" ? copy.error : copy.empty}
          </p>
        </section>
      ) : (
        <EmailPanels overview={state.overview} approve={approve} requestChange={requestChange} />
      )}
    </>
  );
}

function EmailPanels({ overview, approve, requestChange }: { overview: EmailOverview } & Omit<EmailControls, "state">) {
  const { content } = useI18n();
  const copy = content.dashboard.email;
  const { report, workflows, requests } = overview;
  const [target, setTarget] = useState<Target | null>(null);
  const full = requests.filter((request) => request.status === "open").length >= MAX_OPEN_REQUESTS;
  return (
    <div className="space-y-5">
      {report && <Headline report={report} domain={overview.site.domain} />}
      {workflows ? (
        <>
          <Approval key={workflows.version} overview={overview} workflows={workflows} approve={approve} />
          <Flows overview={overview} workflows={workflows} onOpen={setTarget} />
        </>
      ) : (
        <section className={panelClass}><p className={mutedClass}>{copy.noFlows}</p></section>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {report && report.actions.length > 0 && <Actions actions={report.actions} />}
        {workflows && <Requests requests={requests} flows={workflows.flows} />}
      </div>
      {workflows && (
        <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
          <DialogContent className="workspace-theme max-h-[88svh] overflow-y-auto sm:max-w-lg">
            {target && (
              <StepDetails target={target} from={workflows.sending.from}>
                <ChangeForm target={target} full={full} send={requestChange} />
              </StepDetails>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function Headline({ report, domain }: { report: EmailReport; domain: string }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.email;
  const seo = content.dashboard.seo;
  const StatusIcon = report.status === "good" ? CircleCheck : CircleAlert;
  const changes = report.metrics.map((metric) => getEmailMetricChange(metric, report.source, seo.change, locale));
  return (
    <section className={panelClass} aria-labelledby="email-headline">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${statusStyles[report.status]}`}>
          <StatusIcon size={14} aria-hidden="true" />
          {seo.statusLabels[report.status]}
        </span>
        <p className={mutedClass}>
          {fill(report.source === "setup" ? copy.setUpOn : copy.reportFrom, formatSeoDate(report.generatedAt, locale))} · <bdi>{domain}</bdi>
        </p>
      </div>
      <h2 id="email-headline" className="mt-4 max-w-3xl text-xl font-medium leading-snug tracking-[-.5px] sm:text-2xl">
        <ReportText>{report.headline}</ReportText>
      </h2>
      {report.metrics.length > 0 && (
        <div className="mt-6 border-t border-[var(--workspace-line)] pt-5">
          <dl aria-label={seo.metricsLabel} className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
            {report.metrics.map((metric, index) => {
              const change = changes[index];
              const ChangeIcon = change?.direction === "up" ? ArrowUp : ArrowDown;
              return (
                <div key={metric.key} className="min-w-0">
                  <dt className={mutedClass}>{copy.metricLabels[metric.key] ?? <ReportText>{metric.label}</ReportText>}</dt>
                  <dd className="mt-1.5">
                    <span className="text-[28px] font-medium leading-none tracking-[-1px] tabular-nums">{formatEmailMetric(metric, locale)}</span>
                    {change && (
                      <span className={`mt-2 flex items-center gap-1 text-xs font-medium ${toneStyles[change.tone]}`}>
                        {change.direction !== "same" && <ChangeIcon size={13} strokeWidth={2.5} aria-hidden="true" />}
                        {change.text}
                      </span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
          {changes.some(Boolean) && <p className="mt-5 text-[11px] text-[var(--workspace-subtle)]">{seo.comparison}</p>}
        </div>
      )}
    </section>
  );
}

function Approval({ overview, workflows, approve }: { overview: EmailOverview; workflows: EmailWorkflows; approve: EmailControls["approve"] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.email.approval;
  const { approvedAt, waiting } = getApproval(overview);
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const sending = workflows.state === "paused" ? copy.sendingPaused : workflows.sending.live ? copy.sendingOn : copy.sendingOff;

  async function submit() {
    setStatus("saving");
    try {
      await approve(workflows.version);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  if (!waiting) {
    if (approvedAt === null) return null;
    return (
      <p role="status" className={`${panelClass} flex items-start gap-2.5 !py-4 text-[13px] leading-relaxed`}>
        <CircleCheck size={17} className="mt-0.5 shrink-0 text-[var(--commerce-green)]" aria-hidden="true" />
        <span>{fill(copy.approved, formatSeoDate(approvedAt, locale))} {sending}</span>
      </p>
    );
  }
  return (
    <section
      aria-labelledby="email-approval"
      className="flex flex-col gap-4 rounded-[20px] border border-[var(--workspace-warning)]/25 bg-[var(--workspace-warning-surface)] p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="max-w-2xl">
        <h2 id="email-approval" className={headingClass}>{copy.title}</h2>
        {workflows.summary && <p className="mt-2 text-[13px] leading-relaxed"><ReportText>{workflows.summary}</ReportText></p>}
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--workspace-muted)]">{copy.meaning}</p>
        {status === "error" && <p role="alert" className="mt-2 text-[13px] font-medium text-red-800">{copy.error}</p>}
      </div>
      <Button className="h-11 shrink-0 px-5" disabled={status === "saving"} onClick={() => void submit()}>
        <CircleCheck aria-hidden="true" />
        {status === "saving" ? copy.saving : copy.approve}
      </Button>
    </section>
  );
}

function Flows({ overview, workflows, onOpen }: { overview: EmailOverview; workflows: EmailWorkflows; onOpen: (target: Target) => void }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.email;
  const { flows } = workflows;
  const approved = getApproval(overview).approvedAt !== null;
  const [chosen, setChosen] = useState("");
  const flow =
    flows.find((item) => item.key === chosen) ??
    flows.find((item) => flowState(item, approved) === "proposed") ??
    flows[0];
  const state = flowState(flow, approved);
  const measured = flow.nodes.some((node) => node.type === "email" && node.stats);
  return (
    <section className={panelClass} aria-labelledby="email-flows">
      <h2 id="email-flows" className={headingClass}>{copy.flowsTitle}</h2>
      <p className={`${mutedClass} mt-1.5`}>{copy.flowsHint}</p>
      <div className="mt-5 grid gap-6 lg:grid-cols-[210px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)]">
        {flows.length > 1 && (
          <>
            <label className="block text-xs text-[var(--workspace-muted)] lg:hidden">
              {copy.chooseFlow}
              <NativeSelect className="mt-1.5 w-full [&_select]:h-11 [&_select]:text-foreground" value={flow.key} onChange={(event) => setChosen(event.target.value)}>
                {flows.map((item) => (
                  <NativeSelectOption key={item.key} value={item.key}>
                    {item.name} ({copy.flowStates[flowState(item, approved)]})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <ul aria-label={copy.chooseFlow} className="hidden space-y-1 lg:block">
              {flows.map((item) => {
                const itemState = flowState(item, approved);
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      aria-current={item === flow ? "true" : undefined}
                      onClick={() => setChosen(item.key)}
                      className="flex w-full flex-col items-start gap-1.5 rounded-xl border border-transparent px-3 py-2.5 text-start text-[13px] font-medium leading-snug transition-colors hover:bg-[var(--workspace-surface)] aria-[current]:border-[var(--workspace-line)] aria-[current]:bg-[var(--workspace-soft)] motion-reduce:transition-none"
                    >
                      <ReportText>{item.name}</ReportText>
                      <Pill className={stateStyles[itemState]}>{copy.flowStates[itemState]}</Pill>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div className={`min-w-0 ${flows.length > 1 ? "" : "lg:col-span-2"}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 max-w-xl">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <h3 className="text-lg font-medium leading-snug tracking-[-.4px]"><ReportText>{flow.name}</ReportText></h3>
                <Pill className={stateStyles[state]}>{copy.flowStates[state]}</Pill>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--workspace-muted)]"><ReportText>{flow.goal}</ReportText></p>
            </div>
            <Button variant="outline" className="h-10 px-3.5" onClick={() => onOpen({ flow, step: null })}>
              <MessageSquare aria-hidden="true" />
              {copy.change.button}
            </Button>
          </div>
          {flow.stateReason && (
            <p className={`mt-3 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${stateStyles[state]}`}>
              <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <ReportText>{flow.stateReason}</ReportText>
            </p>
          )}
          {flow.why && (
            <p className={`${mutedClass} mt-3`}>
              <span className="font-medium text-[var(--workspace-ink)]">{copy.why}: </span>
              <ReportText>{flow.why}</ReportText>
            </p>
          )}
          <div className="mt-5 border-y border-[var(--workspace-line)] py-3.5">
            <EmailGraphLegend labels={copy.legend} />
          </div>
          <div className="mt-6">
            <EmailGraph
              key={flow.key}
              nodes={flow.nodes}
              edges={flow.edges}
              label={copy.graphLabel.replace("{name}", flow.name)}
              typeLabels={copy.stepTypes}
              note={(node) => (node.type === "email" ? formatStats(node.stats, copy.stats, locale) : null)}
              onSelect={(step) => onOpen({ flow, step })}
            />
          </div>
          {measured && <p className="mt-5 text-[11px] leading-relaxed text-[var(--workspace-subtle)]">{copy.stats.note}</p>}
          <Collapsible className="mt-5 border-t border-[var(--workspace-line)] pt-2">
            <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-3 text-start text-[13px] font-medium hover:text-[var(--commerce-green)]">
              {copy.stepsAsList}
              <ChevronDown size={16} className="transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              <EmailGraphList nodes={flow.nodes} edges={flow.edges} typeLabels={copy.stepTypes} then={copy.then} />
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
    </section>
  );
}

function StepDetails({ target: { flow, step }, from, children }: { target: Target; from: string | undefined; children: ReactNode }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.email;
  const email = step?.type === "email" ? step : null;
  const numbers = email && formatStats(email.stats, copy.stats, locale);
  return (
    <>
      <div className="pe-8">
        <DialogDescription className="flex items-center gap-1.5 text-xs">
          {step && <StepIcon type={step.type} className={step.type === "trigger" ? "bg-primary" : ""} />}
          {step ? copy.stepTypes[step.type] : copy.change.button}
        </DialogDescription>
        <DialogTitle className="mt-2 text-lg leading-snug"><ReportText>{step?.title ?? flow.name}</ReportText></DialogTitle>
        {step?.detail && <p className={`${mutedClass} mt-1.5`}><ReportText>{step.detail}</ReportText></p>}
        {numbers && <p className={`${mutedClass} mt-1.5 tabular-nums`}>{numbers}</p>}
      </div>
      {email && (
        <div className="overflow-hidden rounded-xl border border-[var(--workspace-line)]">
          <dl className="space-y-3 border-b border-[var(--workspace-line)] bg-[var(--workspace-surface)] p-4 text-[13px] leading-relaxed">
            {([[copy.message.from, from], [copy.message.subject, email.subject], [copy.message.preview, email.preview]] as const).map(
              ([label, value]) => value && (
                <div key={label}>
                  <dt className="text-[11px] text-[var(--workspace-muted)]">{label}</dt>
                  <dd className="break-words font-medium"><ReportText>{value}</ReportText></dd>
                </div>
              ),
            )}
          </dl>
          <div className="space-y-3 p-4 text-sm leading-relaxed" role="group" aria-label={copy.message.body}>
            {email.body?.length
              ? email.body.map((paragraph, index) => <p key={index} className="break-words whitespace-pre-line"><ReportText>{paragraph}</ReportText></p>)
              : <p className={mutedClass}>{copy.message.none}</p>}
          </div>
        </div>
      )}
      {children}
    </>
  );
}

function ChangeForm({ target: { flow, step }, full, send }: { target: Target; full: boolean; send: EmailControls["requestChange"] }) {
  const { content } = useI18n();
  const copy = content.dashboard.email.change;
  const kinds: EmailRequest["kind"][] = !step
    ? ["timing", "wording", "fewer_emails", "stop_flow", "new_flow", "other"]
    : step.type === "email" ? ["wording", "timing", "fewer_emails", "other"] : ["timing", "fewer_emails", "other"];
  const [open, setOpen] = useState(!step);
  const [kind, setKind] = useState(kinds[0]);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit() {
    setStatus("sending");
    try {
      // A wish for new emails is not about the flow it was asked from.
      await send({ kind, message: message.trim(), ...(kind !== "new_flow" && { flowKey: flow.key, ...(step && { nodeId: step.id }) }) });
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <p role="status" className="flex items-start gap-2 rounded-xl bg-[var(--workspace-tint)] p-3.5 text-[13px] leading-relaxed text-[var(--commerce-deep)]">
        <CircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        {copy.sent}
      </p>
    );
  }
  if (full) return <p className={mutedClass}>{copy.limit}</p>;
  if (!open) {
    return (
      <Button variant="outline" className="h-11 w-full" onClick={() => setOpen(true)}>
        <MessageSquare aria-hidden="true" />
        {copy.button}
      </Button>
    );
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (message.trim() && status !== "sending") void submit();
      }}
    >
      <label className="block text-[13px] font-medium">
        {copy.kind}
        <NativeSelect className="mt-1.5 w-full font-normal [&_select]:h-11" value={kind} onChange={(event) => setKind(event.target.value as EmailRequest["kind"])}>
          {kinds.map((item) => <NativeSelectOption key={item} value={item}>{copy.kinds[item]}</NativeSelectOption>)}
        </NativeSelect>
      </label>
      <label className="block text-[13px] font-medium">
        {copy.message}
        <Textarea required maxLength={MAX_MESSAGE} rows={4} className="mt-1.5 font-normal" value={message} onChange={(event) => setMessage(event.target.value)} />
      </label>
      {status === "error" && <p role="alert" className="text-[13px] font-medium text-red-800">{copy.error}</p>}
      <Button type="submit" className="h-11 w-full" disabled={!message.trim() || status === "sending"}>
        {status === "sending" ? copy.sending : copy.send}
      </Button>
    </form>
  );
}

function Actions({ actions }: { actions: EmailAction[] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.email.actions;
  const more = actions.length - ACTION_ROWS;
  return (
    <section className={panelClass} aria-labelledby="email-actions">
      <h2 id="email-actions" className={headingClass}>{copy.title}</h2>
      <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
        {sortActions(actions).slice(0, ACTION_ROWS).map((action) => (
          <li key={action.key} className="flex items-start justify-between gap-3 py-3.5 last:pb-0">
            <div className="min-w-0">
              <h3 className="text-sm font-medium leading-snug"><ReportText>{action.title}</ReportText></h3>
              <p className={`${mutedClass} mt-1`}><ReportText>{(action.status === "done" && action.result) || action.why}</ReportText></p>
            </div>
            <Pill className={actionStyles[action.status]}>{copy[action.status]}</Pill>
          </li>
        ))}
      </ul>
      {more > 0 && <More count={new Intl.NumberFormat(locale).format(more)} />}
    </section>
  );
}

function Requests({ requests, flows }: { requests: EmailRequest[]; flows: EmailFlow[] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.email;
  const more = requests.length - REQUEST_ROWS;
  return (
    <section className={panelClass} aria-labelledby="email-requests">
      <h2 id="email-requests" className={headingClass}>{copy.requests.title}</h2>
      {requests.length ? (
        <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
          {requests.slice(0, REQUEST_ROWS).map((request) => {
            // A later version may no longer have the flow or the step.
            const flow = flows.find((item) => item.key === request.flowKey);
            const step = flow?.nodes.find((node) => node.id === request.nodeId);
            return (
              <li key={request.id} className="py-3.5 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-medium leading-snug">{copy.change.kinds[request.kind]}</h3>
                  <Pill className={requestStyles[request.status]}>{copy.requests[request.status]}</Pill>
                </div>
                <p className={`${mutedClass} mt-1`}>
                  {formatSeoDate(request.createdAt, locale, false)}
                  {flow && <> · <ReportText>{step ? `${flow.name}: ${step.title}` : flow.name}</ReportText></>}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed break-words whitespace-pre-line" dir="auto">{request.message}</p>
                {request.reply && (
                  <p className="mt-2 border-s-2 border-[var(--commerce-green)] ps-3 text-[13px] leading-relaxed break-words">
                    <span className="text-xs text-[var(--workspace-muted)]">{copy.requests.answer}: </span>
                    <ReportText>{request.reply}</ReportText>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={`${mutedClass} mt-3`}>{copy.requests.none}</p>
      )}
      {more > 0 && <More count={new Intl.NumberFormat(locale).format(more)} />}
    </section>
  );
}

export function More({ count }: { count: string }) {
  const { content } = useI18n();
  return <p className={`${mutedClass} mt-3 border-t border-[var(--workspace-line)] pt-3`}>{fill(content.dashboard.seo.more, count)}</p>;
}

/** One line on the overview, only once there is something to open. */
export function EmailOverviewLink({ state, onOpen }: { state: EmailState; onOpen: () => void }) {
  const { content } = useI18n();
  const copy = content.dashboard.email;
  if (state.status !== "ready" || !state.overview) return null;
  const { waiting } = getApproval(state.overview);
  const headline = state.overview.report?.headline;
  if (!waiting && !headline) return null;
  return (
    <button
      onClick={onOpen}
      className="group mb-7 flex w-full items-center gap-3 rounded-[18px] border border-[var(--workspace-line)] bg-white px-5 py-3.5 text-start transition-colors hover:bg-[var(--workspace-soft)] motion-reduce:transition-none"
    >
      <Mail size={16} className="shrink-0 text-[var(--commerce-green)]" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-[13px] leading-relaxed">{waiting ? copy.overviewApproval : <ReportText>{headline!}</ReportText>}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--workspace-muted)]">
        <span className="max-sm:sr-only">{copy.overviewLink}</span>
        <ArrowRight size={14} className="rtl:rotate-180" aria-hidden="true" />
      </span>
    </button>
  );
}

function EmailSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label}>
      <div className="space-y-5">
        <div className={panelClass}>
          <SkeletonBlock className="h-7 w-32 rounded-full" />
          <SkeletonBlock className="mt-5 h-6 w-full max-w-xl" />
        </div>
        <div className={`${panelClass} flex flex-col items-center gap-6`}>
          {[0, 1, 2, 3].map((item) => <SkeletonBlock key={item} className="h-16 w-full max-w-56" />)}
        </div>
      </div>
    </LoadingRegion>
  );
}
