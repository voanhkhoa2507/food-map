import {
  collection,
  deleteDoc,
  doc,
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

// --- Firebase Admin Auth ---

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
