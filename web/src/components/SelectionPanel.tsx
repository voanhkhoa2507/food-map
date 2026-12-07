import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  MapPin,
  PlusCircle,
  Route,
  Ruler,
  X,
} from 'lucide-react';
import type { SelectionMode, SelectionState } from '../types/gis';
import {
  PLACE_CATEGORIES,
  type Place,
  type StreetOverride,
} from '../types/place';

interface SelectionPanelProps {
  selection: SelectionState | null;
  places: Place[];
  streetOverrides: Record<string, StreetOverride>;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onSwitchMode: (mode: SelectionMode) => void;
  onSelectPlace: (place: Place) => void;
  onHoverPlace: (placeId: string | null) => void;
  onQuickAddAtSegment: (segmentId: string) => void;
  onClose: () => void;
}

export function SelectionPanel({
  selection,
  places,
  streetOverrides,
  isCollapsed,
  onToggleCollapse,
  onSwitchMode,
  onSelectPlace,
  onHoverPlace,
  onQuickAddAtSegment,
  onClose,
}: SelectionPanelProps) {
  if (!selection) return null;

  const override = selection.primarySegmentId
    ? streetOverrides[selection.primarySegmentId]
    : undefined;
  const displayTitle =
    selection.mode === 'segment' && override?.displayName
      ? override.displayName
      : selection.title;

  const canSwitchToStreet = Boolean(selection.streetId);
  const lengthLabel =
    selection.totalLengthM >= 1000
      ? `${(selection.totalLengthM / 1000).toFixed(2)} km`
      : `${selection.totalLengthM} m`;

  function getAlleyLabel(place: Place): string | null {
    if (!selection) return null;
    const hitSet = new Set(selection.highlightedSegmentIds);
    const alleyLink = place.segmentLinks.find(
      (l) => hitSet.has(l.segmentId) && l.relationType === 'alley_access',
    );
    if (!alleyLink) return null;
    return `Trong kiệt ~${Math.round(alleyLink.distanceM)} m`;
  }

  function renderPlacesList() {
    if (places.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50/70 p-4 text-center">
          <MapPin className="mx-auto h-5 w-5 text-stone-400" />
          <p className="mt-2 text-xs font-medium text-stone-700">
            Chưa có quán ăn hoặc điểm du lịch nào gắn vào{' '}
            {selection?.mode === 'street' ? 'tuyến đường' : 'đoạn đường'} này.
          </p>
          {selection?.primarySegmentId && (
            <button
              type="button"
              onClick={() => onQuickAddAtSegment(selection.primarySegmentId!)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-xs font-medium text-orange-700 shadow-xs transition hover:bg-orange-50"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>Thêm địa điểm vào đoạn này</span>
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-stone-500">
          <span>{places.length} địa điểm tìm thấy</span>
          {selection?.primarySegmentId && (
            <button
              type="button"
              onClick={() => onQuickAddAtSegment(selection.primarySegmentId!)}
              className="inline-flex items-center gap-1 text-orange-700 hover:underline"
            >
              <PlusCircle className="h-3 w-3" />
              <span>Thêm quán</span>
            </button>
          )}
        </div>

        {places.map((place) => {
          const cat = PLACE_CATEGORIES[place.category];
          const cover =
            place.photos.find((p) => p.isCover) ?? place.photos[0] ?? null;
          const alleyHint = getAlleyLabel(place);

          return (
            <button
              key={place.id}
              type="button"
              onClick={() => onSelectPlace(place)}
              onMouseEnter={() => onHoverPlace(place.id)}
              onMouseLeave={() => onHoverPlace(null)}
              className="flex w-full items-start gap-3 rounded-xl border border-stone-100 bg-white p-2.5 text-left shadow-2xs transition hover:border-orange-200 hover:bg-orange-50/40"
            >
              {cover ? (
                <img
                  src={cover.thumbUrl || cover.url}
                  alt={place.name}
                  className="h-16 w-16 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-400">
                  <MapPin className="h-5 w-5" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-1.5">
                  <span className="truncate text-sm font-semibold text-stone-900">
                    {place.name}
                  </span>
                  {place.verificationStatus === 'unverified' ? (
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500"
                      aria-label="Chưa xác minh vị trí"
                    />
                  ) : (
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                      aria-label="Đã xác minh"
                    />
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2 py-0.2 text-[10px] font-medium ${cat.badgeClass}`}
                  >
                    {cat.shortLabel}
                  </span>
                  {alleyHint && (
                    <span className="rounded-full bg-teal-50 px-2 py-0.2 text-[10px] font-medium text-teal-800">
                      {alleyHint}
                    </span>
                  )}
                  {place.priceRange && (
                    <span className="text-[11px] text-stone-500">
                      {place.priceRange}
                    </span>
                  )}
                </div>

                {place.addressText && (
                  <p className="mt-1 truncate text-[11px] text-stone-500">
                    {place.addressText}
                  </p>
                )}
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="pointer-events-auto hidden max-h-[calc(100vh-8.5rem)] md:flex md:w-[376px] md:flex-col md:overflow-hidden md:rounded-2xl md:border md:border-stone-200/90 md:bg-white/95 md:shadow-xl md:shadow-stone-900/10 md:backdrop-blur-md">
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-orange-700">
              <Route className="h-3.5 w-3.5" />
              <span>
                {selection.mode === 'street' ? 'Tuyến đường' : 'Đoạn đường đã chọn'}
              </span>
            </div>
            <h2 className="mt-1 truncate text-base font-semibold text-stone-900">
              {displayTitle}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">{selection.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
            aria-label="Đóng bảng thông tin đoạn đường"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-4">
          {canSwitchToStreet && (
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1">
              <button
                type="button"
                onClick={() => onSwitchMode('segment')}
                disabled={!selection.primarySegmentId}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  selection.mode === 'segment'
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Đoạn hiện tại
              </button>
              <button
                type="button"
                onClick={() => onSwitchMode('street')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  selection.mode === 'street'
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Cả tuyến đường
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-stone-100 bg-stone-50/80 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
                <Ruler className="h-3.5 w-3.5" />
                <span>Chiều dài thực</span>
              </div>
              <div className="mt-0.5 text-sm font-semibold text-stone-900">
                {lengthLabel}
              </div>
            </div>
            <div className="rounded-xl border border-stone-100 bg-stone-50/80 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
                <Layers className="h-3.5 w-3.5" />
                <span>Địa điểm gắn kết</span>
              </div>
              <div className="mt-0.5 text-sm font-semibold text-stone-900">
                {places.length} điểm
              </div>
            </div>
          </div>

          {renderPlacesList()}
        </div>
      </aside>

      {/* Mobile Bottom Sheet */}
      <section className="pointer-events-auto fixed inset-x-0 bottom-0 z-20 flex max-h-[68vh] flex-col rounded-t-2xl border-t border-stone-200 bg-white/98 shadow-2xl shadow-stone-900/15 backdrop-blur-md md:hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-700">
              <Route className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-stone-900">
                {displayTitle}
              </div>
              <div className="truncate text-[11px] text-stone-500">
                {places.length} địa điểm · {lengthLabel}
              </div>
            </div>
            {isCollapsed ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-stone-400" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isCollapsed && (
          <div className="space-y-3 overflow-y-auto border-t border-stone-100 px-4 pb-5 pt-3">
            {canSwitchToStreet && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => onSwitchMode('segment')}
                  disabled={!selection.primarySegmentId}
                  className={`rounded-lg px-2 py-1.5 text-xs font-medium ${
                    selection.mode === 'segment'
                      ? 'bg-white text-stone-900 shadow-sm'
                      : 'text-stone-600'
                  }`}
                >
                  Đoạn hiện tại
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchMode('street')}
                  className={`rounded-lg px-2 py-1.5 text-xs font-medium ${
                    selection.mode === 'street'
                      ? 'bg-white text-stone-900 shadow-sm'
                      : 'text-stone-600'
                  }`}
                >
                  Cả tuyến đường
                </button>
              </div>
            )}

            {renderPlacesList()}
          </div>
        )}
      </section>
    </>
  );
}
