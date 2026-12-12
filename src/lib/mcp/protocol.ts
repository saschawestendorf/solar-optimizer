/** Minimaler, zustandsloser MCP-Server (JSON-RPC 2.0 über Streamable HTTP, nur JSON-Antworten). */

export const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export interface ToolDef<C> {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  run: (args: Record<string, unknown>, ctx: C) => Promise<unknown>;
}

/** Fehler, die als Werkzeugergebnis mit isError an das Modell gehen. */
export class ToolError extends Error {}

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

type RpcResponse = { jsonrpc: "2.0"; id: string | number | null } & ({ result: unknown } | { error: { code: number; message: string } });

const error = (id: RpcRequest["id"], code: number, message: string): RpcResponse => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export interface ServerInfo {
  name: string;
  title: string;
  version: string;
  instructions: string;
}

export async function handleMessage<C>(msg: RpcRequest, tools: ToolDef<C>[], ctx: C, info: ServerInfo): Promise<RpcResponse | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return error(msg?.id, -32600, "Invalid Request");
  }
  const isNotification = !("id" in msg) || msg.id === undefined;
  if (isNotification) return null;
  const id = msg.id ?? null;
  const params = msg.params ?? {};

  switch (msg.method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: info.name, title: info.title, version: info.version },
          instructions: info.instructions,
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: tools.map((t) => ({
            name: t.name,
            ...(t.title ? { title: t.title } : {}),
            description: t.description,
            inputSchema: t.inputSchema,
            ...(t.annotations ? { annotations: t.annotations } : {}),
          })),
        },
      };
    case "tools/call": {
      const tool = tools.find((t) => t.name === params.name);
      if (!tool) return error(id, -32602, `Unbekanntes Werkzeug: ${String(params.name)}`);
      const args = params.arguments && typeof params.arguments === "object" ? (params.arguments as Record<string, unknown>) : {};
      try {
        const out = await tool.run(args, ctx);
        const text = typeof out === "string" ? out : JSON.stringify(out, null, 2);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: false } };
      } catch (e) {
        if (e instanceof ToolError) {
          return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: e.message }], isError: true } };
        }
        console.error("MCP-Werkzeug fehlgeschlagen", tool.name, e);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Interner Fehler beim Ausführen des Werkzeugs" }], isError: true } };
      }
    }
    default:
      return error(id, -32601, `Methode nicht unterstützt: ${msg.method}`);
  }
}

/** Verarbeitet eine Einzelnachricht oder ein Batch. null bedeutet: nur Benachrichtigungen, Antwort 202. */
export async function handleBody<C>(body: unknown, tools: ToolDef<C>[], ctx: C, info: ServerInfo): Promise<unknown | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return error(null, -32600, "Invalid Request");
    const out = (await Promise.all(body.map((m) => handleMessage(m as RpcRequest, tools, ctx, info)))).filter((r) => r !== null);
    return out.length ? out : null;
  }
  return handleMessage(body as RpcRequest, tools, ctx, info);
}

/** Tiefes Zusammenführen: Objekte werden gemischt, Arrays und Werte ersetzt. */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return (patch === undefined ? base : patch) as T;
  if (!base || typeof base !== "object" || Array.isArray(base)) return patch as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    out[k] = deepMerge(out[k], v);
  }
  return out as T;
}
