import { ConvexError } from "convex/values";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { json, validBearerToken } from "./httpAuth";
import { parseSlug } from "./emailValidators";
import { parseWhatsappAnswer, parseWhatsappReport, parseWhatsappWorkflows } from "./whatsappValidators";

/** The WhatsApp agents, the agency CLI and these routes share the documents in agents/whatsapp_contract/README.md. */
const authorized = (request: Request) => validBearerToken(request.headers.get("authorization"), process.env.SEO_INGEST_TOKEN);
const unauthorized = () => json({ error: "Unauthorized." }, 401);

/** Runs `parse` on a size-limited JSON body; an error comes back as a ready response. */
async function read<T>(
  request: Request, what: string, maxKb: number, parse: (input: unknown) => T,
): Promise<{ parsed: T; response?: undefined } | { parsed?: undefined; response: Response }> {
  const tooLarge = () => ({ response: json({ error: `The ${what} is larger than ${maxKb} KB.` }, 413) });
  if (Number(request.headers.get("content-length") ?? 0) > maxKb * 1024) return tooLarge();
  const body = await request.arrayBuffer();
  if (body.byteLength > maxKb * 1024) return tooLarge();
  try {
    return { parsed: parse(JSON.parse(new TextDecoder().decode(body))) };
  } catch (error) {
    return { response: json({ error: errorText(error) ?? "The body is not valid JSON." }, 400) };
  }
}
const errorText = (error: unknown) => (error instanceof ConvexError && typeof error.data === "string" ? error.data : null);

export const ingestReport = httpAction(async (ctx, request) => {
  if (!await authorized(request)) return unauthorized();
  const { parsed, response } = await read(request, "report", 64, input => parseWhatsappReport(input, Date.now()));
  if (!parsed) return response;
  try {
    return json({ ok: true, ...await ctx.runMutation(internal.whatsapp.ingestReport, parsed) });
  } catch {
    return json({ error: "The report could not be stored. Send it again." }, 500);
  }
});

export const ingestWorkflows = httpAction(async (ctx, request) => {
  if (!await authorized(request)) return unauthorized();
  const { parsed, response } = await read(request, "workflow document", 512, input => parseWhatsappWorkflows(input, Date.now()));
  if (!parsed) return response;
  try {
    return json({ ok: true, ...await ctx.runMutation(internal.whatsapp.ingestWorkflows, parsed) });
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
  return json({ schema: "whatsapp-requests/1", ...await ctx.runQuery(internal.whatsapp.openRequests, { slug }) });
});

export const answerRequest = httpAction(async (ctx, request) => {
  if (!await authorized(request)) return unauthorized();
  const { parsed, response } = await read(request, "answer", 8, parseWhatsappAnswer);
  if (!parsed) return response;
  try {
    const found = await ctx.runMutation(internal.whatsapp.storeAnswer, parsed);
    return found ? json({ ok: true }) : json({ error: "This request does not exist for this client." }, 404);
  } catch {
    return json({ error: "The answer could not be stored. Send it again." }, 500);
  }
});
