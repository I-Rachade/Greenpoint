import { describe, expect, it, vi } from "vitest";
import { handleApi, requestId } from "./api";
import type { Env } from "./env";
import { fakeD1 } from "./test-d1";

function env(): Env {
  return { DB: fakeD1().d1 } as unknown as Env;
}

const get = (path: string, init: RequestInit = {}) => new Request(`https://app.poinderecharge.com${path}`, init);

describe("GET /api/health", () => {
  it("answers 200 while the database responds, without signing in", async () => {
    const res = await handleApi(get("/api/health"), env());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, db: "ok" });
  });

  it("answers 503 when the database does not", async () => {
    const broken = {
      DB: {
        prepare: () => ({
          bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 1 } }) }),
          first: async () => {
            throw new Error("D1 down");
          },
          all: async () => ({ results: [] }),
          run: async () => ({ meta: { changes: 1 } }),
        }),
        batch: async () => [],
      },
    } as unknown as Env;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handleApi(get("/api/health"), broken);
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, db: "down" });
  });
});

describe("unknown routes and methods", () => {
  it("answers 404 for a path no route has", async () => {
    const res = await handleApi(get("/api/nothing-here"), env());
    expect(res.status).toBe(404);
  });

  it("answers 405 with Allow when the path exists but not with that method", async () => {
    const res = await handleApi(get("/api/stations", { method: "PUT" }), env());
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")?.split(", ")).toEqual(expect.arrayContaining(["GET", "HEAD"]));
    expect(await res.json()).toEqual({ error: "method_not_allowed" });
  });
});

describe("HEAD /api/health", () => {
  it("answers like GET, for monitors that only ask HEAD", async () => {
    const res = await handleApi(get("/api/health", { method: "HEAD" }), env());
    expect(res.status).toBe(200);
  });
});

describe("requestId", () => {
  it("uses Cloudflare's Ray ID when there is one", () => {
    expect(requestId(get("/api/stations", { headers: { "cf-ray": "8f1c2d3e4a5b6c7d-CDG" } }))).toBe("8f1c2d3e4a5b6c7d-CDG");
  });

  it("makes a short one otherwise", () => {
    expect(requestId(get("/api/stations"))).toMatch(/^[0-9a-f]{8}$/);
  });
});
