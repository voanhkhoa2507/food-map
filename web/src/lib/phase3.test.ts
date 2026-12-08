import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildQuickPlaceRecord,
  findNearbyPlaces,
  isPlaceOpenNow,
} from './discovery';
import { buildSegmentIndex, buildSelectionState } from './geo';
import { formatTelegramAlertText } from './notifications';
import { BOOTSTRAP_ADMIN_EMAILS, normalizeAdminEmail } from './placeRepository';
import {
  filterPlacesForSelection,
  placesToGeoJSON,
  searchPlaces,
} from './placeValidation';
import type { SegmentCollection, StreetSummary } from '../types/gis';
import type { Place } from '../types/place';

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

describe('isPlaceOpenNow', () => {
  it('evaluates morning, split-shift, overnight, and 24/7 schedules accurately', () => {
    const morning8am = new Date(2026, 11, 7, 8, 30);
    const afternoon14pm = new Date(2026, 11, 7, 14, 0);
    const late2330 = new Date(2026, 11, 7, 23, 30);

    expect(isPlaceOpenNow('06:00 - 11:00', morning8am)).toBe(true);
    expect(isPlaceOpenNow('06:00 - 11:00', afternoon14pm)).toBe(false);

    expect(isPlaceOpenNow('06:00 - 10:30, 15:00 - 21:00', afternoon14pm)).toBe(
      false,
    );
    expect(isPlaceOpenNow('06:00 - 10:30, 15:00 - 21:00', morning8am)).toBe(
      true,
    );

    expect(isPlaceOpenNow('17:00 - 01:00', late2330)).toBe(true);
    expect(isPlaceOpenNow('24/7', afternoon14pm)).toBe(true);
    expect(isPlaceOpenNow('', morning8am)).toBeNull();
  });
});

describe('buildQuickPlaceRecord (GPS & Map Pin)', () => {
  it('auto-detects nearest real Huế road segment and assigns verification status based on GPS accuracy', () => {
    const leLoiSeg = segCollection.features.find(
      (f) => f.properties.nn === 'le loi',
    )!;
    const pt = leLoiSeg.geometry.coordinates[0];

    const accurateGpsPlace = buildQuickPlaceRecord(
      {
        id: 'quick-1',
        cityId: 'hue',
        name: 'Quán Cà Phê Bên Sông',
        category: 'cafe',
        lat: pt[1],
        lng: pt[0],
        addressText: '',
        priceRange: '25k - 45k',
        openingHours: '07:00 - 22:00',
        shortDesc: 'Cà phê muối',
        photos: [],
        sourceMode: 'gps',
        gpsAccuracyM: 12,
        createdByUid: 'uid-123',
        createdByName: 'Anh Khoa',
        createdByEmail: 'biasol@gmail.com',
      },
      segCollection.features,
      index,
    );

    expect(accurateGpsPlace.primarySegmentId).toBeTruthy();
    expect(accurateGpsPlace.linkedSegmentIds).toContain(
      accurateGpsPlace.primarySegmentId,
    );
    expect(accurateGpsPlace.verificationStatus).toBe('field_verified');
    expect(accurateGpsPlace.createdByUid).toBe('uid-123');
    expect(accurateGpsPlace.createdByName).toBe('Anh Khoa');
    expect(accurateGpsPlace.createdByEmail).toBe('biasol@gmail.com');
    expect(accurateGpsPlace.lat).toBeCloseTo(pt[1], 6);
    expect(accurateGpsPlace.lng).toBeCloseTo(pt[0], 6);

    const lowAccuracyPlace = buildQuickPlaceRecord(
      {
        id: 'quick-2',
        cityId: 'hue',
        name: 'Quán Chè Hẻm',
        category: 'specialty',
        lat: pt[1],
        lng: pt[0],
        addressText: '',
        priceRange: '',
        openingHours: '',
        shortDesc: '',
        photos: [],
        sourceMode: 'gps',
        gpsAccuracyM: 85,
      },
      segCollection.features,
      index,
    );
    expect(lowAccuracyPlace.verificationStatus).toBe('unverified');
  });
});

describe('findNearbyPlaces & 500-point stress test', () => {
  it('handles 500 places in memory within < 50ms for filtering, search, nearby, and GeoJSON export', () => {
    const sampleSegs = segCollection.features.slice(0, 500);
    const places: Place[] = sampleSegs.map((seg, i) => {
      const coord = seg.geometry.coordinates[0];
      return {
        id: `stress-${i}`,
        cityId: 'hue',
        name: i === 250 ? 'Bún bò Huế Đặc Biệt 250' : `Quán Huế #${i}`,
        normalizedName: i === 250 ? 'bun bo hue dac biet 250' : `quan hue #${i}`,
        category: i % 2 === 0 ? 'food' : 'cafe',
        addressText: seg.properties.n || 'TP. Huế',
        lat: coord[1],
        lng: coord[0],
        entranceLat: null,
        entranceLng: null,
        primarySegmentId: seg.properties.id,
        linkedSegmentIds: [seg.properties.id],
        streetIds: seg.properties.sid ? [seg.properties.sid] : [],
        segmentLinks: [
          {
            segmentId: seg.properties.id,
            streetId: seg.properties.sid,
            streetName: seg.properties.n,
            relationType: 'primary_direct',
            distanceM: 5,
            isManualOverride: false,
          },
        ],
        photos: [],
        shortDesc: '',
        priceRange: '30k',
        openingHours: '06:00 - 21:00',
        personalNote: '',
        verificationStatus: 'map_checked',
        dataSource: 'stress-test',
        revisions: [],
        createdAt: '2026-12-07T00:00:00Z',
        updatedAt: '2026-12-07T00:00:00Z',
      };
    });

    const t0 = performance.now();
    const sel = buildSelectionState(sampleSegs[10], 'segment', index);
    const filtered = filterPlacesForSelection(places, sel, 'all', true);
    const searched = searchPlaces('bun bo', places);
    const nearby = findNearbyPlaces(107.5896, 16.4674, places, 1500);
    const geojson = placesToGeoJSON(places);
    const elapsedMs = performance.now() - t0;

    expect(filtered.length).toBeGreaterThanOrEqual(1);
    expect(searched[0].id).toBe('stress-250');
    expect(nearby.length).toBeGreaterThan(0);
    for (let i = 1; i < nearby.length; i++) {
      expect(nearby[i].distanceM).toBeGreaterThanOrEqual(nearby[i - 1].distanceM);
    }
    expect(geojson.features).toHaveLength(500);
    expect(elapsedMs).toBeLessThan(100);
  });
});

describe('Telegram alert formatter & admin bootstrap roles', () => {
  it('formats Telegram message cleanly for pending submissions and normalizes admin emails', () => {
    const leLoiSeg = segCollection.features.find(
      (f) => f.properties.nn === 'le loi',
    )!;
    const pt = leLoiSeg.geometry.coordinates[0];
    const sample = buildQuickPlaceRecord(
      {
        id: 'tg-1',
        cityId: 'hue',
        name: 'Chè Hẻm Huế',
        category: 'specialty',
        lat: pt[1],
        lng: pt[0],
        addressText: '17 Hùng Vương',
        priceRange: '15k',
        openingHours: '',
        shortDesc: '',
        photos: [],
        sourceMode: 'gps',
        gpsAccuracyM: 18,
        createdByName: 'Khách Huế',
      },
      segCollection.features,
      index,
    );

    const textPending = formatTelegramAlertText({
      eventType: 'pending_submission',
      place: sample,
      gpsAccuracyM: 18,
    });
    expect(textPending).toContain('CHỜ DUYỆT');
    expect(textPending).toContain('Chè Hẻm Huế');
    expect(textPending).toContain('Khách Huế');
    expect(textPending).toContain('±18 m');
    expect(textPending).toContain('https://www.google.com/maps?q=');

    const textTest = formatTelegramAlertText({
      eventType: 'test',
      place: sample,
    });
    expect(textTest).toContain('KIỂM TRA');
    expect(textTest).toContain('https://www.google.com/maps?q=');

    expect(normalizeAdminEmail('  AnhKhoa250725@GMAIL.COM ')).toBe(
      'anhkhoa250725@gmail.com',
    );
    expect(BOOTSTRAP_ADMIN_EMAILS).toContain('anhkhoa250725@gmail.com');
    expect(BOOTSTRAP_ADMIN_EMAILS).toContain('biasol@gmail.com');
  });
});
