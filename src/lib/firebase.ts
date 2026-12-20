import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

function safeId(raw: string, fallback = 'item'): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return clean || fallback;
}

function safeHexColor(raw: string, fallback = '#e12d84'): string {
  return /^#[0-9a-fA-F]{6}$/.test(String(raw || '').trim())
    ? String(raw).trim()
    : fallback;
}

function safeOrderRef(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);
}

const CLOUD_BINDING_KEY = 'meovv_cloud_bound_discord_id';

export function getCloudBoundDiscordId(): string {
  try {
    return localStorage.getItem(CLOUD_BINDING_KEY) || '';
  } catch {
    return '';
  }
}

export function bindCloudSessionToDiscord(discordId: string): void {
  const clean = String(discordId || '').replace(/[^0-9]/g, '');
  try {
    if (clean) localStorage.setItem(CLOUD_BINDING_KEY, clean);
    else localStorage.removeItem(CLOUD_BINDING_KEY);
  } catch {}
}

export function isCloudSessionMatchingDiscord(discordId?: string | null): boolean {
  const bound = getCloudBoundDiscordId();
  const active = String(discordId || '').replace(/[^0-9]/g, '');
  if (!bound || !active) return false;
  return bound === active;
}

export function subscribeCloudAuth(
  cb: (state: { ready: boolean; user: User | null }) => void
): () => void {
  return onAuthStateChanged(auth, user => {
    cb({ ready: true, user });
  });
}

export async function signInWithGoogleCloud(discordId?: string): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  if (cred.user?.uid && cred.user.emailVerified) {
    if (discordId) bindCloudSessionToDiscord(discordId);
    await syncUserProfile(cred.user, discordId);
  }
  return cred.user;
}

export async function signOutGoogleCloud(): Promise<void> {
  bindCloudSessionToDiscord('');
  await signOut(auth);
}

export async function syncUserProfile(user: User, discordId?: string): Promise<void> {
  if (!user?.uid || !user.emailVerified) return;
  const uid = safeId(user.uid);
  const path = `users/${uid}`;
  const displayName = String(user.displayName || user.email?.split('@')[0] || 'Member').trim().slice(0, 100);
  const email = String(user.email || '').trim().slice(0, 160);
  if (email.length < 3) return;
  const cleanDiscordId = String(discordId || '').replace(/[^0-9]/g, '').slice(0, 24);
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        ownerId: uid,
        displayName: displayName || 'Member',
        email,
        ...(cleanDiscordId ? { discordId: cleanDiscordId } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface CloudSavedOrderReceipt {
  orderRef: string;
  title: string;
  category: 'vip' | 'digital' | 'service' | 'ai' | 'decos' | 'stock';
  price: number;
  status: 'pending_payment' | 'pending_review' | 'paid' | 'delivered' | 'cancelled';
  receiptSecret: string;
  discordUserId?: string;
}

export async function syncSavedOrderToCloud(
  uidInput: string,
  receipt: CloudSavedOrderReceipt
): Promise<void> {
  const uid = safeId(uidInput);
  const orderRef = safeOrderRef(receipt.orderRef);
  if (!uid || orderRef.length < 4) return;
  const path = `users/${uid}/savedOrders/${orderRef}`;
  const rawCat = receipt.category === 'ai' ? 'service' : receipt.category;
  const allowedCategory = (['vip', 'digital', 'service', 'decos', 'stock'].includes(rawCat)
    ? rawCat
    : 'stock') as CloudSavedOrderReceipt['category'];
  const allowedStatus = (['pending_payment', 'pending_review', 'paid', 'delivered', 'cancelled'].includes(
    receipt.status
  )
    ? receipt.status
    : 'pending_payment') as CloudSavedOrderReceipt['status'];
  const cleanSecret = String(receipt.receiptSecret || '').trim().slice(0, 64);
  if (cleanSecret.length < 8) return;
  const cleanDiscord = String(receipt.discordUserId || '').replace(/[^0-9]/g, '').slice(0, 24);

  try {
    await setDoc(doc(db, 'users', uid, 'savedOrders', orderRef), {
      ownerId: uid,
      orderRef,
      title: String(receipt.title || 'รายการสั่งซื้อ').trim().slice(0, 120) || 'รายการสั่งซื้อ',
      category: allowedCategory,
      price: Math.min(100000, Math.max(0, Number(receipt.price) || 0)),
      status: allowedStatus,
      receiptSecret: cleanSecret,
      ...(cleanDiscord ? { discordUserId: cleanDiscord } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudSavedOrders(uidInput: string): Promise<CloudSavedOrderReceipt[]> {
  const uid = safeId(uidInput);
  if (!uid || !auth.currentUser?.uid) return [];
  const path = `users/${uid}/savedOrders`;
  try {
    const q = query(collection(db, 'users', uid, 'savedOrders'), orderBy('updatedAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map(d => {
      const data = d.data();
      return {
        orderRef: String(data.orderRef || d.id),
        title: String(data.title || ''),
        category: data.category || 'stock',
        price: Number(data.price || 0),
        status: data.status || 'pending_payment',
        receiptSecret: String(data.receiptSecret || ''),
        discordUserId: data.discordUserId ? String(data.discordUserId) : ''
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CloudBlueprint {
  id: string;
  name: string;
  themeColor: string;
  catsCount: number;
  rolesCount: number;
  cats: Array<{ name: string; chs: Array<{ name: string; type: 'text' | 'voice'; access: 'public' | 'member' | 'staff'; tag?: string }> }>;
  roles: Array<{ name: string; color: string; perm: 'admin' | 'staff' | 'vip' | 'member' }>;
}

export async function syncBlueprintToCloud(uidInput: string, bp: CloudBlueprint): Promise<string> {
  const uid = safeId(uidInput);
  const bpId = safeId(bp.id || `bp_${Date.now()}`, 'bp_default');
  const path = `users/${uid}/blueprints/${bpId}`;
  const cleanCats = (Array.isArray(bp.cats) ? bp.cats : []).slice(0, 12).map(c => ({
    name: String(c.name || 'หมวดหมู่').slice(0, 60),
    chs: (Array.isArray(c.chs) ? c.chs : []).slice(0, 15).map(ch => ({
      name: String(ch.name || 'general').slice(0, 60),
      type: ch.type === 'voice' ? 'voice' : 'text',
      access: ['public', 'member', 'staff'].includes(ch.access) ? ch.access : 'member',
      ...(ch.tag ? { tag: String(ch.tag).slice(0, 20) } : {})
    }))
  }));
  const cleanRoles = (Array.isArray(bp.roles) ? bp.roles : []).slice(0, 20).map(r => ({
    name: String(r.name || 'Member').slice(0, 50),
    color: safeHexColor(r.color, '#e12d84'),
    perm: ['admin', 'staff', 'vip', 'member'].includes(r.perm) ? r.perm : 'member'
  }));
  try {
    await setDoc(doc(db, 'users', uid, 'blueprints', bpId), {
      ownerId: uid,
      name: String(bp.name || 'โครงสร้างเซิร์ฟ').trim().slice(0, 80) || 'โครงสร้างเซิร์ฟ',
      themeColor: safeHexColor(bp.themeColor, '#e12d84'),
      catsCount: cleanCats.length,
      rolesCount: cleanRoles.length,
      cats: cleanCats,
      roles: cleanRoles,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return bpId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudBlueprints(uidInput: string): Promise<CloudBlueprint[]> {
  const uid = safeId(uidInput);
  if (!uid || !auth.currentUser?.uid) return [];
  const path = `users/${uid}/blueprints`;
  try {
    const q = query(collection(db, 'users', uid, 'blueprints'), orderBy('updatedAt', 'desc'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || 'โครงสร้างเซิร์ฟ'),
        themeColor: safeHexColor(data.themeColor, '#e12d84'),
        catsCount: Number(data.catsCount || 0),
        rolesCount: Number(data.rolesCount || 0),
        cats: Array.isArray(data.cats) ? data.cats : [],
        roles: Array.isArray(data.roles) ? data.roles : []
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCloudBlueprint(uidInput: string, bpId: string): Promise<void> {
  const uid = safeId(uidInput);
  const id = safeId(bpId);
  const path = `users/${uid}/blueprints/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'blueprints', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CloudEmbedDraft {
  id: string;
  title: string;
  accent: string;
  embeds: Array<Record<string, unknown>>;
  buttons: Array<Record<string, unknown>>;
}

export async function syncEmbedDraftToCloud(uidInput: string, draft: CloudEmbedDraft): Promise<string> {
  const uid = safeId(uidInput);
  const draftId = safeId(draft.id || `draft_${Date.now()}`, 'draft_default');
  const path = `users/${uid}/embedDrafts/${draftId}`;
  const cleanEmbeds = (Array.isArray(draft.embeds) ? draft.embeds : []).slice(0, 3);
  const cleanButtons = (Array.isArray(draft.buttons) ? draft.buttons : []).slice(0, 5);
  try {
    await setDoc(doc(db, 'users', uid, 'embedDrafts', draftId), {
      ownerId: uid,
      title: String(draft.title || 'ดราฟต์การ์ดประกาศ').trim().slice(0, 100) || 'ดราฟต์การ์ดประกาศ',
      accent: safeHexColor(draft.accent, '#e12d84'),
      embeds: cleanEmbeds,
      buttons: cleanButtons,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return draftId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudEmbedDrafts(uidInput: string): Promise<CloudEmbedDraft[]> {
  const uid = safeId(uidInput);
  if (!uid || !auth.currentUser?.uid) return [];
  const path = `users/${uid}/embedDrafts`;
  try {
    const q = query(collection(db, 'users', uid, 'embedDrafts'), orderBy('updatedAt', 'desc'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || 'ดราฟต์การ์ด'),
        accent: safeHexColor(data.accent, '#e12d84'),
        embeds: Array.isArray(data.embeds) ? data.embeds : [],
        buttons: Array.isArray(data.buttons) ? data.buttons : []
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCloudEmbedDraft(uidInput: string, draftId: string): Promise<void> {
  const uid = safeId(uidInput);
  const id = safeId(draftId);
  const path = `users/${uid}/embedDrafts/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'embedDrafts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncStoreReviewToCloud(
  uidInput: string,
  review: {
    orderRef: string;
    authorName: string;
    productTitle: string;
    rating: number;
    comment: string;
  }
): Promise<void> {
  const uid = safeId(uidInput);
  const orderRef = safeOrderRef(review.orderRef);
  const reviewId = safeId(`rev_${orderRef}`);
  if (!uid || orderRef.length < 4) return;
  const path = `storeReviews/${reviewId}`;
  try {
    await setDoc(doc(db, 'storeReviews', reviewId), {
      ownerId: uid,
      orderRef,
      authorName: String(review.authorName || 'ผู้ซื้อยืนยันตัวตน').trim().slice(0, 60) || 'ผู้ซื้อยืนยันตัวตน',
      productTitle: String(review.productTitle || 'สินค้าในร้าน').trim().slice(0, 120) || 'สินค้าในร้าน',
      rating: Math.min(5, Math.max(1, Math.round(Number(review.rating) || 5))),
      comment: String(review.comment || '').trim().slice(0, 400),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
