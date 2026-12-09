import { describe, expect, it } from "vitest";
import { deepMerge, handleBody, ToolError, type ToolDef } from "./protocol";

const INFO = { name: "t", title: "T", version: "1", instructions: "x" };
const tools: ToolDef<{ n: number }>[] = [
  { name: "echo", description: "e", inputSchema: { type: "object" }, run: async (a, c) => ({ a, n: c.n }) },
  {
    name: "fail",
    description: "f",
    inputSchema: { type: "object" },
    run: async () => {
      throw new ToolError("kaputt");
    },
  },
];
const call = (body: unknown) => handleBody(body, tools, { n: 7 }, INFO) as Promise<any>;

describe("MCP-Protokoll", () => {
  it("handelt die Version aus", async () => {
    const r = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
    expect(r.result.protocolVersion).toBe("2025-06-18");
    expect(r.result.capabilities.tools).toBeDefined();
    const u = await call({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } });
    expect(u.result.protocolVersion).toBe("2025-11-25");
  });

  it("listet und ruft Werkzeuge", async () => {
    const list = await call({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(["echo", "fail"]);
    const ok = await call({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: { x: 1 } } });
    expect(ok.result.isError).toBe(false);
    expect(JSON.parse(ok.result.content[0].text)).toEqual({ a: { x: 1 }, n: 7 });
    const bad = await call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "fail" } });
    expect(bad.result.isError).toBe(true);
    expect(bad.result.content[0].text).toBe("kaputt");
    const unknown = await call({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "nope" } });
    expect(unknown.error.code).toBe(-32602);
  });

  it("beantwortet Benachrichtigungen nicht und verarbeitet Batches", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    const batch = await call([
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 9, method: "ping" },
      { jsonrpc: "2.0", id: 10, method: "unbekannt" },
    ]);
    expect(batch).toHaveLength(2);
    expect(batch[0]).toEqual({ jsonrpc: "2.0", id: 9, result: {} });
    expect(batch[1].error.code).toBe(-32601);
    expect((await call({ foo: 1 })).error.code).toBe(-32600);
  });
});

describe("deepMerge", () => {
  it("mischt Objekte, ersetzt Listen und ignoriert __proto__", () => {
    const base = { a: { b: 1, c: 2 }, l: [1, 2, 3], s: "x" };
    const out = deepMerge(base, JSON.parse('{"a":{"c":5},"l":[9],"__proto__":{"evil":true}}'));
    expect(out).toEqual({ a: { b: 1, c: 5 }, l: [9], s: "x" });
    expect(({} as Record<string, unknown>).evil).toBeUndefined();
    expect(base.a.c).toBe(2);
  });
});
