import {
  findNearestSegments,
  normalizeVietnamese,
  type SegmentIndex,
} from './geo';
import { expandLinkedSegments } from './placeValidation';
import type { SegmentFeature } from '../types/gis';
import type {
  Place,
  PlaceCategory,
  PlacePhoto,
  PlaceSegmentLink,
  StreetOverride,
} from '../types/place';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

export function haversineDistanceM(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number,
): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dPhi = (lat2 - lat1) * DEG_TO_RAD;
  const dLambda = (lng2 - lng1) * DEG_TO_RAD;
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearbyPlaces(
  userLng: number,
  userLat: number,
  places: Place[],
  radiusM = 1000,
): Array<{ place: Place; distanceM: number }> {
  const results: Array<{ place: Place; distanceM: number }> = [];
  for (const place of places) {
    const dist = haversineDistanceM(userLng, userLat, place.lng, place.lat);
    if (dist <= radiusM) {
      results.push({ place, distanceM: Math.round(dist) });
    }
  }
  results.sort((a, b) => a.distanceM - b.distanceM);
  return results;
}

/**
 * Parse common Vietnamese opening-hour strings such as:
 * - "06:00 - 11:00"
 * - "06:30–21:30"
 * - "06:00 - 10:30, 15:00 - 21:00"
 * - "17:00 - 01:00" (overnight)
 * - "24/7" or "Mở cả ngày"
 * Returns null if empty or unparseable.
 */
export function isPlaceOpenNow(
  openingHours: string,
  now: Date = new Date(),
): boolean | null {
  const trimmed = openingHours.trim();
  if (!trimmed) return null;

  const lower = normalizeVietnamese(trimmed);
  if (lower.includes('24/7') || lower.includes('ca ngay') || lower.includes('24h')) {
    return true;
  }

  const rangeRegex =
    /(\d{1,2})(?::|h)(\d{2})?\s*(?:-|–|—|~|to|den)\s*(\d{1,2})(?::|h)(\d{2})?/gi;
  const matches = Array.from(lower.matchAll(rangeRegex));
  if (matches.length === 0) return null;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  for (const m of matches) {
    const startH = Number(m[1]);
    const startM = m[2] ? Number(m[2]) : 0;
    const endH = Number(m[3]);
    const endM = m[4] ? Number(m[4]) : 0;

    if (
      startH > 23 ||
      endH > 24 ||
      startM > 59 ||
      endM > 59
    ) {
      continue;
    }

    const startTotal = startH * 60 + startM;
    const endTotal = endH * 60 + endM;

    if (endTotal > startTotal) {
      if (nowMinutes >= startTotal && nowMinutes <= endTotal) {
        return true;
      }
    } else if (endTotal < startTotal) {
      // Overnight shift (e.g. 17:00 - 01:00)
      if (nowMinutes >= startTotal || nowMinutes <= endTotal) {
        return true;
      }
    } else {
      return true;
    }
  }

  return false;
}

export interface QuickPlaceInput {
  id: string;
  cityId: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  addressText: string;
  priceRange: string;
  openingHours: string;
  shortDesc: string;
  photos: PlacePhoto[];
  sourceMode: 'gps' | 'map_pin';
  gpsAccuracyM: number | null;
  preferredSegment?: SegmentFeature | null;
  createdByUid?: string | null;
  createdByName?: string | null;
  createdByEmail?: string | null;
}

export function buildQuickPlaceRecord(
  input: QuickPlaceInput,
  segments: SegmentFeature[],
  segmentIndex: SegmentIndex,
  streetOverrides: Record<string, StreetOverride> = {},
): Place {
  const now = new Date().toISOString();
  let chosenSeg: SegmentFeature | null = input.preferredSegment ?? null;
  let distM = 0;

  const nearest = findNearestSegments(input.lng, input.lat, segments, 1, 500);
  if (!chosenSeg && nearest.length > 0) {
    chosenSeg = nearest[0].segment;
    distM = nearest[0].distanceM;
  } else if (chosenSeg && nearest.length > 0 && nearest[0].segment.properties.id === chosenSeg.properties.id) {
    distM = nearest[0].distanceM;
  } else if (chosenSeg) {
    const exact = findNearestSegments(input.lng, input.lat, [chosenSeg], 1, 5000);
    distM = exact[0]?.distanceM ?? 0;
  }

  const segId = chosenSeg?.properties.id ?? '';
  const segStreetName = chosenSeg
    ? streetOverrides[segId]?.displayName || chosenSeg.properties.n
    : null;

  const relationType = distM > 40 ? 'alley_access' : 'primary_direct';
  const segmentLinks: PlaceSegmentLink[] = chosenSeg
    ? [
        {
          segmentId: segId,
          streetId: chosenSeg.properties.sid,
          streetName: segStreetName,
          relationType,
          distanceM: Number(distM.toFixed(1)),
          isManualOverride: false,
        },
      ]
    : [];

  const expanded = expandLinkedSegments(segmentLinks, segmentIndex);

  const isFieldVerified =
    input.sourceMode === 'gps' &&
    input.gpsAccuracyM !== null &&
    input.gpsAccuracyM <= 30;

  return {
    id: input.id,
    cityId: input.cityId,
    name: input.name.trim(),
    normalizedName: normalizeVietnamese(input.name),
    category: input.category,
    addressText:
      input.addressText.trim() ||
      (segStreetName ? `${segStreetName}` : ''),
    lat: Number(input.lat.toFixed(7)),
    lng: Number(input.lng.toFixed(7)),
    entranceLat: null,
    entranceLng: null,
    primarySegmentId: segId,
    linkedSegmentIds: expanded.linkedSegmentIds,
    streetIds: expanded.streetIds,
    segmentLinks,
    photos: input.photos,
    shortDesc: input.shortDesc.trim(),
    priceRange: input.priceRange.trim(),
    openingHours: input.openingHours.trim(),
    personalNote: '',
    verificationStatus: isFieldVerified ? 'field_verified' : 'unverified',
    dataSource:
      input.sourceMode === 'gps'
        ? `GPS tại chỗ (±${Math.round(input.gpsAccuracyM ?? 0)} m)`
        : 'Người dùng chấm trên bản đồ',
    createdByUid: input.createdByUid ?? null,
    createdByName: input.createdByName?.trim() || null,
    createdByEmail: input.createdByEmail ?? null,
    revisions: [],
    createdAt: now,
    updatedAt: now,
  };
}
