import { useEffect, useMemo, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl';
import type { SegmentIndex } from '../lib/geo';
import { pickBestSegmentAtPoint, pointToPolylineDistanceM } from '../lib/geo';
import type {
  CityConfig,
  SegmentCollection,
  SegmentFeature,
  SelectionState,
} from '../types/gis';
import { PLACE_CATEGORIES, type Place } from '../types/place';

export type BasemapStyleId = 'positron' | 'liberty';

interface HueMapProps {
  city: CityConfig;
  segmentCollection: SegmentCollection | null;
  segmentIndex: SegmentIndex | null;
  selection: SelectionState | null;
  visiblePlaces: Place[];
  focusedPlaces: Place[];
  selectedPlace: Place | null;
  hoveredPlaceId: string | null;
  basemapStyle: BasemapStyleId;
  recenterSignal: number;
  isPanelVisible: boolean;
  quickPinActive: boolean;
  quickPinCoords: { lat: number; lng: number } | null;
  showAllPlaceCards: boolean;
  focusBoundsOverride?: [[number, number], [number, number]] | null;
  onChangeQuickPinCoords: (lat: number, lng: number) => void;
  onSelectSegment: (segment: SegmentFeature) => void;
  onSelectPlace: (place: Place) => void;
  onClearSelection: () => void;
}

const ROAD_SOURCE_ID = 'road-segments';
const SUBTLE_LAYER_ID = 'segments-subtle';
const HOVER_LAYER_ID = 'segments-hover';
const SELECTED_CASING_LAYER_ID = 'segments-selected-casing';
const SELECTED_LAYER_ID = 'segments-selected';
const HIT_LAYER_ID = 'segments-hit-area';

const PLACES_SOURCE_ID = 'places-source';
const PLACES_CLUSTERS_LAYER_ID = 'places-clusters';
const PLACES_CLUSTER_COUNT_LAYER_ID = 'places-cluster-count';
const PLACES_CIRCLES_LAYER_ID = 'places-circles';

const FOCUSED_PLACES_SOURCE_ID = 'focused-places-source';
const FOCUSED_PLACES_HALO_LAYER_ID = 'focused-places-halo';
const FOCUSED_PLACES_CIRCLES_LAYER_ID = 'focused-places-circles';
const FOCUSED_PLACES_LABELS_LAYER_ID = 'focused-places-labels';

const PLACE_ACCESS_SOURCE_ID = 'place-access-source';
const PLACE_ACCESS_LAYER_ID = 'place-access-line';

function getStyleUrl(styleId: BasemapStyleId): string {
  return `https://tiles.openfreemap.org/styles/${styleId}`;
}

function buildPlacesGeoJSON(places: Place[]): GeoJSON.FeatureCollection {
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
        name: p.name,
        category: p.category,
        color: PLACE_CATEGORIES[p.category]?.colorHex ?? '#ea580c',
        verified: p.verificationStatus !== 'unverified',
      },
    })),
  };
}

function buildMiniPlaceCardElement(
  place: Place,
  interactive: boolean,
  onClick?: (p: Place) => void,
): HTMLElement {
  const cover = place.photos.find((ph) => ph.isCover) ?? place.photos[0] ?? null;
  const colorHex = PLACE_CATEGORIES[place.category]?.colorHex ?? '#ea580c';

  const card = document.createElement(interactive ? 'button' : 'div');
  if (interactive) {
    (card as HTMLButtonElement).type = 'button';
    card.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onClick?.(place);
    });
  }
  card.style.pointerEvents = interactive ? 'auto' : 'none';
  card.style.background = 'rgba(255, 255, 255, 0.96)';
  card.style.border = '1px solid rgba(214, 211, 209, 0.95)';
  card.style.borderRadius = '10px';
  card.style.boxShadow = '0 4px 14px rgba(28, 25, 23, 0.14)';
  card.style.textAlign = 'left';
  card.style.cursor = interactive ? 'pointer' : 'default';

  if (cover) {
    card.style.width = '136px';
    card.style.padding = '4px';

    const img = document.createElement('img');
    img.src = cover.thumbUrl || cover.url;
    img.alt = place.name;
    img.style.width = '100%';
    img.style.height = '68px';
    img.style.objectFit = 'cover';
    img.style.borderRadius = '6px';
    img.style.display = 'block';

    const applyAspectSizing = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio < 0.9) {
        // Ảnh dọc (portrait)
        card.style.width = '98px';
        img.style.height = '106px';
      } else if (ratio <= 1.1) {
        // Ảnh vuông
        card.style.width = '108px';
        img.style.height = '92px';
      } else {
        // Ảnh ngang (landscape)
        card.style.width = '136px';
        img.style.height = '70px';
      }
    };

    img.onload = applyAspectSizing;
    if (img.complete && img.naturalWidth > 0) {
      applyAspectSizing();
    }

    card.appendChild(img);

    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.gap = '4px';
    row.style.marginTop = '4px';
    row.style.padding = '0 2px 1px';

    const dot = document.createElement('span');
    dot.style.width = '6px';
    dot.style.height = '6px';
    dot.style.borderRadius = '9999px';
    dot.style.backgroundColor = colorHex;
    dot.style.flexShrink = '0';
    row.appendChild(dot);

    const title = document.createElement('span');
    title.textContent = place.name;
    title.style.fontSize = '11px';
    title.style.fontWeight = '600';
    title.style.color = '#1c1917';
    title.style.whiteSpace = 'nowrap';
    title.style.overflow = 'hidden';
    title.style.textOverflow = 'ellipsis';
    row.appendChild(title);

    card.appendChild(row);
  } else {
    card.style.maxWidth = '150px';
    card.style.padding = '3px 8px';
    card.style.display = 'flex';
    card.style.alignItems = 'center';
    card.style.gap = '5px';

    const dot = document.createElement('span');
    dot.style.width = '6px';
    dot.style.height = '6px';
    dot.style.borderRadius = '9999px';
    dot.style.backgroundColor = colorHex;
    dot.style.flexShrink = '0';
    card.appendChild(dot);

    const title = document.createElement('span');
    title.textContent = place.name;
    title.style.fontSize = '11px';
    title.style.fontWeight = '600';
    title.style.color = '#1c1917';
    title.style.whiteSpace = 'nowrap';
    title.style.overflow = 'hidden';
    title.style.textOverflow = 'ellipsis';
    card.appendChild(title);
  }

  return card;
}

function buildAccessLineGeoJSON(
  place: Place | null,
  segmentIndex: SegmentIndex | null,
): GeoJSON.FeatureCollection {
  if (!place) {
    return { type: 'FeatureCollection', features: [] };
  }

  let anchor: [number, number] | null = null;
  if (place.entranceLng != null && place.entranceLat != null) {
    anchor = [place.entranceLng, place.entranceLat];
  } else if (segmentIndex && place.primarySegmentId) {
    const seg = segmentIndex.byId.get(place.primarySegmentId);
    if (seg) {
      const nearest = pointToPolylineDistanceM(
        place.lng,
        place.lat,
        seg.geometry.coordinates,
      );
      if (nearest.distanceM > 15 && nearest.distanceM <= 250) {
        anchor = nearest.nearestPoint;
      }
    }
  }

  if (!anchor) {
    return { type: 'FeatureCollection', features: [] };
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [anchor, [place.lng, place.lat]],
        },
        properties: {},
      },
    ],
  };
}

export function HueMap({
  city,
  segmentCollection,
  segmentIndex,
  selection,
  visiblePlaces,
  focusedPlaces,
  selectedPlace,
  hoveredPlaceId,
  basemapStyle,
  recenterSignal,
  isPanelVisible,
  quickPinActive,
  quickPinCoords,
  showAllPlaceCards,
  focusBoundsOverride,
  onChangeQuickPinCoords,
  onSelectSegment,
  onSelectPlace,
  onClearSelection,
}: HueMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const quickPinMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hoverPopupRef = useRef<maplibregl.Popup | null>(null);
  const hoveredPopupPlaceIdRef = useRef<string | null>(null);
  const pinnedMarkersRef = useRef<maplibregl.Marker[]>([]);
  const isStyleReadyRef = useRef(false);
  const hoveredSegIdRef = useRef<string | null>(null);
  const highlightedIdsRef = useRef<string[]>([]);

  const focusedIdSet = useMemo(
    () => new Set(focusedPlaces.map((p) => p.id)),
    [focusedPlaces],
  );
  const backgroundPlaces = useMemo(
    () => visiblePlaces.filter((p) => !focusedIdSet.has(p.id)),
    [visiblePlaces, focusedIdSet],
  );

  const placesGeoJSON = useMemo(
    () => buildPlacesGeoJSON(backgroundPlaces),
    [backgroundPlaces],
  );
  const focusedPlacesGeoJSON = useMemo(
    () => buildPlacesGeoJSON(focusedPlaces),
    [focusedPlaces],
  );
  const accessLineGeoJSON = useMemo(
    () => buildAccessLineGeoJSON(selectedPlace, segmentIndex),
    [selectedPlace, segmentIndex],
  );

  // Latest refs for MapLibre handlers
  const segmentCollectionRef = useRef(segmentCollection);
  segmentCollectionRef.current = segmentCollection;
  const segmentIndexRef = useRef(segmentIndex);
  segmentIndexRef.current = segmentIndex;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const placesGeoJSONRef = useRef(placesGeoJSON);
  placesGeoJSONRef.current = placesGeoJSON;
  const focusedPlacesGeoJSONRef = useRef(focusedPlacesGeoJSON);
  focusedPlacesGeoJSONRef.current = focusedPlacesGeoJSON;
  const accessLineGeoJSONRef = useRef(accessLineGeoJSON);
  accessLineGeoJSONRef.current = accessLineGeoJSON;

  const allPlacesMapRef = useRef<Map<string, Place>>(new Map());
  allPlacesMapRef.current = useMemo(() => {
    const m = new Map<string, Place>();
    for (const p of visiblePlaces) m.set(p.id, p);
    for (const p of focusedPlaces) m.set(p.id, p);
    return m;
  }, [visiblePlaces, focusedPlaces]);

  const selectedPlaceIdRef = useRef<string | null>(selectedPlace?.id ?? null);
  selectedPlaceIdRef.current = selectedPlace?.id ?? null;
  const hoveredPlaceIdRef = useRef<string | null>(hoveredPlaceId);
  hoveredPlaceIdRef.current = hoveredPlaceId;
  const quickPinActiveRef = useRef(quickPinActive);
  quickPinActiveRef.current = quickPinActive;
  const showAllPlaceCardsRef = useRef(showAllPlaceCards);
  showAllPlaceCardsRef.current = showAllPlaceCards;

  const onChangeQuickPinCoordsRef = useRef(onChangeQuickPinCoords);
  onChangeQuickPinCoordsRef.current = onChangeQuickPinCoords;
  const onSelectSegmentRef = useRef(onSelectSegment);
  onSelectSegmentRef.current = onSelectSegment;
  const onSelectPlaceRef = useRef(onSelectPlace);
  onSelectPlaceRef.current = onSelectPlace;
  const onClearSelectionRef = useRef(onClearSelection);
  onClearSelectionRef.current = onClearSelection;

  function applySelectedFeatureStates(map: maplibregl.Map, nextIds: string[]) {
    if (!map.getSource(ROAD_SOURCE_ID)) return;

    for (const prevId of highlightedIdsRef.current) {
      map.setFeatureState(
        { source: ROAD_SOURCE_ID, id: prevId },
        { selected: false },
      );
    }
    for (const nextId of nextIds) {
      map.setFeatureState(
        { source: ROAD_SOURCE_ID, id: nextId },
        { selected: true },
      );
    }
    highlightedIdsRef.current = nextIds;
  }

  function syncPlaceHighlightFilters(map: maplibregl.Map) {
    if (!map.getLayer(FOCUSED_PLACES_HALO_LAYER_ID)) return;
    const activeIds = [
      selectedPlaceIdRef.current,
      hoveredPlaceIdRef.current,
    ].filter((v): v is string => Boolean(v));
    if (activeIds.length === 0) {
      map.setFilter(FOCUSED_PLACES_HALO_LAYER_ID, [
        '==',
        ['get', 'id'],
        '__none__',
      ]);
    } else {
      map.setFilter(FOCUSED_PLACES_HALO_LAYER_ID, [
        'in',
        ['get', 'id'],
        ['literal', activeIds],
      ]);
    }
  }

  function installAllLayers(map: maplibregl.Map) {
    const collection = segmentCollectionRef.current;
    const styleLayers = map.getStyle().layers ?? [];
    const firstSymbolLayer = styleLayers.find((layer) => layer.type === 'symbol');
    const beforeId = firstSymbolLayer?.id;
    const isTouch =
      typeof window !== 'undefined' &&
      window.matchMedia('(pointer: coarse)').matches;

    if (collection) {
      if (map.getSource(ROAD_SOURCE_ID)) {
        (map.getSource(ROAD_SOURCE_ID) as GeoJSONSource).setData(
          collection as unknown as GeoJSON.GeoJSON,
        );
      } else {
        map.addSource(ROAD_SOURCE_ID, {
          type: 'geojson',
          data: collection as unknown as GeoJSON.GeoJSON,
          promoteId: 'id',
        });

        map.addLayer(
          {
            id: SUBTLE_LAYER_ID,
            type: 'line',
            source: ROAD_SOURCE_ID,
            minzoom: 14,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#64748b',
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.08, 17, 0.22],
              'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.2, 17, 2.5],
            },
          },
          beforeId,
        );

        map.addLayer(
          {
            id: HOVER_LAYER_ID,
            type: 'line',
            source: ROAD_SOURCE_ID,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#ea580c',
              'line-opacity': [
                'case',
                ['boolean', ['feature-state', 'hover'], false],
                0.45,
                0,
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 17, 8],
            },
          },
          beforeId,
        );

        map.addLayer(
          {
            id: SELECTED_CASING_LAYER_ID,
            type: 'line',
            source: ROAD_SOURCE_ID,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#ffffff',
              'line-opacity': [
                'case',
                ['boolean', ['feature-state', 'selected'], false],
                0.95,
                0,
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 12, 7.5, 17, 13],
            },
          },
          beforeId,
        );

        map.addLayer(
          {
            id: SELECTED_LAYER_ID,
            type: 'line',
            source: ROAD_SOURCE_ID,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#c2410c',
              'line-opacity': [
                'case',
                ['boolean', ['feature-state', 'selected'], false],
                1,
                0,
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4.5, 17, 8],
            },
          },
          beforeId,
        );

        map.addLayer(
          {
            id: HIT_LAYER_ID,
            type: 'line',
            source: ROAD_SOURCE_ID,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#000000',
              'line-opacity': 0,
              'line-width': isTouch ? 32 : 22,
            },
          },
          beforeId,
        );
      }

      const activeIds = selectionRef.current?.highlightedSegmentIds ?? [];
      highlightedIdsRef.current = [];
      if (activeIds.length > 0) {
        applySelectedFeatureStates(map, activeIds);
      }
    }

    // Dashed alley / entrance connector line
    if (map.getSource(PLACE_ACCESS_SOURCE_ID)) {
      (map.getSource(PLACE_ACCESS_SOURCE_ID) as GeoJSONSource).setData(
        accessLineGeoJSONRef.current,
      );
    } else {
      map.addSource(PLACE_ACCESS_SOURCE_ID, {
        type: 'geojson',
        data: accessLineGeoJSONRef.current,
      });
      map.addLayer({
        id: PLACE_ACCESS_LAYER_ID,
        type: 'line',
        source: PLACE_ACCESS_SOURCE_ID,
        paint: {
          'line-color': '#0f766e',
          'line-width': 2.5,
          'line-dasharray': [2, 2],
          'line-opacity': 0.9,
        },
      });
    }

    // Clustered overview places source
    if (map.getSource(PLACES_SOURCE_ID)) {
      (map.getSource(PLACES_SOURCE_ID) as GeoJSONSource).setData(
        placesGeoJSONRef.current,
      );
    } else {
      map.addSource(PLACES_SOURCE_ID, {
        type: 'geojson',
        data: placesGeoJSONRef.current,
        cluster: true,
        clusterMaxZoom: 15,
        clusterRadius: 42,
      });

      map.addLayer({
        id: PLACES_CLUSTERS_LAYER_ID,
        type: 'circle',
        source: PLACES_SOURCE_ID,
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': [
            'step',
            ['get', 'point_count'],
            '#ea580c',
            10,
            '#c2410c',
            30,
            '#9a3412',
          ],
          'circle-radius': [
            'step',
            ['get', 'point_count'],
            15,
            10,
            19,
            30,
            24,
          ],
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });

      map.addLayer({
        id: PLACES_CLUSTER_COUNT_LAYER_ID,
        type: 'symbol',
        source: PLACES_SOURCE_ID,
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-size': 12,
          'text-font': ['Noto Sans Regular'],
        },
        paint: {
          'text-color': '#ffffff',
        },
      });

      map.addLayer({
        id: PLACES_CIRCLES_LAYER_ID,
        type: 'circle',
        source: PLACES_SOURCE_ID,
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 5.5, 16, 7.5, 18, 9.5],
          'circle-color': ['get', 'color'],
          'circle-opacity': ['case', ['get', 'verified'], 0.94, 0.7],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });
    }

    // Unclustered focused places (selected segment / street / collection / active place)
    if (map.getSource(FOCUSED_PLACES_SOURCE_ID)) {
      (map.getSource(FOCUSED_PLACES_SOURCE_ID) as GeoJSONSource).setData(
        focusedPlacesGeoJSONRef.current,
      );
    } else {
      map.addSource(FOCUSED_PLACES_SOURCE_ID, {
        type: 'geojson',
        data: focusedPlacesGeoJSONRef.current,
        promoteId: 'id',
      });

      map.addLayer({
        id: FOCUSED_PLACES_HALO_LAYER_ID,
        type: 'circle',
        source: FOCUSED_PLACES_SOURCE_ID,
        filter: ['==', ['get', 'id'], '__none__'],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 12, 17, 17],
          'circle-color': '#c2410c',
          'circle-opacity': 0.25,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#c2410c',
        },
      });

      map.addLayer({
        id: FOCUSED_PLACES_CIRCLES_LAYER_ID,
        type: 'circle',
        source: FOCUSED_PLACES_SOURCE_ID,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 7, 16, 9.5, 18, 11],
          'circle-color': ['get', 'color'],
          'circle-opacity': ['case', ['get', 'verified'], 1, 0.78],
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });

      map.addLayer({
        id: FOCUSED_PLACES_LABELS_LAYER_ID,
        type: 'symbol',
        source: FOCUSED_PLACES_SOURCE_ID,
        layout: {
          visibility: showAllPlaceCardsRef.current ? 'none' : 'visible',
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11.5,
          'text-offset': [0, 1.35],
          'text-anchor': 'top',
          'text-max-width': 12,
        },
        paint: {
          'text-color': '#1c1917',
          'text-halo-color': '#ffffff',
          'text-halo-width': 1.8,
        },
      });
    }

    syncPlaceHighlightFilters(map);
  }

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getStyleUrl(basemapStyle),
      center: city.center,
      zoom: city.default_zoom,
      minZoom: 11,
      maxZoom: 19,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      'bottom-right',
    );
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true, visualizePitch: false }),
      'bottom-right',
    );
    map.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
      }),
      'bottom-right',
    );

    map.on('style.load', () => {
      isStyleReadyRef.current = true;
      installAllLayers(map);
    });

    function hideHoverPopup() {
      if (hoverPopupRef.current) {
        hoverPopupRef.current.remove();
        hoverPopupRef.current = null;
      }
      hoveredPopupPlaceIdRef.current = null;
    }

    map.on('mousemove', (e) => {
      if (quickPinActiveRef.current) {
        map.getCanvas().style.cursor = 'crosshair';
        hideHoverPopup();
        return;
      }

      const placeLayers = [
        FOCUSED_PLACES_CIRCLES_LAYER_ID,
        PLACES_CIRCLES_LAYER_ID,
        PLACES_CLUSTERS_LAYER_ID,
      ].filter((id) => Boolean(map.getLayer(id)));

      if (placeLayers.length > 0) {
        const hits = map.queryRenderedFeatures(e.point, { layers: placeLayers });
        if (hits.length > 0) {
          map.getCanvas().style.cursor = 'pointer';
          if (hoveredSegIdRef.current && map.getSource(ROAD_SOURCE_ID)) {
            map.setFeatureState(
              { source: ROAD_SOURCE_ID, id: hoveredSegIdRef.current },
              { hover: false },
            );
            hoveredSegIdRef.current = null;
          }

          // Show mini hover card if not already pinned by "Hiện thông tin"
          const topHit = hits[0];
          const isCluster = Boolean(topHit.properties?.cluster_id);
          if (!isCluster && !showAllPlaceCardsRef.current) {
            const hitId = String(topHit.properties?.id ?? topHit.id ?? '');
            const matched = allPlacesMapRef.current.get(hitId);
            if (matched) {
              if (hoveredPopupPlaceIdRef.current !== matched.id) {
                hideHoverPopup();
                hoveredPopupPlaceIdRef.current = matched.id;
                const el = buildMiniPlaceCardElement(matched, false);
                hoverPopupRef.current = new maplibregl.Popup({
                  closeButton: false,
                  closeOnClick: false,
                  anchor: 'bottom',
                  offset: 12,
                  className: 'foodmap-hover-popup',
                })
                  .setLngLat([matched.lng, matched.lat])
                  .setDOMContent(el)
                  .addTo(map);
              }
            } else {
              hideHoverPopup();
            }
          } else {
            hideHoverPopup();
          }
          return;
        }
      }

      hideHoverPopup();

      const idx = segmentIndexRef.current;
      if (!idx || !map.getLayer(HIT_LAYER_ID)) return;

      const pad = 8;
      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      const features = map.queryRenderedFeatures(bbox, { layers: [HIT_LAYER_ID] });
      const candidateIds = features
        .map((f: MapGeoJSONFeature) => String(f.id ?? f.properties?.id ?? ''))
        .filter(Boolean);

      const best = pickBestSegmentAtPoint(
        e.lngLat.lng,
        e.lngLat.lat,
        candidateIds,
        idx.byId,
      );

      if (
        hoveredSegIdRef.current &&
        hoveredSegIdRef.current !== best?.segment.properties.id
      ) {
        map.setFeatureState(
          { source: ROAD_SOURCE_ID, id: hoveredSegIdRef.current },
          { hover: false },
        );
        hoveredSegIdRef.current = null;
      }

      if (best) {
        map.getCanvas().style.cursor = 'pointer';
        const nextId = best.segment.properties.id;
        if (hoveredSegIdRef.current !== nextId) {
          hoveredSegIdRef.current = nextId;
          map.setFeatureState(
            { source: ROAD_SOURCE_ID, id: nextId },
            { hover: true },
          );
        }
      } else {
        map.getCanvas().style.cursor = '';
      }
    });

    map.on('click', async (e) => {
      // Quick-Pin Mode: tap map to place/move pin directly
      if (quickPinActiveRef.current) {
        onChangeQuickPinCoordsRef.current(
          Number(e.lngLat.lat.toFixed(7)),
          Number(e.lngLat.lng.toFixed(7)),
        );
        return;
      }

      const isTouch = window.matchMedia('(pointer: coarse)').matches;
      const placePad = isTouch ? 12 : 6;
      const placeBox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - placePad, e.point.y - placePad],
        [e.point.x + placePad, e.point.y + placePad],
      ];

      // 1. Focused unclustered place markers first
      if (map.getLayer(FOCUSED_PLACES_CIRCLES_LAYER_ID)) {
        const focusedHits = map.queryRenderedFeatures(placeBox, {
          layers: [FOCUSED_PLACES_CIRCLES_LAYER_ID],
        });
        if (focusedHits.length > 0) {
          const hitId = String(
            focusedHits[0].properties?.id ?? focusedHits[0].id ?? '',
          );
          const matched = allPlacesMapRef.current.get(hitId);
          if (matched) {
            onSelectPlaceRef.current(matched);
            return;
          }
        }
      }

      // 2. Unclustered overview place markers
      if (map.getLayer(PLACES_CIRCLES_LAYER_ID)) {
        const placeHits = map.queryRenderedFeatures(placeBox, {
          layers: [PLACES_CIRCLES_LAYER_ID],
        });
        if (placeHits.length > 0) {
          const hitId = String(
            placeHits[0].properties?.id ?? placeHits[0].id ?? '',
          );
          const matched = allPlacesMapRef.current.get(hitId);
          if (matched) {
            onSelectPlaceRef.current(matched);
            return;
          }
        }
      }

      // 3. Clusters -> zoom in cleanly to reveal real coordinates
      if (map.getLayer(PLACES_CLUSTERS_LAYER_ID)) {
        const clusterHits = map.queryRenderedFeatures(e.point, {
          layers: [PLACES_CLUSTERS_LAYER_ID],
        });
        if (clusterHits.length > 0) {
          const clusterId = Number(clusterHits[0].properties?.cluster_id);
          const src = map.getSource(PLACES_SOURCE_ID) as GeoJSONSource | undefined;
          if (src && Number.isFinite(clusterId)) {
            try {
              const zoom = await src.getClusterExpansionZoom(clusterId);
              const coords = (
                clusterHits[0].geometry as GeoJSON.Point
              ).coordinates as [number, number];
              map.easeTo({ center: coords, zoom, duration: 450 });
              return;
            } catch {
              // Fall through if cluster source changed concurrently
            }
          }
        }
      }

      // 4. Perpendicular-distance road segment hit-testing
      const idx = segmentIndexRef.current;
      if (!idx || !map.getLayer(HIT_LAYER_ID)) return;

      const pad = isTouch ? 18 : 12;
      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];

      const features = map.queryRenderedFeatures(bbox, { layers: [HIT_LAYER_ID] });
      if (features.length === 0) {
        onClearSelectionRef.current();
        return;
      }

      const candidateIds = features
        .map((f: MapGeoJSONFeature) => String(f.id ?? f.properties?.id ?? ''))
        .filter(Boolean);

      const best = pickBestSegmentAtPoint(
        e.lngLat.lng,
        e.lngLat.lat,
        candidateIds,
        idx.byId,
      );

      if (best) {
        onSelectSegmentRef.current(best.segment);
      } else {
        onClearSelectionRef.current();
      }
    });

    mapRef.current = map;

    return () => {
      isStyleReadyRef.current = false;
      hideHoverPopup();
      for (const m of pinnedMarkersRef.current) m.remove();
      pinnedMarkersRef.current = [];
      quickPinMarkerRef.current?.remove();
      quickPinMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.id]);

  // Quick-pin draggable marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!quickPinActive || !quickPinCoords) {
      quickPinMarkerRef.current?.remove();
      quickPinMarkerRef.current = null;
      return;
    }

    if (!quickPinMarkerRef.current) {
      const marker = new maplibregl.Marker({
        color: '#c2410c',
        draggable: true,
      })
        .setLngLat([quickPinCoords.lng, quickPinCoords.lat])
        .addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLngLat();
        onChangeQuickPinCoordsRef.current(
          Number(pos.lat.toFixed(7)),
          Number(pos.lng.toFixed(7)),
        );
      });
      quickPinMarkerRef.current = marker;
    } else {
      quickPinMarkerRef.current.setLngLat([
        quickPinCoords.lng,
        quickPinCoords.lat,
      ]);
    }
  }, [quickPinActive, quickPinCoords]);

  const prevStyleRef = useRef<BasemapStyleId>(basemapStyle);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevStyleRef.current === basemapStyle) return;
    prevStyleRef.current = basemapStyle;
    isStyleReadyRef.current = false;
    map.setStyle(getStyleUrl(basemapStyle));
  }, [basemapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !segmentCollection || !isStyleReadyRef.current) return;
    installAllLayers(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segmentCollection]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isStyleReadyRef.current) return;
    if (map.getSource(PLACES_SOURCE_ID)) {
      (map.getSource(PLACES_SOURCE_ID) as GeoJSONSource).setData(placesGeoJSON);
    }
    if (map.getSource(FOCUSED_PLACES_SOURCE_ID)) {
      (map.getSource(FOCUSED_PLACES_SOURCE_ID) as GeoJSONSource).setData(
        focusedPlacesGeoJSON,
      );
    }
    if (map.getSource(PLACE_ACCESS_SOURCE_ID)) {
      (map.getSource(PLACE_ACCESS_SOURCE_ID) as GeoJSONSource).setData(
        accessLineGeoJSON,
      );
    }
    syncPlaceHighlightFilters(map);
  }, [
    placesGeoJSON,
    focusedPlacesGeoJSON,
    accessLineGeoJSON,
    selectedPlace?.id,
    hoveredPlaceId,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isStyleReadyRef.current) return;

    const nextIds = selection?.highlightedSegmentIds ?? [];
    applySelectedFeatureStates(map, nextIds);

    const boundsToFit = focusBoundsOverride ?? selection?.bounds;
    if (boundsToFit) {
      const isMobile = window.innerWidth < 768;
      const padding = isMobile
        ? {
            top: 132,
            right: 32,
            bottom: isPanelVisible ? 290 : 80,
            left: 32,
          }
        : {
            top: 120,
            right: 64,
            bottom: 64,
            left: isPanelVisible ? 408 : 64,
          };

      map.fitBounds(boundsToFit, {
        padding,
        maxZoom: selection?.mode === 'segment' ? 17.5 : 16.5,
        duration: 550,
      });
    }
  }, [selection, focusBoundsOverride, isPanelVisible]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPlace || !isStyleReadyRef.current) return;
    const currentZoom = map.getZoom();
    map.easeTo({
      center: [selectedPlace.lng, selectedPlace.lat],
      zoom: currentZoom < 16 ? 16.5 : currentZoom,
      duration: 500,
    });
  }, [selectedPlace?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map || recenterSignal === 0) return;
    map.flyTo({
      center: city.center,
      zoom: city.default_zoom,
      duration: 600,
    });
  }, [recenterSignal, city.center, city.default_zoom]);

  // Toggle pinned mini-cards ("Hiện thông tin") across visible viewport places
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    function clearPinnedMarkers() {
      for (const m of pinnedMarkersRef.current) {
        m.remove();
      }
      pinnedMarkersRef.current = [];
    }

    if (isStyleReadyRef.current && map.getLayer(FOCUSED_PLACES_LABELS_LAYER_ID)) {
      map.setLayoutProperty(
        FOCUSED_PLACES_LABELS_LAYER_ID,
        'visibility',
        showAllPlaceCards ? 'none' : 'visible',
      );
    }

    if (!showAllPlaceCards || quickPinActive) {
      clearPinnedMarkers();
      return;
    }

    if (hoverPopupRef.current) {
      hoverPopupRef.current.remove();
      hoverPopupRef.current = null;
      hoveredPopupPlaceIdRef.current = null;
    }

    function syncPinnedMarkers() {
      if (!map) return;
      clearPinnedMarkers();
      const bounds = map.getBounds();
      const center = map.getCenter();

      // Merge unique places (focused first, then visiblePlaces) inside viewport
      const dedup = new Map<string, Place>();
      for (const p of focusedPlaces) dedup.set(p.id, p);
      for (const p of visiblePlaces) {
        if (!dedup.has(p.id)) dedup.set(p.id, p);
      }

      const inView = Array.from(dedup.values()).filter((p) =>
        bounds.contains([p.lng, p.lat]),
      );
      inView.sort((a, b) => {
        const da = (a.lng - center.lng) ** 2 + (a.lat - center.lat) ** 2;
        const db = (b.lng - center.lng) ** 2 + (b.lat - center.lat) ** 2;
        return da - db;
      });

      const capped = inView.slice(0, 40);
      pinnedMarkersRef.current = capped.map((p) => {
        const el = buildMiniPlaceCardElement(p, true, (picked) =>
          onSelectPlaceRef.current(picked),
        );
        return new maplibregl.Marker({
          element: el,
          anchor: 'bottom',
          offset: [0, -11],
        })
          .setLngLat([p.lng, p.lat])
          .addTo(map);
      });
    }

    syncPinnedMarkers();
    map.on('moveend', syncPinnedMarkers);
    return () => {
      map.off('moveend', syncPinnedMarkers);
      clearPinnedMarkers();
    };
  }, [showAllPlaceCards, quickPinActive, visiblePlaces, focusedPlaces]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      aria-label={`Bản đồ ${city.name}`}
    />
  );
}
