import { describe, expect, it } from "vitest";
import { apiApp } from "../app";

describe("Hono API starter routes", () => {
  it("returns ok from GET /api/health", async () => {
    const res = await apiApp.request("/api/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; service: string; version: string };
    expect(body.status).toBe("ok");
    expect(body.service).toBe("hex-api");
    expect(body.version).toBe("0.1.0");
  });

  it("returns supported currencies and roadmap from GET /api/v1/meta", async () => {
    const res = await apiApp.request("/api/v1/meta");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      app: string;
      currencies: string[];
      phases: Array<{ id: number; status: string }>;
    };
    expect(body.app).toBe("Hex");
    expect(body.currencies).toContain("USD");
    expect(body.currencies).toContain("AUD");
    expect(body.phases.length).toBeGreaterThanOrEqual(4);
  });
});
