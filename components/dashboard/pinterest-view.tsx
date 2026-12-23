"use client";

import { useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, ChevronDown, CircleAlert, CircleCheck, Clock3, ImageOff, Lightbulb, MessageSquare, Pin } from "lucide-react";
import { EmailGraph as FlowGraph, EmailGraphLegend as FlowLegend, EmailGraphList as FlowList, StepIcon } from "@/components/email-graph";
import { LoadingRegion, SkeletonBlock } from "@/components/skeletons/loading";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/context/i18n-context";
import { useNow } from "@/hooks/use-now";
import { MAX_MESSAGE, MAX_OPEN_REQUESTS } from "@/lib/email-report";
import {
  PIN_STATES,
  cleanLink,
  formatAmount,
  formatDay,
  formatDays,
  formatPinStats,
  getNumbers,
  getPinApproval,
  getPinMetricChange,
  getPinStatus,
  pinFlowState,
  pinState,
  type NumberKey,
  type PinState,
  type PinterestFlow,
  type PinterestMetric,
  type PinterestOverview,
  type PinterestPin,
  type PinterestReport,
  type PinterestRequest,
  type PinterestState,
  type PinterestStep,
  type PinterestWorkflows,
} from "@/lib/pinterest-report";
import { formatEmailMetric, sortActions } from "@/lib/email-report";
import { fill, formatSeoDate } from "@/lib/seo-report";
import { ViewHeading } from "./dashboard-details";
import { panelClass } from "./dashboard-overview";
import { More, Pill, actionStyles, requestStyles, stateStyles } from "./email-view";
import { ReportText, headingClass, mutedClass, statusStyles, toneStyles } from "./seo-view";
import type { PinterestControls } from "./use-pinterest";

const PIN_ROWS = 20;
const ACTION_ROWS = 6;
const REQUEST_ROWS = 6;
const pinStyles: Record<PinState, string> = {
  draft: stateStyles.proposed,
  approved: stateStyles.on,
  scheduled: "bg-[var(--workspace-soft)] text-[var(--workspace-ink)]",
  held: stateStyles.proposed,
  published: stateStyles.on,
  removed: stateStyles.off,
  failed: stateStyles.paused,
};
const bannerStyles = {
  good: { icon: CircleCheck, box: "border-[var(--workspace-line)] bg-white", mark: "text-[var(--commerce-green)]" },
  waiting: { icon: Clock3, box: "border-[var(--workspace-line)] bg-white", mark: "text-[var(--workspace-warning)]" },
  problem: { icon: CircleAlert, box: "border-red-200 bg-red-50 text-red-950", mark: "text-red-800" },
};

/** What the open dialog is about: one Pin, one step of a flow, a whole flow, or Pinterest in general. */
type Target = { pin: PinterestPin } | { flow: PinterestFlow; step: PinterestStep | null } | "general";

export function PinterestView({ state, approve, requestChange }: PinterestControls) {
  const { content } = useI18n();
  const copy = content.dashboard.pinterest;
  return (
    <>
      <ViewHeading title={copy.title} description={copy.description} />
      {state.status === "loading" ? (
        <PinterestSkeleton label={copy.loading} />
      ) : state.status === "error" || !state.overview ? (
        <section
          role={state.status === "error" ? "alert" : undefined}
          className={`${panelClass} flex flex-col items-center py-16 text-center`}
        >
          <span className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-[var(--workspace-tint)] text-[var(--workspace-muted)]">
            <Pin size={27} aria-hidden="true" />
          </span>
          <p className="max-w-sm text-sm leading-relaxed text-[var(--workspace-muted)]">
            {state.status === "error" ? copy.error : copy.empty}
          </p>
        </section>
      ) : (
        <PinterestPanels overview={state.overview} approve={approve} requestChange={requestChange} />
      )}
    </>
  );
}

function PinterestPanels({ overview, approve, requestChange }: { overview: PinterestOverview } & Omit<PinterestControls, "state">) {
  const { content } = useI18n();
  const copy = content.dashboard.pinterest;
  const { site, report, workflows, requests } = overview;
  const premium = site.plan === "premium";
  const [target, setTarget] = useState<Target | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const full = requests.filter((request) => request.status === "open").length >= MAX_OPEN_REQUESTS;
  const approved = getPinApproval(overview).approvedAt !== null;
  return (
    <div className="space-y-5">
      {workflows ? (
        <>
          <Status overview={{ ...overview, workflows }} />
          <Approval key={workflows.version} overview={overview} workflows={workflows} approve={approve} onAsk={() => setTarget("general")} />
          {premium && workflows.suggestion && <Suggestion suggestion={workflows.suggestion} overview={overview} />}
          <Numbers workflows={workflows} approved={approved} />
          <Pins pins={workflows.pins} approved={approved} onOpen={(pin) => setTarget({ pin })} />
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Boards boards={workflows.boards} />
            <Calendar calendar={workflows.calendar} />
          </div>
          <Flows workflows={workflows} approved={approved} onOpen={setTarget} />
        </>
      ) : (
        <section className={panelClass}><p className={mutedClass}>{copy.noPins}</p></section>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {report && <Report report={report} />}
        {workflows && <Requests requests={requests} workflows={workflows} onAsk={() => setTarget("general")} />}
      </div>
      {workflows && (
        <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
          {/* Focus the dialog itself: its first button is below the picture, and a phone would scroll past it. */}
          <DialogContent ref={dialog} initialFocus={dialog} className={`workspace-theme max-h-[88svh] overflow-y-auto ${target && target !== "general" && "pin" in target ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
            {target && (
              <Details target={target} workflows={workflows} approved={approved}>
                <ChangeForm target={target} full={full} send={requestChange} />
              </Details>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function Status({ overview }: { overview: PinterestOverview & { workflows: PinterestWorkflows } }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest;
  const { connection, updatedAt } = overview.workflows;
  const { tone, key, reason } = getPinStatus(overview, useNow());
  const { icon: Icon, box, mark } = bannerStyles[tone];
  return (
    <section role="status" className={`flex items-start gap-3 rounded-[20px] border p-5 sm:px-6 ${box}`}>
      <Icon size={20} className={`mt-0.5 shrink-0 ${mark}`} aria-hidden="true" />
      <div className="min-w-0">
        <h2 className={headingClass}>{copy.status[key].title}</h2>
        <p className="mt-1 text-[13px] leading-relaxed">
          {reason && <><ReportText>{reason}</ReportText>{" "}</>}
          {fill(copy.status[key].text, formatSeoDate(updatedAt, locale))}
        </p>
        {connection.state === "expires_soon" && key !== "expired" && <p className="mt-1 text-[13px] font-medium leading-relaxed text-[var(--workspace-warning)]">{copy.expiresSoon}</p>}
        {connection.account && connection.state !== "needs_connection" && (
          <p className={`${mutedClass} mt-1.5 break-words`}>{withName(copy.account, connection.account)}</p>
        )}
      </div>
    </section>
  );
}

function withName(template: string, name: string) {
  const [before, after] = template.split("{name}");
  return <>{before}<bdi>{name}</bdi>{after}</>;
}

function Approval({ overview, workflows, approve, onAsk }: {
  overview: PinterestOverview; workflows: PinterestWorkflows; approve: PinterestControls["approve"]; onAsk: () => void;
}) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest.approval;
  const shared = content.dashboard.email;
  const { approvedAt, waiting } = getPinApproval(overview);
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

  if (!waiting) {
    if (approvedAt === null) return null;
    return (
      <p role="status" className={`${panelClass} flex items-start gap-2.5 !py-4 text-[13px] leading-relaxed`}>
        <CircleCheck size={17} className="mt-0.5 shrink-0 text-[var(--commerce-green)]" aria-hidden="true" />
        <span>{fill(copy.approved, formatSeoDate(approvedAt, locale))}</span>
      </p>
    );
  }
  return (
    <section
      aria-labelledby="pinterest-approval"
      className="rounded-[20px] border border-[var(--workspace-warning)]/25 bg-[var(--workspace-warning-surface)] p-5 sm:p-6"
    >
      <h2 id="pinterest-approval" className={headingClass}>{copy.title}</h2>
      <div className="mt-2 max-w-3xl space-y-2 text-[13px] leading-relaxed">
        {workflows.summary && <p><ReportText>{workflows.summary}</ReportText></p>}
        <p className="text-[var(--workspace-muted)]">{copy.meaning}</p>
      </div>
      <div className="mt-4 flex flex-col gap-x-5 gap-y-3 lg:flex-row lg:items-center">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className="h-11 shrink-0 px-5" disabled={status === "saving"} aria-describedby="pinterest-photos" onClick={() => void submit()}>
            <CircleCheck aria-hidden="true" />
            {status === "saving" ? shared.approval.saving : shared.approval.approve}
          </Button>
          <Button variant="outline" className="h-11 shrink-0 bg-white px-4" onClick={onAsk}>
            <MessageSquare aria-hidden="true" />
            {shared.change.button}
          </Button>
        </div>
        <p id="pinterest-photos" className="max-w-md text-[13px] font-medium leading-relaxed max-lg:order-first">{copy.photos}</p>
      </div>
      {status === "error" && <p role="alert" className="mt-3 text-[13px] font-medium text-red-800">{shared.approval.error}</p>}
    </section>
  );
}

function Suggestion({ suggestion, overview }: { suggestion: NonNullable<PinterestWorkflows["suggestion"]>; overview: PinterestOverview }) {
  const { content } = useI18n();
  const copy = content.dashboard.pinterest.suggestion;
  const { waiting, approvedAt } = getPinApproval(overview);
  const included = overview.workflows?.flows.some((flow) => flow.key === suggestion.flowKey && flow.state === "proposed");
  return (
    <section className={`${panelClass} flex items-start gap-3.5`} aria-labelledby="pinterest-suggestion">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--workspace-tint)] text-[var(--commerce-deep)]">
        <Lightbulb size={17} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className={mutedClass}>{copy.title}</p>
        <h2 id="pinterest-suggestion" className="mt-0.5 text-base font-medium leading-snug"><ReportText>{suggestion.title}</ReportText></h2>
        <p className="mt-1.5 text-[13px] leading-relaxed"><ReportText>{suggestion.why}</ReportText></p>
        {!(included && approvedAt !== null) && <p className={`${mutedClass} mt-1`}>{included && waiting ? copy.waiting : copy.later}</p>}
      </div>
    </section>
  );
}

function Numbers({ workflows, approved }: { workflows: PinterestWorkflows; approved: boolean }) {
  const { content, locale } = useI18n();
  const { numbers: copy, metricLabels } = content.dashboard.pinterest;
  const { totals } = workflows;
  const count = new Intl.NumberFormat(locale);
  const results = getNumbers(workflows);
  const measured = results.some(({ value }) => value !== null);
  const reasons = [...new Set(results.flatMap(({ why }) => why ?? []))];
  // An approval given here settles everything that was waiting; the agent's own count follows with its next run.
  const states = [[copy.live, totals.live], [copy.scheduled, totals.scheduled], [copy.waiting, approved ? 0 : totals.waiting]] as const;
  return (
    <section className={panelClass} aria-labelledby="pinterest-numbers">
      <h2 id="pinterest-numbers" className={headingClass}>{copy.title}</h2>
      <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-6">
        {states.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col justify-between gap-1.5">
            <dt className={mutedClass}>{label}</dt>
            <dd className="text-[28px] font-medium leading-none tracking-[-1px] tabular-nums">{count.format(value)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 border-t border-[var(--workspace-line)] pt-5">
        {totals.resultsUntil && measured && <p className={`${mutedClass} mb-4`}>{fill(copy.until, formatDay(totals.resultsUntil, locale))}</p>}
        {measured ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 xl:grid-cols-6">
            {results.map(({ key, value, why }) => (
              <div key={key} className="min-w-0">
                <dt className={`${mutedClass} xl:min-h-9`}>{metricLabels[key]}</dt>
                {value === null ? (
                  <dd className="mt-1.5">
                    <span className="text-sm font-medium">{copy.missing}</span>
                    <span className={`${mutedClass} mt-1 block break-words`}>{why ? <ReportText>{why}</ReportText> : copy.noReason}</span>
                  </dd>
                ) : (
                  <dd className="mt-1.5 text-2xl font-medium leading-none tracking-[-.8px] tabular-nums">{formatAmount(key, value, totals.currency, locale)}</dd>
                )}
              </div>
            ))}
          </dl>
        ) : (
          <div className="text-[13px] leading-relaxed">
            <p className="font-medium">{copy.none}</p>
            {reasons.map((reason) => <p key={reason} className="mt-1 text-[var(--workspace-muted)]"><ReportText>{reason}</ReportText></p>)}
          </div>
        )}
        {measured && <p className="mt-5 max-w-3xl text-[11px] leading-relaxed text-[var(--workspace-subtle)]">{copy.note}</p>}
      </div>
    </section>
  );
}

/** The picture is on the agent's own address. When it cannot be loaded, the words around it still say what it is. */
function PinPicture({ pin, className = "" }: { pin: PinterestPin; className?: string }) {
  const { content } = useI18n();
  const copy = content.dashboard.pinterest.pins;
  const [failed, setFailed] = useState("");
  const missing = !pin.imageUrl || failed === pin.imageUrl;
  return (
    <span className={`relative block aspect-[2/3] w-full overflow-hidden bg-[var(--workspace-soft)] ${className}`}>
      {missing ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-[11px] leading-snug text-[var(--workspace-muted)]">
          <ImageOff size={20} aria-hidden="true" />
          {pin.imageUrl ? copy.noPicture : copy.pictureSoon}
        </span>
      ) : (
        // Another host serves this finished 1000 × 1500 picture, so the Next.js image service is not used.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={pin.imageUrl}
          alt={pin.altText}
          lang="en"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(pin.imageUrl!)}
          // A picture can already have failed before React listens for the error.
          ref={(image) => { if (image?.complete && image.naturalWidth === 0) setFailed(pin.imageUrl!); }}
        />
      )}
    </span>
  );
}

function Pins({ pins, approved, onOpen }: { pins: PinterestPin[]; approved: boolean; onOpen: (pin: PinterestPin) => void }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest.pins;
  const [chosen, setChosen] = useState<PinState | null>(null);
  const [rows, setRows] = useState(PIN_ROWS);
  const count = new Intl.NumberFormat(locale);
  const groups = PIN_STATES
    .map((state) => ({ state, pins: pins.filter((pin) => pinState(pin, approved) === state) }))
    .filter((group) => group.pins.length);
  // A state can become empty while it is chosen, for example after an approval.
  const group = groups.find(({ state }) => state === chosen);
  const choices: { state: PinState | null; pins: PinterestPin[] }[] = [{ state: null, pins }, ...groups];
  const shown = group?.pins ?? groups.flatMap((item) => item.pins);
  return (
    <section className={panelClass} aria-labelledby="pinterest-pins">
      <h2 id="pinterest-pins" className={headingClass}>{copy.title}</h2>
      {pins.length === 0 ? <p className={`${mutedClass} mt-1.5`}>{copy.none}</p> : (
        <>
          <p className={`${mutedClass} mt-1.5`}>{copy.hint}</p>
          {groups.length > 1 && (
            <div role="group" aria-label={copy.filter} className="mt-4 flex flex-wrap gap-2">
              {choices.map(({ state, pins: items }) => (
                <button
                  key={state ?? "all"}
                  type="button"
                  aria-pressed={(group?.state ?? null) === state}
                  onClick={() => { setChosen(state); setRows(PIN_ROWS); }}
                  className="min-h-9 rounded-full border border-[var(--workspace-line)] px-3.5 text-xs font-medium transition-colors hover:bg-[var(--workspace-soft)] aria-pressed:border-transparent aria-pressed:bg-[var(--commerce-deep)] aria-pressed:text-white motion-reduce:transition-none"
                >
                  {state ? copy.states[state] : copy.all} <span className="tabular-nums opacity-70">{count.format(items.length)}</span>
                </button>
              ))}
            </div>
          )}
          <ul className="mt-5 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5">
            {shown.slice(0, rows).map((pin) => {
              const state = pinState(pin, approved);
              return (
                <li key={pin.id} className="min-w-0">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => onOpen(pin)}
                    className="group block w-full rounded-2xl text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                  >
                    <PinPicture pin={pin} className="rounded-2xl border border-[var(--workspace-line)] transition-opacity group-hover:opacity-85 motion-reduce:transition-none" />
                    <span className="mt-2.5 block"><Pill className={pinStyles[state]}>{copy.states[state]}</Pill></span>
                    <span className="mt-1.5 line-clamp-2 text-[13px] font-medium leading-snug group-hover:underline"><ReportText>{pin.title}</ReportText></span>
                    <span className={`${mutedClass} mt-1 block`}><PinDay pin={pin} /></span>
                  </button>
                </li>
              );
            })}
          </ul>
          {shown.length > rows && (
            <Button variant="outline" className="mt-6 h-11 w-full sm:w-auto sm:px-6" onClick={() => setRows(rows + PIN_ROWS)}>
              {copy.more} ({count.format(shown.length - rows)})
            </Button>
          )}
        </>
      )}
    </section>
  );
}

/** A planned day means "not before". A Pin that was stopped has no day to look forward to. */
function PinDay({ pin }: { pin: PinterestPin }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest.pins;
  if (pin.state === "published") return pin.publishedAt === undefined ? null : fill(copy.published, formatSeoDate(pin.publishedAt, locale));
  if (pin.state === "removed" || pin.state === "failed") return null;
  return fill(copy.planned, formatSeoDate(pin.plannedAt, locale));
}

function Details({ target, workflows, approved, children }: {
  target: Target; workflows: PinterestWorkflows; approved: boolean; children: ReactNode;
}) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest;
  if (target === "general") {
    return (
      <>
        <div className="pe-8">
          <DialogTitle className="text-lg leading-snug">{content.dashboard.email.change.button}</DialogTitle>
          <DialogDescription className="mt-1 text-xs">{copy.title}</DialogDescription>
        </div>
        {children}
      </>
    );
  }
  if ("pin" in target) return <PinDetails pin={target.pin} workflows={workflows} approved={approved}>{children}</PinDetails>;
  const { flow, step } = target;
  const numbers = step && [step.count && `${new Intl.NumberFormat(locale).format(step.count.value)} ${step.count.label}`, formatPinStats(step.stats, copy.stats, locale)].filter(Boolean).join(" · ");
  return (
    <>
      <div className="pe-8">
        <DialogDescription className="flex items-center gap-1.5 text-xs">
          {step && <StepIcon type={step.type} className={step.type === "trigger" ? "bg-primary" : ""} />}
          {step ? copy.stepTypes[step.type] : content.dashboard.email.change.button}
        </DialogDescription>
        <DialogTitle className="mt-2 text-lg leading-snug"><ReportText>{step?.title ?? flow.name}</ReportText></DialogTitle>
        {step?.detail && <p className={`${mutedClass} mt-1.5`}><ReportText>{step.detail}</ReportText></p>}
        {numbers && <p className={`${mutedClass} mt-1.5 tabular-nums`}>{numbers}</p>}
      </div>
      {children}
    </>
  );
}

function PinDetails({ pin, workflows, approved, children }: {
  pin: PinterestPin; workflows: PinterestWorkflows; approved: boolean; children: ReactNode;
}) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest;
  const state = pinState(pin, approved);
  const board = workflows.boards.find((item) => item.key === pin.boardKey);
  const link = cleanLink(pin.link);
  const facts: [label: string, value: ReactNode][] = [
    [copy.pin.product, <ReportText key="product">{pin.product}</ReportText>],
    [copy.pin.text, <ReportText key="text">{pin.description}</ReportText>],
    [copy.pin.altText, <ReportText key="alt">{pin.altText}</ReportText>],
    [copy.pin.board, board && <ReportText key="board">{board.name}</ReportText>],
    pin.state === "published"
      ? [copy.pin.published, pin.publishedAt !== undefined && formatSeoDate(pin.publishedAt, locale)]
      : [copy.pin.planned, pin.state !== "removed" && pin.state !== "failed" && fill(copy.pins.planned, formatSeoDate(pin.plannedAt, locale))],
    [copy.pin.link, <a key="link" href={link} target="_blank" rel="noreferrer" className="break-all underline underline-offset-2 hover:text-[var(--commerce-green)]"><bdi>{link.replace(/^https:\/\/(www\.)?/, "")}</bdi></a>],
  ];
  return (
    <div className="grid gap-5 sm:grid-cols-[240px_minmax(0,1fr)] sm:gap-6">
      <PinPicture pin={pin} className="mx-auto max-w-60 self-start rounded-2xl border border-[var(--workspace-line)]" />
      <div className="min-w-0 space-y-4">
        <div className="sm:pe-8">
          <DialogDescription render={<div />}><Pill className={pinStyles[state]}>{copy.pins.states[state]}</Pill></DialogDescription>
          <DialogTitle className="mt-2.5 text-lg leading-snug"><ReportText>{pin.title}</ReportText></DialogTitle>
          {pin.stateReason && (
            <p className="mt-2 flex items-start gap-2 text-[13px] leading-relaxed">
              <CircleAlert size={16} className="mt-0.5 shrink-0 text-[var(--workspace-warning)]" aria-hidden="true" />
              <ReportText>{pin.stateReason}</ReportText>
            </p>
          )}
        </div>
        <dl className="space-y-3 text-[13px] leading-relaxed">
          {facts.map(([label, value]) => value && (
            <div key={label}>
              <dt className="text-[11px] text-[var(--workspace-muted)]">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {pin.state === "published" && <PinResults pin={pin} workflows={workflows} />}
        {pin.url && (
          <a href={pin.url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 text-[13px] font-medium underline underline-offset-2 hover:text-[var(--commerce-green)]">
            {copy.pin.open}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        )}
        {children}
      </div>
    </div>
  );
}

function PinResults({ pin, workflows }: { pin: PinterestPin; workflows: PinterestWorkflows }) {
  const { content, locale } = useI18n();
  const { numbers: copy, metricLabels, pin: labels } = content.dashboard.pinterest;
  const keys: Exclude<NumberKey, "revenue">[] = ["impressions", "saves", "clicks", "visits", "orders"];
  const missing = keys.filter((key) => pin.stats?.[key] === undefined);
  const reasons = [...new Set(missing.flatMap((key) => workflows.missing?.find(({ what }) => what === key)?.why ?? []))];
  return (
    <section aria-label={labels.results} className="rounded-xl border border-[var(--workspace-line)] bg-[var(--workspace-surface)] p-4">
      <h3 className="text-[13px] font-medium">{labels.results}</h3>
      <dl className="mt-2 space-y-1.5 text-[13px] leading-relaxed">
        {keys.map((key) => {
          const value = pin.stats?.[key];
          return (
            <div key={key} className="flex items-baseline justify-between gap-4">
              <dt className="text-[var(--workspace-muted)]">{metricLabels[key]}</dt>
              <dd className="shrink-0 font-medium tabular-nums">{value === undefined ? copy.missing : formatAmount(key, value, undefined, locale)}</dd>
            </div>
          );
        })}
      </dl>
      {missing.length > 0 && (
        <p className={`${mutedClass} mt-2`}>{reasons.length ? reasons.map((reason) => <ReportText key={reason}>{`${reason} `}</ReportText>) : copy.noReason}</p>
      )}
    </section>
  );
}

function ChangeForm({ target, full, send }: { target: Target; full: boolean; send: PinterestControls["requestChange"] }) {
  const { content } = useI18n();
  const copy = content.dashboard.email.change;
  const { kinds: labels, pin: pinCopy } = content.dashboard.pinterest;
  const pin = target !== "general" && "pin" in target ? target.pin : null;
  const flow = target !== "general" && "flow" in target ? target.flow : null;
  const step = target !== "general" && "flow" in target ? target.step : null;
  const kinds: PinterestRequest["kind"][] = pin
    ? pin.state === "published" ? ["remove_pin", "picture", "wording", "other"] : ["wording", "picture", "timing", "remove_pin", "other"]
    : flow ? ["timing", "wording", "picture", "fewer_pins", "stop_flow", "other"]
    : ["wording", "picture", "timing", "fewer_pins", "new_idea", "other"];
  const [open, setOpen] = useState(!pin && !step);
  const [kind, setKind] = useState(kinds[0]);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit() {
    setStatus("sending");
    try {
      await send({ kind, message: message.trim(), ...(pin && { flowKey: pin.flowKey, pinId: pin.id }), ...(flow && { flowKey: flow.key }) });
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
        {pin ? pinCopy.change : copy.button}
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
        <NativeSelect className="mt-1.5 w-full font-normal [&_select]:h-11" value={kind} onChange={(event) => setKind(event.target.value as PinterestRequest["kind"])}>
          {kinds.map((item) => <NativeSelectOption key={item} value={item}>{labels[item]}</NativeSelectOption>)}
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

function Boards({ boards }: { boards: PinterestWorkflows["boards"] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest.boards;
  return (
    <section className={panelClass} aria-labelledby="pinterest-boards">
      <h2 id="pinterest-boards" className={headingClass}>{copy.title}</h2>
      {boards.length === 0 ? <p className={`${mutedClass} mt-1.5`}>{copy.none}</p> : (
        <>
          <p className={`${mutedClass} mt-1.5`}>{copy.hint}</p>
          <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
            {boards.map((board) => (
              <li key={board.key} className="py-3.5 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-medium leading-snug"><ReportText>{board.name}</ReportText></h3>
                  <Pill className={stateStyles[board.state === "created" ? "on" : "off"]}>{copy[board.state]}</Pill>
                </div>
                <p className={`${mutedClass} mt-1 break-words`}><ReportText>{board.description}</ReportText></p>
                <p className={`${mutedClass} mt-1 tabular-nums`}>{fill(copy.count, new Intl.NumberFormat(locale).format(board.pins))}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Calendar({ calendar }: { calendar: PinterestWorkflows["calendar"] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest.calendar;
  const pins = content.dashboard.pinterest.boards.count;
  return (
    <section className={panelClass} aria-labelledby="pinterest-calendar">
      <h2 id="pinterest-calendar" className={headingClass}>{copy.title}</h2>
      {calendar.length === 0 ? <p className={`${mutedClass} mt-1.5`}>{copy.none}</p> : (
        <>
          <p className={`${mutedClass} mt-1.5`}>{copy.hint}</p>
          <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
            {[...calendar].sort((a, b) => a.from.localeCompare(b.from)).map((season, index) => (
              <li key={`${season.key}-${index}`} className="py-3.5 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <h3 className="text-sm font-medium leading-snug"><ReportText>{season.title}</ReportText></h3>
                  <p className="text-[13px] tabular-nums">{formatDays(season.from, season.to, locale)}</p>
                </div>
                <p className={`${mutedClass} mt-1 tabular-nums`}>
                  {fill(pins, new Intl.NumberFormat(locale).format(season.pins))}
                  {season.date && <> · {fill(copy.day, formatDay(season.date, locale))}</>}
                </p>
                {season.note && <p className={`${mutedClass} mt-1 break-words`}><ReportText>{season.note}</ReportText></p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Flows({ workflows: { flows }, approved, onOpen }: { workflows: PinterestWorkflows; approved: boolean; onOpen: (target: Target) => void }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest;
  const shared = content.dashboard.email;
  const [chosen, setChosen] = useState("");
  const flow =
    flows.find((item) => item.key === chosen) ??
    flows.find((item) => pinFlowState(item, approved) === "proposed") ??
    flows[0];
  const state = pinFlowState(flow, approved);
  const count = new Intl.NumberFormat(locale);
  return (
    <section className={panelClass} aria-labelledby="pinterest-flows">
      <h2 id="pinterest-flows" className={headingClass}>{copy.flowsTitle}</h2>
      <p className={`${mutedClass} mt-1.5`}>{copy.flowsHint}</p>
      <div className="mt-5 grid gap-6 lg:grid-cols-[210px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)]">
        {flows.length > 1 && (
          <>
            <label className="block text-xs text-[var(--workspace-muted)] lg:hidden">
              {copy.chooseFlow}
              <NativeSelect className="mt-1.5 w-full [&_select]:h-11 [&_select]:text-foreground" value={flow.key} onChange={(event) => setChosen(event.target.value)}>
                {flows.map((item) => (
                  <NativeSelectOption key={item.key} value={item.key}>
                    {item.name} ({shared.flowStates[pinFlowState(item, approved)]})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <ul aria-label={copy.chooseFlow} className="hidden space-y-1 lg:block">
              {flows.map((item) => {
                const itemState = pinFlowState(item, approved);
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      aria-current={item === flow ? "true" : undefined}
                      onClick={() => setChosen(item.key)}
                      className="flex w-full flex-col items-start gap-1.5 rounded-xl border border-transparent px-3 py-2.5 text-start text-[13px] font-medium leading-snug transition-colors hover:bg-[var(--workspace-surface)] aria-[current]:border-[var(--workspace-line)] aria-[current]:bg-[var(--workspace-soft)] motion-reduce:transition-none"
                    >
                      <ReportText>{item.name}</ReportText>
                      <Pill className={stateStyles[itemState]}>{shared.flowStates[itemState]}</Pill>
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
                <Pill className={stateStyles[state]}>{shared.flowStates[state]}</Pill>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--workspace-muted)]"><ReportText>{flow.goal}</ReportText></p>
            </div>
            <Button variant="outline" className="h-10 px-3.5" onClick={() => onOpen({ flow, step: null })}>
              <MessageSquare aria-hidden="true" />
              {shared.change.button}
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
              <span className="font-medium text-[var(--workspace-ink)]">{shared.why}: </span>
              <ReportText>{flow.why}</ReportText>
            </p>
          )}
          <Collapsible className="mt-5 border-t border-[var(--workspace-line)] pt-2">
            <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-3 text-start text-[13px] font-medium hover:text-[var(--commerce-green)]">
              {copy.legendTitle}
              <ChevronDown size={16} className="transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent className="pb-2 pt-2"><FlowLegend labels={copy.legend} /></CollapsibleContent>
          </Collapsible>
          <div className="mt-2 border-t border-[var(--workspace-line)] pt-6">
            <FlowGraph
              key={flow.key}
              nodes={flow.nodes}
              edges={flow.edges}
              label={shared.graphLabel.replace("{name}", flow.name)}
              typeLabels={copy.stepTypes}
              note={(node) => formatPinStats(node.stats, copy.stats, locale) ?? (node.count ? `${count.format(node.count.value)} ${node.count.label}` : null)}
              onSelect={(step) => onOpen({ flow, step })}
            />
          </div>
          <Collapsible className="mt-5 border-t border-[var(--workspace-line)] pt-2">
            <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-3 text-start text-[13px] font-medium hover:text-[var(--commerce-green)]">
              {shared.stepsAsList}
              <ChevronDown size={16} className="transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              <FlowList nodes={flow.nodes} edges={flow.edges} typeLabels={copy.stepTypes} then={shared.then} />
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
    </section>
  );
}

function Report({ report }: { report: PinterestReport }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.pinterest;
  const { seo, email } = content.dashboard;
  const StatusIcon = report.status === "good" ? CircleCheck : CircleAlert;
  const more = report.actions.length - ACTION_ROWS;
  const changes = report.metrics.map((metric) => getPinMetricChange(metric, report.source, seo.change, locale));
  return (
    <section className={panelClass} aria-labelledby="pinterest-report">
      <h2 id="pinterest-report" className={headingClass}>{copy.reportTitle}</h2>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${statusStyles[report.status]}`}>
          <StatusIcon size={14} aria-hidden="true" />
          {seo.statusLabels[report.status]}
        </span>
        <p className={mutedClass}>
          {report.periodStart && report.periodEnd
            ? formatDays(report.periodStart, report.periodEnd, locale)
            : fill(email.reportFrom, formatSeoDate(report.generatedAt, locale))}
        </p>
      </div>
      <p className="mt-3 text-base font-medium leading-snug"><ReportText>{report.headline}</ReportText></p>
      {report.metrics.length > 0 && (
        <>
          <dl aria-label={seo.metricsLabel} className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-[var(--workspace-line)] pt-4 sm:grid-cols-3">
            {report.metrics.map((metric, index) => <Metric key={metric.key} metric={metric} change={changes[index]} />)}
          </dl>
          {changes.some(Boolean) && <p className="mt-4 text-[11px] text-[var(--workspace-subtle)]">{seo.comparison}</p>}
        </>
      )}
      {report.actions.length > 0 && (
        <ul aria-label={email.actions.title} className="mt-4 divide-y divide-[var(--workspace-line)] border-t border-[var(--workspace-line)]">
          {sortActions(report.actions).slice(0, ACTION_ROWS).map((action, index) => (
            <li key={`${action.key}-${index}`} className="flex items-start justify-between gap-3 py-3.5 last:pb-0">
              <div className="min-w-0">
                <h3 className="text-sm font-medium leading-snug"><ReportText>{action.title}</ReportText></h3>
                <p className={`${mutedClass} mt-1`}><ReportText>{(action.status === "done" && action.result) || action.why}</ReportText></p>
              </div>
              <Pill className={actionStyles[action.status]}>{email.actions[action.status]}</Pill>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <More count={new Intl.NumberFormat(locale).format(more)} />}
    </section>
  );
}

function Metric({ metric, change }: { metric: PinterestMetric; change: ReturnType<typeof getPinMetricChange> }) {
  const { content, locale } = useI18n();
  const ChangeIcon = change?.direction === "up" ? ArrowUp : ArrowDown;
  return (
    <div className="flex min-w-0 flex-col">
      <dt className={mutedClass}>{content.dashboard.pinterest.metricLabels[metric.key]}</dt>
      <dd className="mt-1">
        <span className="text-xl font-medium leading-none tracking-[-.5px] tabular-nums">{formatEmailMetric({ ...metric, key: "orders" }, locale)}</span>
        {change && (
          <span className={`mt-1 flex items-center gap-1 text-xs font-medium ${toneStyles[change.tone]}`}>
            {change.direction !== "same" && <ChangeIcon size={13} strokeWidth={2.5} aria-hidden="true" />}
            {change.text}
          </span>
        )}
      </dd>
    </div>
  );
}

function Requests({ requests, workflows, onAsk }: { requests: PinterestRequest[]; workflows: PinterestWorkflows; onAsk: () => void }) {
  const { content, locale } = useI18n();
  const { requests: copy, change } = content.dashboard.email;
  const kinds = content.dashboard.pinterest.kinds;
  const more = requests.length - REQUEST_ROWS;
  return (
    <section className={panelClass} aria-labelledby="pinterest-requests">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="pinterest-requests" className={headingClass}>{copy.title}</h2>
        <Button variant="outline" className="h-10 px-3.5" onClick={onAsk}>
          <MessageSquare aria-hidden="true" />
          {change.button}
        </Button>
      </div>
      {requests.length ? (
        <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
          {requests.slice(0, REQUEST_ROWS).map((request) => {
            // A later version may no longer have the Pin or the flow.
            const about =
              workflows.pins.find((pin) => pin.id === request.pinId)?.title ??
              workflows.flows.find((flow) => flow.key === request.flowKey)?.name;
            return (
              <li key={request.id} className="py-3.5 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-medium leading-snug">{kinds[request.kind]}</h3>
                  <Pill className={requestStyles[request.status]}>{copy[request.status]}</Pill>
                </div>
                <p className={`${mutedClass} mt-1`}>
                  {formatSeoDate(request.createdAt, locale, false)}
                  {about && <> · <ReportText>{about}</ReportText></>}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed break-words whitespace-pre-line" dir="auto">{request.message}</p>
                {request.reply && (
                  <p className="mt-2 border-s-2 border-[var(--commerce-green)] ps-3 text-[13px] leading-relaxed break-words">
                    <span className="text-xs text-[var(--workspace-muted)]">{copy.answer}: </span>
                    <ReportText>{request.reply}</ReportText>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={`${mutedClass} mt-3`}>{copy.none}</p>
      )}
      {more > 0 && <More count={new Intl.NumberFormat(locale).format(more)} />}
    </section>
  );
}

/** One line on the overview, only once there is something to open. */
export function PinterestOverviewLink({ state, onOpen }: { state: PinterestState; onOpen: () => void }) {
  const { content } = useI18n();
  const copy = content.dashboard.pinterest;
  const now = useNow();
  if (state.status !== "ready" || !state.overview) return null;
  const { workflows, report } = state.overview;
  const { waiting } = getPinApproval(state.overview);
  // A problem says more than an older report. Everything else is the report's own headline.
  const status = workflows && getPinStatus({ ...state.overview, workflows }, now);
  const text = waiting ? copy.overviewApproval : status?.tone === "problem" ? copy.status[status.key].title : null;
  if (!text && !report) return null;
  return (
    <button
      onClick={onOpen}
      className="group mb-7 flex w-full items-center gap-3 rounded-[18px] border border-[var(--workspace-line)] bg-white px-5 py-3.5 text-start transition-colors hover:bg-[var(--workspace-soft)] motion-reduce:transition-none"
    >
      <Pin size={16} className="shrink-0 text-[var(--commerce-green)]" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-[13px] leading-relaxed">{text ?? <ReportText>{report!.headline}</ReportText>}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--workspace-muted)]">
        <span className="max-sm:sr-only">{copy.overviewLink}</span>
        <ArrowRight size={14} className="rtl:rotate-180" aria-hidden="true" />
      </span>
    </button>
  );
}

function PinterestSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label}>
      <div className="space-y-5">
        <div className={panelClass}>
          <SkeletonBlock className="h-6 w-48" />
          <SkeletonBlock className="mt-3 h-4 w-full max-w-md" />
        </div>
        <div className={`${panelClass} grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5`}>
          {[0, 1, 2, 3].map((item) => <SkeletonBlock key={item} className="aspect-[2/3] w-full rounded-2xl" />)}
        </div>
      </div>
    </LoadingRegion>
  );
}
