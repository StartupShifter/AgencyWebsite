"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, CircleHelp, Clock3, CornerLeftUp, Flag, ListChecks, MessageSquareText, PencilLine, Search, UserRound, Zap,
} from "lucide-react";
import { cn } from "cn";
import {
  placeWhatsappGraph, planWhatsappGraph,
  type WhatsappGraphEdge, type WhatsappGraphNode, type WhatsappJump, type WhatsappStepType,
} from "@/lib/whatsapp-graph";

// Kept identical in the client and admin apps (scripts/check-shared-backend.mjs). Colors come from tokens both apps define.

type Step = WhatsappGraphNode & { title: string };
type JumpLabels = { backTo: string; goesTo: string };
export const WHATSAPP_STEP_TYPES: WhatsappStepType[] = ["trigger", "menu", "message", "question", "lookup", "condition", "wait", "handover", "exit"];

const speech = "rounded-xl border-foreground/25 bg-card text-foreground shadow-sm hover:border-foreground/60";
const check = "rounded-xl border-amber-300 bg-amber-50 text-amber-950 hover:border-amber-500 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-100";
const checkBadge = "bg-amber-200/70 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200";
const steps: Record<WhatsappStepType, { icon: typeof Zap; card: string; badge: string }> = {
  trigger: { icon: Zap, card: "rounded-xl border-primary bg-primary text-primary-foreground hover:bg-primary/90", badge: "bg-white/20 text-primary-foreground" },
  wait: { icon: Clock3, card: "rounded-xl border-dashed border-foreground/30 bg-muted text-foreground hover:border-foreground/60", badge: "bg-card text-muted-foreground" },
  condition: { icon: CircleHelp, card: check, badge: checkBadge },
  lookup: { icon: Search, card: check, badge: checkBadge },
  message: { icon: MessageSquareText, card: speech, badge: "bg-primary/10 text-primary" },
  menu: { icon: ListChecks, card: speech, badge: "bg-primary/10 text-primary" },
  question: { icon: PencilLine, card: speech, badge: "bg-primary/10 text-primary" },
  handover: { icon: UserRound, card: "rounded-3xl border-foreground/30 bg-muted text-foreground hover:border-foreground/60", badge: "bg-foreground text-background" },
  exit: { icon: Flag, card: "rounded-3xl border-transparent bg-muted text-muted-foreground hover:border-foreground/30", badge: "bg-card text-muted-foreground" },
};

export function WhatsappStepIcon({ type, className }: { type: WhatsappStepType; className?: string }) {
  const { icon: Icon, badge } = steps[type];
  return (
    <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", badge, className)}>
      <Icon size={13} strokeWidth={2.25} aria-hidden="true" />
    </span>
  );
}

/** What each kind of step in this flow means, in the words the caller supplies. */
export function WhatsappGraphLegend({ nodes, labels }: { nodes: WhatsappGraphNode[]; labels: Record<WhatsappStepType, string> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
      {WHATSAPP_STEP_TYPES.filter(type => nodes.some(node => node.type === type)).map(type => (
        <li key={type} className="flex items-center gap-1.5">
          <WhatsappStepIcon type={type} className={type === "trigger" ? "bg-primary" : cn(type === "wait" || type === "exit" ? "bg-muted" : "")} />
          {labels[type]}
        </li>
      ))}
    </ul>
  );
}

/** "Finish · Goes to: Finished". The answer is left out when it says the same as the step. */
function Jump({ jump, title, labels }: { jump: WhatsappJump; title: string; labels: JumpLabels }) {
  const Icon = jump.back ? CornerLeftUp : ArrowRight;
  const [before, after = ""] = (jump.back ? labels.backTo : labels.goesTo).split("{step}");
  return (
    <span className="flex w-full items-start gap-1 rounded-lg bg-foreground/[.06] px-1.5 py-1 text-[11px] leading-snug">
      <Icon size={12} className="mt-px shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        {jump.label && jump.label !== title && <><bdi lang="en" className="font-medium">{jump.label}</bdi>{" · "}</>}
        {before}<bdi lang="en">{title}</bdi>{after}
      </span>
    </span>
  );
}

/**
 * One WhatsApp flow, top to bottom. Every step is a button in reading order; the lines are decoration,
 * and WhatsappGraphList says the same in words.
 */
export function WhatsappGraph<T extends Step>({ nodes, edges, label, typeLabels, jumpLabels, note, onSelect }: {
  nodes: T[];
  edges: WhatsappGraphEdge[];
  label: string;
  typeLabels: Record<WhatsappStepType, string>;
  /** For example "Back to: {step}". */
  jumpLabels: JumpLabels;
  /** A short line of numbers, or null when nothing was measured. */
  note: (node: T) => string | null;
  onSelect: (node: T) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{ available: number; heights: Map<string, number> }>({ available: 700, heights: new Map() });
  const plan = useMemo(() => planWhatsappGraph(nodes, edges), [nodes, edges]);
  const graph = useMemo(() => placeWhatsappGraph(plan, measured.available, measured.heights), [plan, measured]);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const labelOf = new Map([...plan.next.values()].flat().map(way => [way.id, way.label]));

  // Card heights depend on the text, the font and the width, so the browser measures them.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const cards = () => [...element.querySelectorAll<HTMLElement>("[data-place]")];
    const observer = new ResizeObserver(() => {
      const available = element.clientWidth;
      const heights = new Map(cards().map(card => [card.dataset.place!, card.offsetHeight]));
      setMeasured(before =>
        before.available === available && before.heights.size === heights.size && [...heights].every(([id, height]) => before.heights.get(id) === height)
          ? before
          : { available, heights });
    });
    observer.observe(element);
    for (const card of cards()) observer.observe(card);
    return () => observer.disconnect();
  }, [plan]);

  return (
    <div ref={frame} className="w-full overflow-x-auto" role="group" aria-label={label}>
      {/* Positions are physical pixels, so the drawing keeps its direction in right-to-left languages. */}
      <div dir="ltr" className="relative mx-auto my-1" style={{ width: graph.width, height: graph.height }}>
        <svg className="absolute inset-0 text-foreground/35" width={graph.width} height={graph.height} aria-hidden="true">
          <path
            d={graph.lines.map(({ from, to }) => `M ${from.x} ${from.y} L ${to.x} ${to.y}`).join(" ")}
            fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square"
          />
        </svg>
        {graph.cards.map(({ id, x, y }) => {
          const node = byId.get(id)!;
          const numbers = note(node);
          const answer = labelOf.get(id);
          const jumps = plan.jumps.get(id)!;
          return (
            <div key={id} data-place={id} className="absolute flex flex-col items-center" style={{ left: x, top: y, width: graph.cardWidth }}>
              {answer && (
                <span lang="en" aria-hidden="true" className="max-w-full rounded-xl border border-foreground/20 bg-card px-2 py-0.5 text-center text-[11px] leading-snug font-medium break-words text-foreground">
                  {answer}
                </span>
              )}
              {id !== plan.root && (
                <svg width={10} height={12} className="shrink-0" aria-hidden="true">
                  <path d="M 5 0 V 8" stroke="currentColor" strokeWidth={1.5} className="text-foreground/35" />
                  <path d="M 0.5 5.5 L 5 11.5 L 9.5 5.5 z" className="fill-foreground/60" />
                </svg>
              )}
              <button
                type="button"
                data-step={id}
                aria-haspopup="dialog"
                onClick={() => onSelect(node)}
                className={cn(
                  "flex w-full flex-col gap-1.5 border px-2.5 py-2 text-start transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                  steps[node.type].card,
                )}
              >
                <span className="flex w-full items-center gap-1.5 text-[11px] leading-tight opacity-85">
                  <WhatsappStepIcon type={node.type} />
                  <span className="min-w-0">{typeLabels[node.type]}</span>
                </span>
                <span className="w-full text-[13px] leading-snug font-medium break-words">
                  <bdi lang="en">{node.title}</bdi>
                </span>
                {numbers && <span className="w-full border-t border-foreground/10 pt-1.5 text-[11px] leading-snug tabular-nums opacity-85">{numbers}</span>}
                {jumps.map((jump, index) => <Jump key={index} jump={jump} title={byId.get(jump.to)!.title} labels={jumpLabels} />)}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The same flow in words, for screen readers, for phones and for anyone who prefers a list. */
export function WhatsappGraphList<T extends Step>({ nodes, edges, typeLabels, then, backTo }: {
  nodes: T[];
  edges: WhatsappGraphEdge[];
  typeLabels: Record<WhatsappStepType, string>;
  /** For example "Then: {step}". */
  then: string;
  backTo: string;
}) {
  const { order, jumps } = planWhatsappGraph(nodes, edges);
  const byId = new Map(nodes.map(node => [node.id, node]));
  return (
    <ol className="space-y-2.5 text-[13px] leading-relaxed">
      {order.map((id, index) => {
        const node = byId.get(id)!;
        return (
          <li key={id} className="flex gap-3">
            <span className="w-5 shrink-0 text-end text-muted-foreground tabular-nums">{index + 1}.</span>
            <div className="min-w-0">
              <span className="text-muted-foreground">{typeLabels[node.type]}: </span>
              <bdi lang="en" className="font-medium">{node.title}</bdi>
              <ul className="text-xs text-muted-foreground">
                {edges.filter(edge => edge.from === id).map((edge, position) => {
                  const back = jumps.get(id)!.some(jump => jump.to === edge.to && jump.back);
                  return (
                    <li key={position}>
                      {edge.label && <><bdi lang="en">{edge.label}</bdi>{" · "}</>}
                      {(back ? backTo : then).replace("{step}", `${order.indexOf(edge.to) + 1}. ${byId.get(edge.to)!.title}`)}
                    </li>
                  );
                })}
              </ul>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
