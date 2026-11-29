// MCP-T04 audit-logger: the only MCP writer. Tools `append` and `verify`; no update or delete tool exists.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ACTOR_TYPES, AUDIT_EVENT_TYPES, AUTHORITIES } from '@clearview/shared';
import {
  RawTextInPayloadError,
  type AppendInput,
  type AppendResult,
  type VerifyResult,
} from '../../persistence/audit-store.ts';
import {
  asText,
  callerAllowed,
  denied,
  hostMcp,
  tokenMatches,
  withTimeout,
  type McpStatus,
  type StartedMcp,
} from '../common.ts';

export interface AuditPort {
  append(input: AppendInput): Promise<AppendResult>;
  verify(complaint_id: string): Promise<VerifyResult>;
}

export interface AuditLoggerDeps {
  store: AuditPort;
  serviceToken: string;
}

const appendSchema = z
  .object({
    complaint_id: z.string().min(1).max(64),
    event_type: z.enum(AUDIT_EVENT_TYPES),
    actor_type: z.enum(ACTOR_TYPES),
    actor_id: z.string().min(1).max(64),
    actor_role: z.enum(AUTHORITIES).optional(),
    payload: z.record(z.string(), z.unknown()),
    occurred_at: z.iso.datetime(),
    caller_id: z.string(),
  })
  .strict();

const verifySchema = z.object({ complaint_id: z.string().min(1).max(64), caller_id: z.string() }).strict();

type Out = { status: McpStatus } & Record<string, unknown>;

/** Allowed callers: all components, so any agent, the orchestrator or a reviewer id. */
const authorised = (deps: AuditLoggerDeps, bearer: string | undefined, args: unknown): boolean => {
  const caller = typeof args === 'object' && args !== null ? (args as Record<string, unknown>).caller_id : undefined;
  return tokenMatches(bearer, deps.serviceToken) && callerAllowed(caller, undefined, true);
};

export const auditLoggerHandlers = (deps: AuditLoggerDeps) => ({
  async append(bearer: string | undefined, args: unknown): Promise<Out> {
    if (!authorised(deps, bearer, args)) return denied();
    const parsed = appendSchema.safeParse(args);
    if (!parsed.success) return { status: 'INVALID_REQUEST' };
    const { caller_id: _caller, ...input } = parsed.data;
    try {
      const r = await withTimeout(deps.store.append(input as AppendInput));
      return { status: 'OK', ...r };
    } catch (e) {
      if (e instanceof RawTextInPayloadError) return { status: 'INVALID_REQUEST' };
      return { status: 'UNAVAILABLE' };
    }
  },

  async verify(bearer: string | undefined, args: unknown): Promise<Out> {
    if (!authorised(deps, bearer, args)) return denied();
    const parsed = verifySchema.safeParse(args);
    if (!parsed.success) return { status: 'INVALID_REQUEST' };
    try {
      return { status: 'OK', ...(await withTimeout(deps.store.verify(parsed.data.complaint_id))) };
    } catch {
      return { status: 'UNAVAILABLE' };
    }
  },
});

/** Tool inputs are validated by the handlers (so DENIED wins over INVALID_REQUEST), hence the permissive shape. */
const anyArgs = z.record(z.string(), z.unknown());

export const buildAuditLoggerServer = (deps: AuditLoggerDeps, bearer: string | undefined): McpServer => {
  const h = auditLoggerHandlers(deps);
  const server = new McpServer({ name: 'audit-logger', version: '0.1.0' });
  server.registerTool(
    'append',
    { description: 'Append one hash-chained audit event for a complaint.', inputSchema: anyArgs },
    async (args) => asText(await h.append(bearer, args)),
  );
  server.registerTool(
    'verify',
    { description: 'Recompute the hash chain for a complaint from genesis.', inputSchema: anyArgs },
    async (args) => asText(await h.verify(bearer, args)),
  );
  return server;
};

export const startAuditLoggerServer = (deps: AuditLoggerDeps & { port: number }): Promise<StartedMcp> =>
  hostMcp(deps.port, (bearer) => buildAuditLoggerServer(deps, bearer));
