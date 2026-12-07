import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSegmentIndex, buildSelectionState } from './geo';
import { hasValidImageMagicBytes } from './imageUpload';
import {
  expandLinkedSegments,
  filterPlacesForSelection,
  parseCoordinateInput,
  placesToGeoJSON,
  validatePlaceSegmentLink,
} from './placeValidation';
import type { SegmentCollection, StreetSummary } from '../types/gis';
import type { Place, PlaceSegmentLink } from '../types/place';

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

function makeSamplePlace(overrides: Partial<Place> = {}): Place {
  return {
    id: 'p-1',
    cityId: 'hue',
    name: 'Quán mẫu kiểm thử',
    normalizedName: 'quan mau kiem thu',
    category: 'food',
    addressText: '10 Lê Lợi, Huế',
    lat: 16.467123,
    lng: 107.589456,
    entranceLat: null,
    entranceLng: null,
    primarySegmentId: 'seg-1',
    linkedSegmentIds: ['seg-1'],
    streetIds: ['st-1'],
    segmentLinks: [
      {
        segmentId: 'seg-1',
        streetId: 'st-1',
        streetName: 'Lê Lợi',
        relationType: 'primary_direct',
        distanceM: 12,
        isManualOverride: false,
      },
    ],
    photos: [],
    shortDesc: '',
    priceRange: '',
    openingHours: '',
    personalNote: '',
    verificationStatus: 'field_verified',
    dataSource: 'test',
    revisions: [],
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
    ...overrides,
  };
}

describe('parseCoordinateInput', () => {
  it('parses valid lat/lng pairs and rejects invalid or out-of-range strings', () => {
    expect(parseCoordinateInput('16.4674, 107.5896')).toEqual({
      lat: 16.4674,
      lng: 107.5896,
    });
    expect(parseCoordinateInput('16.4674 107.5896')).toEqual({
      lat: 16.4674,
      lng: 107.5896,
    });
    expect(parseCoordinateInput('95.1, 107.5')).toBeNull();
    expect(parseCoordinateInput('abc, def')).toBeNull();
  });
});

describe('validatePlaceSegmentLink', () => {
  const leLoiSeg = segCollection.features.find(
    (f) => f.properties.nn === 'le loi',
  )!;

  it('passes cleanly when distance <= 40m and street name matches', () => {
    const res = validatePlaceSegmentLink('10 Lê Lợi, Huế', leLoiSeg, 15);
    expect(res.warnings).toHaveLength(0);
    expect(res.requiresManualConfirmation).toBe(false);
  });

  it('emits medium warning between 41m and 120m without blocking save', () => {
    const res = validatePlaceSegmentLink('Kiệt 10 Lê Lợi', leLoiSeg, 75, 'alley_access');
    expect(res.warnings.some((w) => w.code === 'DISTANCE_MEDIUM')).toBe(true);
    expect(res.requiresManualConfirmation).toBe(false);
  });

  it('requires manual confirmation when distance > 120m and warns on street mismatch', () => {
    const res = validatePlaceSegmentLink('22 Hùng Vương', leLoiSeg, 145);
    expect(res.requiresManualConfirmation).toBe(true);
    expect(res.warnings.some((w) => w.code === 'DISTANCE_FAR')).toBe(true);
    expect(res.warnings.some((w) => w.code === 'STREET_NAME_MISMATCH')).toBe(
      true,
    );
  });
});

describe('expandLinkedSegments & filterPlacesForSelection', () => {
  it('expands dual-carriageway lanes on Hùng Vương and filters segment vs street', () => {
    const dualHungVuong = segCollection.features.find(
      (f) => f.properties.nn === 'hung vuong' && f.properties.gid !== null,
    )!;
    const otherHungVuong = segCollection.features.find(
      (f) =>
        f.properties.nn === 'hung vuong' &&
        f.properties.gid !== dualHungVuong.properties.gid,
    )!;

    const links: PlaceSegmentLink[] = [
      {
        segmentId: dualHungVuong.properties.id,
        streetId: dualHungVuong.properties.sid,
        streetName: dualHungVuong.properties.n,
        relationType: 'primary_direct',
        distanceM: 10,
        isManualOverride: false,
      },
    ];
    const expanded = expandLinkedSegments(links, index);
    expect(expanded.linkedSegmentIds.length).toBeGreaterThanOrEqual(2);
    expect(expanded.streetIds).toContain(dualHungVuong.properties.sid);

    const place = makeSamplePlace({
      primarySegmentId: dualHungVuong.properties.id,
      linkedSegmentIds: expanded.linkedSegmentIds,
      streetIds: expanded.streetIds,
      verificationStatus: 'unverified',
    });

    const segSel = buildSelectionState(dualHungVuong, 'segment', index);
    expect(filterPlacesForSelection([place], segSel, 'all', false)).toHaveLength(1);
    expect(filterPlacesForSelection([place], segSel, 'all', true)).toHaveLength(0);

    // Selecting another segment on Hùng Vương in 'segment' mode should not include this place
    const otherSegSel = buildSelectionState(otherHungVuong, 'segment', index);
    expect(
      filterPlacesForSelection([place], otherSegSel, 'all', false),
    ).toHaveLength(0);

    // Switching to 'street' mode on Hùng Vương MUST include it
    const streetSel = buildSelectionState(otherHungVuong, 'street', index);
    expect(
      filterPlacesForSelection([place], streetSel, 'all', false),
    ).toHaveLength(1);
  });
});

describe('hasValidImageMagicBytes', () => {
  it('accepts JPEG, PNG, WebP headers and rejects spoofed executables', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ]);
    const mzExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]);

    expect(hasValidImageMagicBytes(jpeg)).toBe(true);
    expect(hasValidImageMagicBytes(png)).toBe(true);
    expect(hasValidImageMagicBytes(webp)).toBe(true);
    expect(hasValidImageMagicBytes(mzExe)).toBe(false);
  });
});

describe('placesToGeoJSON', () => {
  it('preserves exact [lng, lat] coordinates in GeoJSON export', () => {
    const place = makeSamplePlace({ lat: 16.4654321, lng: 107.5912345 });
    const geojson = placesToGeoJSON([place]);
    expect(geojson.features).toHaveLength(1);
    expect(geojson.features[0].geometry.coordinates).toEqual([
      107.5912345,
      16.4654321,
    ]);
  });
});
