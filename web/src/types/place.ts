export type PlaceCategory =
  | 'food'
  | 'cafe'
  | 'specialty'
  | 'sightseeing'
  | 'entertainment';

export type VerificationStatus =
  | 'unverified'
  | 'map_checked'
  | 'field_verified';

export type SegmentRelationType =
  | 'primary_direct'
  | 'alley_access'
  | 'corner_secondary';

export type PhotoType = 'exterior' | 'food' | 'interior' | 'menu';

export interface PlaceSegmentLink {
  segmentId: string;
  streetId: string | null;
  streetName: string | null;
  relationType: SegmentRelationType;
  distanceM: number;
  isManualOverride: boolean;
}

export interface PlacePhoto {
  id: string;
  url: string;
  thumbUrl: string;
  type: PhotoType;
  caption: string;
  isCover: boolean;
}

export interface PlaceRevision {
  at: string;
  oldLat: number;
  oldLng: number;
  newLat: number;
  newLng: number;
  note: string;
}

export interface Place {
  id: string;
  cityId: string;
  name: string;
  normalizedName: string;
  category: PlaceCategory;
  addressText: string;
  lat: number;
  lng: number;
  entranceLat: number | null;
  entranceLng: number | null;
  primarySegmentId: string;
  linkedSegmentIds: string[];
  streetIds: string[];
  segmentLinks: PlaceSegmentLink[];
  photos: PlacePhoto[];
  shortDesc: string;
  priceRange: string;
  openingHours: string;
  personalNote: string;
  verificationStatus: VerificationStatus;
  dataSource: string;
  createdByUid?: string | null;
  createdByName?: string | null;
  createdByEmail?: string | null;
  revisions: PlaceRevision[];
  createdAt: string;
  updatedAt: string;
}

export interface StreetOverride {
  segmentId: string;
  cityId: string;
  displayName: string;
  note: string;
  updatedAt: string;
}

export interface PlaceSubmission {
  id: string;
  cityId: string;
  placeDraft: Place;
  gpsAccuracyM: number | null;
  submittedAt: string;
  contributorNote: string;
  status: 'pending' | 'approved' | 'rejected';
}

export type UserPlaceFlagKey = 'favorite' | 'wantToGo' | 'visited';

export interface UserPlaceFlags {
  favorite?: boolean;
  wantToGo?: boolean;
  visited?: boolean;
  personalNote?: string;
  updatedAt: string;
}

export type UserPlaceFlagsMap = Record<string, UserPlaceFlags>;

export interface PlaceCollection {
  id: string;
  cityId: string;
  title: string;
  description: string;
  isItinerary: boolean;
  placeIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminAccount {
  email: string;
  addedByEmail: string;
  note: string;
  addedAt: string;
  isSuperAdmin?: boolean;
}

export const PLACE_CATEGORIES: Record<
  PlaceCategory,
  { label: string; shortLabel: string; colorHex: string; badgeClass: string }
> = {
  food: {
    label: 'Quán ăn / Nhà hàng',
    shortLabel: 'Quán ăn',
    colorHex: '#ea580c',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  cafe: {
    label: 'Cà phê / Trà',
    shortLabel: 'Cà phê',
    colorHex: '#92400e',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  specialty: {
    label: 'Món đặc sản Huế',
    shortLabel: 'Đặc sản',
    colorHex: '#be123c',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  sightseeing: {
    label: 'Tham quan / Di tích',
    shortLabel: 'Tham quan',
    colorHex: '#0f766e',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  entertainment: {
    label: 'Vui chơi / Trải nghiệm',
    shortLabel: 'Vui chơi',
    colorHex: '#4338ca',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
};

export const VERIFICATION_STATUS_META: Record<
  VerificationStatus,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  field_verified: {
    label: 'Đã xác minh thực địa',
    shortLabel: 'Xác minh thực địa',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  map_checked: {
    label: 'Đã đối chiếu bản đồ',
    shortLabel: 'Đối chiếu bản đồ',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  unverified: {
    label: 'Chưa xác minh vị trí',
    shortLabel: 'Chưa xác minh',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
  },
};

export const PHOTO_TYPE_LABELS: Record<PhotoType, string> = {
  exterior: 'Mặt tiền / Quán',
  food: 'Món ăn / Đồ uống',
  interior: 'Không gian',
  menu: 'Thực đơn',
};

export const RELATION_TYPE_LABELS: Record<SegmentRelationType, string> = {
  primary_direct: 'Mặt tiền đường',
  alley_access: 'Trong kiệt / ngõ',
  corner_secondary: 'Góc ngã tư / Đường phụ',
};
