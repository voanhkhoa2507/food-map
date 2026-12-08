import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  Copy,
  Download,
  ImagePlus,
  KeyRound,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  Route,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AdminContactLinks } from './AdminContactLinks';
import { AdminMapPicker, type AdminPickMode } from './AdminMapPicker';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  findNearestSegments,
  formatHighwayLabel,
  normalizeVietnamese,
  pointToPolylineDistanceM,
  type SegmentIndex,
} from '../lib/geo';
import { isCloudinaryConfigured, uploadPlacePhoto } from '../lib/imageUpload';
import {
  isTelegramWebhookConfigured,
  notifyNewPlaceEvent,
  sendTestTelegramNotification,
} from '../lib/notifications';
import {
  addAdminAccount,
  approveSubmission,
  checkIsAdminEmail,
  deleteCollection,
  deletePlace,
  deleteStreetOverride,
  exportBackupJson,
  loadAdminAccounts,
  loadPendingSubmissions,
  rejectSubmission,
  removeAdminAccount,
  saveCollection,
  savePlace,
  saveStreetOverride,
  signInAdminWithEmail,
  signInAdminWithGoogle,
  signOutAdmin,
  subscribeAdminAuth,
} from '../lib/placeRepository';
import {
  expandLinkedSegments,
  parseCoordinateInput,
  placesToGeoJSON,
  validatePlaceSegmentLink,
} from '../lib/placeValidation';
import type {
  CityConfig,
  SegmentCollection,
  SegmentFeature,
} from '../types/gis';
import {
  PHOTO_TYPE_LABELS,
  PLACE_CATEGORIES,
  RELATION_TYPE_LABELS,
  VERIFICATION_STATUS_META,
  type AdminAccount,
  type PhotoType,
  type Place,
  type PlaceCategory,
  type PlaceCollection,
  type PlacePhoto,
  type PlaceRevision,
  type PlaceSegmentLink,
  type PlaceSubmission,
  type SegmentRelationType,
  type StreetOverride,
  type VerificationStatus,
} from '../types/place';

interface AdminViewProps {
  city: CityConfig;
  segmentCollection: SegmentCollection | null;
  segmentIndex: SegmentIndex | null;
  places: Place[];
  collections: PlaceCollection[];
  streetOverrides: Record<string, StreetOverride>;
  initialEditPlaceId: string | null;
  initialSegmentId: string | null;
  onRefreshData: () => Promise<void>;
  onBackToMap: () => void;
}

type AdminTab =
  | 'form'
  | 'list'
  | 'submissions'
  | 'collections'
  | 'streets'
  | 'admins';

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AdminView({
  city,
  segmentCollection,
  segmentIndex,
  places,
  collections,
  streetOverrides,
  initialEditPlaceId,
  initialSegmentId,
  onRefreshData,
  onBackToMap,
}: AdminViewProps) {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('form');
  const [mobileView, setMobileView] = useState<'form' | 'map'>('form');
  const [pickMode, setPickMode] = useState<AdminPickMode>('place');

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('food');
  const [addressText, setAddressText] = useState('');
  const [coordPaste, setCoordPaste] = useState('');
  const [lat, setLat] = useState<number | null>(city.center[1]);
  const [lng, setLng] = useState<number | null>(city.center[0]);
  const [entranceLat, setEntranceLat] = useState<number | null>(null);
  const [entranceLng, setEntranceLng] = useState<number | null>(null);
  const [primarySegmentId, setPrimarySegmentId] = useState<string>('');
  const [segmentLockedManually, setSegmentLockedManually] = useState(false);
  const [relationType, setRelationType] =
    useState<SegmentRelationType>('primary_direct');
  const [extraLinks, setExtraLinks] = useState<PlaceSegmentLink[]>([]);
  const [confirmFarDistance, setConfirmFarDistance] = useState(false);
  const [shortDesc, setShortDesc] = useState('');
  const [priceRange, setPriceRange] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [personalNote, setPersonalNote] = useState('');
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>('map_checked');
  const [dataSource, setDataSource] = useState('Khảo sát thực tế / Bản đồ');
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [photoTypeInput, setPhotoTypeInput] = useState<PhotoType>('exterior');
  const [photoCaptionInput, setPhotoCaptionInput] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // List tab filters
  const [listSearch, setListSearch] = useState('');
  const [listCatFilter, setListCatFilter] = useState<PlaceCategory | 'all'>('all');
  const [listVerFilter, setListVerFilter] = useState<VerificationStatus | 'all'>(
    'all',
  );

  // Street override tab
  const [overrideSegId, setOverrideSegId] = useState<string>('');
  const [overrideName, setOverrideName] = useState('');
  const [overrideNote, setOverrideNote] = useState('');

  // Submissions tab (pending user contributions)
  const [submissions, setSubmissions] = useState<PlaceSubmission[]>([]);
  const [previewSubmission, setPreviewSubmission] =
    useState<PlaceSubmission | null>(null);

  // Collections tab
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [colTitle, setColTitle] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colIsItinerary, setColIsItinerary] = useState(false);
  const [colPlaceIds, setColPlaceIds] = useState<string[]>([]);

  // Admins tab & dynamic role check
  const [adminAccessStatus, setAdminAccessStatus] = useState<
    'checking' | 'granted' | 'denied'
  >(isFirebaseConfigured ? 'checking' : 'granted');
  const [adminAccounts, setAdminAccounts] = useState<AdminAccount[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminNote, setNewAdminNote] = useState('');
  const [advancedModalOpen, setAdvancedModalOpen] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgResult, setTgResult] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeAdminAuth((u) => {
      setAuthUser(u);
      setAuthReady(true);
      if (!isFirebaseConfigured) {
        setAdminAccessStatus('granted');
        return;
      }
      if (!u) {
        setAdminAccessStatus('checking');
        return;
      }
      setAdminAccessStatus('checking');
      void checkIsAdminEmail(u.email).then((ok) =>
        setAdminAccessStatus(ok ? 'granted' : 'denied'),
      );
    });
    return unsub;
  }, []);

  async function reloadSubmissions() {
    if (!authReady || adminAccessStatus !== 'granted') return;
    if (isFirebaseConfigured && !authUser) return;
    try {
      const pending = await loadPendingSubmissions(city.id);
      setSubmissions(pending);
    } catch {
      // Ignore if Firestore rules deny non-admin access
    }
  }

  async function reloadAdmins() {
    if (!authReady || adminAccessStatus !== 'granted') return;
    try {
      const list = await loadAdminAccounts();
      setAdminAccounts(list);
    } catch {
      // Ignore if Firestore rules deny non-admin access
    }
  }

  useEffect(() => {
    void reloadSubmissions();
    void reloadAdmins();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.id, authReady, authUser, adminAccessStatus]);

  // Load initial place or segment when navigated from map
  useEffect(() => {
    if (initialEditPlaceId) {
      const target = places.find((p) => p.id === initialEditPlaceId);
      if (target) {
        loadPlaceIntoForm(target);
        setActiveTab('form');
        return;
      }
    }
    if (initialSegmentId && segmentIndex) {
      const seg = segmentIndex.byId.get(initialSegmentId);
      if (seg) {
        resetForm();
        const coords = seg.geometry.coordinates;
        const mid = coords[Math.floor(coords.length / 2)];
        setLat(mid[1]);
        setLng(mid[0]);
        setPrimarySegmentId(seg.properties.id);
        setSegmentLockedManually(true);
        setActiveTab('form');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEditPlaceId, initialSegmentId, segmentIndex]);

  function resetForm() {
    setEditingId(null);
    setName('');
    setCategory('food');
    setAddressText('');
    setCoordPaste('');
    setLat(city.center[1]);
    setLng(city.center[0]);
    setEntranceLat(null);
    setEntranceLng(null);
    setPrimarySegmentId('');
    setSegmentLockedManually(false);
    setRelationType('primary_direct');
    setExtraLinks([]);
    setConfirmFarDistance(false);
    setShortDesc('');
    setPriceRange('');
    setOpeningHours('');
    setPersonalNote('');
    setVerificationStatus('map_checked');
    setDataSource('Khảo sát thực tế / Bản đồ');
    setPhotos([]);
    setStatusMessage(null);
  }

  function loadPlaceIntoForm(p: Place) {
    setEditingId(p.id);
    setName(p.name);
    setCategory(p.category);
    setAddressText(p.addressText);
    setCoordPaste(`${p.lat}, ${p.lng}`);
    setLat(p.lat);
    setLng(p.lng);
    setEntranceLat(p.entranceLat);
    setEntranceLng(p.entranceLng);
    setPrimarySegmentId(p.primarySegmentId);
    setSegmentLockedManually(true);
    const primLink = p.segmentLinks.find(
      (l) => l.segmentId === p.primarySegmentId,
    );
    setRelationType(primLink?.relationType ?? 'primary_direct');
    setExtraLinks(
      p.segmentLinks.filter((l) => l.segmentId !== p.primarySegmentId),
    );
    setConfirmFarDistance(true);
    setShortDesc(p.shortDesc);
    setPriceRange(p.priceRange);
    setOpeningHours(p.openingHours);
    setPersonalNote(p.personalNote);
    setVerificationStatus(p.verificationStatus);
    setDataSource(p.dataSource);
    setPhotos(p.photos);
    setStatusMessage(null);
    setActiveTab('form');
  }

  // Nearest 5 road segments around current marker coordinates
  const nearestSegments = useMemo(() => {
    if (!segmentCollection || lat == null || lng == null) return [];
    return findNearestSegments(lng, lat, segmentCollection.features, 5, 300);
  }, [segmentCollection, lat, lng]);

  // Auto-select closest segment unless user manually locked a segment or is editing an unchanged place
  useEffect(() => {
    if (
      !segmentLockedManually &&
      nearestSegments.length > 0 &&
      activeTab === 'form'
    ) {
      const closestId = nearestSegments[0].segment.properties.id;
      if (closestId !== primarySegmentId) {
        setPrimarySegmentId(closestId);
      }
    }
  }, [nearestSegments, segmentLockedManually, primarySegmentId, activeTab]);

  const primarySegment = useMemo(() => {
    if (!segmentIndex || !primarySegmentId) return null;
    return segmentIndex.byId.get(primarySegmentId) ?? null;
  }, [segmentIndex, primarySegmentId]);

  const primaryDistanceM = useMemo(() => {
    if (!primarySegment || lat == null || lng == null) return 0;
    return pointToPolylineDistanceM(
      lng,
      lat,
      primarySegment.geometry.coordinates,
    ).distanceM;
  }, [primarySegment, lat, lng]);

  const validation = useMemo(
    () =>
      validatePlaceSegmentLink(
        addressText,
        primarySegment,
        primaryDistanceM,
        relationType,
      ),
    [addressText, primarySegment, primaryDistanceM, relationType],
  );

  const highlightedSegmentIds = useMemo(() => {
    if (activeTab === 'streets') {
      return overrideSegId ? [overrideSegId] : [];
    }
    const ids = new Set<string>();
    if (primarySegmentId) ids.add(primarySegmentId);
    for (const l of extraLinks) ids.add(l.segmentId);
    if (segmentIndex) {
      for (const id of Array.from(ids)) {
        const gid = segmentIndex.byId.get(id)?.properties.gid;
        if (gid) {
          for (const sib of segmentIndex.byGroupId.get(gid) ?? []) {
            ids.add(sib.properties.id);
          }
        }
      }
    }
    return Array.from(ids);
  }, [activeTab, overrideSegId, primarySegmentId, extraLinks, segmentIndex]);

  function handleApplyCoordPaste(raw: string) {
    setCoordPaste(raw);
    const parsed = parseCoordinateInput(raw);
    if (parsed) {
      setLat(parsed.lat);
      setLng(parsed.lng);
      setSegmentLockedManually(false);
      setConfirmFarDistance(false);
    }
  }

  function handlePickSegmentOnMap(seg: SegmentFeature) {
    if (activeTab === 'streets') {
      setOverrideSegId(seg.properties.id);
      const existing = streetOverrides[seg.properties.id];
      setOverrideName(existing?.displayName ?? seg.properties.n ?? '');
      setOverrideNote(existing?.note ?? '');
      return;
    }
    setPrimarySegmentId(seg.properties.id);
    setSegmentLockedManually(true);
    setConfirmFarDistance(false);
    setPickMode('place');
  }

  function handleAddExtraSegment(seg: SegmentFeature, rel: SegmentRelationType) {
    if (
      seg.properties.id === primarySegmentId ||
      extraLinks.some((l) => l.segmentId === seg.properties.id)
    ) {
      return;
    }
    const dist =
      lat != null && lng != null
        ? pointToPolylineDistanceM(lng, lat, seg.geometry.coordinates).distanceM
        : 0;
    setExtraLinks((prev) => [
      ...prev,
      {
        segmentId: seg.properties.id,
        streetId: seg.properties.sid,
        streetName:
          streetOverrides[seg.properties.id]?.displayName || seg.properties.n,
        relationType: rel,
        distanceM: Number(dist.toFixed(1)),
        isManualOverride: true,
      },
    ]);
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingPhoto(true);
    setStatusMessage(null);
    try {
      const uploaded: PlacePhoto[] = [];
      let usedLocal = false;
      for (const file of Array.from(files)) {
        const res = await uploadPlacePhoto(file);
        if (res.storageMode === 'local') usedLocal = true;
        uploaded.push({
          id: createUuid(),
          url: res.url,
          thumbUrl: res.thumbUrl,
          type: photoTypeInput,
          caption: photoCaptionInput.trim(),
          isCover: photos.length === 0 && uploaded.length === 0,
        });
      }
      setPhotos((prev) => [...prev, ...uploaded]);
      setPhotoCaptionInput('');
      setStatusMessage({
        type: 'ok',
        text: usedLocal
          ? isFirebaseConfigured
            ? `Đã nén WebP và nhúng trực tiếp ${uploaded.length} ảnh vào dữ liệu Firestore (nên cấu hình Cloudinary Free để tránh giới hạn 1 MB/địa điểm).`
            : `Đã nén WebP và lưu cục bộ ${uploaded.length} ảnh trên trình duyệt (chưa cấu hình Cloudinary cloud).`
          : `Đã tải ${uploaded.length} ảnh WebP lên Cloudinary thành công.`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lỗi tải ảnh lên.',
      });
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  function handleAddPhotoUrl() {
    const trimmed = photoUrlInput.trim();
    if (!trimmed.startsWith('https://')) {
      setStatusMessage({
        type: 'err',
        text: 'URL ảnh phải bắt đầu bằng https://',
      });
      return;
    }
    setPhotos((prev) => [
      ...prev,
      {
        id: createUuid(),
        url: trimmed,
        thumbUrl: trimmed,
        type: photoTypeInput,
        caption: photoCaptionInput.trim(),
        isCover: prev.length === 0,
      },
    ]);
    setPhotoUrlInput('');
    setPhotoCaptionInput('');
  }

  async function handleSavePlace(e: FormEvent) {
    e.preventDefault();
    if (!segmentIndex) return;
    if (!name.trim()) {
      setStatusMessage({ type: 'err', text: 'Vui lòng nhập tên địa điểm.' });
      return;
    }
    if (lat == null || lng == null || !primarySegment) {
      setStatusMessage({
        type: 'err',
        text: 'Vui lòng chọn tọa độ và đoạn đường liên kết.',
      });
      return;
    }
    if (validation.requiresManualConfirmation && !confirmFarDistance) {
      setAdvancedModalOpen(true);
      setStatusMessage({
        type: 'err',
        text: 'Đoạn đường đang cách > 120 m. Hãy xác nhận trong Tùy chọn nâng cao hoặc chọn lại đoạn đường gần hơn.',
      });
      return;
    }

    setSaving(true);
    setStatusMessage(null);
    try {
      const now = new Date().toISOString();
      const existing = editingId
        ? places.find((p) => p.id === editingId) ?? null
        : null;

      const primaryLink: PlaceSegmentLink = {
        segmentId: primarySegment.properties.id,
        streetId: primarySegment.properties.sid,
        streetName:
          streetOverrides[primarySegment.properties.id]?.displayName ||
          primarySegment.properties.n,
        relationType,
        distanceM: Number(primaryDistanceM.toFixed(1)),
        isManualOverride: false,
      };
      const allLinks = [primaryLink, ...extraLinks];
      const expanded = expandLinkedSegments(allLinks, segmentIndex);

      const revisions: PlaceRevision[] = existing ? [...existing.revisions] : [];
      if (
        existing &&
        (Math.abs(existing.lat - lat) > 1e-6 ||
          Math.abs(existing.lng - lng) > 1e-6)
      ) {
        revisions.unshift({
          at: now,
          oldLat: existing.lat,
          oldLng: existing.lng,
          newLat: lat,
          newLng: lng,
          note: 'Hiệu chỉnh tọa độ trong Quản trị',
        });
      }

      const payload: Place = {
        id: existing?.id ?? createUuid(),
        cityId: city.id,
        name: name.trim(),
        normalizedName: normalizeVietnamese(name),
        category,
        addressText: addressText.trim(),
        lat,
        lng,
        entranceLat,
        entranceLng,
        primarySegmentId: primarySegment.properties.id,
        linkedSegmentIds: expanded.linkedSegmentIds,
        streetIds: expanded.streetIds,
        segmentLinks: allLinks,
        photos,
        shortDesc: shortDesc.trim(),
        priceRange: priceRange.trim(),
        openingHours: openingHours.trim(),
        personalNote: personalNote.trim(),
        verificationStatus,
        dataSource: dataSource.trim(),
        createdByUid: existing?.createdByUid ?? authUser?.uid ?? null,
        createdByName:
          existing?.createdByName ??
          authUser?.displayName ??
          authUser?.email ??
          'Quản trị viên cục bộ',
        createdByEmail: existing?.createdByEmail ?? authUser?.email ?? null,
        revisions,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      await savePlace(payload);
      if (!existing) {
        void notifyNewPlaceEvent({ eventType: 'new_place', place: payload });
      }
      await onRefreshData();
      setEditingId(payload.id);
      setStatusMessage({
        type: 'ok',
        text: existing
          ? `Đã cập nhật "${payload.name}" thành công.`
          : `Đã lưu địa điểm mới "${payload.name}" tại tọa độ thực.`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Lưu thất bại. Kiểm tra quyền Admin trong firestore.rules.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePlace(p: Place) {
    if (!window.confirm(`Xóa địa điểm "${p.name}"?`)) return;
    await deletePlace(p.id);
    if (editingId === p.id) resetForm();
    await onRefreshData();
  }

  async function handleSaveOverride(e: FormEvent) {
    e.preventDefault();
    if (!overrideSegId || !overrideName.trim()) return;
    await saveStreetOverride({
      segmentId: overrideSegId,
      cityId: city.id,
      displayName: overrideName.trim(),
      note: overrideNote.trim(),
      updatedAt: new Date().toISOString(),
    });
    await onRefreshData();
    setStatusMessage({
      type: 'ok',
      text: `Đã lưu tên hiển thị "${overrideName.trim()}" cho đoạn đường.`,
    });
  }

  async function handleImportBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        places?: Place[];
        streetOverrides?: StreetOverride[];
        collections?: PlaceCollection[];
      };
      let count = 0;
      for (const p of parsed.places ?? []) {
        await savePlace(p);
        count++;
      }
      for (const ov of parsed.streetOverrides ?? []) {
        await saveStreetOverride(ov);
      }
      for (const col of parsed.collections ?? []) {
        await saveCollection(col);
      }
      await onRefreshData();
      setStatusMessage({
        type: 'ok',
        text: `Đã nhập ${count} địa điểm từ tệp sao lưu.`,
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Tệp JSON không hợp lệ.',
      });
    } finally {
      e.target.value = '';
    }
  }

  const filteredListPlaces = useMemo(() => {
    const q = normalizeVietnamese(listSearch);
    return places.filter((p) => {
      if (listCatFilter !== 'all' && p.category !== listCatFilter) return false;
      if (listVerFilter !== 'all' && p.verificationStatus !== listVerFilter)
        return false;
      if (!q) return true;
      return (
        p.normalizedName.includes(q) ||
        normalizeVietnamese(p.addressText).includes(q)
      );
    });
  }, [places, listSearch, listCatFilter, listVerFilter]);

  // Auth Gate when Firebase is configured
  if (isFirebaseConfigured && !authReady) {
    return (
      <div className="flex h-screen items-center justify-center bg-stone-50 text-sm text-stone-600">
        Đang kiểm tra phiên đăng nhập Quản trị...
      </div>
    );
  }

  if (isFirebaseConfigured && !authUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-100 p-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
          <button
            type="button"
            onClick={onBackToMap}
            className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Quay lại bản đồ</span>
          </button>

          <div className="flex items-center gap-2 text-orange-700">
            <KeyRound className="h-5 w-5" />
            <h1 className="text-lg font-semibold text-stone-900">
              Đăng nhập Quản trị dữ liệu
            </h1>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Đăng nhập bằng tài khoản Google (Gmail) hoặc Email đã đăng ký để thêm,
            sửa, xóa và duyệt địa điểm trên bản đồ.
          </p>

          <button
            type="button"
            onClick={async () => {
              setAuthError(null);
              try {
                await signInAdminWithGoogle();
              } catch (err: unknown) {
                setAuthError(
                  err instanceof Error
                    ? err.message
                    : 'Đăng nhập Google thất bại.',
                );
              }
            }}
            className="mt-4 w-full rounded-xl bg-orange-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-800"
          >
            Đăng nhập nhanh bằng Google (Gmail)
          </button>

          <div className="my-3 text-center text-xs text-stone-400">
            hoặc dùng Email / Mật khẩu
          </div>

          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setAuthError(null);
              try {
                await signInAdminWithEmail(loginEmail, loginPassword);
              } catch (err: unknown) {
                setAuthError(
                  err instanceof Error ? err.message : 'Đăng nhập thất bại.',
                );
              }
            }}
          >
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="Email"
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-orange-600 focus:outline-none"
            />
            <input
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="Mật khẩu"
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-orange-600 focus:outline-none"
            />
            {authError && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
                {authError}
              </div>
            )}
            <button
              type="submit"
              className="w-full rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Đăng nhập bằng Email
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (isFirebaseConfigured && authUser && adminAccessStatus === 'checking') {
    return (
      <div className="flex h-screen items-center justify-center bg-stone-50 text-sm text-stone-600">
        Đang kiểm tra quyền Quản trị viên...
      </div>
    );
  }

  if (isFirebaseConfigured && authUser && adminAccessStatus === 'denied') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-100 p-4">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
          <div className="flex items-center gap-2 text-amber-700">
            <ShieldAlert className="h-5 w-5" />
            <h1 className="text-base font-semibold text-stone-900">
              Tài khoản chưa được cấp quyền Quản trị
            </h1>
          </div>
          <p className="text-xs leading-relaxed text-stone-600">
            Bạn đang đăng nhập bằng <strong>{authUser.email}</strong>. Tài khoản
            này hiện chỉ ở chế độ người dùng bình thường (địa điểm thêm sẽ vào
            hàng chờ duyệt). Hãy liên hệ Quản trị viên nếu bạn cần cấp quyền:
          </p>
          <AdminContactLinks />
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onBackToMap}
              className="flex-1 rounded-xl bg-stone-900 px-3 py-2 text-xs font-medium text-white hover:bg-stone-800"
            >
              Quay lại bản đồ
            </button>
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="rounded-xl border border-stone-200 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Đổi tài khoản
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-stone-100">
      {/* Top Admin Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToMap}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Bản đồ</span>
          </button>
          <div>
            <h1 className="text-sm font-semibold text-stone-900">
              Quản trị dữ liệu địa điểm · {city.name}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
              {isFirebaseConfigured && authUser ? (
                <>
                  <span>Firebase: {authUser.email || authUser.uid}</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(authUser.uid);
                      setCopiedUid(true);
                      setTimeout(() => setCopiedUid(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] text-stone-700 hover:bg-stone-200"
                    title="Copy UID để dán vào firestore.rules"
                  >
                    {copiedUid ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>UID: {authUser.uid.slice(0, 10)}…</span>
                  </button>
                </>
              ) : (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                  Chế độ cục bộ (localStorage) · Chưa kết nối Firebase
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex flex-wrap rounded-xl bg-stone-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`rounded-lg px-2.5 py-1 ${
                activeTab === 'form'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              {editingId ? 'Sửa' : 'Thêm'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className={`rounded-lg px-2.5 py-1 ${
                activeTab === 'list'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              Danh sách ({places.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('submissions')}
              className={`rounded-lg px-2.5 py-1 ${
                activeTab === 'submissions'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              Chờ duyệt ({submissions.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('collections')}
              className={`rounded-lg px-2.5 py-1 ${
                activeTab === 'collections'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              Bộ sưu tập ({collections.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('streets');
                setPickMode('segment');
              }}
              className={`rounded-lg px-2.5 py-1 ${
                activeTab === 'streets'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              Tên kiệt ({Object.keys(streetOverrides).length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admins')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                activeTab === 'admins'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              <Users className="h-3 w-3" />
              <span>Quản trị viên ({adminAccounts.length})</span>
            </button>
          </div>

          {isFirebaseConfigured && authUser && (
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-50"
              title="Đăng xuất"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Mobile switcher between Form and Map */}
      {(activeTab === 'form' || activeTab === 'streets') && (
        <div className="flex border-b border-stone-200 bg-white px-4 py-1.5 md:hidden">
          <div className="grid w-full grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setMobileView('form')}
              className={`rounded-lg py-1 ${
                mobileView === 'form' ? 'bg-white shadow-xs' : 'text-stone-600'
              }`}
            >
              Biểu mẫu nhập
            </button>
            <button
              type="button"
              onClick={() => setMobileView('map')}
              className={`rounded-lg py-1 ${
                mobileView === 'map' ? 'bg-white shadow-xs' : 'text-stone-600'
              }`}
            >
              Bản đồ chọn điểm
            </button>
          </div>
        </div>
      )}

      {/* Main Split Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden p-3 gap-3">
        {activeTab === 'list' ? (
          <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="Tìm theo tên hoặc địa chỉ..."
                  className="rounded-xl border border-stone-200 px-3 py-1.5 text-xs focus:border-orange-600 focus:outline-none"
                />
                <select
                  value={listCatFilter}
                  onChange={(e) =>
                    setListCatFilter(e.target.value as PlaceCategory | 'all')
                  }
                  className="rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="all">Tất cả danh mục</option>
                  {Object.entries(PLACE_CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={listVerFilter}
                  onChange={(e) =>
                    setListVerFilter(
                      e.target.value as VerificationStatus | 'all',
                    )
                  }
                  className="rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="all">Mọi trạng thái xác minh</option>
                  {Object.entries(VERIFICATION_STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.shortLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `${city.id}-places.geojson`,
                      JSON.stringify(placesToGeoJSON(places), null, 2),
                      'application/geo+json',
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Xuất GeoJSON</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `${city.id}-backup.json`,
                      exportBackupJson(
                        city.id,
                        places,
                        streetOverrides,
                        collections,
                        submissions,
                      ),
                      'application/json',
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Sao lưu JSON</span>
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Nhập JSON</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportBackup}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('form');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-orange-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm mới</span>
                </button>
              </div>
            </div>

            <div className="mt-3 flex-1 overflow-y-auto">
              {filteredListPlaces.length === 0 ? (
                <div className="py-16 text-center text-xs text-stone-500">
                  Chưa có địa điểm nào phù hợp bộ lọc.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-100 text-[11px] uppercase text-stone-400">
                    <tr>
                      <th className="py-2 pr-3">Tên địa điểm</th>
                      <th className="py-2 pr-3">Loại</th>
                      <th className="py-2 pr-3">Tọa độ</th>
                      <th className="py-2 pr-3">Đoạn đường</th>
                      <th className="py-2 pr-3">Người tạo</th>
                      <th className="py-2 pr-3">Xác minh</th>
                      <th className="py-2 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filteredListPlaces.map((p) => {
                      const prim = p.segmentLinks.find(
                        (l) => l.segmentId === p.primarySegmentId,
                      );
                      const verMeta =
                        VERIFICATION_STATUS_META[p.verificationStatus];
                      return (
                        <tr key={p.id} className="hover:bg-stone-50/60">
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-stone-900">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {p.addressText}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            {PLACE_CATEGORIES[p.category].shortLabel}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-stone-600">
                            {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                          </td>
                          <td className="py-2.5 pr-3 text-stone-700">
                            {prim?.streetName || 'Chưa đặt tên'} (
                            {Math.round(prim?.distanceM ?? 0)} m)
                          </td>
                          <td className="py-2.5 pr-3 text-stone-600">
                            {p.createdByName || p.createdByEmail || 'Chưa ghi nhận'}
                          </td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${verMeta.badgeClass}`}
                            >
                              {verMeta.shortLabel}
                            </span>
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => loadPlaceIntoForm(p)}
                              className="mr-1 rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                              title="Sửa"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeletePlace(p)}
                              className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                              title="Xóa"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : activeTab === 'submissions' ? (
          <div className="flex flex-1 flex-col gap-3 overflow-hidden md:flex-row">
            <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white p-4 shadow-sm md:w-[500px] md:shrink-0">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">
                    Đóng góp chờ duyệt ({submissions.length})
                  </h2>
                  <p className="text-[11px] text-stone-500">
                    Kiểm tra tọa độ trên bản đồ vệ tinh trước khi xuất bản chính
                    thức.
                  </p>
                </div>
              </div>

              {statusMessage && (
                <div
                  className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
                    statusMessage.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {statusMessage.text}
                </div>
              )}

              <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto">
                {submissions.length === 0 ? (
                  <div className="py-12 text-center text-xs text-stone-500">
                    Không có đóng góp nào đang chờ duyệt.
                  </div>
                ) : (
                  submissions.map((sub) => {
                    const draft = sub.placeDraft;
                    const prim = draft.segmentLinks[0];
                    const isPreview = previewSubmission?.id === sub.id;
                    return (
                      <div
                        key={sub.id}
                        className={`rounded-xl border p-3 transition ${
                          isPreview
                            ? 'border-orange-500 bg-orange-50/40'
                            : 'border-stone-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-stone-900">
                              {draft.name}
                            </div>
                            <div className="mt-0.5 text-[11px] text-stone-500">
                              {PLACE_CATEGORIES[draft.category].shortLabel} ·{' '}
                              {draft.addressText || 'Chưa có địa chỉ'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-stone-500">
                              Đoạn đường: {prim?.streetName || 'Chưa xác định'} (
                              {Math.round(prim?.distanceM ?? 0)} m)
                              {sub.gpsAccuracyM != null &&
                                ` · GPS ±${sub.gpsAccuracyM} m`}
                              {draft.createdByName &&
                                ` · Người gửi: ${draft.createdByName}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewSubmission(sub);
                              setLat(draft.lat);
                              setLng(draft.lng);
                              setPrimarySegmentId(draft.primarySegmentId);
                            }}
                            className="shrink-0 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                          >
                            Xem vị trí
                          </button>
                        </div>

                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const approved: Place = {
                                ...draft,
                                verificationStatus:
                                  draft.verificationStatus === 'field_verified'
                                    ? 'field_verified'
                                    : 'map_checked',
                                updatedAt: new Date().toISOString(),
                              };
                              await approveSubmission(sub, approved);
                              setPreviewSubmission(null);
                              await Promise.all([
                                onRefreshData(),
                                reloadSubmissions(),
                              ]);
                              setStatusMessage({
                                type: 'ok',
                                text: `Đã duyệt & xuất bản "${approved.name}".`,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
                          >
                            <Check className="h-3 w-3" />
                            <span>Duyệt &amp; Xuất bản</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              loadPlaceIntoForm({
                                ...draft,
                                verificationStatus: 'map_checked',
                              });
                              setEditingId(null);
                              setPreviewSubmission(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Mở sửa chi tiết</span>
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Từ chối đóng góp "${draft.name}"?`))
                                return;
                              await rejectSubmission(sub.id);
                              if (previewSubmission?.id === sub.id) {
                                setPreviewSubmission(null);
                              }
                              await reloadSubmissions();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Từ chối</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="min-h-[300px] flex-1">
              <AdminMapPicker
                city={city}
                segmentCollection={segmentCollection}
                segmentIndex={segmentIndex}
                lat={previewSubmission?.placeDraft.lat ?? lat}
                lng={previewSubmission?.placeDraft.lng ?? lng}
                entranceLat={null}
                entranceLng={null}
                highlightedSegmentIds={highlightedSegmentIds}
                primarySegmentId={
                  previewSubmission?.placeDraft.primarySegmentId ?? null
                }
                pickMode="segment"
                onChangePlaceCoords={() => {}}
                onChangeEntranceCoords={() => {}}
                onPickSegment={() => {}}
              />
            </div>
          </div>
        ) : activeTab === 'collections' ? (
          <div className="flex flex-1 flex-col gap-3 overflow-hidden md:flex-row">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!colTitle.trim()) return;
                const now = new Date().toISOString();
                const existing = editingColId
                  ? collections.find((c) => c.id === editingColId)
                  : null;
                await saveCollection({
                  id: existing?.id ?? createUuid(),
                  cityId: city.id,
                  title: colTitle.trim(),
                  description: colDesc.trim(),
                  isItinerary: colIsItinerary,
                  placeIds: colPlaceIds,
                  createdAt: existing?.createdAt ?? now,
                  updatedAt: now,
                });
                setEditingColId(null);
                setColTitle('');
                setColDesc('');
                setColIsItinerary(false);
                setColPlaceIds([]);
                await onRefreshData();
                setStatusMessage({
                  type: 'ok',
                  text: 'Đã lưu bộ sưu tập / lịch trình.',
                });
              }}
              className="flex w-full flex-col gap-3 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-sm md:w-[460px] md:shrink-0"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-stone-900">
                  {editingColId ? 'Sửa bộ sưu tập' : 'Tạo bộ sưu tập / Lịch trình'}
                </h2>
                {editingColId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingColId(null);
                      setColTitle('');
                      setColDesc('');
                      setColIsItinerary(false);
                      setColPlaceIds([]);
                    }}
                    className="text-xs text-orange-700 hover:underline"
                  >
                    + Tạo mới
                  </button>
                )}
              </div>

              {statusMessage && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    statusMessage.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {statusMessage.text}
                </div>
              )}

              <input
                type="text"
                required
                value={colTitle}
                onChange={(e) => setColTitle(e.target.value)}
                placeholder="VD: Ăn sáng chuẩn Huế, Lịch trình 1 ngày Kinh Thành..."
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
              />

              <textarea
                rows={2}
                value={colDesc}
                onChange={(e) => setColDesc(e.target.value)}
                placeholder="Mô tả ngắn gọn về chủ đề hoặc lịch trình..."
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
              />

              <label className="flex items-center gap-2 text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={colIsItinerary}
                  onChange={(e) => setColIsItinerary(e.target.checked)}
                />
                <span>Đây là lịch trình theo thứ tự (đánh số 1, 2, 3...)</span>
              </label>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-stone-700">
                  Chọn địa điểm đưa vào ({colPlaceIds.length}):
                </div>
                <div className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-stone-200 p-2">
                  {places.length === 0 ? (
                    <div className="py-4 text-center text-xs text-stone-400">
                      Chưa có địa điểm nào để chọn.
                    </div>
                  ) : (
                    places.map((p) => {
                      const checked = colPlaceIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs hover:bg-stone-50"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setColPlaceIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== p.id)
                                    : [...prev, p.id],
                                )
                              }
                            />
                            <span className="truncate font-medium text-stone-800">
                              {p.name}
                            </span>
                          </div>
                          <span className="ml-2 shrink-0 text-[10px] text-stone-400">
                            {PLACE_CATEGORIES[p.category].shortLabel}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-700 px-4 py-2 text-xs font-medium text-white hover:bg-orange-800"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Lưu bộ sưu tập</span>
              </button>
            </form>

            <div className="flex-1 space-y-2.5 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-semibold text-stone-900">
                Danh sách bộ sưu tập ({collections.length})
              </h3>
              {collections.length === 0 ? (
                <div className="py-12 text-center text-xs text-stone-500">
                  Chưa có bộ sưu tập nào.
                </div>
              ) : (
                collections.map((col) => (
                  <div
                    key={col.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 p-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-stone-900">
                        {col.title}
                      </div>
                      <div className="text-[11px] text-stone-500">
                        {col.isItinerary ? 'Lịch trình theo thứ tự' : 'Bộ sưu tập'}{' '}
                        · {col.placeIds.length} địa điểm
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingColId(col.id);
                          setColTitle(col.title);
                          setColDesc(col.description);
                          setColIsItinerary(col.isItinerary);
                          setColPlaceIds(col.placeIds);
                        }}
                        className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
                        title="Sửa"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Xóa bộ sưu tập "${col.title}"?`))
                            return;
                          await deleteCollection(col.id);
                          await onRefreshData();
                        }}
                        className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                        title="Xóa"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : activeTab === 'admins' ? (
          <div className="flex flex-1 flex-col gap-3 overflow-hidden md:flex-row">
            <div className="flex w-full flex-col gap-3 overflow-y-auto md:w-[420px] md:shrink-0">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setStatusMessage(null);
                  try {
                    await addAdminAccount(
                      newAdminEmail,
                      authUser?.email || 'admin',
                      newAdminNote,
                    );
                    setNewAdminEmail('');
                    setNewAdminNote('');
                    await reloadAdmins();
                    setStatusMessage({
                      type: 'ok',
                      text: 'Đã thêm tài khoản Quản trị viên mới.',
                    });
                  } catch (err: unknown) {
                    setStatusMessage({
                      type: 'err',
                      text:
                        err instanceof Error
                          ? err.message
                          : 'Không thể thêm tài khoản quản trị.',
                    });
                  }
                }}
                className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-orange-700" />
                  <h2 className="text-sm font-semibold text-stone-900">
                    Cấp quyền Quản trị viên mới
                  </h2>
                </div>
                <p className="text-xs leading-relaxed text-stone-500">
                  Nhập Gmail của người bạn muốn cấp quyền. Sau khi được thêm, người
                  đó đăng nhập Google (Gmail) vào web sẽ tự có toàn quyền thêm thẳng,
                  duyệt, sửa và xóa địa điểm.
                </p>

                {statusMessage && (
                  <div
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      statusMessage.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {statusMessage.text}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Địa chỉ Gmail / Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="VD: banbe@gmail.com"
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700">
                    Ghi chú (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={newAdminNote}
                    onChange={(e) => setNewAdminNote(e.target.value)}
                    placeholder="VD: Cộng tác viên ẩm thực Huế"
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-800"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Thêm tài khoản quản trị</span>
                </button>
              </form>

              <div className="flex flex-col gap-2.5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-sky-600" />
                    <h2 className="text-sm font-semibold text-stone-900">
                      Thông báo Telegram
                    </h2>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      isTelegramWebhookConfigured()
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {isTelegramWebhookConfigured()
                      ? 'Đã gắn webhook'
                      : 'Chưa gắn webhook'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-stone-500">
                  Tự động báo về Telegram khi có địa điểm mới hoặc địa điểm chờ
                  duyệt (kèm link Google Maps). Token bot được giữ kín ở Google
                  Apps Script / Cloudflare Worker thông qua biến{' '}
                  <code className="rounded bg-stone-100 px-1 py-0.5 text-[11px]">
                    VITE_TELEGRAM_WEBHOOK_URL
                  </code>
                  .
                </p>

                {tgResult && (
                  <div
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      tgResult.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {tgResult.text}
                  </div>
                )}

                <button
                  type="button"
                  disabled={tgTesting || !isTelegramWebhookConfigured()}
                  onClick={async () => {
                    setTgTesting(true);
                    setTgResult(null);
                    try {
                      const res = await sendTestTelegramNotification(
                        authUser?.email || 'admin',
                      );
                      setTgResult(
                        res.ok
                          ? {
                              type: 'ok',
                              text: 'Đã gửi tin nhắn thử tới Telegram thành công! Hãy kiểm tra tin nhắn từ Bot.',
                            }
                          : {
                              type: 'err',
                              text:
                                res.error ||
                                'Gửi thử thất bại. Kiểm tra lại Apps Script / Bot Token.',
                            },
                      );
                    } finally {
                      setTgTesting(false);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>
                    {tgTesting
                      ? 'Đang gửi tin nhắn thử...'
                      : 'Gửi tin nhắn thử Telegram'}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-semibold text-stone-900">
                Danh sách Quản trị viên ({adminAccounts.length})
              </h3>
              {adminAccounts.map((acc) => (
                <div
                  key={acc.email}
                  className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-stone-900">
                        {acc.email}
                      </span>
                      {acc.isSuperAdmin && (
                        <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700">
                          Quản trị gốc
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-stone-500">
                      {acc.note || 'Quản trị viên'}
                      {!acc.isSuperAdmin && acc.addedByEmail
                        ? ` · Thêm bởi ${acc.addedByEmail}`
                        : ''}
                    </div>
                  </div>
                  {!acc.isSuperAdmin && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `Gỡ quyền quản trị của ${acc.email}?`,
                          )
                        )
                          return;
                        await removeAdminAccount(acc.email);
                        await reloadAdmins();
                      }}
                      className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                      title="Gỡ quyền quản trị"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Left Form Column */}
            <div
              className={`w-full overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-sm md:block md:w-[480px] md:shrink-0 ${
                mobileView === 'form' ? 'block' : 'hidden'
              }`}
            >
              {statusMessage && (
                <div
                  className={`mb-3 rounded-xl border px-3 py-2 text-xs ${
                    statusMessage.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {statusMessage.text}
                </div>
              )}

              {activeTab === 'streets' ? (
                <form onSubmit={handleSaveOverride} className="space-y-3">
                  <h2 className="text-sm font-semibold text-stone-900">
                    Đặt tên cho kiệt / đoạn đường không tên trên OSM
                  </h2>
                  <p className="text-xs text-stone-500">
                    Nhấn trực tiếp vào một đoạn đường trên bản đồ bên phải để
                    gán tên hiển thị cục bộ (không làm thay đổi hình học đường).
                  </p>
                  {overrideSegId ? (
                    <>
                      <div className="rounded-xl bg-stone-50 p-2.5 text-[11px] text-stone-600">
                        Đoạn đã chọn:{' '}
                        <code className="font-mono">{overrideSegId}</code>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700">
                          Tên hiển thị mới (VD: Kiệt 42 Nguyễn Công Trứ)
                        </label>
                        <input
                          type="text"
                          required
                          value={overrideName}
                          onChange={(e) => setOverrideName(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700">
                          Ghi chú
                        </label>
                        <input
                          type="text"
                          value={overrideNote}
                          onChange={(e) => setOverrideNote(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-700 px-3 py-2 text-xs font-medium text-white hover:bg-orange-800"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>Lưu tên kiệt</span>
                        </button>
                        {streetOverrides[overrideSegId] && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteStreetOverride(overrideSegId);
                              setOverrideName('');
                              setOverrideNote('');
                              await onRefreshData();
                            }}
                            className="rounded-xl border border-red-200 px-3 py-2 text-xs text-red-700 hover:bg-red-50"
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="rounded-xl border border-dashed border-stone-200 p-4 text-center text-xs text-stone-500">
                      Hãy nhấn vào một đoạn đường trên bản đồ để bắt đầu.
                    </div>
                  )}
                </form>
              ) : (
                <form onSubmit={handleSavePlace} className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-stone-900">
                      {editingId ? 'Chỉnh sửa địa điểm' : 'Thêm địa điểm mới'}
                    </h2>
                    {editingId && (
                      <button
                        type="button"
                        onClick={resetForm}
                        className="text-xs font-medium text-orange-700 hover:underline"
                      >
                        + Tạo địa điểm mới
                      </button>
                    )}
                  </div>

                  {/* Basic Compact Info */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-stone-700">
                        Tên quán / địa điểm *
                      </label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="VD: Bún bò Bà Tuyết"
                        className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-stone-700">
                        Loại địa điểm
                      </label>
                      <select
                        value={category}
                        onChange={(e) =>
                          setCategory(e.target.value as PlaceCategory)
                        }
                        className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                      >
                        {Object.entries(PLACE_CATEGORIES).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-stone-700">
                        Địa chỉ thực tế
                      </label>
                      <input
                        type="text"
                        value={addressText}
                        onChange={(e) => setAddressText(e.target.value)}
                        placeholder="VD: 47 Nguyễn Công Trứ, TP. Huế"
                        className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-orange-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700">
                        Mức giá tham khảo
                      </label>
                      <input
                        type="text"
                        value={priceRange}
                        onChange={(e) => setPriceRange(e.target.value)}
                        placeholder="VD: 35.000 - 55.000đ"
                        className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700">
                        Thời gian hoạt động
                      </label>
                      <input
                        type="text"
                        value={openingHours}
                        onChange={(e) => setOpeningHours(e.target.value)}
                        placeholder="VD: 06:00 - 11:00"
                        className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  {/* Compact summary + Expandable Popup trigger for Advanced Fields */}
                  <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 text-[11px] text-stone-600">
                        <div className="truncate font-medium text-stone-800">
                          Đoạn đường:{' '}
                          {primarySegment
                            ? streetOverrides[primarySegment.properties.id]
                                ?.displayName ||
                              primarySegment.properties.n ||
                              formatHighwayLabel(
                                primarySegment.properties.hw,
                              )
                            : 'Chưa chọn'}{' '}
                          ({Math.round(primaryDistanceM)} m)
                        </div>
                        <div className="truncate text-stone-500">
                          {VERIFICATION_STATUS_META[verificationStatus].shortLabel}{' '}
                          ·{' '}
                          {lat != null && lng != null
                            ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
                            : 'Chưa có tọa độ'}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setAdvancedModalOpen(true)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 shadow-2xs hover:bg-stone-100"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-orange-700" />
                        <span>Tùy chọn nâng cao</span>
                      </button>
                    </div>

                    {validation.warnings.length > 0 && (
                      <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span className="flex-1 truncate">
                          {validation.warnings[0].message}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAdvancedModalOpen(true)}
                          className="shrink-0 font-semibold text-orange-700 underline"
                        >
                          Xem
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Photos Upload & Management */}
                  <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                        <ImagePlus className="h-3.5 w-3.5 text-orange-700" />
                        <span>Ảnh thực tế ({photos.length})</span>
                      </span>
                      <span className="text-[10px] text-stone-500">
                        {isCloudinaryConfigured
                          ? 'Cloudinary WebP'
                          : 'Nén WebP cục bộ'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={photoTypeInput}
                        onChange={(e) =>
                          setPhotoTypeInput(e.target.value as PhotoType)
                        }
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs"
                      >
                        {Object.entries(PHOTO_TYPE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={photoCaptionInput}
                        onChange={(e) => setPhotoCaptionInput(e.target.value)}
                        placeholder="Chú thích ảnh (tùy chọn)"
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
                        <Upload className="h-3.5 w-3.5" />
                        <span>
                          {uploadingPhoto ? 'Đang xử lý...' : 'Tải ảnh từ máy'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          multiple
                          disabled={uploadingPhoto}
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>

                      <div className="flex flex-1 items-center gap-1">
                        <input
                          type="url"
                          value={photoUrlInput}
                          onChange={(e) => setPhotoUrlInput(e.target.value)}
                          placeholder="Hoặc dán URL https://..."
                          className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleAddPhotoUrl}
                          className="shrink-0 rounded-lg bg-stone-800 px-2.5 py-1.5 text-xs text-white hover:bg-stone-900"
                        >
                          Thêm
                        </button>
                      </div>
                    </div>

                    {photos.length > 0 && (
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        {photos.map((ph) => (
                          <div
                            key={ph.id}
                            className={`relative overflow-hidden rounded-lg border bg-white ${
                              ph.isCover
                                ? 'border-orange-600 ring-1 ring-orange-600'
                                : 'border-stone-200'
                            }`}
                          >
                            <img
                              src={ph.thumbUrl || ph.url}
                              alt={ph.caption}
                              className="h-20 w-full object-cover"
                            />
                            <div className="flex items-center justify-between px-1.5 py-1 text-[10px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setPhotos((prev) =>
                                    prev.map((x) => ({
                                      ...x,
                                      isCover: x.id === ph.id,
                                    })),
                                  )
                                }
                                className={
                                  ph.isCover
                                    ? 'font-semibold text-orange-700'
                                    : 'text-stone-500 hover:underline'
                                }
                              >
                                {ph.isCover ? 'Ảnh bìa' : 'Đặt bìa'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPhotos((prev) =>
                                    prev.filter((x) => x.id !== ph.id),
                                  )
                                }
                                className="text-red-600 hover:underline"
                              >
                                Xóa
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-orange-800 disabled:opacity-60"
                  >
                    <Save className="h-4 w-4" />
                    <span>
                      {saving
                        ? 'Đang lưu...'
                        : editingId
                          ? 'Lưu thay đổi địa điểm'
                          : 'Lưu địa điểm mới'}
                    </span>
                  </button>
                </form>
              )}
            </div>

            {/* Right Interactive Map Picker */}
            <div
              className={`min-h-0 flex-1 md:block ${
                mobileView === 'map' ? 'block' : 'hidden'
              }`}
            >
              <AdminMapPicker
                city={city}
                segmentCollection={segmentCollection}
                segmentIndex={segmentIndex}
                lat={lat}
                lng={lng}
                entranceLat={entranceLat}
                entranceLng={entranceLng}
                highlightedSegmentIds={highlightedSegmentIds}
                primarySegmentId={primarySegmentId || null}
                pickMode={pickMode}
                onChangePlaceCoords={(newLat, newLng) => {
                  setLat(newLat);
                  setLng(newLng);
                  setCoordPaste(`${newLat}, ${newLng}`);
                  setSegmentLockedManually(false);
                  setConfirmFarDistance(false);
                }}
                onChangeEntranceCoords={(eLat, eLng) => {
                  setEntranceLat(eLat);
                  setEntranceLng(eLng);
                }}
                onPickSegment={handlePickSegmentOnMap}
              />
            </div>
          </>
        )}
      </div>

      {/* Advanced GIS & Metadata Popup Modal */}
      {advancedModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[2px]"
          onClick={() => setAdvancedModalOpen(false)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-100 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">
                  Thông tin nâng cao &amp; GIS
                </h3>
                <p className="text-[11px] text-stone-500">
                  Xác minh, tọa độ thực, đoạn đường liên kết, mô tả &amp; ghi chú
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdvancedModalOpen(false)}
                className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Trạng thái xác minh
                </label>
                <select
                  value={verificationStatus}
                  onChange={(e) =>
                    setVerificationStatus(e.target.value as VerificationStatus)
                  }
                  className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                >
                  {Object.entries(VERIFICATION_STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Coordinates Section */}
              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                    <MapPin className="h-3.5 w-3.5 text-orange-700" />
                    <span>Tọa độ thực tế (không hút vào tim đường)</span>
                  </span>
                  <div className="flex gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setPickMode('place');
                        setAdvancedModalOpen(false);
                      }}
                      className={`rounded-lg px-2 py-1 font-medium ${
                        pickMode === 'place'
                          ? 'bg-orange-700 text-white'
                          : 'bg-white text-stone-600'
                      }`}
                    >
                      Chấm quán
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPickMode('entrance');
                        setAdvancedModalOpen(false);
                      }}
                      className={`rounded-lg px-2 py-1 font-medium ${
                        pickMode === 'entrance'
                          ? 'bg-teal-700 text-white'
                          : 'bg-white text-stone-600'
                      }`}
                    >
                      Cửa vào/kiệt
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={coordPaste}
                  onChange={(e) => handleApplyCoordPaste(e.target.value)}
                  placeholder="Dán nhanh tọa độ (VD: 16.4674, 107.5896)"
                  className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                />

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-stone-500">
                      Latitude (Vĩ độ)
                    </label>
                    <input
                      type="number"
                      step="0.000001"
                      value={lat ?? ''}
                      onChange={(e) => {
                        setLat(e.target.value ? Number(e.target.value) : null);
                        setSegmentLockedManually(false);
                      }}
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-stone-500">
                      Longitude (Kinh độ)
                    </label>
                    <input
                      type="number"
                      step="0.000001"
                      value={lng ?? ''}
                      onChange={(e) => {
                        setLng(e.target.value ? Number(e.target.value) : null);
                        setSegmentLockedManually(false);
                      }}
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                </div>

                {entranceLat != null && entranceLng != null && (
                  <div className="flex items-center justify-between rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] text-teal-900">
                    <span>
                      Cửa vào: {entranceLat.toFixed(6)},{' '}
                      {entranceLng.toFixed(6)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEntranceLat(null);
                        setEntranceLng(null);
                      }}
                      className="text-teal-700 underline"
                    >
                      Bỏ
                    </button>
                  </div>
                )}
              </div>

              {/* Road Segment Association & Guard */}
              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                    <Route className="h-3.5 w-3.5 text-orange-700" />
                    <span>Đoạn đường liên kết</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPickMode('segment');
                      setAdvancedModalOpen(false);
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium ${
                      pickMode === 'segment'
                        ? 'bg-stone-900 text-white'
                        : 'bg-white text-stone-700 border border-stone-200'
                    }`}
                  >
                    Chọn đoạn trên bản đồ
                  </button>
                </div>

                <select
                  value={relationType}
                  onChange={(e) =>
                    setRelationType(e.target.value as SegmentRelationType)
                  }
                  className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  {Object.entries(RELATION_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      Kiểu liên kết: {v}
                    </option>
                  ))}
                </select>

                <div className="space-y-1">
                  <div className="text-[11px] text-stone-500">
                    Gợi ý đoạn đường gần tọa độ nhất:
                  </div>
                  {nearestSegments.map((item) => {
                    const segId = item.segment.properties.id;
                    const label =
                      streetOverrides[segId]?.displayName ||
                      item.segment.properties.n ||
                      `Chưa đặt tên (${formatHighwayLabel(item.segment.properties.hw)})`;
                    const isPrim = segId === primarySegmentId;
                    return (
                      <div
                        key={segId}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs ${
                          isPrim
                            ? 'border-orange-500 bg-orange-50/70 font-medium text-stone-900'
                            : 'border-stone-200 bg-white text-stone-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setPrimarySegmentId(segId);
                            setSegmentLockedManually(true);
                            setConfirmFarDistance(false);
                          }}
                          className="flex-1 truncate text-left"
                        >
                          {label} · {Math.round(item.distanceM)} m
                        </button>
                        {!isPrim && (
                          <button
                            type="button"
                            onClick={() =>
                              handleAddExtraSegment(
                                item.segment,
                                relationType === 'primary_direct'
                                  ? 'corner_secondary'
                                  : relationType,
                              )
                            }
                            className="ml-2 shrink-0 text-[10px] font-medium text-orange-700 hover:underline"
                          >
                            + Thêm phụ
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {extraLinks.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] font-medium text-stone-600">
                      Đoạn liên kết phụ (ngã tư / đầu kiệt):
                    </div>
                    {extraLinks.map((lnk) => (
                      <div
                        key={lnk.segmentId}
                        className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1 text-[11px] text-stone-700"
                      >
                        <span className="truncate">
                          {lnk.streetName || 'Đoạn chưa đặt tên'} (
                          {RELATION_TYPE_LABELS[lnk.relationType]})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExtraLinks((prev) =>
                              prev.filter((x) => x.segmentId !== lnk.segmentId),
                            )
                          }
                          className="text-red-600 hover:underline"
                        >
                          Gỡ
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {validation.warnings.map((w) => (
                  <div
                    key={w.code}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
                      w.level === 'error'
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    {w.level === 'error' ? (
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{w.message}</span>
                  </div>
                ))}

                {validation.requiresManualConfirmation && primarySegment && (
                  <label className="flex items-center gap-2 text-xs font-medium text-red-800">
                    <input
                      type="checkbox"
                      checked={confirmFarDistance}
                      onChange={(e) => setConfirmFarDistance(e.target.checked)}
                    />
                    <span>
                      Tôi xác nhận quán thực sự nằm cách đoạn này &gt; 120 m
                    </span>
                  </label>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Mô tả ngắn
                </label>
                <textarea
                  rows={2}
                  value={shortDesc}
                  onChange={(e) => setShortDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Ghi chú cá nhân
                </label>
                <textarea
                  rows={2}
                  value={personalNote}
                  onChange={(e) => setPersonalNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700">
                  Nguồn dữ liệu / Nguồn xác minh
                </label>
                <input
                  type="text"
                  value={dataSource}
                  onChange={(e) => setDataSource(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="border-t border-stone-100 px-5 py-3 text-right">
              <button
                type="button"
                onClick={() => setAdvancedModalOpen(false)}
                className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800"
              >
                Xong
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
