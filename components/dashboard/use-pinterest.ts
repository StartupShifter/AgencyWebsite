"use client";

import { useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { PinterestChange, PinterestOverview, PinterestState } from "@/lib/pinterest-report";

export type PinterestControls = {
  state: PinterestState;
  approve: (version: string) => Promise<unknown>;
  requestChange: (change: PinterestChange) => Promise<unknown>;
};

/** The signed-in client's Pins. Like useEmail, an error here cannot take down the rest of the workspace. */
export function usePinterest(sample?: PinterestState): PinterestControls {
  const { isAuthenticated } = useConvexAuth();
  const enabled = isAuthenticated && !sample;
  const queries = useMemo(
    (): Parameters<typeof useQueries>[0] => (enabled ? { pinterest: { query: api.pinterest.getMine, args: {} } } : {}),
    [enabled],
  );
  const overview: PinterestOverview | null | Error | undefined = useQueries(queries).pinterest;
  const approve = useMutation(api.pinterest.approve);
  const requestChange = useMutation(api.pinterest.requestChange);
  const preview = usePreview(sample);
  if (preview) return preview;
  return {
    state: overview === undefined ? { status: "loading" } : overview instanceof Error ? { status: "error" } : { status: "ready", overview },
    approve: version => approve({ version }),
    requestChange,
  };
}

/** Development preview only: approvals and requests stay in this browser tab. */
function usePreview(sample?: PinterestState): PinterestControls | null {
  const [state, setState] = useState(sample);
  if (!state) return null;
  const update = (change: (overview: PinterestOverview) => Partial<PinterestOverview>) =>
    setState(before => (before?.status === "ready" && before.overview ? { ...before, overview: { ...before.overview, ...change(before.overview) } } : before));
  return {
    state,
    approve: async version => update(() => ({ approval: { version, approvedAt: Date.now() } })),
    requestChange: async change => update(({ requests, workflows }) => ({
      requests: [{
        ...change,
        id: `preview-${requests.length}` as PinterestOverview["requests"][number]["id"],
        version: workflows?.version ?? "",
        createdAt: Date.now(),
        status: "open" as const,
      }, ...requests],
    })),
  };
}
