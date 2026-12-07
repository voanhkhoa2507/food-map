import { ArrowLeft, Bookmark, Compass, MapPin, Route, X } from 'lucide-react';
import {
  PLACE_CATEGORIES,
  type Place,
  type PlaceCollection,
} from '../types/place';

interface CollectionsPanelProps {
  mode: 'collections' | 'nearby';
  collections: PlaceCollection[];
  activeCollection: PlaceCollection | null;
  placesById: Map<string, Place>;
  nearbyResults: Array<{ place: Place; distanceM: number }>;
  onSelectCollection: (col: PlaceCollection | null) => void;
  onSelectPlace: (place: Place) => void;
  onHoverPlace: (placeId: string | null) => void;
  onClose: () => void;
}

export function CollectionsPanel({
  mode,
  collections,
  activeCollection,
  placesById,
  nearbyResults,
  onSelectCollection,
  onSelectPlace,
  onHoverPlace,
  onClose,
}: CollectionsPanelProps) {
  function renderContent() {
    if (mode === 'nearby') {
      return (
        <div className="space-y-2">
          {nearbyResults.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50 p-4 text-center text-xs text-stone-500">
              Không có địa điểm nào trong bán kính 1,5 km quanh vị trí của bạn.
            </div>
          ) : (
            nearbyResults.map(({ place, distanceM }) => {
              const cat = PLACE_CATEGORIES[place.category];
              return (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => onSelectPlace(place)}
                  onMouseEnter={() => onHoverPlace(place.id)}
                  onMouseLeave={() => onHoverPlace(null)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-stone-100 bg-white p-3 text-left transition hover:border-orange-200 hover:bg-orange-50/40"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-stone-900">
                      {place.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-stone-500">
                      <span>{cat.shortLabel}</span>
                      {place.addressText && <span>· {place.addressText}</span>}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                    {distanceM >= 1000
                      ? `${(distanceM / 1000).toFixed(2)} km`
                      : `${distanceM} m`}
                  </span>
                </button>
              );
            })
          )}
        </div>
      );
    }

    if (activeCollection) {
      const colPlaces = activeCollection.placeIds
        .map((id) => placesById.get(id))
        .filter((p): p is Place => Boolean(p));

      return (
        <div className="space-y-2.5">
          {activeCollection.description && (
            <p className="text-xs leading-relaxed text-stone-600">
              {activeCollection.description}
            </p>
          )}
          {colPlaces.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 p-4 text-center text-xs text-stone-500">
              Bộ sưu tập này chưa có địa điểm nào.
            </div>
          ) : (
            colPlaces.map((place, idx) => (
              <button
                key={place.id}
                type="button"
                onClick={() => onSelectPlace(place)}
                onMouseEnter={() => onHoverPlace(place.id)}
                onMouseLeave={() => onHoverPlace(null)}
                className="flex w-full items-start gap-2.5 rounded-xl border border-stone-100 bg-white p-2.5 text-left transition hover:border-orange-200 hover:bg-orange-50/40"
              >
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-700 text-xs font-semibold text-white">
                  {activeCollection.isItinerary ? idx + 1 : '•'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-stone-900">
                    {place.name}
                  </div>
                  <div className="truncate text-[11px] text-stone-500">
                    {PLACE_CATEGORIES[place.category].shortLabel}
                    {place.addressText ? ` · ${place.addressText}` : ''}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      );
    }

    return (
      <div className="space-y-2">
        {collections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50 p-4 text-center text-xs text-stone-500">
            Chưa có bộ sưu tập hoặc lịch trình nào. Bạn có thể tạo trong mục
            Quản trị → Bộ sưu tập.
          </div>
        ) : (
          collections.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => onSelectCollection(col)}
              className="flex w-full items-start justify-between gap-3 rounded-xl border border-stone-100 bg-white p-3 text-left transition hover:border-orange-200 hover:bg-orange-50/40"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {col.isItinerary ? (
                    <Route className="h-3.5 w-3.5 shrink-0 text-orange-700" />
                  ) : (
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-orange-700" />
                  )}
                  <span className="truncate text-sm font-semibold text-stone-900">
                    {col.title}
                  </span>
                </div>
                {col.description && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-stone-500">
                    {col.description}
                  </p>
                )}
              </div>
              <span className="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                {col.placeIds.length} điểm
              </span>
            </button>
          ))
        )}
      </div>
    );
  }

  const headerTitle =
    mode === 'nearby'
      ? `Quanh đây (${nearbyResults.length})`
      : activeCollection
        ? activeCollection.title
        : `Bộ sưu tập & Lịch trình (${collections.length})`;

  return (
    <>
      <aside className="pointer-events-auto hidden max-h-[calc(100vh-11rem)] md:flex md:w-[376px] md:flex-col md:overflow-hidden md:rounded-2xl md:border md:border-stone-200/90 md:bg-white/95 md:shadow-xl md:shadow-stone-900/10 md:backdrop-blur-md">
        <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {mode === 'collections' && activeCollection && (
              <button
                type="button"
                onClick={() => onSelectCollection(null)}
                className="rounded-lg p-1 text-stone-500 hover:bg-stone-100"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            {mode === 'nearby' ? (
              <Compass className="h-4 w-4 shrink-0 text-orange-700" />
            ) : (
              <MapPin className="h-4 w-4 shrink-0 text-orange-700" />
            )}
            <h2 className="truncate text-sm font-semibold text-stone-900">
              {headerTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4">{renderContent()}</div>
      </aside>

      <section className="pointer-events-auto fixed inset-x-0 bottom-0 z-20 flex max-h-[68vh] flex-col rounded-t-2xl border-t border-stone-200 bg-white/98 shadow-2xl md:hidden">
        <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {mode === 'collections' && activeCollection && (
              <button
                type="button"
                onClick={() => onSelectCollection(null)}
                className="rounded-lg p-1 text-stone-500"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h2 className="truncate text-sm font-semibold text-stone-900">
              {headerTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4">{renderContent()}</div>
      </section>
    </>
  );
}
