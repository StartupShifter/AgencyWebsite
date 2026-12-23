import { ConvexError } from "convex/values";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { json, validBearerToken } from "./httpAuth";
import { parseSeoReport } from "./seoValidators";

const MAX_BYTES = 64 * 1024;

/** The SEO agents post one `seo-report/1` document per run. See agents/seo_contract/README.md. */
export const ingest = httpAction(async (ctx, request) => {
  if (!await validBearerToken(request.headers.get("authorization"), process.env.SEO_INGEST_TOKEN)) return json({ error: "Unauthorized." }, 401);
  const tooLarge = () => json({ error: "The report is larger than 64 KB." }, 413);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return tooLarge();
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return tooLarge();

  let parsed: ReturnType<typeof parseSeoReport>;
  try {
    parsed = parseSeoReport(JSON.parse(new TextDecoder().decode(body)), Date.now());
  } catch (error) {
    const message = error instanceof ConvexError && typeof error.data === "string" ? error.data : "The body is not valid JSON.";
    return json({ error: message }, 400);
  }
  try {
    const result = await ctx.runMutation(internal.seo.ingestReport, parsed);
    return json({ ok: true, ...result });
  } catch {
    return json({ error: "The report could not be stored. Send it again." }, 500);
  }
});
