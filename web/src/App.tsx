import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  EyeOff,
  Heart,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { CollectionsPanel } from './components/CollectionsPanel';
import { HueMap, type BasemapStyleId } from './components/HueMap';
import { PlaceDetailPanel } from './components/PlaceDetailPanel';
import {
  QuickAddPlaceModal,
  type QuickAddInitialLocation,
  type QuickAddUser,
} from './components/QuickAddPlaceModal';
import { SearchBar } from './components/SearchBar';
import { SelectionPanel } from './components/SelectionPanel';
import { findNearbyPlaces, isPlaceOpenNow } from './lib/discovery';
import { isFirebaseConfigured } from './lib/firebase';
import {
  buildSegmentIndex,
  buildSelectionState,
  buildStreetSelectionState,
} from './lib/geo';
import {
  checkIsAdminEmail,
  loadCityCollections,
  loadCityPlaces,
  loadStreetOverrides,
  loadUserFlags,
  subscribeAdminAuth,
  toggleUserFlag,
} from './lib/placeRepository';
import { filterPlacesForSelection } from './lib/placeValidation';
import type {
  CityConfig,
  SegmentCollection,
  SegmentFeature,
  SelectionMode,
  SelectionState,
  StreetSummary,
} from './types/gis';
import {
  PLACE_CATEGORIES,
  type Place,
  type PlaceCategory,
  type PlaceCollection,
  type StreetOverride,
  type UserPlaceFlagKey,
  type UserPlaceFlagsMap,
} from './types/place';

export function App() {
  const [cities, setCities] = useState<CityConfig[]>([]);
  const [activeCityId, setActiveCityId] = useState<string>('hue');
  const [segmentCollection, setSegmentCollection] =
    useState<SegmentCollection | null>(null);
  const [streets, setStreets] = useState<StreetSummary[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [collections, setCollections] = useState<PlaceCollection[]>([]);
  const [streetOverrides, setStreetOverrides] = useState<
    Record<string, StreetOverride>
  >({});
  const [userFlags, setUserFlags] = useState<UserPlaceFlagsMap>(() =>
    loadUserFlags(),
  );
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState<QuickAddUser | null>(null);
  const [showAllPlaceCards, setShowAllPlaceCards] = useState(false);

  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [hoveredPlaceId, setHoveredPlaceId] = useState<string | null>(null);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<PlaceCategory | 'all'>(
    'all',
  );
  const [onlyVerified, setOnlyVerified] = useState(false);
  const [onlyOpenNow, setOnlyOpenNow] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  // Discovery panels: Collections / Nearby
  const [sideMode, setSideMode] = useState<'collections' | 'nearby' | null>(null);
  const [activeCollection, setActiveCollection] =
    useState<PlaceCollection | null>(null);
  const [nearbyResults, setNearbyResults] = useState<
    Array<{ place: Place; distanceM: number }>
  >([]);
  const [locatingNearby, setLocatingNearby] = useState(false);

  // Quick Add Flow (for all users)
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddInitialLoc, setQuickAddInitialLoc] =
    useState<QuickAddInitialLocation | null>(null);
  const [quickPinActive, setQuickPinActive] = useState(false);
  const [quickPinCoords, setQuickPinCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [isMobileCollapsed, setIsMobileCollapsed] = useState(false);
  const [basemapStyle, setBasemapStyle] = useState<BasemapStyleId>('positron');
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [routeHash, setRouteHash] = useState<string>(
    () => window.location.hash || '#/',
  );
  const [adminEditPlaceId, setAdminEditPlaceId] = useState<string | null>(null);
  const [adminSegmentId, setAdminSegmentId] = useState<string | null>(null);

  useEffect(() => {
    const onHashChange = () => {
      setRouteHash(window.location.hash || '#/');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    return subscribeAdminAuth((u) => {
      setCurrentUser(
        u
          ? {
              uid: u.uid,
              displayName: u.displayName,
              email: u.email,
            }
          : null,
      );
      if (!u) {
        setIsAdminLoggedIn(false);
        return;
      }
      void checkIsAdminEmail(u.email).then((ok) => setIsAdminLoggedIn(ok));
    });
  }, []);

  const isAdminRoute = routeHash.startsWith('#/admin');
  const baseUrl = import.meta.env.BASE_URL;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 4500);
  }, []);

  const refreshDynamicData = useCallback(async () => {
    const [loadedPlaces, loadedOverrides, loadedCols] = await Promise.all([
      loadCityPlaces(activeCityId),
      loadStreetOverrides(activeCityId),
      loadCityCollections(activeCityId),
    ]);
    setPlaces(loadedPlaces);
    setStreetOverrides(loadedOverrides);
    setCollections(loadedCols);
  }, [activeCityId]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${baseUrl}gis/cities.json`)
      .then((res) => {
        if (!res.ok)
          throw new Error(`Không tải được danh sách thành phố (${res.status})`);
        return res.json() as Promise<CityConfig[]>;
      })
      .then((data) => {
        if (!cancelled) {
          setCities(data);
          if (data.length > 0 && !data.some((c) => c.id === activeCityId)) {
            setActiveCityId(data[0].id);
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Lỗi tải cấu hình thành phố',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, activeCityId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelection(null);
    setSelectedPlace(null);
    setSideMode(null);
    setActiveCollection(null);

    Promise.all([
      fetch(`${baseUrl}gis/${activeCityId}/segments.geojson`).then((r) => {
        if (!r.ok) throw new Error(`Lỗi tải segments.geojson (${r.status})`);
        return r.json() as Promise<SegmentCollection>;
      }),
      fetch(`${baseUrl}gis/${activeCityId}/streets.json`).then((r) => {
        if (!r.ok) throw new Error(`Lỗi tải streets.json (${r.status})`);
        return r.json() as Promise<StreetSummary[]>;
      }),
      loadCityPlaces(activeCityId),
      loadStreetOverrides(activeCityId),
      loadCityCollections(activeCityId),
    ])
      .then(
        ([
          segData,
          streetData,
          loadedPlaces,
          loadedOverrides,
          loadedCols,
        ]) => {
          if (!cancelled) {
            setSegmentCollection(segData);
            setStreets(streetData);
            setPlaces(loadedPlaces);
            setStreetOverrides(loadedOverrides);
            setCollections(loadedCols);
            setLoading(false);
          }
        },
      )
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Lỗi tải dữ liệu bản đồ',
          );
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [baseUrl, activeCityId]);

  const activeCity = useMemo(
    () => cities.find((c) => c.id === activeCityId) ?? null,
    [cities, activeCityId],
  );

  const segmentIndex = useMemo(() => {
    if (!segmentCollection) return null;
    return buildSegmentIndex(segmentCollection.features, streets);
  }, [segmentCollection, streets]);

  const placesById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places],
  );

  const applyExtraFilters = useCallback(
    (list: Place[]) =>
      list.filter((p) => {
        if (onlyOpenNow && isPlaceOpenNow(p.openingHours) !== true) {
          return false;
        }
        if (onlyFavorites) {
          const f = userFlags[p.id];
          if (!f?.favorite && !f?.wantToGo) return false;
        }
        return true;
      }),
    [onlyOpenNow, onlyFavorites, userFlags],
  );

  const mapVisiblePlaces = useMemo(() => {
    const base = filterPlacesForSelection(
      places,
      null,
      categoryFilter,
      onlyVerified,
    );
    return applyExtraFilters(base);
  }, [places, categoryFilter, onlyVerified, applyExtraFilters]);

  const selectionPlaces = useMemo(() => {
    const base = filterPlacesForSelection(
      places,
      selection,
      categoryFilter,
      onlyVerified,
    );
    return applyExtraFilters(base);
  }, [places, selection, categoryFilter, onlyVerified, applyExtraFilters]);

  const focusedPlaces = useMemo(() => {
    if (sideMode === 'collections' && activeCollection) {
      return activeCollection.placeIds
        .map((id) => placesById.get(id))
        .filter((p): p is Place => Boolean(p));
    }
    if (sideMode === 'nearby') {
      return nearbyResults.map((r) => r.place);
    }
    if (selection) {
      return selectionPlaces;
    }
    if (selectedPlace) {
      return [selectedPlace];
    }
    return [];
  }, [
    sideMode,
    activeCollection,
    placesById,
    nearbyResults,
    selection,
    selectionPlaces,
    selectedPlace,
  ]);

  const focusBoundsOverride = useMemo<
    [[number, number], [number, number]] | null
  >(() => {
    if (sideMode === 'collections' && activeCollection && focusedPlaces.length > 0) {
      const lngs = focusedPlaces.map((p) => p.lng);
      const lats = focusedPlaces.map((p) => p.lat);
      return [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ];
    }
    return null;
  }, [sideMode, activeCollection, focusedPlaces]);

  const handleSelectSegment = useCallback(
    (segment: SegmentFeature) => {
      if (!segmentIndex) return;
      setSelectedPlace(null);
      setSideMode(null);
      setActiveCollection(null);
      setSelection(buildSelectionState(segment, 'segment', segmentIndex));
      setIsMobileCollapsed(false);
    },
    [segmentIndex],
  );

  const handleSelectStreet = useCallback(
    (street: StreetSummary) => {
      if (!segmentIndex) return;
      const next = buildStreetSelectionState(street, segmentIndex);
      if (next) {
        setSelectedPlace(null);
        setSideMode(null);
        setActiveCollection(null);
        setSelection(next);
        setIsMobileCollapsed(false);
      }
    },
    [segmentIndex],
  );

  const handleSelectPlace = useCallback(
    (place: Place) => {
      setSelectedPlace(place);
      if (!selection && !sideMode && segmentIndex && place.primarySegmentId) {
        const seg = segmentIndex.byId.get(place.primarySegmentId);
        if (seg) {
          setSelection(buildSelectionState(seg, 'segment', segmentIndex));
        }
      }
    },
    [selection, sideMode, segmentIndex],
  );

  const handleSwitchMode = useCallback(
    (mode: SelectionMode) => {
      if (!segmentIndex || !selection?.primarySegmentId) return;
      const seg = segmentIndex.byId.get(selection.primarySegmentId);
      if (!seg) return;
      setSelectedPlace(null);
      setSelection(buildSelectionState(seg, mode, segmentIndex));
    },
    [segmentIndex, selection],
  );

  const handleClearSelection = useCallback(() => {
    setSelectedPlace(null);
    setSelection(null);
    setSideMode(null);
    setActiveCollection(null);
  }, []);

  const handleToggleFlag = useCallback(
    (placeId: string, flag: UserPlaceFlagKey) => {
      setUserFlags(toggleUserFlag(placeId, flag));
    },
    [],
  );

  const handleFindNearby = useCallback(() => {
    if (!navigator.geolocation) {
      showToast('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    setLocatingNearby(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingNearby(false);
        const found = findNearbyPlaces(
          pos.coords.longitude,
          pos.coords.latitude,
          mapVisiblePlaces,
          1500,
        );
        setNearbyResults(found);
        setSelection(null);
        setSelectedPlace(null);
        setActiveCollection(null);
        setSideMode('nearby');
      },
      () => {
        setLocatingNearby(false);
        showToast('Không lấy được vị trí GPS để tìm quán quanh đây.');
      },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }, [mapVisiblePlaces, showToast]);

  const navigateToAdmin = useCallback(
    (editPlaceId: string | null = null, segmentId: string | null = null) => {
      setAdminEditPlaceId(editPlaceId);
      setAdminSegmentId(segmentId);
      window.location.hash = '#/admin';
    },
    [],
  );

  const navigateToMap = useCallback(() => {
    setAdminEditPlaceId(null);
    setAdminSegmentId(null);
    window.location.hash = '#/';
    void refreshDynamicData();
  }, [refreshDynamicData]);

  if (isAdminRoute && activeCity) {
    return (
      <AdminView
        city={activeCity}
        segmentCollection={segmentCollection}
        segmentIndex={segmentIndex}
        places={places}
        collections={collections}
        streetOverrides={streetOverrides}
        initialEditPlaceId={adminEditPlaceId}
        initialSegmentId={adminSegmentId}
        onRefreshData={refreshDynamicData}
        onBackToMap={navigateToMap}
      />
    );
  }

  const hasPanel = Boolean(selectedPlace || selection || sideMode);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-stone-100">
      {/* Fullscreen Map Canvas */}
      {activeCity ? (
        <HueMap
          city={activeCity}
          segmentCollection={segmentCollection}
          segmentIndex={segmentIndex}
          selection={selection}
          visiblePlaces={mapVisiblePlaces}
          focusedPlaces={focusedPlaces}
          selectedPlace={selectedPlace}
          hoveredPlaceId={hoveredPlaceId}
          basemapStyle={basemapStyle}
          recenterSignal={recenterSignal}
          isPanelVisible={hasPanel}
          quickPinActive={quickPinActive}
          quickPinCoords={quickPinCoords}
          showAllPlaceCards={showAllPlaceCards}
          focusBoundsOverride={focusBoundsOverride}
          onChangeQuickPinCoords={(lat, lng) =>
            setQuickPinCoords({ lat, lng })
          }
          onSelectSegment={handleSelectSegment}
          onSelectPlace={handleSelectPlace}
          onClearSelection={handleClearSelection}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-sm text-stone-500">
          Đang khởi tạo cấu hình bản đồ...
        </div>
      )}

      {/* Quick-Pin Map Mode Banner */}
      {quickPinActive && (
        <div className="fixed inset-x-0 top-4 z-40 mx-auto flex w-fit max-w-[94vw] flex-wrap items-center gap-2.5 rounded-2xl border border-orange-300 bg-white/98 px-4 py-2.5 shadow-xl">
          <MapPin className="h-4 w-4 shrink-0 text-orange-700" />
          <span className="text-xs font-medium text-stone-800">
            {quickPinCoords
              ? `Đã chấm: ${quickPinCoords.lat.toFixed(5)}, ${quickPinCoords.lng.toFixed(5)} (kéo pin để chỉnh)`
              : 'Nhấn trực tiếp lên bản đồ để đặt vị trí quán'}
          </span>
          {quickPinCoords && (
            <button
              type="button"
              onClick={() => {
                setQuickPinActive(false);
                setQuickAddInitialLoc({
                  lat: quickPinCoords.lat,
                  lng: quickPinCoords.lng,
                  sourceMode: 'map_pin',
                  gpsAccuracyM: null,
                });
                setQuickAddOpen(true);
              }}
              className="rounded-xl bg-orange-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-800"
            >
              Xác nhận vị trí
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setQuickPinActive(false);
              setQuickPinCoords(null);
            }}
            className="rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-50"
          >
            Hủy
          </button>
        </div>
      )}

      {/* Top Overlay: Search + Actions + Filters + Active Panel */}
      {!quickPinActive && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col gap-2 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex w-full items-center gap-2 sm:w-auto sm:min-w-[360px]">
              <SearchBar
                streets={streets}
                places={places}
                cityName={activeCity?.name ?? 'Huế'}
                onSelectStreet={handleSelectStreet}
                onSelectPlace={handleSelectPlace}
              />
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
              {cities.length > 1 && (
                <select
                  value={activeCityId}
                  onChange={(e) => setActiveCityId(e.target.value)}
                  className="rounded-xl border border-stone-200 bg-white/95 px-2.5 py-2 text-xs font-medium text-stone-800 shadow-md backdrop-blur-md focus:outline-none"
                  aria-label="Chọn thành phố"
                >
                  {cities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => {
                  setQuickAddInitialLoc(null);
                  setQuickAddOpen(true);
                }}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-orange-700 px-3.5 py-2 text-xs font-semibold text-white shadow-md transition hover:bg-orange-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm địa điểm</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedPlace(null);
                  setSelection(null);
                  setActiveCollection(null);
                  setSideMode((prev) =>
                    prev === 'collections' ? null : 'collections',
                  );
                }}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-md backdrop-blur-md transition ${
                  sideMode === 'collections'
                    ? 'border-orange-600 bg-orange-50 text-orange-800'
                    : 'border-stone-200/90 bg-white/95 text-stone-700 hover:bg-stone-50'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5 text-orange-600" />
                <span className="hidden md:inline">Bộ sưu tập</span>
              </button>

              <button
                type="button"
                onClick={handleFindNearby}
                disabled={locatingNearby}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-md backdrop-blur-md transition ${
                  sideMode === 'nearby'
                    ? 'border-orange-600 bg-orange-50 text-orange-800'
                    : 'border-stone-200/90 bg-white/95 text-stone-700 hover:bg-stone-50'
                }`}
                title="Tìm địa điểm quanh vị trí hiện tại"
              >
                {locatingNearby ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />
                ) : (
                  <Navigation className="h-3.5 w-3.5 text-orange-600" />
                )}
                <span className="hidden md:inline">Quanh đây</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAllPlaceCards((v) => !v)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-md backdrop-blur-md transition ${
                  showAllPlaceCards
                    ? 'border-orange-600 bg-orange-700 text-white'
                    : 'border-stone-200/90 bg-white/95 text-stone-700 hover:bg-stone-50'
                }`}
                title="Giữ tên và ảnh địa điểm hiển thị sẵn trên bản đồ"
              >
                {showAllPlaceCards ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-stone-500" />
                )}
                <span>Hiện thông tin</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setBasemapStyle((prev) =>
                    prev === 'positron' ? 'liberty' : 'positron',
                  )
                }
                className="flex items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/95 px-2.5 py-2 text-xs font-medium text-stone-700 shadow-md backdrop-blur-md transition hover:bg-stone-50"
                title="Chuyển kiểu bản đồ nền"
              >
                <Layers className="h-3.5 w-3.5 text-stone-500" />
                <span className="hidden lg:inline">
                  {basemapStyle === 'positron' ? 'Nền tối giản' : 'Nền chi tiết'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setRecenterSignal((n) => n + 1)}
                className="flex items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/95 px-2.5 py-2 text-xs font-medium text-stone-700 shadow-md backdrop-blur-md transition hover:bg-stone-50"
                title="Về trung tâm thành phố"
              >
                <Compass className="h-3.5 w-3.5 text-orange-600" />
              </button>

              <button
                type="button"
                onClick={() =>
                  navigateToAdmin(null, selection?.primarySegmentId ?? null)
                }
                className="flex items-center gap-1.5 rounded-xl border border-stone-200/90 bg-stone-900 px-3 py-2 text-xs font-medium text-white shadow-md backdrop-blur-md transition hover:bg-stone-800"
                title="Quản trị dữ liệu"
              >
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Quản trị</span>
              </button>
            </div>
          </div>

          {/* Filter Chips */}
          <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium shadow-xs backdrop-blur-md transition ${
                categoryFilter === 'all'
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : 'border-stone-200/90 bg-white/92 text-stone-700 hover:bg-white'
              }`}
            >
              Tất cả ({places.length})
            </button>

            {Object.entries(PLACE_CATEGORIES).map(([key, meta]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCategoryFilter(key as PlaceCategory)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium shadow-xs backdrop-blur-md transition ${
                  categoryFilter === key
                    ? 'border-orange-700 bg-orange-700 text-white'
                    : 'border-stone-200/90 bg-white/92 text-stone-700 hover:bg-white'
                }`}
              >
                {meta.shortLabel}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setOnlyOpenNow((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium shadow-xs backdrop-blur-md transition ${
                onlyOpenNow
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-stone-200/90 bg-white/92 text-stone-700 hover:bg-white'
              }`}
            >
              <Clock className="h-3 w-3" />
              <span>Đang mở</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyVerified((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium shadow-xs backdrop-blur-md transition ${
                onlyVerified
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-stone-200/90 bg-white/92 text-stone-700 hover:bg-white'
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>Đã xác minh</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyFavorites((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium shadow-xs backdrop-blur-md transition ${
                onlyFavorites
                  ? 'border-rose-700 bg-rose-700 text-white'
                  : 'border-stone-200/90 bg-white/92 text-stone-700 hover:bg-white'
              }`}
            >
              <Heart className="h-3 w-3" />
              <span>Đã lưu</span>
            </button>
          </div>

          {/* Status Pill */}
          {!hasPanel && !loading && !error && activeCity && (
            <div className="pointer-events-auto inline-flex w-fit items-center gap-2 rounded-full border border-stone-200/90 bg-white/90 px-3.5 py-1.5 text-xs text-stone-600 shadow-sm backdrop-blur-md">
              <MapIcon className="h-3.5 w-3.5 text-orange-600" />
              <span>
                <strong>{activeCity.name}</strong> ·{' '}
                {activeCity.segments_count.toLocaleString('vi-VN')} đoạn đường ·{' '}
                {places.length} địa điểm
              </span>
              {!isFirebaseConfigured && (
                <span className="hidden rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-500 md:inline">
                  Local Mode
                </span>
              )}
            </div>
          )}

          {loading && (
            <div className="pointer-events-auto inline-flex w-fit items-center gap-2 rounded-full border border-stone-200 bg-white/95 px-3.5 py-1.5 text-xs font-medium text-stone-700 shadow-md">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />
              <span>Đang nạp dữ liệu đường phố &amp; địa điểm...</span>
            </div>
          )}

          {error && (
            <div className="pointer-events-auto inline-flex w-fit items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 shadow-md">
              <span>{error}</span>
            </div>
          )}

          {/* Active Side/Bottom Panel */}
          <div className="mt-0.5">
            {selectedPlace ? (
              <PlaceDetailPanel
                place={selectedPlace}
                flags={userFlags[selectedPlace.id]}
                canReturnToSegment={Boolean(selection || sideMode)}
                onToggleFlag={handleToggleFlag}
                onBackToSegment={() => setSelectedPlace(null)}
                onClose={handleClearSelection}
                onEditInAdmin={(placeId) => navigateToAdmin(placeId, null)}
              />
            ) : sideMode ? (
              <CollectionsPanel
                mode={sideMode}
                collections={collections}
                activeCollection={activeCollection}
                placesById={placesById}
                nearbyResults={nearbyResults}
                onSelectCollection={setActiveCollection}
                onSelectPlace={handleSelectPlace}
                onHoverPlace={setHoveredPlaceId}
                onClose={handleClearSelection}
              />
            ) : (
              <SelectionPanel
                selection={selection}
                places={selectionPlaces}
                streetOverrides={streetOverrides}
                isCollapsed={isMobileCollapsed}
                onToggleCollapse={() => setIsMobileCollapsed((v) => !v)}
                onSwitchMode={handleSwitchMode}
                onSelectPlace={handleSelectPlace}
                onHoverPlace={setHoveredPlaceId}
                onQuickAddAtSegment={() => {
                  setQuickAddInitialLoc(null);
                  setQuickAddOpen(true);
                }}
                onClose={handleClearSelection}
              />
            )}
          </div>
        </div>
      )}

      {/* Mobile Floating Action Button: "+ Thêm địa điểm" */}
      {!quickPinActive && !hasPanel && (
        <button
          type="button"
          onClick={() => {
            setQuickAddInitialLoc(null);
            setQuickAddOpen(true);
          }}
          className="fixed bottom-5 left-4 z-20 inline-flex items-center gap-2 rounded-full bg-orange-700 px-4 py-3 text-xs font-semibold text-white shadow-xl shadow-orange-950/25 transition hover:bg-orange-800 sm:hidden"
        >
          <Plus className="h-4 w-4" />
          <span>Thêm địa điểm</span>
        </button>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-4 z-50 flex max-w-sm items-center gap-2 rounded-2xl bg-stone-900 px-4 py-3 text-xs font-medium text-white shadow-xl">
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-stone-400 hover:text-white"
            aria-label="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Simplified Quick Add Place Modal (for normal users & admin) */}
      {activeCity && (
        <QuickAddPlaceModal
          isOpen={quickAddOpen}
          city={activeCity}
          segmentCollection={segmentCollection}
          segmentIndex={segmentIndex}
          streetOverrides={streetOverrides}
          isAdminLoggedIn={isAdminLoggedIn}
          currentUser={currentUser}
          initialLocation={quickAddInitialLoc}
          onStartMapPin={() => {
            setQuickAddOpen(false);
            setQuickPinCoords({
              lat: activeCity.center[1],
              lng: activeCity.center[0],
            });
            setQuickPinActive(true);
          }}
          onSuccess={async (createdPlace, message) => {
            setQuickAddOpen(false);
            setQuickAddInitialLoc(null);
            await refreshDynamicData();
            if (createdPlace) {
              setSelectedPlace(createdPlace);
            }
            showToast(message);
          }}
          onClose={() => {
            setQuickAddOpen(false);
            setQuickAddInitialLoc(null);
          }}
        />
      )}
    </div>
  );
}

export default App;
