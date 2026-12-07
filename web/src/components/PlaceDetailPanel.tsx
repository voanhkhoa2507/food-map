import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Heart,
  ImageOff,
  MapPin,
  Navigation,
  Pencil,
  Tag,
  User,
  X,
} from 'lucide-react';
import { isPlaceOpenNow } from '../lib/discovery';
import {
  PHOTO_TYPE_LABELS,
  PLACE_CATEGORIES,
  RELATION_TYPE_LABELS,
  VERIFICATION_STATUS_META,
  type Place,
  type UserPlaceFlagKey,
  type UserPlaceFlags,
} from '../types/place';

interface PlaceDetailPanelProps {
  place: Place;
  flags?: UserPlaceFlags;
  canReturnToSegment: boolean;
  onToggleFlag: (placeId: string, flag: UserPlaceFlagKey) => void;
  onBackToSegment: () => void;
  onClose: () => void;
  onEditInAdmin: (placeId: string) => void;
}

export function PlaceDetailPanel({
  place,
  flags,
  canReturnToSegment,
  onToggleFlag,
  onBackToSegment,
  onClose,
  onEditInAdmin,
}: PlaceDetailPanelProps) {
  const sortedPhotos = [...place.photos].sort((a, b) =>
    a.isCover === b.isCover ? 0 : a.isCover ? -1 : 1,
  );
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const catMeta = PLACE_CATEGORIES[place.category];
  const verMeta = VERIFICATION_STATUS_META[place.verificationStatus];
  const activePhoto = sortedPhotos[activePhotoIndex] ?? sortedPhotos[0] ?? null;
  const openStatus = isPlaceOpenNow(place.openingHours);

  const navLat = place.entranceLat ?? place.lat;
  const navLng = place.entranceLng ?? place.lng;
  const googleMapsDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${navLat},${navLng}`;

  const bodyContent = (
    <div className="space-y-4 overflow-y-auto p-4">
      {activePhoto ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="group relative flex max-h-72 w-full items-center justify-center overflow-hidden rounded-xl bg-stone-100"
          >
            <img
              src={activePhoto.url}
              alt={activePhoto.caption || place.name}
              className="max-h-72 w-full object-contain transition duration-300 group-hover:scale-[1.02]"
            />
            <span className="absolute bottom-2 left-2 rounded-md bg-stone-900/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
              {PHOTO_TYPE_LABELS[activePhoto.type]}
              {activePhoto.caption ? ` · ${activePhoto.caption}` : ''}
            </span>
          </button>

          {sortedPhotos.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {sortedPhotos.map((ph, idx) => (
                <button
                  key={ph.id}
                  type="button"
                  onClick={() => setActivePhotoIndex(idx)}
                  className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                    idx === activePhotoIndex
                      ? 'border-orange-600'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={ph.thumbUrl || ph.url}
                    alt={ph.caption || place.name}
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50 px-4 py-6 text-center">
          <ImageOff className="h-5 w-5 text-stone-400" />
          <p className="mt-1.5 text-xs font-medium text-stone-600">
            Chưa có ảnh thực tế
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">
            Hệ thống không dùng ảnh minh họa ngẫu nhiên thay cho ảnh thật.
          </p>
        </div>
      )}

      {/* Personal flags: Favorite / Want to go / Visited */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => onToggleFlag(place.id, 'favorite')}
          className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-medium transition ${
            flags?.favorite
              ? 'border-rose-300 bg-rose-50 text-rose-700'
              : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
          }`}
        >
          <Heart className={`h-3.5 w-3.5 ${flags?.favorite ? 'fill-rose-600' : ''}`} />
          <span>Yêu thích</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleFlag(place.id, 'wantToGo')}
          className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-medium transition ${
            flags?.wantToGo
              ? 'border-amber-300 bg-amber-50 text-amber-800'
              : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
          }`}
        >
          <Bookmark
            className={`h-3.5 w-3.5 ${flags?.wantToGo ? 'fill-amber-600' : ''}`}
          />
          <span>Muốn đi</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleFlag(place.id, 'visited')}
          className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-medium transition ${
            flags?.visited
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
              : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
          }`}
        >
          <Check className="h-3.5 w-3.5" />
          <span>Đã đi</span>
        </button>
      </div>

      {/* Badges: Category, Verification & Open Now */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${catMeta.badgeClass}`}
        >
          {catMeta.shortLabel}
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${verMeta.badgeClass}`}
        >
          {place.verificationStatus === 'unverified' ? (
            <AlertTriangle className="h-3 w-3" />
          ) : (
            <CheckCircle2 className="h-3 w-3" />
          )}
          {verMeta.shortLabel}
        </span>
        {openStatus !== null && (
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
              openStatus
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-stone-200 bg-stone-100 text-stone-600'
            }`}
          >
            {openStatus ? 'Đang mở cửa' : 'Đang đóng cửa'}
          </span>
        )}
      </div>

      {/* Address & metadata */}
      <div className="space-y-2 text-xs text-stone-700">
        {place.addressText && (
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
            <span>{place.addressText}</span>
          </div>
        )}
        {place.priceRange && (
          <div className="flex items-start gap-2">
            <Tag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
            <span>Mức giá tham khảo: {place.priceRange}</span>
          </div>
        )}
        {place.openingHours && (
          <div className="flex items-start gap-2">
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
            <span>Giờ mở cửa: {place.openingHours}</span>
          </div>
        )}
        <div className="flex items-start gap-2">
          <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
          <span>
            Người tạo:{' '}
            <strong className="font-medium text-stone-800">
              {place.createdByName || place.createdByEmail || 'Chưa ghi nhận'}
            </strong>
          </span>
        </div>
      </div>

      {place.shortDesc && (
        <p className="text-xs leading-relaxed text-stone-700">{place.shortDesc}</p>
      )}

      {place.personalNote && (
        <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-orange-800">
            Ghi chú cá nhân
          </div>
          <p className="mt-1 text-xs leading-relaxed text-stone-700">
            {place.personalNote}
          </p>
        </div>
      )}

      <div className="space-y-1.5 rounded-xl border border-stone-100 bg-stone-50/80 p-3 text-[11px] text-stone-600">
        <div className="font-medium text-stone-700">Thông tin GIS &amp; Xác minh</div>
        <div>
          Tọa độ thực:{' '}
          <code className="font-mono text-stone-800">
            {place.lat.toFixed(6)}, {place.lng.toFixed(6)}
          </code>
        </div>
        {place.entranceLat != null && place.entranceLng != null && (
          <div>
            Cửa vào / đầu kiệt:{' '}
            <code className="font-mono text-stone-800">
              {place.entranceLat.toFixed(6)}, {place.entranceLng.toFixed(6)}
            </code>
          </div>
        )}
        {place.segmentLinks.map((lnk) => (
          <div key={lnk.segmentId} className="truncate">
            • {lnk.streetName || 'Đoạn chưa đặt tên'} (
            {RELATION_TYPE_LABELS[lnk.relationType]} · {Math.round(lnk.distanceM)} m)
          </div>
        ))}
        {place.dataSource && <div>Nguồn xác minh: {place.dataSource}</div>}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <a
          href={googleMapsDirUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-700 px-3 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-orange-800"
        >
          <Navigation className="h-3.5 w-3.5" />
          <span>Chỉ đường Google Maps</span>
          <ExternalLink className="h-3 w-3 opacity-80" />
        </a>
        <button
          type="button"
          onClick={() => onEditInAdmin(place.id)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 transition hover:bg-stone-50"
          title="Chỉnh sửa trong Quản trị"
        >
          <Pencil className="h-3.5 w-3.5" />
          <span>Sửa</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="pointer-events-auto hidden max-h-[calc(100vh-11rem)] md:flex md:w-[376px] md:flex-col md:overflow-hidden md:rounded-2xl md:border md:border-stone-200/90 md:bg-white/95 md:shadow-xl md:shadow-stone-900/10 md:backdrop-blur-md">
        <div className="flex items-start justify-between gap-2 border-b border-stone-100 px-4 py-3">
          <div className="flex min-w-0 items-start gap-2">
            {canReturnToSegment && (
              <button
                type="button"
                onClick={onBackToSegment}
                className="mt-0.5 rounded-lg p-1 text-stone-500 transition hover:bg-stone-100 hover:text-stone-800"
                title="Quay lại danh sách"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-stone-900">
                {place.name}
              </h2>
              <p className="text-[11px] text-stone-500">{catMeta.label}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
            aria-label="Đóng chi tiết địa điểm"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {bodyContent}
      </aside>

      <section className="pointer-events-auto fixed inset-x-0 bottom-0 z-30 flex max-h-[78vh] flex-col rounded-t-2xl border-t border-stone-200 bg-white/98 shadow-2xl shadow-stone-900/20 backdrop-blur-md md:hidden">
        <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {canReturnToSegment && (
              <button
                type="button"
                onClick={onBackToSegment}
                className="rounded-lg p-1 text-stone-500 hover:bg-stone-100"
                aria-label="Quay lại"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-stone-900">
                {place.name}
              </div>
              <div className="truncate text-[11px] text-stone-500">
                {catMeta.shortLabel} · {verMeta.shortLabel}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {bodyContent}
      </section>

      {lightboxOpen && activePhoto && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            aria-label="Đóng ảnh"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={activePhoto.url}
            alt={activePhoto.caption || place.name}
            className="max-h-[88vh] max-w-[94vw] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
