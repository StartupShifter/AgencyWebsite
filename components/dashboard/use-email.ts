"use client";

import { useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { EmailChange, EmailOverview, EmailState } from "@/lib/email-report";

export type EmailControls = {
  state: EmailState;
  approve: (version: string) => Promise<unknown>;
  requestChange: (change: EmailChange) => Promise<unknown>;
};

/** The signed-in client's email flows. Like useSeoReport, an error here cannot take down the rest of the workspace. */
export function useEmail(sample?: EmailState): EmailControls {
  const { isAuthenticated } = useConvexAuth();
  const enabled = isAuthenticated && !sample;
  const queries = useMemo(
    (): Parameters<typeof useQueries>[0] => (enabled ? { email: { query: api.email.getMine, args: {} } } : {}),
    [enabled],
  );
  const overview: EmailOverview | null | Error | undefined = useQueries(queries).email;
  const approve = useMutation(api.email.approve);
  const requestChange = useMutation(api.email.requestChange);
  const preview = usePreview(sample);
  if (preview) return preview;
  return {
    state: overview === undefined ? { status: "loading" } : overview instanceof Error ? { status: "error" } : { status: "ready", overview },
    approve: version => approve({ version }),
    requestChange,
  };
}

/** Development preview only: approvals and requests stay in this browser tab. */
function usePreview(sample?: EmailState): EmailControls | null {
  const [state, setState] = useState(sample);
  if (!state) return null;
  const update = (change: (overview: EmailOverview) => Partial<EmailOverview>) =>
    setState(before => (before?.status === "ready" && before.overview ? { ...before, overview: { ...before.overview, ...change(before.overview) } } : before));
  return {
    state,
    approve: async version => update(() => ({ approval: { version, approvedAt: Date.now() } })),
    requestChange: async change => update(({ requests, workflows }) => ({
      requests: [{
        ...change,
        id: `preview-${requests.length}` as EmailOverview["requests"][number]["id"],
        version: workflows?.version ?? "",
        createdAt: Date.now(),
        status: "open" as const,
      }, ...requests],
    })),
  };
}
