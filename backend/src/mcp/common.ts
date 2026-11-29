// Shared MCP plumbing (contracts/mcp-tools.md): bearer check, caller allow-list, status values, 5 s timeout,
// and a stateless Streamable HTTP host bound to 127.0.0.1.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { BIND_HOST } from '../config/env.ts';

export type McpStatus = 'OK' | 'EMPTY' | 'UNAVAILABLE' | 'DENIED' | 'INVALID_REQUEST';

export const MCP_CALL_TIMEOUT_MS = 5000;

/** Constant-time comparison of two secrets of any length (both are hashed to a fixed width first). */
export const tokenMatches = (presented: string | undefined, expected: string): boolean => {
  if (!presented) return false;
  const a = createHash('sha256').update(presented).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
};

export const bearerFrom = (header: string | string[] | undefined): string | undefined => {
  const v = Array.isArray(header) ? header[0] : header;
  const m = /^Bearer (.+)$/.exec(v ?? '');
  return m?.[1];
};

const AGENT_IDS = ['AGT-01', 'AGT-02', 'AGT-03', 'AGT-04', 'ORC-01'] as const;
const REVIEWER_ID = /^rev-[a-z0-9-]{1,40}$/;

/** `allowed` lists agent/orchestrator ids; reviewer ids (`rev-...`) are accepted only when `reviewers` is true. */
export const callerAllowed = (
  caller: unknown,
  allowed: readonly string[] = AGENT_IDS,
  reviewers = false,
): caller is string =>
  typeof caller === 'string' && (allowed.includes(caller) || (reviewers && REVIEWER_ID.test(caller)));

export const denied = (): { status: 'DENIED' } => ({ status: 'DENIED' });

/** Rejects after `ms` so the caller can treat a slow dependency as UNAVAILABLE. */
export const withTimeout = <T>(p: Promise<T>, ms = MCP_CALL_TIMEOUT_MS): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error('failed'));
      },
    );
  });

export const asText = (result: object): { content: Array<{ type: 'text'; text: string }> } => ({
  content: [{ type: 'text', text: JSON.stringify(result) }],
});

export interface StartedMcp {
  port: number;
  close: () => Promise<void>;
}

/**
 * Hosts one MCP server over stateless Streamable HTTP at POST /mcp on 127.0.0.1.
 * `build` receives the request's bearer token so tool handlers (not the transport) decide DENIED.
 */
export const hostMcp = async (
  port: number,
  build: (bearer: string | undefined) => McpServer,
): Promise<StartedMcp> => {
  const http: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      if (req.url !== '/mcp' || req.method !== 'POST') {
        res.writeHead(req.url === '/mcp' ? 405 : 404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'NOT_FOUND' }));
        return;
      }
      const server = build(bearerFrom(req.headers.authorization));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      try {
        await server.connect(transport);
        await transport.handleRequest(req, res);
      } catch {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'INTERNAL' }));
        }
      }
    })();
  });
  await new Promise<void>((resolve) => http.listen(port, BIND_HOST, resolve));
  const address = http.address();
  const bound = typeof address === 'object' && address ? address.port : port;
  return {
    port: bound,
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
};
