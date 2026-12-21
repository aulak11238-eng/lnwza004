// Firebase โหลดแยกเป็นชิ้นตอนใช้จริงเท่านั้น
// เปิดหน้าร้าน/จัดเซิร์ฟ/แต่งการ์ดเฉย ๆ ไม่ต้องแบกโค้ด auth+firestore ทั้งก้อน
// กดเชื่อมคลาวด์หรือบันทึกขึ้นคลาวด์เมื่อไหร่ ชิ้นที่ต้องใช้ถึงจะโหลดเข้ามา
//
// แต่ละฟังก์ชันหยิบเฉพาะชื่อที่ตัวเองใช้จาก dynamic import (เช่น ฟังก์ชันอ่าน
// หยิบแค่ collection/query/getDocs ไม่หยิบตัวเขียน) ตัว bundler จึงตัดโค้ด
// Firestore/Auth ส่วนที่ไม่มีใครใช้ทิ้งได้ แทนการเก็บ namespace ทั้งโมดูลไว้
// ในตัวแปรซึ่งบังคับให้เก็บทุกฟังก์ชันของ SDK ไว้ในชิ้นที่โหลด
// ที่ cache ไว้มีแค่ instance (app/auth/db) ไม่ใช่ตัวโมดูล
import type { Auth, User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { bindCloudSessionToDiscord } from '../utils/cloudBinding';
import { CloudTimeoutError, withCloudTimeout } from '../utils/cloudDraft';

export {
  bindCloudSessionToDiscord,
  getCloudBoundDiscordId,
  isCloudSessionMatchingDiscord
} from '../utils/cloudBinding';

let appPromise: Promise<import('firebase/app').FirebaseApp> | null = null;
let authPromise: Promise<Auth> | null = null;
let dbPromise: Promise<Firestore> | null = null;

// ผู้ใช้คลาวด์ล่าสุดที่รู้ ไว้แนบข้อมูลตอนรายงานข้อผิดพลาด
let lastKnownUser: User | null = null;

// โหลดพลาด (เน็ตหลุดตอนกดพอดี) ต้องล้าง cache ให้กดลองใหม่ได้
// ไม่ใช่จำ promise ที่พังไว้ตลอดอายุหน้าเว็บ
function loadApp() {
  appPromise ??= import('firebase/app')
    .then(({ initializeApp }) => initializeApp(firebaseConfig))
    .catch(err => {
      appPromise = null;
      throw err;
    });
  return appPromise;
}

function loadAuth(): Promise<Auth> {
  authPromise ??= Promise.all([loadApp(), import('firebase/auth')])
    .then(([app, { getAuth }]) => getAuth(app))
    .catch(err => {
      authPromise = null;
      throw err;
    });
  return authPromise;
}

function loadDb(): Promise<Firestore> {
  dbPromise ??= Promise.all([loadApp(), import('firebase/firestore')])
    .then(([app, { getFirestore }]) => getFirestore(app, firebaseConfig.firestoreDatabaseId))
    .catch(err => {
      dbPromise = null;
      throw err;
    });
  return dbPromise;
}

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
  // หมดเวลาเป็นสาเหตุที่บอกผู้ใช้ตรง ๆ ได้อยู่แล้ว ไม่ห่อเป็น JSON ให้อ่านยาก
  if (error instanceof CloudTimeoutError) throw error;
  const user = lastKnownUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo:
        user?.providerData?.map(provider => ({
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

export function subscribeCloudAuth(
  cb: (state: { ready: boolean; user: User | null }) => void
): () => void {
  let cancelled = false;
  let unsub: (() => void) | null = null;
  void Promise.all([loadAuth(), import('firebase/auth')])
    .then(([auth, { onAuthStateChanged }]) => {
      if (cancelled) return;
      unsub = onAuthStateChanged(auth, user => {
        lastKnownUser = user;
        cb({ ready: true, user });
      });
    })
    .catch(() => {
      if (!cancelled) cb({ ready: true, user: null });
    });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

// ผู้ใช้คลาวด์ปัจจุบัน รอให้ Firebase กู้เซสชันเดิมเสร็จก่อนตอบ
// อ่าน currentUser ทันทีตอนเพิ่งโหลดจะได้ค่าว่างทั้งที่เชื่อมไว้แล้ว
export async function getCurrentCloudUser(): Promise<User | null> {
  const [auth, { onAuthStateChanged }] = await Promise.all([
    loadAuth(),
    import('firebase/auth')
  ]);
  if (auth.currentUser) {
    lastKnownUser = auth.currentUser;
    return auth.currentUser;
  }
  return withCloudTimeout(
    new Promise<User | null>(resolve => {
      const unsub = onAuthStateChanged(auth, user => {
        unsub();
        lastKnownUser = user;
        resolve(user);
      });
    }),
    10000,
    'ตรวจเซสชันคลาวด์'
  ).catch(() => null);
}

export async function signInWithGoogleCloud(discordId?: string): Promise<User> {
  const [auth, { GoogleAuthProvider, signInWithPopup }] = await Promise.all([
    loadAuth(),
    import('firebase/auth')
  ]);
  const cred = await withCloudTimeout(
    signInWithPopup(auth, new GoogleAuthProvider()),
    90000,
    'เชื่อมคลาวด์'
  );
  lastKnownUser = cred.user;
  if (cred.user?.uid && cred.user.emailVerified) {
    if (discordId) bindCloudSessionToDiscord(discordId);
    // ซิงก์โปรไฟล์พลาดไม่ควรทำให้เชื่อมคลาวด์พังทั้งที่ล็อกอินสำเร็จ
    // งานแบบร่างจะบอกสาเหตุของตัวเองถ้าเขียนไม่ได้จริง
    await syncUserProfile(cred.user, discordId).catch(() => {});
  }
  return cred.user;
}

export async function signOutGoogleCloud(): Promise<void> {
  bindCloudSessionToDiscord('');
  lastKnownUser = null;
  const [auth, { signOut }] = await Promise.all([loadAuth(), import('firebase/auth')]);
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
    const [db, { doc, serverTimestamp, setDoc }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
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
    const [db, { doc, serverTimestamp, setDoc }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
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
  if (!uid) return [];
  const auth = await loadAuth();
  if (!auth.currentUser?.uid) return [];
  const path = `users/${uid}/savedOrders`;
  try {
    const [db, { collection, getDocs, limit, orderBy, query }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
    const q = query(
      collection(db, 'users', uid, 'savedOrders'),
      orderBy('updatedAt', 'desc'),
      limit(40)
    );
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
    const [db, { doc, serverTimestamp, setDoc }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
    await withCloudTimeout(setDoc(doc(db, 'users', uid, 'blueprints', bpId), {
      ownerId: uid,
      name: String(bp.name || 'โครงสร้างเซิร์ฟ').trim().slice(0, 80) || 'โครงสร้างเซิร์ฟ',
      themeColor: safeHexColor(bp.themeColor, '#e12d84'),
      catsCount: cleanCats.length,
      rolesCount: cleanRoles.length,
      cats: cleanCats,
      roles: cleanRoles,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }), 15000, 'บันทึกแบบร่างขึ้นคลาวด์');
    return bpId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudBlueprints(uidInput: string): Promise<CloudBlueprint[]> {
  const uid = safeId(uidInput);
  if (!uid) return [];
  const auth = await loadAuth();
  if (!auth.currentUser?.uid) {
    const err = new Error('cloud/not-signed-in') as Error & { code?: string };
    err.code = 'cloud/not-signed-in';
    throw err;
  }
  const path = `users/${uid}/blueprints`;
  try {
    const [db, { collection, getDocs, limit, orderBy, query }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
    const q = query(
      collection(db, 'users', uid, 'blueprints'),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await withCloudTimeout(getDocs(q), 15000, 'โหลดแบบร่างจากคลาวด์');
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
    const [db, { deleteDoc, doc }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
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
    const [db, { doc, serverTimestamp, setDoc }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
    await withCloudTimeout(setDoc(doc(db, 'users', uid, 'embedDrafts', draftId), {
      ownerId: uid,
      title: String(draft.title || 'ดราฟต์การ์ดประกาศ').trim().slice(0, 100) || 'ดราฟต์การ์ดประกาศ',
      accent: safeHexColor(draft.accent, '#e12d84'),
      embeds: cleanEmbeds,
      buttons: cleanButtons,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }), 15000, 'บันทึกแบบการ์ดขึ้นคลาวด์');
    return draftId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudEmbedDrafts(uidInput: string): Promise<CloudEmbedDraft[]> {
  const uid = safeId(uidInput);
  if (!uid) return [];
  const auth = await loadAuth();
  if (!auth.currentUser?.uid) {
    const err = new Error('cloud/not-signed-in') as Error & { code?: string };
    err.code = 'cloud/not-signed-in';
    throw err;
  }
  const path = `users/${uid}/embedDrafts`;
  try {
    const [db, { collection, getDocs, limit, orderBy, query }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
    const q = query(
      collection(db, 'users', uid, 'embedDrafts'),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await withCloudTimeout(getDocs(q), 15000, 'โหลดแบบการ์ดจากคลาวด์');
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
    const [db, { deleteDoc, doc }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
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
    const [db, { doc, serverTimestamp, setDoc }] = await Promise.all([
      loadDb(),
      import('firebase/firestore')
    ]);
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
