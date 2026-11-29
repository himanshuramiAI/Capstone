// MCP-T02 index builder: knowledge graph from the ontology JSON-LD plus the markdown and precedent sources,
// 512-dimension feature-hashed term-frequency vectors, exact integer cosine, `index_version` = SHA-256 of the sources.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COLLECTIONS = ['DISP_RULES', 'PRECEDENTS', 'VULN_TAXONOMY', 'REDRESS_BANDS', 'LETTER_LANGUAGE'] as const;
export type Collection = (typeof COLLECTIONS)[number];

export const VECTOR_DIMENSIONS = 512;

export interface GraphRelation {
  relation: string;
  target_id: string;
}

export interface IndexedDoc {
  doc_id: string;
  collection: Collection;
  title: string;
  text: string;
  snippet: string;
  synthetic: boolean;
  attributes: Record<string, string>;
  relations: GraphRelation[];
  /** Normalised graph node keys such as `category:ATM_PAYMENT_FAILURE`, `rule:DISP_1_4`, `marker:VULN-05`. */
  nodes: string[];
  vector: Uint16Array;
  norm2: bigint;
}

export interface BrokerIndex {
  index_version: string;
  docs: IndexedDoc[];
}

const STOP = new Set(['a', 'an', 'and', 'the', 'of', 'to', 'in', 'is', 'it', 'for', 'on', 'as', 'at', 'by', 'or', 'be', 'with', 'this', 'that']);

export const tokenize = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP.has(t));

const fnv1a = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
};

export const vectorize = (text: string): { vector: Uint16Array; norm2: bigint } => {
  const vector = new Uint16Array(VECTOR_DIMENSIONS);
  for (const t of tokenize(text)) {
    const i = fnv1a(t) % VECTOR_DIMENSIONS;
    vector[i] = Math.min(65535, vector[i]! + 1);
  }
  let norm2 = 0n;
  for (const v of vector) norm2 += BigInt(v) * BigInt(v);
  return { vector, norm2 };
};

const isqrt = (n: bigint): bigint => {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
};

/** Cosine similarity in integer ten-thousandths, rounded half-up, computed with exact integer arithmetic. */
export const cosineTenThousandths = (a: { vector: Uint16Array; norm2: bigint }, b: { vector: Uint16Array; norm2: bigint }): number => {
  if (a.norm2 === 0n || b.norm2 === 0n) return 0;
  let dot = 0n;
  for (let i = 0; i < VECTOR_DIMENSIONS; i += 1) {
    const x = a.vector[i]!;
    const y = b.vector[i]!;
    if (x !== 0 && y !== 0) dot += BigInt(x) * BigInt(y);
  }
  const s = isqrt((4n * dot * dot * 100_000_000n) / (a.norm2 * b.norm2));
  return Number((s + 1n) / 2n);
};

const doc = (
  d: Omit<IndexedDoc, 'vector' | 'norm2' | 'snippet'>,
): IndexedDoc => ({ ...d, snippet: d.text.replace(/\s+/g, ' ').trim().slice(0, 240), ...vectorize(`${d.title} ${d.text}`) });

// ------------------------------------------------------------------------------------------------ ontology

type Json = Record<string, unknown>;
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const typesOf = (n: Json): string[] => asArray(n.type).map(String);
const refId = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as Json).id === 'string' ? ((v as Json).id as string) : undefined;

const COLLECTION_BY_TYPE: ReadonlyArray<[string, Collection]> = [
  ['RegulatoryRuleReference', 'DISP_RULES'],
  ['DecisionRule', 'DISP_RULES'],
  ['SLATier', 'DISP_RULES'],
  ['EscalationPath', 'DISP_RULES'],
  ['VulnerabilityMarker', 'VULN_TAXONOMY'],
  ['FCAVulnerabilityDriver', 'VULN_TAXONOMY'],
  ['RedressBandDefinition', 'REDRESS_BANDS'],
];

const RELATION_KEYS = ['governingRule', 'mapsToFCADriver', 'sourceReference', 'requiresControl', 'reviewRole'] as const;

const ruleKey = (urn: string): string | undefined => {
  const m = /fca-disp-1-([456])$/.exec(urn);
  return m ? `rule:DISP_1_${m[1]}` : undefined;
};

const ontologyDocs = (graph: Json[]): IndexedDoc[] => {
  const out: IndexedDoc[] = [];
  for (const n of graph) {
    const types = typesOf(n);
    const hit = COLLECTION_BY_TYPE.find(([t]) => types.includes(t));
    if (!hit || typeof n.id !== 'string') continue;
    const attrs: Record<string, string> = {};
    const nodes: string[] = [];
    const relations: GraphRelation[] = [];
    for (const key of RELATION_KEYS) {
      for (const v of asArray(n[key])) {
        const target = refId(v);
        if (!target) continue;
        relations.push({ relation: key, target_id: target });
        nodes.push(`urn:${target}`);
        const rk = ruleKey(target);
        if (rk) nodes.push(rk);
      }
    }
    const own = ruleKey(n.id);
    if (own) nodes.push(own);
    if (typeof n.code === 'string' && /^VULN-\d{2}$/.test(n.code)) {
      attrs.marker_id = n.code;
      nodes.push(`marker:${n.code}`);
    }
    const text = [n.description, n.ruleCitation, n.formula, n.triggerCondition, n.requiredAction]
      .filter((v): v is string => typeof v === 'string')
      .join('. ');
    out.push(
      doc({
        doc_id: n.id,
        collection: hit[1],
        title: typeof n.name === 'string' ? n.name : n.id,
        text,
        synthetic: false,
        attributes: attrs,
        relations,
        nodes: [...new Set(nodes)],
      }),
    );
  }
  return out;
};

// ------------------------------------------------------------------------------------------------ markdown sources

const field = (md: string, name: string): string => new RegExp(`^- \\*\\*${name}:\\*\\* (.*)$`, 'm').exec(md)?.[1]?.trim() ?? '';

const precedentDoc = (md: string): IndexedDoc | undefined => {
  const head = /^# (PREC-\d{4}-\d{4}): (.*)$/m.exec(md);
  if (!head) return undefined;
  const category = field(md, 'issue_category');
  const rule = field(md, 'disp_rule');
  const markers = field(md, 'vulnerability_markers')
    .split(',')
    .map((m) => m.trim())
    .filter((m) => /^VULN-\d{2}$/.test(m));
  const body = md.split('\n').filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('- **')).join(' ');
  const relations: GraphRelation[] = [
    { relation: 'issueCategory', target_id: category },
    { relation: 'appliedRule', target_id: rule },
    ...markers.map((m) => ({ relation: 'vulnerabilityMarker', target_id: m })),
  ];
  return doc({
    doc_id: head[1]!,
    collection: 'PRECEDENTS',
    title: head[2]!,
    text: body,
    // Every precedent is synthetic (data-model Precedent.synthetic); the DB CHECK enforces the same.
    synthetic: field(md, 'synthetic') === 'true',
    attributes: {
      issue_category: category,
      disp_rule: rule,
      outcome: field(md, 'outcome'),
      direct_loss: field(md, 'direct_loss'),
      di_band: field(md, 'di_band'),
      total_redress: field(md, 'total_redress'),
    },
    relations,
    nodes: [`category:${category}`, `rule:${rule}`, ...markers.map((m) => `marker:${m}`)],
  });
};

const letterLanguageDocs = (md: string): IndexedDoc[] => {
  const out: IndexedDoc[] = [];
  let section = 'Letter language';
  let n = 0;
  for (const line of md.split('\n')) {
    const h = /^## (.*)$/.exec(line);
    if (h) section = h[1]!;
    const b = /^- (.*)$/.exec(line);
    if (b) {
      n += 1;
      out.push(
        doc({
          doc_id: `LETTER-LANG-${String(n).padStart(3, '0')}`,
          collection: 'LETTER_LANGUAGE',
          title: section,
          text: b[1]!,
          synthetic: true,
          attributes: {},
          relations: [],
          nodes: [],
        }),
      );
    }
  }
  return out;
};

// ------------------------------------------------------------------------------------------------ build

export interface IndexSources {
  /** Directory holding the ontology, letter-language.md, 03_regulatory_benchmarks.md and precedents/. */
  contextDir: string;
}

export const defaultContextDir = (): string => fileURLToPath(new URL('../../../../context-studio/', import.meta.url));

export const buildIndex = (src: Partial<IndexSources> = {}): BrokerIndex => {
  const dir = src.contextDir ?? defaultContextDir();
  const files: Array<{ name: string; content: string }> = [];
  const read = (name: string): string => {
    const content = readFileSync(join(dir, name), 'utf8');
    files.push({ name, content });
    return content;
  };

  const ontology = JSON.parse(read('clearview-complaints-ontology.jsonld')) as { '@graph': Json[] };
  const docs: IndexedDoc[] = ontologyDocs(ontology['@graph']);

  const regs = read('03_regulatory_benchmarks.md');
  for (const line of regs.split('\n')) {
    const m = /^- \*\*(.+?):\*\*\s*(.*)$/.exec(line);
    if (m && /DISP|Redress|Straight|Consumer Duty/.test(m[1]!)) {
      const rk = /DISP 1\.([456])/.exec(m[1]!)?.[1];
      docs.push(
        doc({
          doc_id: `REG-${docs.length}`,
          collection: /Redress/.test(m[1]!) ? 'REDRESS_BANDS' : 'DISP_RULES',
          title: m[1]!.replace(/`/g, ''),
          text: m[2]!,
          synthetic: false,
          attributes: {},
          relations: [],
          nodes: rk ? [`rule:DISP_1_${rk}`] : [],
        }),
      );
    }
  }

  docs.push(...letterLanguageDocs(read('letter-language.md')));

  const pdir = join(dir, 'precedents');
  if (existsSync(pdir)) {
    for (const f of readdirSync(pdir).filter((n) => n.endsWith('.md')).sort()) {
      const content = readFileSync(join(pdir, f), 'utf8');
      files.push({ name: `precedents/${f}`, content });
      const d = precedentDoc(content);
      if (d) docs.push(d);
    }
  }

  const h = createHash('sha256');
  for (const f of files.sort((a, b) => a.name.localeCompare(b.name))) h.update(`${f.name}\n${f.content}\n`);
  docs.sort((a, b) => a.doc_id.localeCompare(b.doc_id));
  return { index_version: h.digest('hex'), docs };
};

let cached: BrokerIndex | undefined;
/** Built once per process; a failed build is reported by the server as UNAVAILABLE. */
export const loadIndex = (): BrokerIndex => (cached ??= buildIndex());
