"use client";

import type { ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Search,
} from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { LoadingRegion, SkeletonBlock } from "@/components/skeletons/loading";
import { useI18n } from "@/context/i18n-context";
import {
  FIXED_ROWS,
  fill,
  formatMetric,
  formatSeoDate,
  getMetricChange,
  getSeoSummary,
  plural,
  type SeoIssue,
  type SeoMetric,
  type SeoOverview,
  type SeoReport,
  type SeoState,
} from "@/lib/seo-report";
import { ViewHeading } from "./dashboard-details";
import { panelClass } from "./dashboard-overview";

export const headingClass = "text-base font-medium tracking-[-.4px]";
export const mutedClass = "text-xs leading-relaxed text-[var(--workspace-muted)]";
export const statusStyles = {
  good: "bg-[var(--workspace-tint)] text-[var(--commerce-deep)]",
  attention: "bg-[var(--workspace-warning-surface)] text-[var(--workspace-warning)]",
  action: "bg-red-50 text-red-800",
};
export const toneStyles = {
  better: "text-[var(--commerce-green)]",
  worse: "text-[var(--workspace-warning)]",
  neutral: "text-[var(--workspace-muted)]",
};

/** Text written by the agency's report, which is always English. */
export function ReportText({ children }: { children: string }) {
  return (
    <bdi lang="en">{children}</bdi>
  );
}

export function SeoView({ state }: { state: SeoState }) {
  const { content } = useI18n();
  const copy = content.dashboard.seo;
  return (
    <>
      <ViewHeading title={copy.title} description={copy.description} />
      {state.status === "loading" ? (
        <SeoSkeleton label={copy.loading} />
      ) : state.status === "error" || !state.overview ? (
        <section
          role={state.status === "error" ? "alert" : undefined}
          className={`${panelClass} flex flex-col items-center py-16 text-center`}
        >
          <span className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-[var(--workspace-tint)] text-[var(--workspace-muted)]">
            <Search size={27} aria-hidden="true" />
          </span>
          <p className="max-w-sm text-sm leading-relaxed text-[var(--workspace-muted)]">
            {state.status === "error" ? copy.error : copy.empty}
          </p>
        </section>
      ) : (
        <SeoReportPanels overview={state.overview} />
      )}
    </>
  );
}

function SeoReportPanels({ overview }: { overview: SeoOverview }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.seo;
  const { report, metrics, fixed, moreFixed, working, moreWorking, setup, checks } = getSeoSummary(overview);
  const StatusIcon = report.status === "good" ? CircleCheck : CircleAlert;
  return (
    <div className="space-y-5">
      <section className={panelClass} aria-labelledby="seo-headline">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${statusStyles[report.status]}`}>
            <StatusIcon size={14} aria-hidden="true" />
            {copy.statusLabels[report.status]}
          </span>
          <p className={mutedClass}>
            {fill(copy.checkedOn, formatSeoDate(report.generatedAt, locale))} · <bdi>{overview.site.domain}</bdi>
          </p>
        </div>
        <h2 id="seo-headline" className="mt-4 max-w-3xl text-xl font-medium leading-snug tracking-[-.5px] sm:text-2xl">
          <ReportText>{report.headline}</ReportText>
        </h2>
        {metrics.length > 0 && <Metrics metrics={metrics} />}
      </section>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className={panelClass} aria-labelledby="seo-fixed">
          <h2 id="seo-fixed" className={headingClass}>{copy.fixedTitle}</h2>
          {fixed.length ? <FixedList issues={fixed} more={moreFixed} /> : <p className={`${mutedClass} mt-3`}>{copy.fixedNone}</p>}
          {setup && <SetupFixes report={setup} />}
        </section>
        <div className="space-y-5">
          <section className={panelClass} aria-labelledby="seo-working">
            <h2 id="seo-working" className={headingClass}>{copy.workingTitle}</h2>
            {working.length || moreWorking > 0 ? (
              <>
                <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
                  {working.map((issue) => (
                    <IssueRow
                      key={issue.key}
                      issue={issue}
                      detail="why"
                      aside={
                        <span className={`brief-status shrink-0 ${issue.status === "in_progress" ? "brief-status-answered" : "brief-status-pending"}`}>
                          {issue.status === "in_progress" ? copy.inProgress : copy.planned}
                        </span>
                      }
                    />
                  ))}
                </ul>
                <More count={moreWorking} />
              </>
            ) : (
              <p className="mt-3 flex items-start gap-2 text-[13px] leading-relaxed">
                <CircleCheck size={17} className="mt-0.5 text-[var(--commerce-green)]" aria-hidden="true" />
                {copy.workingNone}
              </p>
            )}
          </section>
          {checks.length > 0 && <WeeklyChecks checks={checks} />}
        </div>
      </div>
    </div>
  );
}

function Metrics({ metrics }: { metrics: SeoMetric[] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.seo;
  const changes = metrics.map((metric) => getMetricChange(metric, copy.change, locale));
  return (
    <div className="mt-6 border-t border-[var(--workspace-line)] pt-5">
      <dl aria-label={copy.metricsLabel} className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
        {metrics.map((metric, index) => {
          const change = changes[index];
          const ChangeIcon = change?.direction === "up" ? ArrowUp : ArrowDown;
          const label = copy.metricLabels[metric.key];
          return (
            <div key={metric.key} className="min-w-0">
              <dt className={mutedClass}>{label ?? <ReportText>{metric.label}</ReportText>}</dt>
              <dd className="mt-1.5">
                <span className="text-[28px] font-medium leading-none tracking-[-1px] tabular-nums">
                  {formatMetric(metric, locale)}
                </span>
                {metric.unit === "score" && (
                  <span className="text-xs text-[var(--workspace-muted)]"> / {formatMetric({ value: 100, unit: "score" }, locale)}</span>
                )}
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
      {changes.some(Boolean) && <p className="mt-5 text-[11px] text-[var(--workspace-subtle)]">{copy.comparison}</p>}
    </div>
  );
}

function FixedList({ issues, more }: { issues: SeoIssue[]; more: number }) {
  const { content, locale } = useI18n();
  return (
    <>
      <ul className="mt-2 divide-y divide-[var(--workspace-line)]">
        {issues.map((issue) => (
          <IssueRow
            key={issue.key}
            issue={issue}
            detail="change"
            icon={
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--workspace-tint)] text-[var(--commerce-green)]">
                <Check size={12} strokeWidth={3} aria-hidden="true" />
              </span>
            }
            aside={
              issue.pages > 0 && (
                <span className={`${mutedClass} shrink-0 whitespace-nowrap tabular-nums`}>
                  {plural(content.dashboard.seo.pages, issue.pages, locale)}
                </span>
              )
            }
          />
        ))}
      </ul>
      <More count={more} />
    </>
  );
}

function IssueRow({ issue, detail, icon, aside }: {
  issue: SeoIssue;
  detail: "change" | "why";
  icon?: ReactNode;
  aside: ReactNode;
}) {
  const { content } = useI18n();
  const translated = content.dashboard.seo.issueKinds[issue.kind];
  const text = issue[detail];
  return (
    <li className="flex items-start gap-3 py-3.5 last:pb-0">
      {icon}
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium leading-snug">
          {translated?.title ?? <ReportText>{issue.title}</ReportText>}
        </h3>
        {text && (
          <p className={`${mutedClass} mt-1`}>
            {detail === "why" && translated ? translated.why : <ReportText>{text}</ReportText>}
          </p>
        )}
      </div>
      {aside}
    </li>
  );
}

function More({ count }: { count: number }) {
  const { content, locale } = useI18n();
  if (count <= 0) return null;
  return (
    <p className={`${mutedClass} mt-3 border-t border-[var(--workspace-line)] pt-3`}>
      {fill(content.dashboard.seo.more, new Intl.NumberFormat(locale).format(count))}
    </p>
  );
}

function SetupFixes({ report }: { report: SeoReport }) {
  const { content, locale } = useI18n();
  const issues = report.issues.filter((issue) => issue.status === "fixed").slice(0, FIXED_ROWS);
  const label = plural(content.dashboard.seo.setupFixed, report.totals.fixed, locale);
  if (!issues.length) return <p className={`${mutedClass} mt-4 border-t border-[var(--workspace-line)] pt-4`}>{label}</p>;
  return (
    <Collapsible className="mt-4 border-t border-[var(--workspace-line)] pt-2">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-3 text-start text-[13px] font-medium hover:text-[var(--commerce-green)]">
        {label}
        <ChevronDown size={16} className="transition-transform group-data-[panel-open]:rotate-180" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <FixedList issues={issues} more={report.totals.fixed - issues.length} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function WeeklyChecks({ checks }: { checks: SeoOverview["history"] }) {
  const { content, locale } = useI18n();
  const copy = content.dashboard.seo.weekly;
  const number = new Intl.NumberFormat(locale);
  return (
    <section className={panelClass} aria-labelledby="seo-weekly">
      <h2 id="seo-weekly" className={headingClass}>{copy.title}</h2>
      <table className="mt-3 w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-xs text-[var(--workspace-muted)]">
            <th scope="col" className="pb-2 text-start font-normal">{copy.date}</th>
            <th scope="col" className="pb-2 text-end font-normal">{copy.fixed}</th>
            <th scope="col" className="pb-2 text-end font-normal">{copy.open}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--workspace-line)] border-t border-[var(--workspace-line)]">
          {checks.map((check) => (
            <tr key={check.reportId}>
              <th scope="row" className="py-2.5 text-start font-medium">
                {formatSeoDate(check.generatedAt, locale, false)}
                {check.source === "setup" && <span className="ms-2 text-xs font-normal text-[var(--workspace-muted)]">{copy.setup}</span>}
              </th>
              <td className="py-2.5 text-end">{number.format(check.fixed)}</td>
              <td className="py-2.5 text-end">{number.format(check.open)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** One line on the overview, only once there is a report to open. */
export function SeoOverviewLink({ state, onOpen }: { state: SeoState; onOpen: () => void }) {
  const { content } = useI18n();
  if (state.status !== "ready" || !state.overview) return null;
  const { report } = getSeoSummary(state.overview);
  return (
    <button
      onClick={onOpen}
      className="group mb-7 flex w-full items-center gap-3 rounded-[18px] border border-[var(--workspace-line)] bg-white px-5 py-3.5 text-start transition-colors hover:bg-[var(--workspace-soft)]"
    >
      <Search size={16} className="text-[var(--commerce-green)]" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-[13px] leading-relaxed">
        <ReportText>{report.headline}</ReportText>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--workspace-muted)]">
        <span className="max-sm:sr-only">{content.dashboard.seo.overviewLink}</span>
        <ArrowRight size={14} className="rtl:rotate-180" aria-hidden="true" />
      </span>
    </button>
  );
}

function SeoSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label}>
      <div className="space-y-5">
        <div className={panelClass}>
          <SkeletonBlock className="h-7 w-32 rounded-full" />
          <SkeletonBlock className="mt-5 h-6 w-full max-w-xl" />
          <div className="mt-8 grid grid-cols-2 gap-6 lg:grid-cols-4">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="space-y-3">
                <SkeletonBlock className="h-3 w-24" />
                <SkeletonBlock className="h-7 w-16" />
              </div>
            ))}
          </div>
        </div>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {[0, 1].map((item) => (
            <div key={item} className={`${panelClass} space-y-5`}>
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-10 w-full" />
              <SkeletonBlock className="h-10 w-full" />
            </div>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
