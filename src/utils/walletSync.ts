// ยอดกระเป๋าบนแถบเมนูต้องตรงยอดจริงเสมอ
// ปัญหาเดิม: กดเช็กอินแล้วเรียกโหลดยอดใหม่ แต่คำขอเก่าที่ค้างอยู่ (จากตอนสลับแท็บ
// หรือตัวจับเวลาพื้นหลัง) ตอบกลับทีหลังแล้วเขียนยอดเก่าทับยอดใหม่
// ตัวนี้กันไว้: ผลของคำขอล่าสุดเท่านั้นที่เขียนลงจอได้

export interface WalletSnapshot {
  balance: number;
  walletPhone?: string;
  transactions?: unknown[];
  discordUserId?: string;
}

export type WalletFetcher = () => Promise<WalletSnapshot | null>;

export function createWalletRefresher(
  fetchWallet: WalletFetcher,
  apply: (snapshot: WalletSnapshot) => void
): () => Promise<number | null> {
  let latestSeq = 0;
  return async () => {
    const seq = ++latestSeq;
    let snapshot: WalletSnapshot | null = null;
    try {
      snapshot = await fetchWallet();
    } catch {
      return null;
    }
    // มีคำขอใหม่กว่าเริ่มไปแล้ว ผลชุดนี้เก่า ห้ามเขียนทับ
    if (seq !== latestSeq || !snapshot) return null;
    apply(snapshot);
    return snapshot.balance;
  };
}

// จุดไหนทำธุรกรรมแล้วยอดเปลี่ยนแต่ไม่มีสิทธิ์เรียกโหลดยอดเอง
// ให้ตะโกนบอกกลาง ๆ ไว้ แถบเมนูจะโหลดยอดใหม่ให้
export const WALLET_CHANGED_EVENT = 'meovv:wallet-changed';

export function notifyWalletChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(WALLET_CHANGED_EVENT));
}
