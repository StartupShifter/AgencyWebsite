"use client";

import { useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { WhatsappChange, WhatsappOverview, WhatsappState } from "@/lib/whatsapp-report";

export type WhatsappControls = {
  state: WhatsappState;
  approve: (version: string) => Promise<unknown>;
  requestChange: (change: WhatsappChange) => Promise<unknown>;
};

/** The signed-in client's WhatsApp flows. Like useSeoReport, an error here cannot take down the rest of the workspace. */
export function useWhatsapp(sample?: WhatsappState): WhatsappControls {
  const { isAuthenticated } = useConvexAuth();
  const enabled = isAuthenticated && !sample;
  const queries = useMemo(
    (): Parameters<typeof useQueries>[0] => (enabled ? { whatsapp: { query: api.whatsapp.getMine, args: {} } } : {}),
    [enabled],
  );
  const overview: WhatsappOverview | null | Error | undefined = useQueries(queries).whatsapp;
  const approve = useMutation(api.whatsapp.approve);
  const requestChange = useMutation(api.whatsapp.requestChange);
  const preview = usePreview(sample);
  if (preview) return preview;
  return {
    state: overview === undefined ? { status: "loading" } : overview instanceof Error ? { status: "error" } : { status: "ready", overview },
    approve: version => approve({ version }),
    requestChange,
  };
}

/** Development preview only: approvals and requests stay in this browser tab. */
function usePreview(sample?: WhatsappState): WhatsappControls | null {
  const [state, setState] = useState(sample);
  if (!state) return null;
  const update = (change: (overview: WhatsappOverview) => Partial<WhatsappOverview>) =>
    setState(before => (before?.status === "ready" && before.overview ? { ...before, overview: { ...before.overview, ...change(before.overview) } } : before));
  return {
    state,
    approve: async version => update(() => ({ approval: { version, approvedAt: Date.now() } })),
    requestChange: async change => update(({ requests }) => ({
      requests: [{
        ...change,
        id: `preview-${requests.length}` as WhatsappOverview["requests"][number]["id"],
        createdAt: Date.now(),
        status: "open" as const,
      }, ...requests],
    })),
  };
}
