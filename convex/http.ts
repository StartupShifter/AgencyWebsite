import { handle as questionnaireAdmin } from "./questionnaireHttp";
import { ingest as seoReport } from "./seoHttp";
import { httpRouter } from "convex/server";
import { authComponent, createAuth } from "./auth";

const http = httpRouter();
authComponent.registerRoutes(http, createAuth);
http.route({ path: "/questionnaire-admin", method: "POST", handler: questionnaireAdmin });
http.route({ path: "/seo-report", method: "POST", handler: seoReport });
export default http;
