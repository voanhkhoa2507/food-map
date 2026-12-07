import type {
  SegmentFeature,
  SelectionMode,
  SelectionState,
  StreetSummary,
} from '../types/gis';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

export interface SegmentIndex {
  byId: Map<string, SegmentFeature>;
  byStreetId: Map<string, SegmentFeature[]>;
  byGroupId: Map<string, SegmentFeature[]>;
  streetsById: Map<string, StreetSummary>;
}

export function normalizeVietnamese(input: string): string {
  if (!input) return '';
  return input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/đ/g, 'd')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function buildSegmentIndex(
  features: SegmentFeature[],
  streets: StreetSummary[],
): SegmentIndex {
  const byId = new Map<string, SegmentFeature>();
  const byStreetId = new Map<string, SegmentFeature[]>();
  const byGroupId = new Map<string, SegmentFeature[]>();
  const streetsById = new Map<string, StreetSummary>();

  for (const st of streets) {
    streetsById.set(st.id, st);
  }

  for (const feat of features) {
    const id = feat.properties.id;
    byId.set(id, feat);

    const sid = feat.properties.sid;
    if (sid) {
      let arr = byStreetId.get(sid);
      if (!arr) {
        arr = [];
        byStreetId.set(sid, arr);
      }
      arr.push(feat);
    }

    const gid = feat.properties.gid;
    if (gid) {
      let arr = byGroupId.get(gid);
      if (!arr) {
        arr = [];
        byGroupId.set(gid, arr);
      }
      arr.push(feat);
    }
  }

  return { byId, byStreetId, byGroupId, streetsById };
}

/**
 * Perpendicular distance in meters from (lng, lat) to a polyline using
 * an equirectangular local projection scaled by cos(lat).
 */
export function pointToPolylineDistanceM(
  lng: number,
  lat: number,
  coords: [number, number][],
): { distanceM: number; nearestPoint: [number, number] } {
  if (coords.length === 0) {
    return { distanceM: Number.POSITIVE_INFINITY, nearestPoint: [lng, lat] };
  }
  if (coords.length === 1) {
    const [pLng, pLat] = coords[0];
    const cosLat = Math.cos(lat * DEG_TO_RAD);
    const dx = (pLng - lng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat;
    const dy = (pLat - lat) * DEG_TO_RAD * EARTH_RADIUS_M;
    return { distanceM: Math.hypot(dx, dy), nearestPoint: [pLng, pLat] };
  }

  const cosLat = Math.cos(lat * DEG_TO_RAD);
  const scaleX = DEG_TO_RAD * EARTH_RADIUS_M * cosLat;
  const scaleY = DEG_TO_RAD * EARTH_RADIUS_M;

  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestPoint: [number, number] = coords[0];

  for (let i = 0; i < coords.length - 1; i++) {
    const [aLng, aLat] = coords[i];
    const [bLng, bLat] = coords[i + 1];

    const ax = (aLng - lng) * scaleX;
    const ay = (aLat - lat) * scaleY;
    const bx = (bLng - lng) * scaleX;
    const by = (bLat - lat) * scaleY;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;

    let t = 0;
    if (abLenSq > 1e-9) {
      t = -(ax * abx + ay * aby) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }

    const px = ax + t * abx;
    const py = ay + t * aby;
    const distSq = px * px + py * py;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestPoint = [aLng + t * (bLng - aLng), aLat + t * (bLat - aLat)];
    }
  }

  return {
    distanceM: Math.sqrt(bestDistSq),
    nearestPoint: bestPoint,
  };
}

export function pickBestSegmentAtPoint(
  clickLng: number,
  clickLat: number,
  candidateIds: Iterable<string>,
  byId: Map<string, SegmentFeature>,
): { segment: SegmentFeature; distanceM: number } | null {
  let bestSeg: SegmentFeature | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  const seen = new Set<string>();

  for (const id of candidateIds) {
    if (seen.has(id)) continue;
    seen.add(id);

    const seg = byId.get(id);
    if (!seg) continue;

    const { distanceM } = pointToPolylineDistanceM(
      clickLng,
      clickLat,
      seg.geometry.coordinates,
    );
    if (distanceM < bestDist) {
      bestDist = distanceM;
      bestSeg = seg;
    }
  }

  return bestSeg ? { segment: bestSeg, distanceM: bestDist } : null;
}

export function computeSegmentsBounds(
  segments: SegmentFeature[],
): [[number, number], [number, number]] | null {
  if (segments.length === 0) return null;

  let minLng = Number.POSITIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  for (const seg of segments) {
    for (const [lng, lat] of seg.geometry.coordinates) {
      if (lng < minLng) minLng = lng;
      if (lat < minLat) minLat = lat;
      if (lng > maxLng) maxLng = lng;
      if (lat > maxLat) maxLat = lat;
    }
  }

  if (!Number.isFinite(minLng)) return null;
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

export function formatHighwayLabel(hw: string | null): string {
  switch (hw) {
    case 'trunk':
    case 'trunk_link':
      return 'Quốc lộ / Trục chính';
    case 'primary':
    case 'primary_link':
      return 'Đường trục chính';
    case 'secondary':
    case 'secondary_link':
      return 'Đường chính khu vực';
    case 'tertiary':
    case 'tertiary_link':
      return 'Đường liên khu vực';
    case 'pedestrian':
      return 'Phố đi bộ';
    case 'residential':
      return 'Đường dân sinh';
    case 'living_street':
      return 'Ngõ / Khu dân cư';
    case 'service':
      return 'Kiệt / Hẻm';
    case 'unclassified':
      return 'Đường nhánh';
    default:
      return hw || 'Đoạn đường';
  }
}

export function buildSelectionState(
  segment: SegmentFeature,
  mode: SelectionMode,
  index: SegmentIndex,
): SelectionState {
  const props = segment.properties;
  const streetId = props.sid;

  let selectedSegments: SegmentFeature[] = [segment];
  let dualLaneCount = 1;

  if (mode === 'street' && streetId) {
    const allStreetSegs = index.byStreetId.get(streetId);
    if (allStreetSegs && allStreetSegs.length > 0) {
      selectedSegments = allStreetSegs;
    }
  } else if (props.gid) {
    const grouped = index.byGroupId.get(props.gid);
    if (grouped && grouped.length > 1) {
      selectedSegments = grouped;
      dualLaneCount = grouped.length;
    }
  }

  // In street mode, sum unique segment lengths; if dual-carriageway lanes exist in segment mode,
  // report average lane length so a 100m boulevard block doesn't read as 200m.
  let totalLengthM = 0;
  if (mode === 'segment' && dualLaneCount > 1) {
    totalLengthM =
      selectedSegments.reduce((acc, s) => acc + s.properties.len, 0) /
      dualLaneCount;
  } else {
    totalLengthM = selectedSegments.reduce((acc, s) => acc + s.properties.len, 0);
  }

  const streetSummary = streetId ? index.streetsById.get(streetId) : undefined;
  const title = props.n || 'Đoạn đường chưa đặt tên trên OSM';

  let subtitle: string;
  if (mode === 'street' && streetSummary) {
    subtitle = `Toàn tuyến · ${streetSummary.cnt} đoạn đường`;
  } else if (dualLaneCount > 1) {
    subtitle = `Đoạn đường đôi (${dualLaneCount} làn gộp) · ${formatHighwayLabel(props.hw)}`;
  } else {
    subtitle = `Đoạn đường · ${formatHighwayLabel(props.hw)}`;
  }

  return {
    mode,
    primarySegmentId: props.id,
    highlightedSegmentIds: selectedSegments.map((s) => s.properties.id),
    streetId,
    title,
    subtitle,
    highwayClass: props.hw,
    totalLengthM: Math.round(totalLengthM),
    segmentCount: selectedSegments.length,
    dualLaneCount,
    bounds: computeSegmentsBounds(selectedSegments),
  };
}

export function buildStreetSelectionState(
  street: StreetSummary,
  index: SegmentIndex,
): SelectionState | null {
  const segs = index.byStreetId.get(street.id);
  if (!segs || segs.length === 0) return null;
  return buildSelectionState(segs[0], 'street', index);
}

export function searchStreets(
  query: string,
  streets: StreetSummary[],
  limit = 12,
): StreetSummary[] {
  const normQuery = normalizeVietnamese(query);
  if (!normQuery) return [];

  const prefixMatches: StreetSummary[] = [];
  const substringMatches: StreetSummary[] = [];

  for (const st of streets) {
    if (st.nn.startsWith(normQuery)) {
      prefixMatches.push(st);
    } else if (st.nn.includes(normQuery)) {
      substringMatches.push(st);
    }
  }

  prefixMatches.sort((a, b) => b.len - a.len);
  substringMatches.sort((a, b) => b.len - a.len);

  return [...prefixMatches, ...substringMatches].slice(0, limit);
}

export function findNearestSegments(
  lng: number,
  lat: number,
  segments: SegmentFeature[],
  limit = 3,
  maxDistanceM = 250,
): Array<{ segment: SegmentFeature; distanceM: number; nearestPoint: [number, number] }> {
  const approxDeg = (maxDistanceM / 111_000) * 1.5;
  const results: Array<{
    segment: SegmentFeature;
    distanceM: number;
    nearestPoint: [number, number];
  }> = [];

  for (const seg of segments) {
    const coords = seg.geometry.coordinates;
    let withinApprox = false;
    for (const [cLng, cLat] of coords) {
      if (
        Math.abs(cLng - lng) <= approxDeg &&
        Math.abs(cLat - lat) <= approxDeg
      ) {
        withinApprox = true;
        break;
      }
    }
    if (!withinApprox) continue;

    const { distanceM, nearestPoint } = pointToPolylineDistanceM(lng, lat, coords);
    if (distanceM <= maxDistanceM) {
      results.push({ segment: seg, distanceM, nearestPoint });
    }
  }

  results.sort((a, b) => a.distanceM - b.distanceM);
  return results.slice(0, limit);
}
