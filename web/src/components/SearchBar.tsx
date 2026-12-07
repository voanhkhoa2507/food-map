import { useMemo, useRef, useState } from 'react';
import { Route, Search, Store, X } from 'lucide-react';
import { searchStreets } from '../lib/geo';
import { searchPlaces } from '../lib/placeValidation';
import type { StreetSummary } from '../types/gis';
import { PLACE_CATEGORIES, type Place } from '../types/place';

interface SearchBarProps {
  streets: StreetSummary[];
  places: Place[];
  cityName: string;
  onSelectStreet: (street: StreetSummary) => void;
  onSelectPlace: (place: Place) => void;
}

export function SearchBar({
  streets,
  places,
  cityName,
  onSelectStreet,
  onSelectPlace,
}: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const placeResults = useMemo(
    () => searchPlaces(query, places, 6),
    [query, places],
  );
  const streetResults = useMemo(
    () => searchStreets(query, streets, 8),
    [query, streets],
  );

  function handlePickStreet(street: StreetSummary) {
    setQuery(street.n);
    setIsOpen(false);
    inputRef.current?.blur();
    onSelectStreet(street);
  }

  function handlePickPlace(place: Place) {
    setQuery(place.name);
    setIsOpen(false);
    inputRef.current?.blur();
    onSelectPlace(place);
  }

  function handleClear() {
    setQuery('');
    setIsOpen(false);
    inputRef.current?.focus();
  }

  return (
    <div className="relative w-full max-w-md">
      <div className="flex items-center gap-2 rounded-2xl border border-stone-200/90 bg-white/95 px-3.5 py-2.5 shadow-lg shadow-stone-900/5 backdrop-blur-md">
        <Search className="h-4 w-4 shrink-0 text-stone-400" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={`Tìm quán ăn hoặc tên đường tại ${cityName}...`}
          className="w-full bg-transparent text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={handleClear}
            className="rounded-full p-1 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
            aria-label="Xóa từ khóa tìm kiếm"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {isOpen && query.trim().length > 0 && (
        <div className="absolute left-0 right-0 top-full z-40 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-stone-200 bg-white/98 p-1.5 shadow-xl shadow-stone-900/10 backdrop-blur-md">
          {placeResults.length === 0 && streetResults.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-stone-500">
              Không tìm thấy quán ăn hoặc tuyến đường khớp với &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <>
              {placeResults.length > 0 && (
                <div className="mb-1">
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    Địa điểm ({placeResults.length})
                  </div>
                  {placeResults.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePickPlace(p)}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition hover:bg-orange-50/70"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Store className="h-4 w-4 shrink-0 text-orange-600" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-stone-900">
                            {p.name}
                          </div>
                          {p.addressText && (
                            <div className="truncate text-[11px] text-stone-500">
                              {p.addressText}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 text-[11px] text-stone-500">
                        {PLACE_CATEGORIES[p.category].shortLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {streetResults.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    Tuyến đường ({streetResults.length})
                  </div>
                  {streetResults.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handlePickStreet(st)}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition hover:bg-orange-50/70"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Route className="h-4 w-4 shrink-0 text-stone-500" />
                        <span className="truncate text-sm font-medium text-stone-900">
                          {st.n}
                        </span>
                      </div>
                      <span className="ml-3 shrink-0 text-xs text-stone-500">
                        {st.cnt} đoạn · {(st.len / 1000).toFixed(2)} km
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
