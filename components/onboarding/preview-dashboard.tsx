"use client";

import { useAssignedQuestionnaire } from "./use-assigned-questionnaire";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { useSessionId } from "convex-helpers/react/sessions";
import { api } from "@/convex/_generated/api";
import { ClientWorkspace } from "@/components/dashboard/client-workspace";
import { getSeoSample } from "@/components/dashboard/seo-preview-data";
import { getEmailSample } from "@/components/dashboard/email-preview-data";
import { getPinterestSample } from "@/components/dashboard/pinterest-preview-data";
import { getWhatsappSample } from "@/components/dashboard/whatsapp-preview-data";
import { DashboardLoading } from "@/components/dashboard/dashboard-shell";
import { answerText, type WorkspaceData } from "@/lib/onboarding/dashboard";
import { DEFAULT_DEFINITION } from "@/lib/onboarding/default-definition";
import { PreviewSessionProvider } from "./preview-session";
import { useI18n } from "@/context/i18n-context";

export function PreviewDashboard() {
  return (
    <Suspense fallback={<DashboardLoading preview />}><PreviewContent /></Suspense>
  );
}

function PreviewContent() {
  const params = useSearchParams();
  // The SEO view uses sample reports and works without a backend: ?view=seo&seo=premium|busy|one-time|resolved|empty|loading|error
  // The email view does the same: ?view=email&email=premium|one-time|empty|loading|error
  // And WhatsApp: ?view=whatsapp&whatsapp=premium|one-time|not-connected|empty|loading|error (and on|approved|paused|problem|not-connected-approved)
  // And the Pinterest view: ?view=pinterest&pinterest=premium|live|paused|expired|busy|one-time|empty|loading|error
  if (["seo", "email", "whatsapp", "pinterest"].some((name) => params.get("view") === name || params.has(name))) {
    return <SamplePreviewDashboard seo={params.get("seo")} email={params.get("email")} whatsapp={params.get("whatsapp")} pinterest={params.get("pinterest")} />;
  }
  return <PreviewSessionProvider><SavedPreviewDashboard /></PreviewSessionProvider>;
}

function SamplePreviewDashboard({ seo, email, whatsapp, pinterest }: { seo: string | null; email: string | null; whatsapp: string | null; pinterest: string | null }) {
  const { content } = useI18n();
  const data: WorkspaceData = {
    draft: null,
    questionnaire: { version: "preview", title: "", definition: DEFAULT_DEFINITION, customized: false },
    engagement: null,
    workspaceReady: false,
    pending: content.onboarding.previewPending,
    project: null,
    stages: [],
    activityLog: [],
    documents: [],
  };
  return (
    <ClientWorkspace
      preview
      name=""
      data={data}
      seoSample={getSeoSample(seo)}
      emailSample={getEmailSample(email)}
      whatsappSample={getWhatsappSample(whatsapp)}
      pinterestSample={getPinterestSample(pinterest)}
    />
  );
}

function SavedPreviewDashboard() {
  const { content } = useI18n();
  const [sessionId] = useSessionId();
  const assignment = useAssignedQuestionnaire(Boolean(sessionId), sessionId);
  const questionnaire = useQuery(api.onboardingPreview.getQuestionnaire, sessionId ? { sessionId } : "skip");
  const draft = useQuery(
    api.onboardingPreview.getDraft,
    sessionId ? { sessionId } : "skip",
  );
  if (assignment.error) return <p role="alert">{assignment.error}</p>;
  if (!assignment.ready || !questionnaire || !sessionId || draft === undefined) return <DashboardLoading preview />;
  return (
    <ClientWorkspace
      preview
      name={answerText(draft?.answers ?? {}, "P01.1")}
      data={{
        draft,
        questionnaire,
        engagement: null,
        workspaceReady: false,
        pending: content.onboarding.previewPending,
        project: null,
        stages: [],
        activityLog: [],
        documents: [],
      }}
    />
  );
}