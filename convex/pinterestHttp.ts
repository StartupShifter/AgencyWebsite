import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { json } from "./httpAuth";
import { authorized, errorText, read, unauthorized } from "./emailHttp";
import { parseSlug } from "./emailValidators";
import { parsePinterestAnswer, parsePinterestReport, parsePinterestWorkflows } from "./pinterestValidators";

/** The Pinterest agents, the agency CLI and these routes share the documents in agents/pinterest_contract/README.md. */

/** 120 Pins take about 250 KB. Convex stores at most 1 MB in one row. */
const MAX_WORKFLOWS_KB = 512;

export const ingestReport = httpAction(async (ctx, request) => {
  if (!await authorized(request)) return unauthorized();
  const { parsed, response } = await read(request, "report", 64, input => parsePinterestReport(input, Date.now()));
  if (!parsed) return response;
  try {
    return json({ ok: true, ...await ctx.runMutation(internal.pinterest.ingestReport, parsed) });
  } catch {
    return json({ error: "The report could not be stored. Send it again." }, 500);
  }
});

export const ingestWorkflows = httpAction(async (ctx, request) => {
  if (!await authorized(request)) return unauthorized();
  const { parsed, response } = await read(request, "workflow document", MAX_WORKFLOWS_KB, input => parsePinterestWorkflows(input, Date.now()));
  if (!parsed) return response;
  try {
    return json({ ok: true, ...await ctx.runMutation(internal.pinterest.ingestWorkflows, parsed) });
  } catch (error) {
    const message = errorText(error);
    return message ? json({ error: message }, 400) : json({ error: "The workflows could not be stored. Send them again." }, 500);
  }
});

export const listRequests = httpAction(async (ctx, request) => {
  if (!await authorized(request)) return unauthorized();
  let slug: string;
  try {
    slug = parseSlug(new URL(request.url).searchParams.get("slug"), "slug");
  } catch (error) {
    return json({ error: errorText(error) ?? "slug is required." }, 400);
  }
  return json({ schema: "pinterest-requests/1", ...await ctx.runQuery(internal.pinterest.openRequests, { slug }) });
});

export const answerRequest = httpAction(async (ctx, request) => {
  if (!await authorized(request)) return unauthorized();
  const { parsed, response } = await read(request, "answer", 8, parsePinterestAnswer);
  if (!parsed) return response;
  try {
    const found = await ctx.runMutation(internal.pinterest.storeAnswer, parsed);
    return found ? json({ ok: true }) : json({ error: "This request does not exist for this client." }, 404);
  } catch {
    return json({ error: "The answer could not be stored. Send it again." }, 500);
  }
});
