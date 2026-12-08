import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, db, isFirebaseConfigured } from './firebase';
import type {
  AdminAccount,
  Place,
  PlaceCollection,
  PlaceSubmission,
  StreetOverride,
  UserPlaceFlagKey,
  UserPlaceFlagsMap,
} from '../types/place';

const LOCAL_PLACES_KEY = 'foodmap_places_v1';
const LOCAL_OVERRIDES_KEY = 'foodmap_street_overrides_v1';
const LOCAL_SUBMISSIONS_KEY = 'foodmap_submissions_v1';
const LOCAL_COLLECTIONS_KEY = 'foodmap_collections_v1';
const LOCAL_USER_FLAGS_KEY = 'foodmap_user_flags_v1';
const LOCAL_ADMINS_KEY = 'foodmap_admins_v1';

export const BOOTSTRAP_ADMIN_EMAILS = [
  'anhkhoa250725@gmail.com',
  'biasol@gmail.com',
] as const;

export function normalizeAdminEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, value: T): void {
  window.localStorage.setItem(key, JSON.stringify(value));
}

export async function loadCityPlaces(cityId: string): Promise<Place[]> {
  if (isFirebaseConfigured && db) {
    const q = query(collection(db, 'places'), where('cityId', '==', cityId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Place);
  }
  const all = readLocalJson<Place[]>(LOCAL_PLACES_KEY, []);
  return all.filter((p) => p.cityId === cityId);
}

export async function savePlace(place: Place): Promise<void> {
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'places', place.id), place);
    return;
  }
  const all = readLocalJson<Place[]>(LOCAL_PLACES_KEY, []);
  const next = all.filter((p) => p.id !== place.id);
  next.unshift(place);
  writeLocalJson(LOCAL_PLACES_KEY, next);
}

export async function deletePlace(placeId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    await deleteDoc(doc(db, 'places', placeId));
    return;
  }
  const all = readLocalJson<Place[]>(LOCAL_PLACES_KEY, []);
  writeLocalJson(
    LOCAL_PLACES_KEY,
    all.filter((p) => p.id !== placeId),
  );
}

export async function loadStreetOverrides(
  cityId: string,
): Promise<Record<string, StreetOverride>> {
  if (isFirebaseConfigured && db) {
    const q = query(
      collection(db, 'street_overrides'),
      where('cityId', '==', cityId),
    );
    const snap = await getDocs(q);
    const map: Record<string, StreetOverride> = {};
    for (const d of snap.docs) {
      const ov = d.data() as StreetOverride;
      map[ov.segmentId] = ov;
    }
    return map;
  }
  const all = readLocalJson<Record<string, StreetOverride>>(
    LOCAL_OVERRIDES_KEY,
    {},
  );
  const filtered: Record<string, StreetOverride> = {};
  for (const [segId, ov] of Object.entries(all)) {
    if (ov.cityId === cityId) {
      filtered[segId] = ov;
    }
  }
  return filtered;
}

export async function saveStreetOverride(ov: StreetOverride): Promise<void> {
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'street_overrides', ov.segmentId), ov);
    return;
  }
  const all = readLocalJson<Record<string, StreetOverride>>(
    LOCAL_OVERRIDES_KEY,
    {},
  );
  all[ov.segmentId] = ov;
  writeLocalJson(LOCAL_OVERRIDES_KEY, all);
}

export async function deleteStreetOverride(segmentId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    await deleteDoc(doc(db, 'street_overrides', segmentId));
    return;
  }
  const all = readLocalJson<Record<string, StreetOverride>>(
    LOCAL_OVERRIDES_KEY,
    {},
  );
  delete all[segmentId];
  writeLocalJson(LOCAL_OVERRIDES_KEY, all);
}

// --- Public Place Submissions (for normal users) ---

export async function submitPlaceContribution(
  submission: PlaceSubmission,
): Promise<void> {
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'place_submissions', submission.id), submission);
    return;
  }
  const all = readLocalJson<PlaceSubmission[]>(LOCAL_SUBMISSIONS_KEY, []);
  all.unshift(submission);
  writeLocalJson(LOCAL_SUBMISSIONS_KEY, all);
}

export async function loadPendingSubmissions(
  cityId: string,
): Promise<PlaceSubmission[]> {
  if (isFirebaseConfigured && db) {
    const q = query(
      collection(db, 'place_submissions'),
      where('cityId', '==', cityId),
      where('status', '==', 'pending'),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PlaceSubmission);
  }
  const all = readLocalJson<PlaceSubmission[]>(LOCAL_SUBMISSIONS_KEY, []);
  return all.filter((s) => s.cityId === cityId && s.status === 'pending');
}

export async function approveSubmission(
  submission: PlaceSubmission,
  approvedPlace: Place,
): Promise<void> {
  await savePlace(approvedPlace);
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'place_submissions', submission.id), {
      ...submission,
      status: 'approved',
    });
    return;
  }
  const all = readLocalJson<PlaceSubmission[]>(LOCAL_SUBMISSIONS_KEY, []);
  writeLocalJson(
    LOCAL_SUBMISSIONS_KEY,
    all.map((s) =>
      s.id === submission.id ? { ...s, status: 'approved' as const } : s,
    ),
  );
}

export async function rejectSubmission(submissionId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    await deleteDoc(doc(db, 'place_submissions', submissionId));
    return;
  }
  const all = readLocalJson<PlaceSubmission[]>(LOCAL_SUBMISSIONS_KEY, []);
  writeLocalJson(
    LOCAL_SUBMISSIONS_KEY,
    all.filter((s) => s.id !== submissionId),
  );
}

// --- Collections & Itineraries ---

export async function loadCityCollections(
  cityId: string,
): Promise<PlaceCollection[]> {
  if (isFirebaseConfigured && db) {
    const q = query(collection(db, 'collections'), where('cityId', '==', cityId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PlaceCollection);
  }
  const all = readLocalJson<PlaceCollection[]>(LOCAL_COLLECTIONS_KEY, []);
  return all.filter((c) => c.cityId === cityId);
}

export async function saveCollection(col: PlaceCollection): Promise<void> {
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'collections', col.id), col);
    return;
  }
  const all = readLocalJson<PlaceCollection[]>(LOCAL_COLLECTIONS_KEY, []);
  const next = all.filter((c) => c.id !== col.id);
  next.unshift(col);
  writeLocalJson(LOCAL_COLLECTIONS_KEY, next);
}

export async function deleteCollection(collectionId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    await deleteDoc(doc(db, 'collections', collectionId));
    return;
  }
  const all = readLocalJson<PlaceCollection[]>(LOCAL_COLLECTIONS_KEY, []);
  writeLocalJson(
    LOCAL_COLLECTIONS_KEY,
    all.filter((c) => c.id !== collectionId),
  );
}

// --- Personal Place Flags (stored locally per device -> 0 Firestore reads/writes) ---

export function loadUserFlags(): UserPlaceFlagsMap {
  return readLocalJson<UserPlaceFlagsMap>(LOCAL_USER_FLAGS_KEY, {});
}

export function toggleUserFlag(
  placeId: string,
  flag: UserPlaceFlagKey,
): UserPlaceFlagsMap {
  const all = loadUserFlags();
  const prev = all[placeId] ?? { updatedAt: new Date().toISOString() };
  const next: UserPlaceFlagsMap = {
    ...all,
    [placeId]: {
      ...prev,
      [flag]: !prev[flag],
      updatedAt: new Date().toISOString(),
    },
  };
  writeLocalJson(LOCAL_USER_FLAGS_KEY, next);
  return next;
}

// --- Firebase Admin Auth & Dynamic Admin Roles ---

export async function checkIsAdminEmail(
  email: string | null | undefined,
): Promise<boolean> {
  if (!isFirebaseConfigured) return true; // Local mode on personal PC
  const norm = normalizeAdminEmail(email);
  if (!norm) return false;
  if (
    BOOTSTRAP_ADMIN_EMAILS.some((boot) => boot === norm)
  ) {
    return true;
  }
  if (db) {
    try {
      const snap = await getDoc(doc(db, 'admins', norm));
      return snap.exists();
    } catch {
      return false;
    }
  }
  const localAdmins = readLocalJson<AdminAccount[]>(LOCAL_ADMINS_KEY, []);
  return localAdmins.some((a) => normalizeAdminEmail(a.email) === norm);
}

export async function loadAdminAccounts(): Promise<AdminAccount[]> {
  const bootstrapList: AdminAccount[] = BOOTSTRAP_ADMIN_EMAILS.map((email) => ({
    email,
    addedByEmail: 'system',
    note: 'Quản trị viên gốc',
    addedAt: '2026-12-08T00:00:00Z',
    isSuperAdmin: true,
  }));

  let dynamicList: AdminAccount[] = [];
  if (isFirebaseConfigured && db) {
    const snap = await getDocs(collection(db, 'admins'));
    dynamicList = snap.docs.map((d) => d.data() as AdminAccount);
  } else {
    dynamicList = readLocalJson<AdminAccount[]>(LOCAL_ADMINS_KEY, []);
  }

  const seen = new Set(bootstrapList.map((a) => a.email));
  const merged = [...bootstrapList];
  for (const item of dynamicList) {
    const norm = normalizeAdminEmail(item.email);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      merged.push({ ...item, email: norm, isSuperAdmin: false });
    }
  }
  return merged;
}

export async function addAdminAccount(
  email: string,
  addedByEmail: string,
  note: string,
): Promise<void> {
  const norm = normalizeAdminEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm)) {
    throw new Error('Địa chỉ Gmail / Email không hợp lệ.');
  }
  if (BOOTSTRAP_ADMIN_EMAILS.some((b) => b === norm)) {
    throw new Error('Tài khoản này đã là Quản trị viên gốc.');
  }

  const record: AdminAccount = {
    email: norm,
    addedByEmail: normalizeAdminEmail(addedByEmail) || 'admin',
    note: note.trim(),
    addedAt: new Date().toISOString(),
  };

  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'admins', norm), record);
    return;
  }

  const all = readLocalJson<AdminAccount[]>(LOCAL_ADMINS_KEY, []);
  const next = all.filter((a) => normalizeAdminEmail(a.email) !== norm);
  next.push(record);
  writeLocalJson(LOCAL_ADMINS_KEY, next);
}

export async function removeAdminAccount(email: string): Promise<void> {
  const norm = normalizeAdminEmail(email);
  if (BOOTSTRAP_ADMIN_EMAILS.some((b) => b === norm)) {
    throw new Error('Không thể xóa tài khoản Quản trị viên gốc.');
  }
  if (isFirebaseConfigured && db) {
    await deleteDoc(doc(db, 'admins', norm));
    return;
  }
  const all = readLocalJson<AdminAccount[]>(LOCAL_ADMINS_KEY, []);
  writeLocalJson(
    LOCAL_ADMINS_KEY,
    all.filter((a) => normalizeAdminEmail(a.email) !== norm),
  );
}

export function subscribeAdminAuth(
  callback: (user: User | null) => void,
): () => void {
  if (!isFirebaseConfigured || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function signInAdminWithEmail(
  email: string,
  password: string,
): Promise<User> {
  if (!auth) throw new Error('Firebase Auth chưa được cấu hình.');
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function signInAdminWithGoogle(): Promise<User> {
  if (!auth) throw new Error('Firebase Auth chưa được cấu hình.');
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutAdmin(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

export function exportBackupJson(
  cityId: string,
  places: Place[],
  overrides: Record<string, StreetOverride>,
  collections: PlaceCollection[] = [],
  submissions: PlaceSubmission[] = [],
): string {
  return JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      cityId,
      places,
      streetOverrides: Object.values(overrides),
      collections,
      submissions,
    },
    null,
    2,
  );
}
