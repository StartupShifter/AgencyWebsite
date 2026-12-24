"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, CircleAlert, CircleCheck, CircleDashed, CirclePause, ExternalLink, MessageCircle, MessageSquare } from "lucide-react";
import { WhatsappGraph, WhatsappGraphLegend, WhatsappGraphList, WhatsappStepIcon } from "@/components/whatsapp-graph";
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
  formatWhatsappMetric,
  formatWhatsappStats,
  getWhatsappApproval,
  getWhatsappMetricChange,
  getWhatsappStatus,
  isRunning,
  languageName,
  visibleActions,
  visibleMetrics,
  whatsappFlowState,
  type WhatsappAction,
  type WhatsappFlow,
  type WhatsappOverview,
  type WhatsappReport,
  type WhatsappRequest,
  type WhatsappState,
  type WhatsappStatus,
  type WhatsappStep,
  type WhatsappTemplate,
  type WhatsappWorkflows,
} from "@/lib/whatsapp-report";
import { fill, formatSeoDate } from "@/lib/seo-report";
import { ViewHeading } from "./dashboard-details";
import { panelClass } from "./dashboard-overview";
import { ReportText, headingClass, mutedClass, statusStyles, toneStyles } from "./seo-view";
import type { WhatsappControls } from "./use-whatsapp";

const ACTION_ROWS = 6;
const REQUEST_ROWS = 6;
const good = "bg-[var(--workspace-tint)] text-[var(--commerce-deep)]";
const calm = "bg-[var(--workspace-soft)] text-[var(--workspace-muted)]";
const asks = "bg-[var(--workspace-warning-surface)] text-[var(--workspace-warning)]";
const bad = "bg-red-50 text-red-800";
const stateStyles = { on: good, approved: good, off: calm, paused: bad, proposed: asks };
const requestStyles: Record<WhatsappRequest["status"], string> = { open: asks, planned: calm, done: good, declined: calm };
const actionStyles: Record<WhatsappAction["status"], string> = { needs_you: asks, testing: calm, suggested: calm, done: good };
const templateStyles: Record<WhatsappTemplate["status"], string> = {
  not_submitted: calm, pending: asks, approved: good, rejected: bad, paused: bad, disabled: bad,
};
const statusLook: Record<WhatsappStatus, { icon: typeof CircleCheck; style: string }> = {
  not_connected: { icon: CircleDashed, style: asks },
  pending: { icon: CircleDashed, style: asks },
  problem: { icon: CircleAlert, style: bad },
  paused: { icon: CirclePause, style: bad },
  waiting: { icon: CircleAlert, style: asks },
  approved: { icon: CircleCheck, style: good },
  on: { icon: CircleCheck, style: good },
  off: { icon: CirclePause, style: calm },
};

function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-medium leading-tight ${className}`}>{children}</span>;
}

/** What the open dialog is about: a whole flow, or one of its steps, in the version that was on the screen. */
type Target = { version: string; flow: WhatsappFlow; step: WhatsappStep | null };

export function WhatsappView({ state, approve, requestChange }: WhatsappControls) {
  const { content } = useI18n();
  const copy = content.dashboard.whatsapp;
  return (
    <>
      <ViewHeading title={copy.title} description={copy.description} />
      {state.status === "loading" ? (
        <WhatsappSkeleton label={copy.loading} />
      ) : state.status === "error" || !state.overview ? (
        <section
          role={state.status === "error" ? "alert" : undefined}
          className={`${panelClass} flex flex-col items-center py-16 text-center`}
        >
          <span className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-[var(--workspace-tint)] text-[var(--workspace-muted)]">
            <MessageCircle size={27} aria-hidden="true" />
          </span>
          <p className="max-w-sm text-sm leading-relaxed text-[var(--workspace-muted)]">
            {state.status === "error" ? copy.error : copy.empty}
          </p>
        </section>
      ) : (
        <WhatsappPanels overview={state.overview} approve={approve} requestChange={requestChange} />
      )}
    </>
  );
}

function WhatsappPanels({ overview, approve, requestChange }: { overview: WhatsappOverview } & Omit<WhatsappControls, "state">) {
  const { content } = useI18n();
  const copy = content.dashboard.whatsapp;
  const { report, workflows, requests, site } = overview;
  const [target, setTarget] = useState<Target | null>(null);
  // The page follows live data. A version that arrives while it is open has to be looked at before "Looks good" is offered.
  const [seen, setSeen] = useState(workflows?.version);
  if (seen === undefined && workflows) setSeen(workflows.version);
  const updated = seen !== undefined && workflows !== null && workflows.version !== seen;
  // A long menu would otherwise open at its first button, far below its own title.
  const top = useRef<HTMLHeadingElement>(null);
  const full = requests.filter((request) => request.status === "open").length >= MAX_OPEN_REQUESTS;
  const actions = visibleActions(report?.actions ?? [], site.plan);
  return (
    <div className="space-y-5">
      {workflows && <Status overview={overview} workflows={workflows} />}
      {workflows && getWhatsappApproval(overview).waiting && <Approval key={workflows.version} workflows={workflows} approve={approve} updated={updated} onSeen={() => setSeen(workflows.version)} />}
      {report && <Results overview={overview} report={report} />}
      {workflows ? (
        <>
          <Flows overview={overview} workflows={workflows} onOpen={setTarget} />
          <Templates templates={workflows.templates} />
        </>
      ) : (
        <section className={panelClass}><p className={mutedClass}>{copy.noFlows}</p></section>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {actions.length > 0 && <Actions actions={actions} />}
        {workflows && <Requests requests={requests} flows={workflows.flows} />}
      </div>
      {workflows && (
        <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
          <DialogContent initialFocus={top} className="workspace-theme max-h-[88svh] overflow-y-auto sm:max-w-lg">
            {target && (
              <StepDetails target={target} templates={workflows.templates} top={top}>
                <ChangeForm target={target} full={full} send={requestChange} />
              </StepDetails>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** What is true right now, before anything else on the page. */
function Status({ overview, workflows }: { overview: WhatsappOverview; workflows: WhatsappWorkflows }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp.status;
  const { connection, languages } = workflows;
  const status = getWhatsappStatus(overview);
  const { approvedAt } = getWhatsappApproval(overview);
  const { icon: Icon, style } = statusLook[status];
  const needs = connection.state === "connected" ? [] : connection.needs ?? [];
  const facts = [
    connection.state !== "not_connected" && connection.number && { label: copy.number, value: connection.number },
    languages && { label: copy.languages, value: languages.join(", ") },
  ].filter((fact) => !!fact);
  return (
    <section className={panelClass} aria-label={copy.label}>
      <div className="flex items-start gap-3.5 sm:gap-4">
        <span className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${style}`}>
          <Icon size={22} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-medium leading-snug tracking-[-.5px] sm:text-2xl">{copy[status].title}</h2>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-[var(--workspace-muted)]">
            {copy[status].text}
            {status === "waiting" && isRunning(workflows) && ` ${copy.stillOn}`}
          </p>
          {connection.reason && <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed"><ReportText>{connection.reason}</ReportText></p>}
        </div>
      </div>
      {approvedAt !== null && (
        <p role="status" className="mt-4 flex items-start gap-2 rounded-xl bg-[var(--workspace-tint)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--commerce-deep)]">
          <CircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {fill(status === "not_connected" || status === "pending" ? copy.startsLater : copy.approvedOn, formatSeoDate(approvedAt, locale))}
        </p>
      )}
      {needs.length > 0 && (
        <div className="mt-4 border-t border-[var(--workspace-line)] pt-4">
          <h3 className="text-[13px] font-medium">{copy.needs}</h3>
          <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed">
            {needs.map((need, index) => (
              <li key={index} className="flex items-start gap-2">
                <CircleDashed size={15} className="mt-[3px] shrink-0 text-[var(--workspace-warning)]" aria-hidden="true" />
                <ReportText>{need}</ReportText>
              </li>
            ))}
          </ul>
        </div>
      )}
      {facts.length > 0 && (
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 border-t border-[var(--workspace-line)] pt-4 text-[13px]">
          {facts.map(({ label, value }) => (
            <div key={label} className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-[var(--workspace-muted)]">{label}</dt>
              <dd className="font-medium"><ReportText>{value}</ReportText></dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function Approval({ workflows, approve, updated, onSeen }: {
  workflows: WhatsappWorkflows; approve: WhatsappControls["approve"]; updated: boolean; onSeen: () => void;
}) {
  const { content } = useI18n();
  const copy = content.dashboard.whatsapp.approval;
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");

  async function submit() {
    setStatus("saving");
    try {
      await approve(workflows.version);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  return (
    <section
      aria-labelledby="whatsapp-approval"
      className="flex flex-col gap-4 rounded-[20px] border border-[var(--workspace-warning)]/25 bg-[var(--workspace-warning-surface)] p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="max-w-2xl">
        <h2 id="whatsapp-approval" role={updated ? "status" : undefined} className={headingClass}>{updated ? copy.updated : copy.title}</h2>
        {workflows.summary && <p className="mt-2 text-[13px] leading-relaxed"><ReportText>{workflows.summary}</ReportText></p>}
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--workspace-muted)]">{copy.meaning}</p>
        {status === "error" && <p role="alert" className="mt-2 text-[13px] font-medium text-red-800">{copy.error}</p>}
      </div>
      {updated ? (
        <Button variant="outline" className="h-11 shrink-0 px-5" onClick={onSeen}>{copy.seen}</Button>
      ) : (
        <Button className="h-11 shrink-0 px-5" disabled={status === "saving"} onClick={() => void submit()}>
          <CircleCheck aria-hidden="true" />
          {status === "saving" ? copy.saving : copy.approve}
        </Button>
      )}
    </section>
  );
}

function Results({ overview, report }: { overview: WhatsappOverview; report: WhatsappReport }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp;
  const seo = content.dashboard.seo;
  const StatusIcon = report.status === "good" ? CircleCheck : CircleAlert;
  const metrics = visibleMetrics(overview).map((metric) => ({ metric, change: getWhatsappMetricChange(metric, report.source, seo.change, locale) }));
  const missing = report.missing ?? [];
  return (
    <section className={panelClass} aria-labelledby="whatsapp-headline">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${statusStyles[report.status]}`}>
          <StatusIcon size={14} aria-hidden="true" />
          {seo.statusLabels[report.status]}
        </span>
        <p className={mutedClass}>
          {fill(report.source === "setup" ? copy.setUpOn : copy.reportFrom, formatSeoDate(report.generatedAt, locale))} · <bdi>{overview.site.domain}</bdi>
        </p>
      </div>
      <h2 id="whatsapp-headline" className="mt-3.5 max-w-3xl text-lg font-medium leading-snug tracking-[-.4px]">
        <ReportText>{report.headline}</ReportText>
      </h2>
      {metrics.length + missing.length > 0 && (
        <div className="mt-5 border-t border-[var(--workspace-line)] pt-5">
          <dl aria-label={seo.metricsLabel} className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
            {metrics.map(({ metric, change }, index) => {
              const ChangeIcon = change?.direction === "up" ? ArrowUp : ArrowDown;
              return (
                <div key={index} className="min-w-0">
                  <dt className={mutedClass}>{copy.metricLabels[metric.key] ?? <ReportText>{metric.label}</ReportText>}</dt>
                  <dd className="mt-1.5">
                    <span className="text-[28px] font-medium leading-none tracking-[-1px] tabular-nums">{formatWhatsappMetric(metric, locale)}</span>
                    {change && (
                      <span className={`mt-2 flex items-center gap-1 text-xs font-medium ${toneStyles[change.tone]}`}>
                        {change.direction !== "same" && <ChangeIcon size={13} strokeWidth={2.5} aria-hidden="true" />}
                        {change.text}
                      </span>
                    )}
                    {metric.key === "message_cost" && report.priceSource && <PriceSource source={report.priceSource} />}
                  </dd>
                </div>
              );
            })}
            {missing.map((item, index) => (
              <div key={`missing-${index}`} className="min-w-0">
                <dt className={mutedClass}><ReportText>{item.label}</ReportText></dt>
                <dd className="mt-1.5">
                  <span className="text-[15px] font-medium leading-7 text-[var(--workspace-muted)]">{copy.results.notAvailable}</span>
                  <span className={`${mutedClass} mt-1 block`}><ReportText>{item.why}</ReportText></span>
                </dd>
              </div>
            ))}
          </dl>
          {metrics.some(({ change }) => change) && <p className="mt-5 text-[11px] text-[var(--workspace-subtle)]">{seo.comparison}</p>}
        </div>
      )}
    </section>
  );
}

function PriceSource({ source }: { source: NonNullable<WhatsappReport["priceSource"]> }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp.results;
  const day = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
  return (
    <span className={`${mutedClass} mt-2 block`}>
      {copy.priceList}:{" "}
      <a href={source.url} target="_blank" rel="noopener noreferrer nofollow" className="break-words text-[var(--workspace-ink)] underline underline-offset-2">
        <ReportText>{source.name}</ReportText>
        <ExternalLink size={11} className="ms-1 inline align-[-1px]" aria-hidden="true" />
      </a>
      <span className="block">{copy.priceDates.replace("{from}", day(source.effectiveFrom)).replace("{read}", day(source.readOn))}</span>
    </span>
  );
}

function Flows({ overview, workflows, onOpen }: { overview: WhatsappOverview; workflows: WhatsappWorkflows; onOpen: (target: Target) => void }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp;
  const { flows } = workflows;
  const approved = getWhatsappApproval(overview).approvedAt !== null;
  const stateOf = (item: WhatsappFlow) => whatsappFlowState(item, workflows, approved);
  // Without a number nothing was measured, whatever a document says.
  const measurable = workflows.connection.state !== "not_connected";
  const [chosen, setChosen] = useState("");
  const flow =
    flows.find((item) => item.key === chosen) ??
    flows.find((item) => stateOf(item) === "proposed") ??
    flows[0];
  const state = stateOf(flow);
  const numbers = measurable ? formatWhatsappStats(flow.stats, copy.stats, locale, true) : null;
  const measured = measurable && (numbers !== null || flow.nodes.some((node) => node.stats));
  return (
    <section className={panelClass} aria-labelledby="whatsapp-flows">
      <h2 id="whatsapp-flows" className={headingClass}>{copy.flowsTitle}</h2>
      <p className={`${mutedClass} mt-1.5`}>{copy.flowsHint}</p>
      {flows.length > 1 && (
        <>
          <label className="mt-5 block text-xs text-[var(--workspace-muted)] lg:hidden">
            {copy.chooseFlow}
            <NativeSelect className="mt-1.5 w-full [&_select]:h-11 [&_select]:text-foreground" value={flow.key} onChange={(event) => setChosen(event.target.value)}>
              {flows.map((item) => (
                <NativeSelectOption key={item.key} value={item.key}>
                  {item.name} ({copy.flowStates[stateOf(item)]})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          {/* Above the graph, not beside it: a chat with many choices needs the full width. */}
          <ul aria-label={copy.chooseFlow} className="mt-5 hidden flex-wrap gap-2 lg:flex">
            {flows.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  aria-current={item === flow ? "true" : undefined}
                  onClick={() => setChosen(item.key)}
                  className="flex h-full max-w-72 flex-col items-start gap-1.5 rounded-xl border border-[var(--workspace-line)] px-3.5 py-2.5 text-start text-[13px] font-medium leading-snug transition-colors hover:bg-[var(--workspace-surface)] aria-[current]:border-[var(--commerce-green)] aria-[current]:bg-[var(--workspace-soft)] motion-reduce:transition-none"
                >
                  <span className="text-[11px] font-normal text-[var(--workspace-muted)]">{copy.kinds[item.kind]}</span>
                  <ReportText>{item.name}</ReportText>
                  <Pill className={stateStyles[stateOf(item)]}>{copy.flowStates[stateOf(item)]}</Pill>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-xl">
          <p className={mutedClass}>{copy.kinds[flow.kind]}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h3 className="text-lg font-medium leading-snug tracking-[-.4px]"><ReportText>{flow.name}</ReportText></h3>
            <Pill className={stateStyles[state]}>{copy.flowStates[state]}</Pill>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--workspace-muted)]"><ReportText>{flow.goal}</ReportText></p>
          {numbers && <p className="mt-1.5 text-[13px] leading-relaxed tabular-nums">{numbers}</p>}
        </div>
        <Button variant="outline" className="h-10 px-3.5" onClick={() => onOpen({ version: workflows.version, flow, step: null })}>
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
        <WhatsappGraphLegend nodes={flow.nodes} labels={copy.legend} />
      </div>
      <div className="mt-6">
        <WhatsappGraph
          key={flow.key}
          nodes={flow.nodes}
          edges={flow.edges}
          label={copy.graphLabel.replace("{name}", flow.name)}
          typeLabels={copy.stepTypes}
          jumpLabels={copy}
          note={(node) => (measurable ? formatWhatsappStats(node.stats, copy.stats, locale) : null)}
          onSelect={(step) => onOpen({ version: workflows.version, flow, step })}
        />
      </div>
      {measured && <p className="mt-5 text-[11px] leading-relaxed text-[var(--workspace-subtle)]">{copy.stats.note}</p>}
      <More title={copy.stepsAsList} className="mt-5 border-t border-[var(--workspace-line)] pt-2">
        <WhatsappGraphList nodes={flow.nodes} edges={flow.edges} typeLabels={copy.stepTypes} then={copy.then} backTo={copy.backTo} />
      </More>
      {flow.anytime && flow.anytime.length > 0 && (
        <div className="mt-3 border-t border-[var(--workspace-line)] pt-5">
          <h3 className="text-sm font-medium">{copy.anytime.title}</h3>
          <p className={`${mutedClass} mt-1`}>{copy.anytime.hint}</p>
          <ul className="mt-3 grid gap-3 md:grid-cols-2">
            {flow.anytime.map((item, index) => (
              <li key={index} className="min-w-0 rounded-xl bg-[var(--workspace-surface)] p-3.5">
                <h4 className="text-[13px] font-medium leading-snug"><ReportText>{item.title}</ReportText></h4>
                <Bubble text={item.text} className="mt-2.5" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Words as the shopper sees them, with the choices below. */
function Bubble({ text, buttons = [], className = "" }: { text: string[]; buttons?: string[]; className?: string }) {
  const { content } = useI18n();
  const copy = content.dashboard.whatsapp.step;
  return (
    <div className={`w-full max-w-sm ${className}`}>
      <div role="group" aria-label={copy.text} className="space-y-2 rounded-xl rounded-tl-sm border border-[var(--workspace-line)] bg-white px-3.5 py-2.5 text-[13px] leading-relaxed">
        {text.map((paragraph, index) => <p key={index} className="break-words whitespace-pre-line"><ReportText>{paragraph}</ReportText></p>)}
      </div>
      {buttons.length > 0 && (
        <ul aria-label={copy.buttons} className="mt-1.5 space-y-1">
          {buttons.map((button, index) => (
            <li key={index} className="rounded-lg border border-[var(--workspace-line)] bg-white px-3 py-1.5 text-center text-[13px] font-medium break-words text-[var(--commerce-green)]">
              <ReportText>{button}</ReportText>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Templates({ templates }: { templates: WhatsappTemplate[] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp.templates;
  return (
    <section className={panelClass} aria-labelledby="whatsapp-templates">
      <h2 id="whatsapp-templates" className={headingClass}>{copy.title}</h2>
      <p className={`${mutedClass} mt-1.5`}>{templates.length ? copy.hint : copy.none}</p>
      {templates.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--workspace-line)]">
          {templates.map((template) => (
            <li key={template.key}>
              <Collapsible>
                <CollapsibleTrigger className="group flex min-h-14 w-full items-center gap-3 py-3 text-start">
                  <span className="flex min-w-0 flex-1 flex-col gap-x-3 gap-y-1.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium leading-snug group-hover:text-[var(--commerce-green)]"><ReportText>{template.name}</ReportText></span>
                      <span className={mutedClass}>{copy.categories[template.category]} · {languageName(template.language, locale)}</span>
                    </span>
                    <span className="flex"><Pill className={templateStyles[template.status]}>{copy.status[template.status]}</Pill></span>
                  </span>
                  <ChevronDown size={16} className="shrink-0 transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                </CollapsibleTrigger>
                {template.reason && <p className={`${mutedClass} pb-3`}><ReportText>{template.reason}</ReportText></p>}
                <CollapsibleContent className="pb-4">
                  <div className="rounded-xl bg-[var(--workspace-surface)] p-3.5"><Bubble text={template.body} buttons={template.buttons} /></div>
                </CollapsibleContent>
              </Collapsible>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StepDetails({ target: { flow, step }, templates, top, children }: { target: Target; templates: WhatsappTemplate[]; top: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp;
  const numbers = step && formatWhatsappStats(step.stats, copy.stats, locale, true);
  const template = step?.templateKey && templates.find((item) => item.key === step.templateKey);
  const ways = step ? flow.edges.filter((edge) => edge.from === step.id) : [];
  const speaks = step && ["message", "menu", "question", "handover"].includes(step.type);
  return (
    <>
      <div className="pe-8">
        <DialogDescription className="flex items-center gap-1.5 text-xs">
          {step && <WhatsappStepIcon type={step.type} className={step.type === "trigger" ? "bg-primary" : ""} />}
          {step ? copy.stepTypes[step.type] : copy.change.button}
        </DialogDescription>
        <DialogTitle ref={top} tabIndex={-1} className="mt-2 text-lg leading-snug outline-none"><ReportText>{step?.title ?? flow.name}</ReportText></DialogTitle>
        {step?.detail && <p className={`${mutedClass} mt-1.5`}><ReportText>{step.detail}</ReportText></p>}
        {numbers && <p className={`${mutedClass} mt-1.5 tabular-nums`}>{numbers}</p>}
      </div>
      {step?.text ? (
        <div className="rounded-xl bg-[var(--workspace-surface)] p-3.5"><Bubble text={step.text} buttons={step.buttons} /></div>
      ) : speaks && <p className={mutedClass}>{copy.step.none}</p>}
      {template && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={mutedClass}>{copy.step.template.replace("{name}", template.name)}</p>
          <Pill className={templateStyles[template.status]}>{copy.templates.status[template.status]}</Pill>
        </div>
      )}
      {ways.length > 0 && (
        <div>
          <h3 className="text-[13px] font-medium">{copy.step.next}</h3>
          <ul className={`${mutedClass} mt-1.5 space-y-1`}>
            {ways.map((edge, index) => (
              <li key={index} className="flex items-start gap-1.5">
                <ArrowRight size={13} className="mt-[3px] shrink-0 rtl:rotate-180" aria-hidden="true" />
                <span className="min-w-0">
                  {edge.label && <><span className="font-medium text-[var(--workspace-ink)]"><ReportText>{edge.label}</ReportText></span>{": "}</>}
                  <ReportText>{flow.nodes.find((node) => node.id === edge.to)!.title}</ReportText>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </>
  );
}

function More({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  return (
    <Collapsible className={className}>
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-3 text-start text-[13px] font-medium hover:text-[var(--commerce-green)]">
        {title}
        <ChevronDown size={16} className="transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function ChangeForm({ target: { version, flow, step }, full, send }: { target: Target; full: boolean; send: WhatsappControls["requestChange"] }) {
  const { content } = useI18n();
  const copy = content.dashboard.whatsapp.change;
  const kinds: WhatsappRequest["kind"][] = !step
    ? ["timing", "wording", "fewer_messages", "stop_flow", "new_flow", "other"]
    : step.text ? ["wording", "timing", "fewer_messages", "other"] : ["timing", "fewer_messages", "other"];
  const [open, setOpen] = useState(!step);
  const [kind, setKind] = useState(kinds[0]);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit() {
    setStatus("sending");
    try {
      // A wish for something new is not about the flow it was asked from.
      await send({ kind, version, message: message.trim(), ...(kind !== "new_flow" && { flowKey: flow.key, ...(step && { nodeId: step.id }) }) });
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
        <NativeSelect className="mt-1.5 w-full font-normal [&_select]:h-11" value={kind} onChange={(event) => setKind(event.target.value as WhatsappRequest["kind"])}>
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

function Actions({ actions }: { actions: WhatsappAction[] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp.actions;
  const more = actions.length - ACTION_ROWS;
  return (
    <section className={panelClass} aria-labelledby="whatsapp-actions">
      <h2 id="whatsapp-actions" className={headingClass}>{copy.title}</h2>
      <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
        {actions.slice(0, ACTION_ROWS).map((action) => (
          <li key={action.key} className="flex items-start justify-between gap-3 py-3.5 last:pb-0">
            <div className="min-w-0">
              <h3 className="text-sm font-medium leading-snug"><ReportText>{action.title}</ReportText></h3>
              <p className={`${mutedClass} mt-1`}><ReportText>{(action.status === "done" && action.result) || action.why}</ReportText></p>
            </div>
            <Pill className={actionStyles[action.status]}>{copy[action.status]}</Pill>
          </li>
        ))}
      </ul>
      {more > 0 && <Rest count={new Intl.NumberFormat(locale).format(more)} />}
    </section>
  );
}

function Requests({ requests, flows }: { requests: WhatsappRequest[]; flows: WhatsappFlow[] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.whatsapp;
  const more = requests.length - REQUEST_ROWS;
  return (
    <section className={panelClass} aria-labelledby="whatsapp-requests">
      <h2 id="whatsapp-requests" className={headingClass}>{copy.requests.title}</h2>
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
      {more > 0 && <Rest count={new Intl.NumberFormat(locale).format(more)} />}
    </section>
  );
}

function Rest({ count }: { count: string }) {
  const { content } = useI18n();
  return <p className={`${mutedClass} mt-3 border-t border-[var(--workspace-line)] pt-3`}>{fill(content.dashboard.seo.more, count)}</p>;
}

/** One line on the overview, only once there is something to open. */
export function WhatsappOverviewLink({ state, onOpen }: { state: WhatsappState; onOpen: () => void }) {
  const { content } = useI18n();
  const copy = content.dashboard.whatsapp;
  if (state.status !== "ready" || !state.overview) return null;
  const { workflows, report } = state.overview;
  const { waiting } = getWhatsappApproval(state.overview);
  const status = workflows && getWhatsappStatus(state.overview);
  // Good news never hides that WhatsApp is not running.
  const line = waiting
    ? copy.overviewApproval
    : status && status !== "on"
      ? copy.status[status].title
      : report ? <ReportText>{report.headline}</ReportText> : status && copy.status[status].title;
  return (
    <button
      onClick={onOpen}
      className="group mb-7 flex w-full items-center gap-3 rounded-[18px] border border-[var(--workspace-line)] bg-white px-5 py-3.5 text-start transition-colors hover:bg-[var(--workspace-soft)] motion-reduce:transition-none"
    >
      <MessageCircle size={16} className="shrink-0 text-[var(--commerce-green)]" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-[13px] leading-relaxed">{line}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--workspace-muted)]">
        <span className="max-sm:sr-only">{copy.overviewLink}</span>
        <ArrowRight size={14} className="rtl:rotate-180" aria-hidden="true" />
      </span>
    </button>
  );
}

function WhatsappSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label}>
      <div className="space-y-5">
        <div className={`${panelClass} flex items-start gap-4`}>
          <SkeletonBlock className="size-11 rounded-2xl" />
          <div className="flex-1">
            <SkeletonBlock className="h-6 w-full max-w-72" />
            <SkeletonBlock className="mt-3 h-4 w-full max-w-md" />
          </div>
        </div>
        <div className={`${panelClass} flex flex-col items-center gap-6`}>
          {[0, 1, 2, 3].map((item) => <SkeletonBlock key={item} className="h-16 w-full max-w-56" />)}
        </div>
      </div>
    </LoadingRegion>
  );
}
