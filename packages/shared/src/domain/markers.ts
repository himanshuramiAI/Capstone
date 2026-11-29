// BR-07 vulnerability markers: thresholds, FCA driver mapping, merge-only semantics. Pure.
import { MARKER_FCA_DRIVER, MARKER_IDS, type FcaDriver, type MarkerId, type MarkerSource } from './enums.ts';

/** 0.50 or above applies a marker; 0.30 to 0.49 is stored as "possible" and never blocks [inferred, BR-07]. */
export const MARKER_APPLY_MIN = 5000;
export const MARKER_POSSIBLE_MIN = 3000;

export interface MarkerProposal {
  marker_id: MarkerId;
  /** Integer ten-thousandths. */
  confidence: number;
  source: MarkerSource;
}

export type MarkerBand = 'APPLIED' | 'POSSIBLE' | 'IGNORED';

export const markerBand = (confidence: number): MarkerBand => {
  if (!Number.isInteger(confidence) || confidence < 0 || confidence > 10000) throw new RangeError('confidence out of range');
  if (confidence >= MARKER_APPLY_MIN) return 'APPLIED';
  return confidence >= MARKER_POSSIBLE_MIN ? 'POSSIBLE' : 'IGNORED';
};

export const isMarkerId = (v: string): v is MarkerId => (MARKER_IDS as readonly string[]).includes(v);

export interface MarkerSplit {
  applied: MarkerProposal[];
  possible: MarkerProposal[];
}

export const splitMarkers = (proposals: readonly MarkerProposal[]): MarkerSplit => {
  const out: MarkerSplit = { applied: [], possible: [] };
  for (const p of proposals) {
    const band = markerBand(p.confidence);
    if (band === 'APPLIED') out.applied.push(p);
    else if (band === 'POSSIBLE') out.possible.push(p);
  }
  return out;
};

/** FCA FG21/1 drivers for a set of markers, unique, in HEALTH, LIFE_EVENTS, RESILIENCE, CAPABILITY order. */
export const fcaDrivers = (markerIds: readonly MarkerId[]): FcaDriver[] => {
  const present = new Set(markerIds.map((m) => MARKER_FCA_DRIVER[m]));
  return (['HEALTH', 'LIFE_EVENTS', 'RESILIENCE', 'CAPABILITY'] as const).filter((d) => present.has(d));
};

/**
 * Markers can only be added (BR-07: removal is deferred). Returns the union keyed by (marker_id, source);
 * an existing entry is never dropped or lowered. There is deliberately no remove function.
 */
export const mergeMarkers = (
  existing: readonly MarkerProposal[],
  incoming: readonly MarkerProposal[],
): MarkerProposal[] => {
  const byKey = new Map<string, MarkerProposal>();
  for (const m of [...existing, ...incoming]) {
    const key = `${m.marker_id}|${m.source}`;
    const prev = byKey.get(key);
    if (!prev || m.confidence > prev.confidence) byKey.set(key, m);
  }
  return [...byKey.values()];
};

/** Distinct applied marker ids across all sources. */
export const appliedMarkerIds = (markers: readonly MarkerProposal[]): MarkerId[] => {
  const ids = new Set<MarkerId>();
  for (const m of markers) if (markerBand(m.confidence) === 'APPLIED') ids.add(m.marker_id);
  return MARKER_IDS.filter((id) => ids.has(id));
};
