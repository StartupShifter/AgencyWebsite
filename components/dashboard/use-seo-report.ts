"use client";

import { useMemo } from "react";
import { useConvexAuth, useQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { SeoOverview, SeoState } from "@/lib/seo-report";

/**
 * The signed-in client's SEO report. `useQueries` hands errors back instead of throwing them,
 * so a problem with this one report cannot take down the rest of the workspace.
 */
export function useSeoReport(sample?: SeoState): SeoState {
  const { isAuthenticated } = useConvexAuth();
  const enabled = isAuthenticated && !sample;
  const queries = useMemo(
    (): Parameters<typeof useQueries>[0] => (enabled ? { report: { query: api.seo.getMine, args: {} } } : {}),
    [enabled],
  );
  const report: SeoOverview | null | Error | undefined = useQueries(queries).report;
  if (sample) return sample;
  if (report === undefined) return { status: "loading" };
  if (report instanceof Error) return { status: "error" };
  return { status: "ready", overview: report };
}
