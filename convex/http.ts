import { handle as questionnaireAdmin } from "./questionnaireHttp";
import { ingest as seoReport } from "./seoHttp";
import { answerRequest, ingestReport, ingestWorkflows, listRequests } from "./emailHttp";
import { httpRouter } from "convex/server";
import { authComponent, createAuth } from "./auth";

const http = httpRouter();
authComponent.registerRoutes(http, createAuth);
http.route({ path: "/questionnaire-admin", method: "POST", handler: questionnaireAdmin });
http.route({ path: "/seo-report", method: "POST", handler: seoReport });
http.route({ path: "/email-report", method: "POST", handler: ingestReport });
http.route({ path: "/email-workflows", method: "POST", handler: ingestWorkflows });
http.route({ path: "/email-requests", method: "GET", handler: listRequests });
http.route({ path: "/email-requests", method: "POST", handler: answerRequest });
export default http;
