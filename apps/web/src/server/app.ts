import { CurrencyCodeSchema } from "@hex/core/money";
import { Hono } from "hono";

export const apiApp = new Hono().basePath("/api");

apiApp.get("/health", (c) => {
  return c.json({
    status: "ok",
    service: "hex-api",
    timestamp: new Date().toISOString(),
    version: "0.1.0",
  });
});

apiApp.get("/v1/meta", (c) => {
  return c.json({
    app: "Hex",
    currencies: CurrencyCodeSchema.options,
    phases: [
      { id: 0, name: "Foundation & AI Engineering Workflow", status: "complete" },
      { id: 1, name: "Core Client Hub MVP (Booking, Proposals, Invoices, Portal)", status: "next" },
      { id: 2, name: "Milestone Sign-Offs & Change Orders", status: "planned" },
      { id: 3, name: "AWS Production Deployment (RDS, S3, SQS, SES)", status: "planned" },
    ],
  });
});
