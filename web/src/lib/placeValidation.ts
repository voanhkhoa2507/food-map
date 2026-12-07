import type { SegmentIndex } from './geo';
import { normalizeVietnamese } from './geo';
import type { SegmentFeature, SelectionState } from '../types/gis';
import type {
  Place,
  PlaceCategory,
  PlaceSegmentLink,
} from '../types/place';

export interface ValidationWarning {
  level: 'warning' | 'error';
  code: 'DISTANCE_MEDIUM' | 'DISTANCE_FAR' | 'STREET_NAME_MISMATCH' | 'MISSING_SEGMENT';
  message: string;
}

export interface LinkValidationResult {
  warnings: ValidationWarning[];
  requiresManualConfirmation: boolean;
}

/**
 * Parse coordinate pairs pasted from GPS / Google Maps (e.g. "16.4674, 107.5896").
 */
export function parseCoordinateInput(
  text: string,
): { lat: number; lng: number } | null {
  const cleaned = text.trim();
  if (!cleaned) return null;
  const match = cleaned.match(
    /^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/,
  );
  if (!match) return null;

  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return {
    lat: Number(lat.toFixed(7)),
    lng: Number(lng.toFixed(7)),
  };
}

/**
 * Expand linked segment IDs to include dual-carriageway sibling lanes (same gid)
 * and collect unique street IDs so searching/selecting the whole street includes the place.
 */
export function expandLinkedSegments(
  links: PlaceSegmentLink[],
  segmentIndex: SegmentIndex,
): { linkedSegmentIds: string[]; streetIds: string[] } {
  const segmentSet = new Set<string>();
  const streetSet = new Set<string>();

  for (const link of links) {
    segmentSet.add(link.segmentId);
    if (link.streetId) {
      streetSet.add(link.streetId);
    }

    const seg = segmentIndex.byId.get(link.segmentId);
    if (seg?.properties.gid) {
      const siblings = segmentIndex.byGroupId.get(seg.properties.gid) ?? [];
      for (const sib of siblings) {
        segmentSet.add(sib.properties.id);
        if (sib.properties.sid) {
          streetSet.add(sib.properties.sid);
        }
      }
    }
  }

  return {
    linkedSegmentIds: Array.from(segmentSet),
    streetIds: Array.from(streetSet),
  };
}

/**
 * Guard against accidentally linking a place to the wrong road segment.
 */
export function validatePlaceSegmentLink(
  addressText: string,
  primarySegment: SegmentFeature | null,
  distanceM: number,
  relationType: PlaceSegmentLink['relationType'] = 'primary_direct',
): LinkValidationResult {
  const warnings: ValidationWarning[] = [];
  let requiresManualConfirmation = false;

  if (!primarySegment) {
    warnings.push({
      level: 'error',
      code: 'MISSING_SEGMENT',
      message: 'Chưa chọn đoạn đường liên kết cho địa điểm này.',
    });
    return { warnings, requiresManualConfirmation: true };
  }

  if (distanceM > 120) {
    warnings.push({
      level: 'error',
      code: 'DISTANCE_FAR',
      message: `Tọa độ địa điểm đang cách đoạn đường đã chọn ${Math.round(
        distanceM,
      )} m (> 120 m). Vui lòng kiểm tra kỹ hoặc xác nhận chủ động nếu quán nằm sâu trong kiệt.`,
    });
    requiresManualConfirmation = true;
  } else if (distanceM > 40) {
    warnings.push({
      level: 'warning',
      code: 'DISTANCE_MEDIUM',
      message:
        relationType === 'alley_access'
          ? `Quán nằm trong kiệt cách đầu đường ${Math.round(distanceM)} m.`
          : `Tọa độ cách tim đoạn đường ${Math.round(
              distanceM,
            )} m (> 40 m). Nếu quán ở trong hẻm/kiệt, nên chọn loại liên kết "Trong kiệt / ngõ".`,
    });
  }

  const segStreetName = primarySegment.properties.n;
  const segNorm = primarySegment.properties.nn;
  const addrNorm = normalizeVietnamese(addressText);
  if (addrNorm.length > 4 && segNorm && !addrNorm.includes(segNorm)) {
    warnings.push({
      level: 'warning',
      code: 'STREET_NAME_MISMATCH',
      message: `Địa chỉ chữ "${addressText}" không chứa tên đường "${segStreetName}". Hãy kiểm tra lại xem có gán nhầm đoạn đường ở góc ngã tư hay không.`,
    });
  }

  return { warnings, requiresManualConfirmation };
}

export function filterPlacesForSelection(
  places: Place[],
  selection: SelectionState | null,
  categoryFilter: PlaceCategory | 'all',
  onlyVerified: boolean,
): Place[] {
  return places.filter((p) => {
    if (categoryFilter !== 'all' && p.category !== categoryFilter) {
      return false;
    }
    if (onlyVerified && p.verificationStatus === 'unverified') {
      return false;
    }
    if (!selection) {
      return true;
    }

    if (selection.mode === 'street' && selection.streetId) {
      if (p.streetIds.includes(selection.streetId)) {
        return true;
      }
    }

    const highlightedSet = new Set(selection.highlightedSegmentIds);
    return p.linkedSegmentIds.some((id) => highlightedSet.has(id));
  });
}

export function searchPlaces(
  query: string,
  places: Place[],
  limit = 8,
): Place[] {
  const norm = normalizeVietnamese(query);
  if (!norm) return [];

  const exactOrPrefix: Place[] = [];
  const otherMatches: Place[] = [];

  for (const place of places) {
    const nameNorm = place.normalizedName || normalizeVietnamese(place.name);
    const addrNorm = normalizeVietnamese(place.addressText);
    if (nameNorm.startsWith(norm)) {
      exactOrPrefix.push(place);
    } else if (nameNorm.includes(norm) || addrNorm.includes(norm)) {
      otherMatches.push(place);
    }
  }

  return [...exactOrPrefix, ...otherMatches].slice(0, limit);
}

/**
 * Export places as standard GeoJSON FeatureCollection preserving exact [lng, lat] coordinates.
 */
export function placesToGeoJSON(places: Place[]): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: Record<string, unknown>;
  }>;
} {
  return {
    type: 'FeatureCollection',
    features: places.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: {
        type: 'Point',
        coordinates: [p.lng, p.lat],
      },
      properties: {
        id: p.id,
        cityId: p.cityId,
        name: p.name,
        category: p.category,
        addressText: p.addressText,
        verificationStatus: p.verificationStatus,
        primarySegmentId: p.primarySegmentId,
        priceRange: p.priceRange,
        openingHours: p.openingHours,
        entranceLng: p.entranceLng,
        entranceLat: p.entranceLat,
      },
    })),
  };
}
