// Transport adapters for the orchestrator composition root: MCP client (Streamable HTTP) and plain REST.
// Agents see only the ToolPort / RestPort interfaces; they never hold credentials or database access.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { RestPort, RestResponse, RestSource, ToolPort, ToolServer } from '@clearview/agents';
import type { AuditPort } from '../mcp/audit-logger/server.ts';
import type { AppendInput, AppendResult, VerifyResult } from '../persistence/audit-store.ts';

const MCP_TIMEOUT_MS = 7_000;

/** One short-lived MCP session per call (the servers are stateless). Returns the parsed JSON text content. */
export const callMcp = async (url: string, token: string, tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const client = new Client({ name: 'clearview-orchestrator', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${token}` } } });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: MCP_TIMEOUT_MS });
    const first = (res.content as Array<{ type: string; text?: string }>)[0];
    if (!first || first.type !== 'text' || typeof first.text !== 'string') return { status: 'UNAVAILABLE' };
    return JSON.parse(first.text) as Record<string, unknown>;
  } catch {
    return { status: 'UNAVAILABLE' };
  } finally {
    await client.close().catch(() => undefined);
  }
};

export interface McpUrls {
  T01: string;
  T02: string;
  T03: string;
  T04: string;
}

export const mcpToolPort = (urls: McpUrls, token: string): ToolPort => ({
  call: (server: ToolServer, tool: string, args: Record<string, unknown>) => callMcp(urls[server], token, tool, args),
});

export const mcpNotify = (urls: McpUrls, token: string) => (args: Record<string, unknown>) => callMcp(urls.T03, token, 'send_notification', args);

/** MCP-T04 behind the AuditPort. A non-OK status is thrown so the orchestrator treats it as an audit failure. */
export const mcpAuditPort = (urls: McpUrls, token: string): AuditPort => ({
  async append(input: AppendInput): Promise<AppendResult> {
    const r = await callMcp(urls.T04, token, 'append', { ...input, caller_id: 'ORC-01' });
    if (r.status !== 'OK') throw new Error('audit append failed');
    return r as unknown as AppendResult;
  },
  async verify(complaint_id: string): Promise<VerifyResult> {
    const r = await callMcp(urls.T04, token, 'verify', { complaint_id, caller_id: 'ORC-01' });
    if (r.status !== 'OK') throw new Error('audit verify failed');
    return r as unknown as VerifyResult;
  },
});

export interface RestBases {
  CAMS: string;
  FSC: string;
  VERINT: string;
}

const REST_TIMEOUT_MS = 5_000;

/** Plain REST to the CAMS, Salesforce FSC and Verint mocks (INT-02 to INT-04). Transport failures become status 599. */
export const restPort = (bases: RestBases, token: string): RestPort => ({
  async get(source: RestSource, path: string, query: Record<string, string>, asOf: string): Promise<RestResponse> {
    const url = new URL(path, bases[source]);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    try {
      const res = await fetch(url, {
        headers: { authorization: `Bearer ${token}`, 'x-as-of': asOf },
        signal: AbortSignal.timeout(REST_TIMEOUT_MS),
      });
      const body: unknown = await res.json().catch(() => ({}));
      return { status: res.status, body };
    } catch {
      return { status: 599, body: {} };
    }
  },
});
