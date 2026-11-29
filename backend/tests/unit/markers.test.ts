import { describe, expect, it } from 'vitest';
import * as shared from '@clearview/shared';
import {
  MARKER_IDS,
  appliedMarkerIds,
  fcaDrivers,
  markerBand,
  mergeMarkers,
  splitMarkers,
  type MarkerProposal,
} from '@clearview/shared';

const m = (marker_id: MarkerProposal['marker_id'], confidence: number, source: MarkerProposal['source'] = 'TRIAGE'): MarkerProposal => ({
  marker_id,
  confidence,
  source,
});

describe('BR-07 marker thresholds', () => {
  it('0.50 and above applies, 0.30 to 0.49 is possible, below 0.30 is ignored', () => {
    expect(markerBand(5000)).toBe('APPLIED');
    expect(markerBand(4999)).toBe('POSSIBLE');
    expect(markerBand(3000)).toBe('POSSIBLE');
    expect(markerBand(2999)).toBe('IGNORED');
    expect(markerBand(10000)).toBe('APPLIED');
  });

  it('rejects out-of-range confidence', () => {
    expect(() => markerBand(-1)).toThrow(RangeError);
    expect(() => markerBand(10001)).toThrow(RangeError);
    expect(() => markerBand(0.5)).toThrow(RangeError);
  });

  it('a possible marker is stored but never counts as applied (never blocks)', () => {
    const s = splitMarkers([m('VULN-02', 4000), m('VULN-05', 9000), m('VULN-09', 100)]);
    expect(s.applied.map((x) => x.marker_id)).toEqual(['VULN-05']);
    expect(s.possible.map((x) => x.marker_id)).toEqual(['VULN-02']);
    expect(appliedMarkerIds([m('VULN-02', 4000)])).toEqual([]);
  });
});

describe('BR-07 FCA driver mapping', () => {
  it.each([
    ['VULN-01', 'HEALTH'], ['VULN-02', 'HEALTH'], ['VULN-03', 'HEALTH'], ['VULN-04', 'HEALTH'],
    ['VULN-05', 'LIFE_EVENTS'], ['VULN-06', 'LIFE_EVENTS'], ['VULN-07', 'LIFE_EVENTS'], ['VULN-08', 'LIFE_EVENTS'],
    ['VULN-09', 'RESILIENCE'], ['VULN-10', 'RESILIENCE'],
    ['VULN-11', 'CAPABILITY'], ['VULN-12', 'CAPABILITY'], ['VULN-13', 'CAPABILITY'],
  ] as const)('%s maps to %s', (id, driver) => {
    expect(fcaDrivers([id])).toEqual([driver]);
  });

  it('covers all 13 markers and returns unique drivers in a fixed order', () => {
    expect(MARKER_IDS).toHaveLength(13);
    expect(fcaDrivers(['VULN-12', 'VULN-01', 'VULN-02', 'VULN-05'])).toEqual(['HEALTH', 'LIFE_EVENTS', 'CAPABILITY']);
    expect(fcaDrivers([])).toEqual([]);
  });
});

describe('markers are merge-only', () => {
  it('a reviewer-added marker is added and everything existing is kept', () => {
    const existing = [m('VULN-05', 9000, 'TRIAGE'), m('VULN-12', 7000, 'CRM')];
    const merged = mergeMarkers(existing, [m('VULN-09', 10000, 'REVIEWER')]);
    expect(merged).toHaveLength(3);
    expect(appliedMarkerIds(merged)).toEqual(['VULN-05', 'VULN-09', 'VULN-12']);
  });

  it('merging never lowers an existing confidence and never drops an entry', () => {
    const merged = mergeMarkers([m('VULN-05', 9000)], [m('VULN-05', 100)]);
    expect(merged).toEqual([m('VULN-05', 9000)]);
    expect(mergeMarkers([m('VULN-05', 9000)], [])).toHaveLength(1);
  });

  it('the same marker from two sources is kept as two entries but one applied id', () => {
    const merged = mergeMarkers([m('VULN-12', 6000, 'TRIAGE')], [m('VULN-12', 8000, 'CRM')]);
    expect(merged).toHaveLength(2);
    expect(appliedMarkerIds(merged)).toEqual(['VULN-12']);
  });

  it('no remove or delete function is exported', () => {
    expect(Object.keys(shared).filter((k) => /remove|delete|clearMarker|dropMarker/i.test(k))).toEqual([]);
  });
});
