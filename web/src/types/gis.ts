export interface CityConfig {
  id: string;
  name: string;
  center: [number, number];
  default_zoom: number;
  bbox: [number, number, number, number];
  segments_count: number;
  streets_count: number;
}

export interface SegmentProperties {
  id: string;
  sid: string | null;
  gid: string | null;
  n: string | null;
  nn: string;
  hw: string;
  len: number;
  ow: string | null;
  br: string | null;
}

export interface SegmentFeature {
  type: 'Feature';
  id: string;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  properties: SegmentProperties;
}

export interface SegmentCollection {
  type: 'FeatureCollection';
  features: SegmentFeature[];
}

export interface StreetSummary {
  id: string;
  n: string;
  nn: string;
  cnt: number;
  len: number;
  bbox: [number, number, number, number];
}

export type SelectionMode = 'segment' | 'street';

export interface SelectionState {
  mode: SelectionMode;
  primarySegmentId: string | null;
  highlightedSegmentIds: string[];
  streetId: string | null;
  title: string;
  subtitle: string;
  highwayClass: string | null;
  totalLengthM: number;
  segmentCount: number;
  dualLaneCount: number;
  bounds: [[number, number], [number, number]] | null;
}
