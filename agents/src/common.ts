// Ports and helpers shared by the four agents. Agents hold no database credentials: they reach data only through
// MCP tools (ToolPort) and the plain-REST mocks (RestPort), both supplied by the orchestrator's composition root.
import { readFileSync } from 'node:fs';
import { parsePence } from '@clearview/shared';
import type { ModelClient } from './model-client/port.ts';

export type ToolServer = 'T01' | 'T02';
export type McpResult = Record<string, unknown>;

export interface ToolPort {
  call(server: ToolServer, tool: string, args: Record<string, unknown>): Promise<McpResult>;
}

export type RestSource = 'CAMS' | 'FSC' | 'VERINT';

export interface RestResponse {
  status: number;
  body: unknown;
}

export interface RestPort {
  get(source: RestSource, path: string, query: Record<string, string>, asOf: string): Promise<RestResponse>;
}

/** `v2` is what the replay recordings were made with (default). `v3` is the gateway-only refinement set for Triage and Policy. */
export type PromptSet = 'v2' | 'v3';

export interface AgentDeps {
  model: ModelClient;
  /** Prompt set for Triage and Policy. Omitted means v2, so replay recording keys never move. */
  prompt_set?: PromptSet;
  tools: ToolPort;
  rest: RestPort;
  /** Model ids come from configuration only (MODEL_ID_FAST, MODEL_ID_STRONG). */
  models: { fast: string | undefined; strong: string | undefined };
  holidays: readonly string[];
}

/** Hard time budgets (ms) per agent (agent-register.md). */
export const AGENT_BUDGET_MS = { 'AGT-01': 20_000, 'AGT-02': 30_000, 'AGT-03': 30_000, 'AGT-04': 30_000 } as const;

const promptCache = new Map<string, string>();
export const loadPrompt = (file: string): string => {
  let text = promptCache.get(file);
  if (text === undefined) {
    text = readFileSync(new URL(`./prompts/${file}`, import.meta.url), 'utf8');
    promptCache.set(file, text);
  }
  return text;
};

/** "-35.00" and "35.00" both give 3500n. Non-money strings throw. */
export const absPence = (amount: string): bigint => parsePence(amount.startsWith('-') ? amount.slice(1) : amount);

/** Every model statement must cite an evidence id (FR-012); append a deterministic citation line when it does not. */
export const ensureCitations = (text: string, ids: readonly string[]): string => {
  if (ids.length === 0 || ids.some((id) => text.includes(id))) return text;
  return `${text.trim()} Evidence: ${ids.join(', ')}.`;
};

export const asRecord = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});
export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
