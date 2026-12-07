import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildSegmentIndex,
  buildSelectionState,
  findNearestSegments,
  normalizeVietnamese,
  pickBestSegmentAtPoint,
  pointToPolylineDistanceM,
  searchStreets,
} from './geo';
import type { SegmentCollection, StreetSummary } from '../types/gis';

const hueSegmentsPath = path.resolve(
  __dirname,
  '../../public/gis/hue/segments.geojson',
);
const hueStreetsPath = path.resolve(
  __dirname,
  '../../public/gis/hue/streets.json',
);

const segCollection = JSON.parse(
  fs.readFileSync(hueSegmentsPath, 'utf-8'),
) as SegmentCollection;
const streets = JSON.parse(
  fs.readFileSync(hueStreetsPath, 'utf-8'),
) as StreetSummary[];

const index = buildSegmentIndex(segCollection.features, streets);

describe('normalizeVietnamese', () => {
  it('strips accents and converts đ/Đ consistently', () => {
    expect(normalizeVietnamese('Đường Lê Lợi')).toBe('duong le loi');
    expect(normalizeVietnamese('Đinh Tiên Hoàng')).toBe('dinh tien hoang');
    expect(normalizeVietnamese('  Nguyễn   Huệ ')).toBe('nguyen hue');
  });
});

describe('pointToPolylineDistanceM', () => {
  it('computes perpendicular distance in meters accurately', () => {
    const coords: [number, number][] = [
      [107.58, 16.46],
      [107.59, 16.46],
    ];
    // At ~16.46N, 0.0001 deg lat is ~11.12 meters
    const res = pointToPolylineDistanceM(107.585, 16.4601, coords);
    expect(res.distanceM).toBeGreaterThan(10.5);
    expect(res.distanceM).toBeLessThan(11.8);
    expect(res.nearestPoint[0]).toBeCloseTo(107.585, 4);
    expect(res.nearestPoint[1]).toBeCloseTo(16.46, 5);
  });
});

describe('Huế real GIS data verification', () => {
  it('finds Lê Lợi, Hùng Vương, Đinh Tiên Hoàng via accent-insensitive search', () => {
    const leLoi = searchStreets('le loi', streets);
    expect(leLoi.length).toBeGreaterThan(0);
    expect(leLoi[0].nn).toBe('le loi');

    const dinhTienHoang = searchStreets('dinh tien hoang', streets);
    expect(dinhTienHoang.length).toBeGreaterThan(0);
    expect(dinhTienHoang[0].nn).toBe('dinh tien hoang');
  });

  it('picks nearest real segment among competing candidates at an intersection', () => {
    // Near Lê Lợi & Trường Tiền / Hùng Vương area: pick a real coordinate on Lê Lợi
    const leLoiSegs = segCollection.features.filter(
      (f) => f.properties.nn === 'le loi',
    );
    const hungVuongSegs = segCollection.features.filter(
      (f) => f.properties.nn === 'hung vuong',
    );
    expect(leLoiSegs.length).toBeGreaterThan(0);
    expect(hungVuongSegs.length).toBeGreaterThan(0);

    const targetSeg = leLoiSegs[0];
    const midCoord =
      targetSeg.geometry.coordinates[
        Math.floor(targetSeg.geometry.coordinates.length / 2)
      ];

    // Candidate pool mixes target segment with Hùng Vương segments
    const candidateIds = [
      ...hungVuongSegs.slice(0, 5).map((s) => s.properties.id),
      targetSeg.properties.id,
    ];
    const picked = pickBestSegmentAtPoint(
      midCoord[0],
      midCoord[1],
      candidateIds,
      index.byId,
    );

    expect(picked).not.toBeNull();
    expect(picked!.segment.properties.id).toBe(targetSeg.properties.id);
    expect(picked!.distanceM).toBeLessThan(25);
  });

  it('groups dual-carriageway lanes and toggles cleanly between segment and street mode', () => {
    const dualSeg = segCollection.features.find(
      (f) => f.properties.nn === 'hung vuong' && f.properties.gid !== null,
    );
    expect(dualSeg).toBeDefined();

    const segState = buildSelectionState(dualSeg!, 'segment', index);
    expect(segState.dualLaneCount).toBeGreaterThanOrEqual(2);
    expect(segState.highlightedSegmentIds.length).toBe(segState.dualLaneCount);

    const streetState = buildSelectionState(dualSeg!, 'street', index);
    expect(streetState.mode).toBe('street');
    expect(streetState.highlightedSegmentIds.length).toBeGreaterThan(
      segState.highlightedSegmentIds.length,
    );
  });

  it('finds nearest segments near Trường Tiền bridge coordinates', () => {
    const nearest = findNearestSegments(
      107.5889,
      16.4694,
      segCollection.features,
      3,
      200,
    );
    expect(nearest.length).toBeGreaterThan(0);
    expect(nearest[0].distanceM).toBeLessThan(150);
  });
});
