"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChartNoAxesColumn, CircleHelp, Clock3, Flag, ImagePlus, Mail, Pin, ThumbsUp, Zap } from "lucide-react";
import { cn } from "cn";
import { placeGraph, planGraph, MAX_CARD, type GraphEdge, type GraphNode, type PinterestNode } from "@/lib/email-graph";

// Kept identical in the client and admin apps (scripts/check-shared-backend.mjs). Colors come from tokens both apps define.

type StepType = (GraphNode | PinterestNode)["type"];
type Step = { id: string; type: StepType; title: string };
const STEP_TYPES: StepType[] = ["trigger", "make", "condition", "approval", "wait", "email", "publish", "results", "exit"];

const steps: Record<StepType, { icon: typeof Mail; card: string; badge: string }> = {
  trigger: { icon: Zap, card: "rounded-xl border-primary bg-primary text-primary-foreground hover:bg-primary/90", badge: "bg-white/20 text-primary-foreground" },
  wait: { icon: Clock3, card: "rounded-xl border-dashed border-foreground/30 bg-muted text-foreground hover:border-foreground/60", badge: "bg-card text-muted-foreground" },
  condition: { icon: CircleHelp, card: "rounded-xl border-amber-300 bg-amber-50 text-amber-950 hover:border-amber-500 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-100", badge: "bg-amber-200/70 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" },
  email: { icon: Mail, card: "rounded-xl border-foreground/25 bg-card text-foreground shadow-sm hover:border-foreground/60", badge: "bg-primary/10 text-primary" },
  make: { icon: ImagePlus, card: "rounded-xl border-foreground/25 bg-card text-foreground shadow-sm hover:border-foreground/60", badge: "bg-primary/10 text-primary" },
  approval: { icon: ThumbsUp, card: "rounded-xl border-2 border-primary/60 bg-primary/5 text-foreground hover:border-primary", badge: "bg-primary text-primary-foreground" },
  publish: { icon: Pin, card: "rounded-xl border-foreground/25 bg-card text-foreground shadow-sm hover:border-foreground/60", badge: "bg-primary/10 text-primary" },
  results: { icon: ChartNoAxesColumn, card: "rounded-xl border-foreground/25 bg-card text-foreground shadow-sm hover:border-foreground/60", badge: "bg-primary/10 text-primary" },
  exit: { icon: Flag, card: "rounded-3xl border-transparent bg-muted text-foreground/85 hover:border-foreground/30", badge: "bg-card text-muted-foreground" },
};

export function StepIcon({ type, className }: { type: StepType; className?: string }) {
  const { icon: Icon, badge } = steps[type];
  return (
    <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", badge, className)}>
      <Icon size={13} strokeWidth={2.25} aria-hidden="true" />
    </span>
  );
}

/** What each kind of step means, in the words the caller supplies. */
export function EmailGraphLegend({ labels }: { labels: Partial<Record<StepType, string>> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
      {STEP_TYPES.filter(type => labels[type]).map(type => (
        <li key={type} className="flex items-center gap-1.5">
          <StepIcon type={type} className={type === "trigger" ? "bg-primary text-primary-foreground" : cn(type === "wait" || type === "exit" ? "bg-muted" : "")} />
          {labels[type]}
        </li>
      ))}
    </ul>
  );
}

/**
 * One email or Pinterest flow, top to bottom. Every step is a button in reading order; the lines are decoration,
 * and EmailGraphList says the same in words.
 */
export function EmailGraph<T extends Step>({ nodes, edges, label, typeLabels, note, onSelect }: {
  nodes: T[];
  edges: GraphEdge[];
  label: string;
  typeLabels: Record<T["type"], string>;
  /** A short line of numbers, or null when nothing was measured. */
  note: (node: T) => string | null;
  onSelect: (node: T) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{ available: number; heights: Map<string, number> }>({ available: MAX_CARD * 3, heights: new Map() });
  const plan = useMemo(() => planGraph(nodes, edges), [nodes, edges]);
  const graph = placeGraph(plan, measured.available, measured.heights);
  const byId = new Map(nodes.map(node => [node.id, node]));

  // Card heights depend on the text, the font and the width, so the browser measures them.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const cards = () => [...element.querySelectorAll<HTMLElement>("[data-step]")];
    const observer = new ResizeObserver(() => {
      const available = element.clientWidth;
      const heights = new Map(cards().map(card => [card.dataset.step!, card.offsetHeight]));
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
          {graph.lines.map(line => (
            <path key={line.key} d={line.path} fill="none" stroke="currentColor" strokeWidth={1.5} />
          ))}
          {/* One arrowhead per step, however many lines arrive there. */}
          {graph.cards.filter(({ id }) => byId.get(id)!.type !== "trigger").map(({ id, x, y }) => (
            <path key={id} d={`M ${x + graph.cardWidth / 2 - 4.5} ${y - 7} l 4.5 6 l 4.5 -6 z`} className="fill-foreground/60" />
          ))}
        </svg>
        {graph.lines.map(line => line.label && (
          <span
            key={line.key}
            lang="en"
            aria-hidden="true"
            className="absolute max-w-24 -translate-x-1/2 -translate-y-1/2 truncate rounded-full border border-foreground/20 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground"
            style={{ left: line.label.x, top: line.label.y }}
          >
            {line.label.text}
          </span>
        ))}
        {graph.cards.map(({ id, x, y }) => {
          const node = byId.get(id)!;
          const numbers = note(node);
          return (
            <button
              key={id}
              type="button"
              data-step={id}
              aria-haspopup="dialog"
              onClick={() => onSelect(node)}
              className={cn(
                "absolute flex flex-col gap-1.5 border px-2.5 py-2 text-start transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                steps[node.type].card,
              )}
              style={{ left: x, top: y, width: graph.cardWidth }}
            >
              <span className="flex w-full items-center gap-1.5 text-[11px] leading-tight opacity-85">
                <StepIcon type={node.type} />
                <span className="min-w-0">{typeLabels[node.type as T["type"]]}</span>
              </span>
              <span className="w-full text-[13px] font-medium leading-snug break-words">
                <bdi lang="en">{node.title}</bdi>
              </span>
              {numbers && <span className="w-full border-t border-foreground/10 pt-1.5 text-[11px] leading-snug tabular-nums opacity-85">{numbers}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The same flow in words, for screen readers and for anyone who prefers a list. */
export function EmailGraphList<T extends Step>({ nodes, edges, typeLabels, then }: {
  nodes: T[];
  edges: GraphEdge[];
  typeLabels: Record<T["type"], string>;
  /** For example "Then: {step}". */
  then: string;
}) {
  const { order } = planGraph(nodes, edges);
  const byId = new Map(nodes.map(node => [node.id, node]));
  return (
    <ol className="space-y-2.5 text-[13px] leading-relaxed">
      {order.map((id, index) => {
        const node = byId.get(id)!;
        return (
          <li key={id} className="flex gap-3">
            <span className="w-5 shrink-0 text-end text-muted-foreground tabular-nums">{index + 1}.</span>
            <div className="min-w-0">
              <span className="text-muted-foreground">{typeLabels[node.type as T["type"]]}: </span>
              <bdi lang="en" className="font-medium">{node.title}</bdi>
              <ul className="text-xs text-muted-foreground">
                {edges.filter(edge => edge.from === id).map((edge, position) => (
                  <li key={position}>
                    {edge.label && <><bdi lang="en">{edge.label}</bdi>{" · "}</>}
                    {then.replace("{step}", `${order.indexOf(edge.to) + 1}. ${byId.get(edge.to)!.title}`)}
                  </li>
                ))}
              </ul>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
