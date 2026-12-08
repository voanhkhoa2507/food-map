import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  Send,
  X,
} from 'lucide-react';
import { AdminContactLinks } from './AdminContactLinks';
import { buildQuickPlaceRecord } from '../lib/discovery';
import { isFirebaseConfigured } from '../lib/firebase';
import { findNearestSegments, type SegmentIndex } from '../lib/geo';
import { uploadPlacePhoto } from '../lib/imageUpload';
import { notifyNewPlaceEvent } from '../lib/notifications';
import { savePlace, submitPlaceContribution } from '../lib/placeRepository';
import type { CityConfig, SegmentCollection } from '../types/gis';
import {
  PLACE_CATEGORIES,
  type Place,
  type PlaceCategory,
  type PlacePhoto,
  type StreetOverride,
} from '../types/place';

export interface QuickAddInitialLocation {
  lat: number;
  lng: number;
  sourceMode: 'gps' | 'map_pin';
  gpsAccuracyM: number | null;
}

export interface QuickAddUser {
  uid: string;
  displayName: string | null;
  email: string | null;
}

interface QuickAddPlaceModalProps {
  isOpen: boolean;
  city: CityConfig;
  segmentCollection: SegmentCollection | null;
  segmentIndex: SegmentIndex | null;
  streetOverrides: Record<string, StreetOverride>;
  isAdminLoggedIn: boolean;
  currentUser: QuickAddUser | null;
  initialLocation: QuickAddInitialLocation | null;
  onStartMapPin: () => void;
  onSuccess: (createdPlace: Place | null, message: string) => Promise<void>;
  onClose: () => void;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function QuickAddPlaceModal({
  isOpen,
  city,
  segmentCollection,
  segmentIndex,
  streetOverrides,
  isAdminLoggedIn,
  currentUser,
  initialLocation,
  onStartMapPin,
  onSuccess,
  onClose,
}: QuickAddPlaceModalProps) {
  const [step, setStep] = useState<'choose' | 'form' | 'pending_success'>('choose');
  const [submittedPlaceName, setSubmittedPlaceName] = useState('');
  const [location, setLocation] = useState<QuickAddInitialLocation | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('food');
  const [addressText, setAddressText] = useState('');
  const [priceRange, setPriceRange] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [shortDesc, setShortDesc] = useState('');
  const [creatorName, setCreatorName] = useState('');
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setGpsError(null);
    if (!creatorName && currentUser) {
      setCreatorName(currentUser.displayName || currentUser.email || '');
    }
    if (initialLocation) {
      setLocation(initialLocation);
      setStep('form');
    } else {
      setLocation(null);
      setStep('choose');
    }
  }, [isOpen, initialLocation, currentUser, creatorName]);

  const nearestMatch = useMemo(() => {
    if (!location || !segmentCollection) return null;
    const found = findNearestSegments(
      location.lng,
      location.lat,
      segmentCollection.features,
      1,
      500,
    );
    return found[0] ?? null;
  }, [location, segmentCollection]);

  if (!isOpen) return null;

  const isOutsideCity =
    location != null &&
    (location.lng < city.bbox[0] - 0.08 ||
      location.lng > city.bbox[2] + 0.08 ||
      location.lat < city.bbox[1] - 0.08 ||
      location.lat > city.bbox[3] + 0.08);

  function handleUseCurrentGps() {
    if (!navigator.geolocation) {
      setGpsError('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    setLocatingGps(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        setLocation({
          lat: Number(pos.coords.latitude.toFixed(7)),
          lng: Number(pos.coords.longitude.toFixed(7)),
          sourceMode: 'gps',
          gpsAccuracyM: Math.round(pos.coords.accuracy),
        });
        setStep('form');
      },
      (err) => {
        setLocatingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            'Bạn đã từ chối quyền vị trí. Vui lòng cấp quyền hoặc chọn vị trí trực tiếp trên bản đồ.',
          );
        } else {
          setGpsError(
            'Không lấy được tọa độ GPS hiện tại. Bạn có thể thử lại hoặc chọn trực tiếp trên bản đồ.',
          );
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function handlePhotoPick(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const added: PlacePhoto[] = [];
      for (const f of Array.from(files).slice(0, 3)) {
        const res = await uploadPlacePhoto(f);
        added.push({
          id: createId(),
          url: res.url,
          thumbUrl: res.thumbUrl,
          type: 'exterior',
          caption: '',
          isCover: photos.length === 0 && added.length === 0,
        });
      }
      setPhotos((prev) => [...prev, ...added]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi tải ảnh lên.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!location || !segmentCollection || !segmentIndex) return;
    if (name.trim().length < 2) {
      setError('Vui lòng nhập tên quán hoặc địa điểm (tối thiểu 2 ký tự).');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const placeRecord = buildQuickPlaceRecord(
        {
          id: createId(),
          cityId: city.id,
          name,
          category,
          lat: location.lat,
          lng: location.lng,
          addressText,
          priceRange,
          openingHours,
          shortDesc,
          photos,
          sourceMode: location.sourceMode,
          gpsAccuracyM: location.gpsAccuracyM,
          preferredSegment: nearestMatch?.segment ?? null,
          createdByUid: currentUser?.uid ?? null,
          createdByName:
            creatorName.trim() ||
            currentUser?.displayName ||
            currentUser?.email ||
            (isFirebaseConfigured ? 'Khách đóng góp' : 'Người dùng cục bộ'),
          createdByEmail: currentUser?.email ?? null,
        },
        segmentCollection.features,
        segmentIndex,
        streetOverrides,
      );

      // In Local Mode (no Firebase) OR when signed in as Admin, publish directly to places.
      // For normal public users on Firebase, send to pending place_submissions queue.
      const canPublishDirectly = !isFirebaseConfigured || isAdminLoggedIn;

      if (canPublishDirectly) {
        await savePlace(placeRecord);
        void notifyNewPlaceEvent({
          eventType: 'new_place',
          place: placeRecord,
          gpsAccuracyM: location.gpsAccuracyM,
        });
        resetFields();
        await onSuccess(
          placeRecord,
          `Đã thêm "${placeRecord.name}" lên bản đồ tại vị trí thực tế.`,
        );
      } else {
        await submitPlaceContribution({
          id: createId(),
          cityId: city.id,
          placeDraft: placeRecord,
          gpsAccuracyM: location.gpsAccuracyM,
          submittedAt: new Date().toISOString(),
          contributorNote: shortDesc.trim(),
          status: 'pending',
        });
        void notifyNewPlaceEvent({
          eventType: 'pending_submission',
          place: placeRecord,
          gpsAccuracyM: location.gpsAccuracyM,
        });
        setSubmittedPlaceName(placeRecord.name);
        resetFields();
        setStep('pending_success');
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Không thể gửi địa điểm lúc này.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function resetFields() {
    setName('');
    setCategory('food');
    setAddressText('');
    setPriceRange('');
    setOpeningHours('');
    setShortDesc('');
    setPhotos([]);
  }

  const detectedStreetName = nearestMatch
    ? streetOverrides[nearestMatch.segment.properties.id]?.displayName ||
      nearestMatch.segment.properties.n ||
      'Đoạn đường chưa đặt tên'
    : 'Chưa xác định đoạn đường';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              {step === 'choose'
                ? 'Thêm địa điểm mới'
                : step === 'pending_success'
                  ? 'Đã gửi địa điểm thành công'
                  : 'Thông tin địa điểm'}
            </h2>
            <p className="text-xs text-stone-500">
              {step === 'choose'
                ? 'Chọn cách lấy vị trí nhanh và chính xác nhất'
                : step === 'pending_success'
                  ? 'Địa điểm đang chờ Quản trị viên kiểm tra và duyệt'
                  : 'Chỉ cần điền tên và thông tin cơ bản bạn biết'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step 1: Choose GPS or Map Pin */}
        {step === 'choose' ? (
          <div className="space-y-3 p-5">
            <button
              type="button"
              disabled={locatingGps}
              onClick={handleUseCurrentGps}
              className="flex w-full items-center gap-4 rounded-2xl border-2 border-orange-200 bg-orange-50/70 p-4 text-left transition hover:border-orange-400 hover:bg-orange-50 disabled:opacity-70"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-orange-700 text-white shadow-sm">
                {locatingGps ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <LocateFixed className="h-6 w-6" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-stone-900">
                  {locatingGps
                    ? 'Đang lấy vị trí GPS của bạn...'
                    : 'Thêm tại nơi đang đứng'}
                </div>
                <div className="mt-0.5 text-xs text-stone-600">
                  Thiết bị tự động lấy tọa độ GPS &amp; nhận diện đoạn đường hiện
                  tại, không cần tìm trên bản đồ.
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={locatingGps}
              onClick={onStartMapPin}
              className="flex w-full items-center gap-4 rounded-2xl border border-stone-200 bg-white p-4 text-left transition hover:border-stone-300 hover:bg-stone-50"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-stone-900 text-white">
                <MapPin className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-stone-900">
                  Chọn vị trí trên bản đồ
                </div>
                <div className="mt-0.5 text-xs text-stone-600">
                  Nhấn trực tiếp vào mặt tiền quán hoặc trong kiệt trên bản đồ.
                </div>
              </div>
            </button>

            {gpsError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                {gpsError}
              </div>
            )}
          </div>
        ) : step === 'pending_success' ? (
          <div className="space-y-4 p-5">
            <div className="flex flex-col items-center rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-center">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
              <h3 className="mt-2 text-sm font-semibold text-stone-900">
                Đã gửi &ldquo;{submittedPlaceName}&rdquo; thành công!
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Địa điểm tạm thời chưa hiển thị trên bản đồ công khai.{' '}
                <strong>Quản trị viên sẽ duyệt sớm</strong> sau khi kiểm tra tọa
                độ và thông tin.
              </p>
            </div>

            <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
              <div className="text-xs font-semibold text-stone-800">
                Cần duyệt nhanh hoặc liên hệ Quản trị viên:
              </div>
              <AdminContactLinks />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setLocation(null);
                  setStep('choose');
                }}
                className="flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                Thêm địa điểm khác
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl bg-stone-900 px-3 py-2.5 text-xs font-semibold text-white hover:bg-stone-800"
              >
                Đóng
              </button>
            </div>
          </div>
        ) : (
          /* Step 2: Simplified Place Form */
          <form
            onSubmit={handleSubmit}
            className="max-h-[78vh] space-y-3.5 overflow-y-auto p-5"
          >
            {/* Detected Location Banner */}
            {location && (
              <div className="flex items-start justify-between gap-2 rounded-2xl border border-stone-200 bg-stone-50 p-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                    {location.sourceMode === 'gps' ? (
                      <Navigation className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <MapPin className="h-3.5 w-3.5 text-orange-700" />
                    )}
                    <span>
                      {location.sourceMode === 'gps'
                        ? `Vị trí GPS tại chỗ (±${location.gpsAccuracyM ?? '?'} m)`
                        : 'Vị trí đã ghim trên bản đồ'}
                    </span>
                  </div>
                  <div className="truncate text-[11px] text-stone-600">
                    Gần đoạn: <strong>{detectedStreetName}</strong>
                    {nearestMatch ? ` (${Math.round(nearestMatch.distanceM)} m)` : ''}
                  </div>
                  <div className="font-mono text-[10px] text-stone-400">
                    {location.lat.toFixed(6)}, {location.lng.toFixed(6)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onStartMapPin}
                  className="shrink-0 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                >
                  Chỉnh vị trí
                </button>
              </div>
            )}

            {isOutsideCity && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Lưu ý: Tọa độ hiện tại đang nằm ngoài phạm vi nội đô {city.name}.
                Bạn vẫn có thể chỉnh lại vị trí trên bản đồ nếu cần.
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-stone-700">
                Tên quán / địa điểm *
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Bún bò Mệ Kéo, Cà phê Mắt Biếc..."
                className="mt-1 w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm focus:border-orange-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-stone-700">
                Loại địa điểm
              </label>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(PLACE_CATEGORIES).map(([key, meta]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCategory(key as PlaceCategory)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      category === key
                        ? 'border-orange-700 bg-orange-700 text-white'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700">
                Địa chỉ / số nhà (không bắt buộc)
              </label>
              <input
                type="text"
                value={addressText}
                onChange={(e) => setAddressText(e.target.value)}
                placeholder={
                  nearestMatch?.segment.properties.n
                    ? `VD: Số 12 ${nearestMatch.segment.properties.n}`
                    : 'VD: Kiệt 42 Nguyễn Công Trứ'
                }
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Mức giá (tùy chọn)
                </label>
                <input
                  type="text"
                  value={priceRange}
                  onChange={(e) => setPriceRange(e.target.value)}
                  placeholder="VD: 25k - 45k"
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Giờ mở cửa (tùy chọn)
                </label>
                <input
                  type="text"
                  value={openingHours}
                  onChange={(e) => setOpeningHours(e.target.value)}
                  placeholder="VD: 06:00 - 11:00"
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700">
                Tên người tạo / đóng góp
              </label>
              <input
                type="text"
                value={creatorName}
                onChange={(e) => setCreatorName(e.target.value)}
                placeholder={
                  currentUser?.displayName ||
                  currentUser?.email ||
                  'VD: Anh Khoa (không bắt buộc)'
                }
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700">
                Ghi chú / món nên thử (tùy chọn)
              </label>
              <textarea
                rows={2}
                value={shortDesc}
                onChange={(e) => setShortDesc(e.target.value)}
                placeholder="VD: Nước dùng đậm vị ruốc Huế, bán buổi sáng..."
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
              />
            </div>

            {/* Optional quick photo capture/upload */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100">
                {uploadingPhoto ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5 text-orange-700" />
                )}
                <span>
                  {uploadingPhoto
                    ? 'Đang xử lý ảnh...'
                    : 'Chụp / Tải ảnh thực tế'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  disabled={uploadingPhoto}
                  onChange={handlePhotoPick}
                  className="hidden"
                />
              </label>
              {photos.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Đã đính kèm {photos.length} ảnh
                </span>
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || uploadingPhoto}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-orange-700 px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-orange-800 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>
                {!isFirebaseConfigured || isAdminLoggedIn
                  ? 'Lưu địa điểm ngay'
                  : 'Gửi đóng góp địa điểm'}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
