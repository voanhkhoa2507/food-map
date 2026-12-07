import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl';
import { Eye, Satellite } from 'lucide-react';
import {
  pickBestSegmentAtPoint,
  pointToPolylineDistanceM,
  type SegmentIndex,
} from '../lib/geo';
import type {
  CityConfig,
  SegmentCollection,
  SegmentFeature,
} from '../types/gis';

export type AdminPickMode = 'place' | 'entrance' | 'segment';

interface AdminMapPickerProps {
  city: CityConfig;
  segmentCollection: SegmentCollection | null;
  segmentIndex: SegmentIndex | null;
  lat: number | null;
  lng: number | null;
  entranceLat: number | null;
  entranceLng: number | null;
  highlightedSegmentIds: string[];
  primarySegmentId: string | null;
  pickMode: AdminPickMode;
  onChangePlaceCoords: (lat: number, lng: number) => void;
  onChangeEntranceCoords: (lat: number, lng: number) => void;
  onPickSegment: (segment: SegmentFeature) => void;
}

const ROAD_SOURCE_ID = 'admin-roads';
const ROAD_BASE_LAYER = 'admin-roads-base';
const ROAD_HIGHLIGHT_LAYER = 'admin-roads-highlight';
const ROAD_HIT_LAYER = 'admin-roads-hit';
const SNAP_SOURCE_ID = 'admin-snap-line';
const SNAP_LAYER_ID = 'admin-snap-layer';
const SATELLITE_SOURCE_ID = 'esri-satellite';
const SATELLITE_LAYER_ID = 'esri-satellite-layer';

export function AdminMapPicker({
  city,
  segmentCollection,
  segmentIndex,
  lat,
  lng,
  entranceLat,
  entranceLng,
  highlightedSegmentIds,
  primarySegmentId,
  pickMode,
  onChangePlaceCoords,
  onChangeEntranceCoords,
  onPickSegment,
}: AdminMapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const placeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const entranceMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [satelliteOn, setSatelliteOn] = useState(false);
  const [styleReady, setStyleReady] = useState(false);

  const pickModeRef = useRef(pickMode);
  pickModeRef.current = pickMode;
  const segmentCollectionRef = useRef(segmentCollection);
  segmentCollectionRef.current = segmentCollection;
  const segmentIndexRef = useRef(segmentIndex);
  segmentIndexRef.current = segmentIndex;
  const onChangePlaceCoordsRef = useRef(onChangePlaceCoords);
  onChangePlaceCoordsRef.current = onChangePlaceCoords;
  const onChangeEntranceCoordsRef = useRef(onChangeEntranceCoords);
  onChangeEntranceCoordsRef.current = onChangeEntranceCoords;
  const onPickSegmentRef = useRef(onPickSegment);
  onPickSegmentRef.current = onPickSegment;

  const snapLineData = useMemo<GeoJSON.FeatureCollection>(() => {
    if (lat == null || lng == null || !primarySegmentId || !segmentIndex) {
      return { type: 'FeatureCollection', features: [] };
    }
    const seg = segmentIndex.byId.get(primarySegmentId);
    if (!seg) return { type: 'FeatureCollection', features: [] };
    const nearest = pointToPolylineDistanceM(
      lng,
      lat,
      seg.geometry.coordinates,
    );
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [[lng, lat], nearest.nearestPoint],
          },
          properties: {},
        },
      ],
    };
  }, [lat, lng, primarySegmentId, segmentIndex]);

  const snapLineRef = useRef(snapLineData);
  snapLineRef.current = snapLineData;

  function installAdminLayers(map: maplibregl.Map) {
    if (!map.getSource(SATELLITE_SOURCE_ID)) {
      map.addSource(SATELLITE_SOURCE_ID, {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        attribution: 'Tiles © Esri World Imagery',
      });
      const firstLayer = map.getStyle().layers?.[0]?.id;
      map.addLayer(
        {
          id: SATELLITE_LAYER_ID,
          type: 'raster',
          source: SATELLITE_SOURCE_ID,
          layout: { visibility: satelliteOn ? 'visible' : 'none' },
          paint: { 'raster-opacity': 0.85 },
        },
        firstLayer,
      );
    }

    const col = segmentCollectionRef.current;
    if (col && !map.getSource(ROAD_SOURCE_ID)) {
      map.addSource(ROAD_SOURCE_ID, {
        type: 'geojson',
        data: col as unknown as GeoJSON.GeoJSON,
        promoteId: 'id',
      });
      map.addLayer({
        id: ROAD_BASE_LAYER,
        type: 'line',
        source: ROAD_SOURCE_ID,
        paint: {
          'line-color': '#64748b',
          'line-opacity': 0.35,
          'line-width': 1.8,
        },
      });
      map.addLayer({
        id: ROAD_HIGHLIGHT_LAYER,
        type: 'line',
        source: ROAD_SOURCE_ID,
        filter: ['in', ['get', 'id'], ['literal', []]],
        paint: {
          'line-color': '#c2410c',
          'line-width': 5,
          'line-opacity': 0.95,
        },
      });
      map.addLayer({
        id: ROAD_HIT_LAYER,
        type: 'line',
        source: ROAD_SOURCE_ID,
        paint: {
          'line-color': '#000',
          'line-opacity': 0,
          'line-width': 22,
        },
      });
    }

    if (!map.getSource(SNAP_SOURCE_ID)) {
      map.addSource(SNAP_SOURCE_ID, {
        type: 'geojson',
        data: snapLineRef.current,
      });
      map.addLayer({
        id: SNAP_LAYER_ID,
        type: 'line',
        source: SNAP_SOURCE_ID,
        paint: {
          'line-color': '#0f766e',
          'line-width': 2.5,
          'line-dasharray': [2, 2],
        },
      });
    }
  }

  useEffect(() => {
    if (!containerRef.current) return;

    const initialCenter: [number, number] =
      lng != null && lat != null ? [lng, lat] : city.center;
    const initialZoom = lng != null && lat != null ? 17 : 15;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://tiles.openfreemap.org/styles/positron',
      center: initialCenter,
      zoom: initialZoom,
      minZoom: 11,
      maxZoom: 19,
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      'bottom-right',
    );

    map.on('style.load', () => {
      installAdminLayers(map);
      setStyleReady(true);
    });

    map.on('click', (e) => {
      const mode = pickModeRef.current;
      if (mode === 'place') {
        onChangePlaceCoordsRef.current(
          Number(e.lngLat.lat.toFixed(7)),
          Number(e.lngLat.lng.toFixed(7)),
        );
        return;
      }
      if (mode === 'entrance') {
        onChangeEntranceCoordsRef.current(
          Number(e.lngLat.lat.toFixed(7)),
          Number(e.lngLat.lng.toFixed(7)),
        );
        return;
      }

      const idx = segmentIndexRef.current;
      if (!idx || !map.getLayer(ROAD_HIT_LAYER)) return;
      const pad = 12;
      const features = map.queryRenderedFeatures(
        [
          [e.point.x - pad, e.point.y - pad],
          [e.point.x + pad, e.point.y + pad],
        ],
        { layers: [ROAD_HIT_LAYER] },
      );
      const ids = features
        .map((f: MapGeoJSONFeature) => String(f.id ?? f.properties?.id ?? ''))
        .filter(Boolean);
      const best = pickBestSegmentAtPoint(
        e.lngLat.lng,
        e.lngLat.lat,
        ids,
        idx.byId,
      );
      if (best) {
        onPickSegmentRef.current(best.segment);
      }
    });

    mapRef.current = map;

    return () => {
      setStyleReady(false);
      placeMarkerRef.current?.remove();
      placeMarkerRef.current = null;
      entranceMarkerRef.current?.remove();
      entranceMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.id]);

  // Toggle satellite layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady || !map.getLayer(SATELLITE_LAYER_ID)) return;
    map.setLayoutProperty(
      SATELLITE_LAYER_ID,
      'visibility',
      satelliteOn ? 'visible' : 'none',
    );
  }, [satelliteOn, styleReady]);

  // Ensure road source installed if loaded after mount
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady || !segmentCollection) return;
    if (!map.getSource(ROAD_SOURCE_ID)) {
      installAdminLayers(map);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segmentCollection, styleReady]);

  // Update highlighted segments filter
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady || !map.getLayer(ROAD_HIGHLIGHT_LAYER)) return;
    map.setFilter(
      ROAD_HIGHLIGHT_LAYER,
      highlightedSegmentIds.length > 0
        ? ['in', ['get', 'id'], ['literal', highlightedSegmentIds]]
        : ['==', ['get', 'id'], '__none__'],
    );
  }, [highlightedSegmentIds, styleReady]);

  // Update snap preview line
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady || !map.getSource(SNAP_SOURCE_ID)) return;
    (map.getSource(SNAP_SOURCE_ID) as GeoJSONSource).setData(snapLineData);
  }, [snapLineData, styleReady]);

  // Sync draggable place marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (lat == null || lng == null) {
      placeMarkerRef.current?.remove();
      placeMarkerRef.current = null;
      return;
    }

    if (!placeMarkerRef.current) {
      const marker = new maplibregl.Marker({
        color: '#c2410c',
        draggable: true,
      })
        .setLngLat([lng, lat])
        .addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLngLat();
        onChangePlaceCoordsRef.current(
          Number(pos.lat.toFixed(7)),
          Number(pos.lng.toFixed(7)),
        );
      });
      placeMarkerRef.current = marker;
    } else {
      placeMarkerRef.current.setLngLat([lng, lat]);
    }
  }, [lat, lng]);

  // Sync draggable entrance marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (entranceLat == null || entranceLng == null) {
      entranceMarkerRef.current?.remove();
      entranceMarkerRef.current = null;
      return;
    }

    if (!entranceMarkerRef.current) {
      const marker = new maplibregl.Marker({
        color: '#0f766e',
        draggable: true,
      })
        .setLngLat([entranceLng, entranceLat])
        .addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLngLat();
        onChangeEntranceCoordsRef.current(
          Number(pos.lat.toFixed(7)),
          Number(pos.lng.toFixed(7)),
        );
      });
      entranceMarkerRef.current = marker;
    } else {
      entranceMarkerRef.current.setLngLat([entranceLng, entranceLat]);
    }
  }, [entranceLat, entranceLng]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-stone-200 bg-stone-100">
      <div ref={containerRef} className="h-full w-full" />

      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSatelliteOn((v) => !v)}
          className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium shadow-md backdrop-blur-md transition ${
            satelliteOn
              ? 'border-orange-600 bg-orange-700 text-white'
              : 'border-stone-200 bg-white/95 text-stone-700 hover:bg-stone-50'
          }`}
        >
          {satelliteOn ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <Satellite className="h-3.5 w-3.5" />
          )}
          <span>{satelliteOn ? 'Tắt ảnh vệ tinh' : 'Đối chiếu vệ tinh'}</span>
        </button>

        <div className="rounded-xl border border-stone-200 bg-white/90 px-2.5 py-1.5 text-[11px] font-medium text-stone-700 shadow-sm backdrop-blur-md">
          {pickMode === 'place' && 'Nhấn bản đồ để đặt pin quán · Kéo marker để chỉnh'}
          {pickMode === 'entrance' && 'Nhấn bản đồ để đặt cửa vào / đầu kiệt (màu xanh)'}
          {pickMode === 'segment' && 'Nhấn trực tiếp vào đoạn đường để chọn'}
        </div>
      </div>
    </div>
  );
}
