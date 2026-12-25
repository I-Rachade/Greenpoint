import { describe, expect, it, vi } from "vitest";
import { withReadRetry } from "../backend/read-retry";

const ok = () => new Response("{}", { status: 200 });
const noWait = () => Promise.resolve();

describe("withReadRetry", () => {
  it("answers straight away when the first try works", async () => {
    const attempt = vi.fn(async () => ok());
    const res = await withReadRetry(attempt, { wait: noWait });
    expect(res.status).toBe(200);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("tries once more after a dropped request", async () => {
    const attempt = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(ok());
    const wait = vi.fn(noWait);
    const res = await withReadRetry(attempt, { wait });
    expect(res.status).toBe(200);
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(700);
  });

  it("tries once more after a gateway error, and gives the last answer when it stays", async () => {
    const attempt = vi.fn(async () => new Response("", { status: 503 }));
    const res = await withReadRetry(attempt, { wait: noWait });
    expect(res.status).toBe(503);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it("does not repeat answers from the Worker itself, errors included", async () => {
    const attempt = vi.fn(async () => new Response('{"error":"forbidden"}', { status: 403 }));
    expect((await withReadRetry(attempt, { wait: noWait })).status).toBe(403);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a read that ran into its time limit", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const attempt = vi.fn().mockRejectedValue(abort);
    await expect(withReadRetry(attempt, { wait: noWait })).rejects.toBe(abort);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("frees the dropped gateway answer before trying again", async () => {
    const first = new Response("busy", { status: 502 });
    const cancel = vi.spyOn(first.body!, "cancel");
    const attempt = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(ok());
    expect((await withReadRetry(attempt, { wait: noWait })).status).toBe(200);
    expect(cancel).toHaveBeenCalled();
  });

  it("does not try again without delays (the phone says it is offline)", async () => {
    const err = new TypeError("Failed to fetch");
    const attempt = vi.fn().mockRejectedValue(err);
    await expect(withReadRetry(attempt, { delays: [], wait: noWait })).rejects.toBe(err);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("throws the network error when the second try fails too", async () => {
    const err = new TypeError("Failed to fetch");
    const attempt = vi.fn().mockRejectedValue(err);
    await expect(withReadRetry(attempt, { wait: noWait })).rejects.toBe(err);
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
