export type AppRoute = 'store' | 'ai' | 'builder' | 'studio' | 'bot' | 'invite' | 'admin' | 'guildShop' | 'publicShop' | 'status' | 'activity';

export interface DiscordUser {
  id: string;
  username: string;
  globalName?: string;
  avatarUrl?: string;
}

export interface ManagedGuild {
  id: string;
  name: string;
  iconUrl?: string | null;
  botPresent?: boolean;
  owner?: boolean;
  isOwner?: boolean;
  isAdmin?: boolean;
  canManage?: boolean;
  isMain?: boolean;
  idTail?: string;
  memberKnown?: boolean;
  reasonTh?: string;
  directInviteUrl?: string | null;
}

export interface GuildDiagnostic {
  id: string;
  idTail?: string;
  name: string;
  isMain?: boolean;
  reasonTh: string;
}

export interface AuthStatus {
  ok: boolean;
  configured: boolean;
  hasClientId: boolean;
  oauthCredentialStatus: 'valid' | 'invalid_client' | 'unconfigured' | 'unreachable';
  botIdMatchesClientId: boolean | null;
  appOrigin?: string;
  originMismatch?: boolean;
  redirectUri: string;
  altRedirectUri?: string;
  directInviteUrl: string;
  authenticated: boolean;
  isAdmin?: boolean;
  isOwner?: boolean;
  role?: string;
  permissions?: string[];
  user?: DiscordUser | null;
  guilds?: ManagedGuild[];
  managedGuilds?: ManagedGuild[];
  entitlementGuilds?: ManagedGuild[];
  guildDiagnostics?: GuildDiagnostic[];
  guildsFetchedAt?: number | null;
  lastInstalledGuild?: { id: string; name: string } | null;
}

export interface StockProduct {
  id: string;
  title: string;
  category: string;
  price: number;
  originalPrice?: number;
  effectivePrice?: number;
  flashSalePrice?: number;
  flashSaleEndsAt?: string;
  flashSaleActive?: boolean;
  discountPercent?: number;
  warrantyDays?: number;
  badge: string;
  description: string;
  image: string;
  roleId?: string;
  unlimited: boolean;
  availableCount?: number;
  restockSubscribersCount?: number;
  items?: string[];
}

export interface CartItem {
  productId: string;
  source?: 'stock' | 'decos';
  title: string;
  category: string;
  price: number;
  image: string;
  qty: number;
  maxQty?: number;
}

export interface XmDecosProduct {
  id: string;
  slug?: string;
  skuId?: string;
  name: string;
  nameTh?: string;
  type: string;
  typeLabel?: string;
  collection?: string;
  collectionSlug?: string;
  cost?: number;
  salePrice?: number;
  price?: number;
  image?: string | null;
  motionUrl?: string | null;
  assetUrl?: string;
  thumbUrl?: string;
  description?: string;
  isNew?: boolean;
}

export interface WalletTransaction {
  id: number;
  kind: string;
  amount: number;
  balanceAfter: number;
  ref: string;
  note: string;
  createdAt: string;
}

export interface CouponRecord {
  code: string;
  guildId?: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minSpend: number;
  maxDiscount?: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface OrderItem {
  productId?: string;
  source?: string;
  guildId?: string;
  title: string;
  category?: string;
  price: number;
  roleId?: string;
  durationDays?: number;
  warrantyDays?: number;
}

export interface WebOrder {
  ref: string;
  receiptSecret?: string;
  source?: string;
  title: string;
  category: string;
  guildId?: string;
  items?: OrderItem[];
  price: number;
  fullPrice?: number;
  paymentPlan?: 'full' | 'deposit_50';
  depositPaid?: boolean;
  originalPrice?: number;
  couponCode?: string;
  discountAmount?: number;
  paidAmount: number;
  status: string;
  // สถานะต้นทางของใบจำลอง Discord (awaiting_slip, slip_submitted, ...)
  rawStatus?: string;
  statusTh?: string;
  channel?: string;
  channelTh?: string;
  serviceStatus?: string;
  autoDeliverError?: string;
  giftDiscordId?: string;
  giftMessage?: string;
  referralCode?: string;
  refundedAt?: string;
  slipImageUrl?: string;
  slipRef?: string;
  slipBank?: string;
  slipNote?: string;
  slipAmount?: number;
  deliveredItem?: string | null;
  contact?: string;
  discordUserId?: string;
  note?: string;
  createdAt: string;
  expiresAt?: string;
  // เส้นตายจ่ายใบจริง (แยกจากวันหมดอายุแพ็กใน planInfo)
  paymentDeadlineAt?: string;
  isTest?: boolean;
  testReason?: string;
  // ข้อมูลกลับไปจ่ายใบเดิม เซิร์ฟเวอร์แนบมากับหน้าเช็กออเดอร์
  // เบอร์รับเงินเป็นแบบปิดบางส่วนเสมอ ไม่มีเบอร์เต็มฝั่งลูกค้า
  // ใบนี้เป็นของบัญชี Discord ที่ล็อกอินอยู่จริง ไม่ใช่เปิดด้วยรหัสลับอย่างเดียว
  ownerMatch?: boolean;
  payable?: boolean;
  dueAmount?: number;
  payPath?: string;
  payoutConfigured?: boolean;
  walletPhoneMasked?: string;
  planInfo?: {
    planId: string;
    planName: string;
    memberLabelTh: string;
    state: string;
    stateLabelTh: string;
    startsAt: string | null;
    expiresAt: string | null;
    daysLeft: number;
  } | null;
  // สรุปสิทธิ์หลังซื้อจากเซิร์ฟเวอร์ (lib/entitlementView.js)
  // แพ็ก AI/ชุดใหญ่/งานจัดเซิร์ฟ/การ์ดประกาศ: ได้อะไร เซิร์ฟไหน โทเคนเหลือเท่าไหร่ ไปใช้ตรงไหน
  entitlement?: OrderEntitlement | null;
}

export interface OrderEntitlement {
  state: 'active' | 'unpaid' | 'pending_review' | 'pending_guild' | 'pending_activation' | 'pending_bot_invite' | 'simulated' | 'refunded' | 'cancelled';
  stateLabelTh: string;
  headlineTh: string;
  productIds: string[];
  guildId: string;
  guildName: string;
  missingGuild: boolean;
  botPresent?: boolean | null;
  benefits: { labelTh: string; detailTh: string }[];
  ai: {
    planName: string;
    monthlyTokenLimit: number;
    usedTokens: number | null;
    remainingTokens: number | null;
    maxOutputTokens: number;
    resetAt: string | null;
    matchesPurchase: boolean | null;
  } | null;
  planExpiresAt: string | null;
  planDaysLeft: number | null;
  actions: { labelTh: string; href: string; hintTh: string }[];
  discordCommands: string[];
}

export interface GifAsset {
  id: string;
  name: string;
  label: string;
  hint: string;
  url: string;
  rawPath: string;
  sizeKb: number;
}

export interface BlueprintChannel {
  name: string;
  type: 'text' | 'voice';
  access: 'public' | 'member' | 'staff';
  tag?: 'verify' | 'ticket' | '';
  topic?: string;
}

export interface BlueprintCategory {
  name: string;
  chs: BlueprintChannel[];
}

export interface BlueprintRole {
  name: string;
  color: string;
  perm: 'admin' | 'staff' | 'vip' | 'member';
}

export interface Blueprint {
  themeColor: string;
  cats: BlueprintCategory[];
  roles: BlueprintRole[];
}

export interface RoleShopItem {
  id?: string;
  roleId: string;
  title: string;
  price: number;
  durationDays?: number;
  description: string;
}

export interface AutoModConfig {
  enabled: boolean;
  antiInvite: boolean;
  antiSpam: boolean;
  blockedWords: string[];
  antiRaid: boolean;
  minAccountAgeDays: number;
  antiRaidAction: 'log' | 'kick';
  logChannelId: string;
}

export interface LevelingRoleReward {
  level: number;
  roleId: string;
}

export interface LevelingConfig {
  enabled: boolean;
  xpPerMessage: number;
  cooldownSec: number;
  announceChannelId: string;
  roleRewards: LevelingRoleReward[];
}

export interface GuildSettings {
  guildId: string;
  welcomeEnabled: boolean;
  welcomeChannelId: string;
  welcomeTitle: string;
  welcomeMessage: string;
  welcomeColor: string;
  welcomeImage: string;
  autoRoleId: string;
  ticketCategoryId: string;
  ticketLogChannelId: string;
  staffRoleId: string;
  botNickname: string;
  botRoleColor: string;
  embedColor: string;
  walletPhone: string;
  paymentLogChannelId: string;
  renewalReminderDays?: number;
  roleShopItems: RoleShopItem[];
  automod?: AutoModConfig;
  leveling?: LevelingConfig;
}

export interface StorePublicStats {
  completedOrders: number;
  totalProducts: number;
  guildsConfigured: number;
}

export interface AdminAnalytics {
  totalOrders: number;
  paidCount: number;
  deliveredCount: number;
  pendingCount: number;
  pendingReviewCount: number;
  webRevenue: number;
  couponSavings: number;
  botWalletTotal: number;
  botUsersCount: number;
  xmSuccessCount: number;
  openTicketsCount: number;
  split: { stockOrders: number; decosOrders: number };
  topProducts: { title: string; count: number; revenue: number }[];
  dailySeries: { date: string; label: string; revenue: number; orders: number }[];
}

export interface GuildAnalytics {
  guildId: string;
  totalOrders: number;
  paidOrders: number;
  revenue: number;
  walletOrders?: {
    totalOrders: number;
    paidOrders: number;
    revenue: number;
    pendingOrders: number;
    pendingAmount: number;
    refundedOrders: number;
    refundedAmount: number;
  };
  testOrders?: { totalOrders: number; paidOrders: number; revenue: number };
  openTickets: number;
  closedTickets: number;
  activeGrants: number;
  topRoles: { title: string; count: number; revenue: number }[];
}

export interface GuildShopInfo {
  guildId: string;
  guildName: string;
  iconUrl?: string;
  embedColor: string;
  walletPhone: string;
  roleShopItems: RoleShopItem[];
}

export interface LoyaltyProfile {
  tier: string;
  label: string;
  discountPercent: number;
  totalSpent: number;
  nextTier: string | null;
  nextThreshold: number | null;
  remainingToNext: number;
  progressPercent: number;
}

export interface GuildRoleGrant {
  id: number;
  guildId: string;
  discordUserId: string;
  roleId: string;
  roleTitle: string;
  orderRef: string;
  durationDays: number;
  expiresAt: string;
  revokedAt: string;
  createdAt: string;
}

export interface TicketTranscriptEntry {
  authorTag: string;
  authorId: string;
  isBot: boolean;
  content: string;
  attachments?: string[];
  createdAt: string;
}

export interface TicketRecord {
  id: number;
  guildId: string;
  channelId: string;
  openerId: string;
  openerTag: string;
  topic: string;
  status: string;
  closedBy?: string;
  messageCount?: number;
  transcript?: TicketTranscriptEntry[];
  createdAt: string;
  closedAt: string;
}

export interface WarrantyClaim {
  id: number;
  orderRef: string;
  discordUserId: string;
  productId: string;
  reason: string;
  proofUrl: string;
  status: 'open' | 'replaced' | 'rejected';
  replacementKey: string;
  adminNote: string;
  createdAt: string;
  resolvedAt: string;
}

export interface ReferralProfile {
  discordUserId: string;
  code: string;
  totalInvites: number;
  totalEarned: number;
  createdAt: string;
}

export type ArcadeMode = 'star_catcher' | 'lucky_spin' | 'memory_match' | 'cyber_dash' | 'mystery_chest';

export interface SavedCouponItem {
  code: string;
  label: string;
  source: 'arcade' | 'checkin' | 'promo';
  discountType?: 'percent' | 'fixed';
  discountValue?: number;
  minSpend?: number;
  maxDiscount?: number;
  expiresAt?: string;
  status?: 'active' | 'used' | 'expired' | 'inactive' | 'missing';
  valid?: boolean;
  statusReason?: string;
  createdAt: string;
}

export interface ArcadeConfig {
  enabled: boolean;
  dailyUserLimit: number;
  dailyBudgetThb: number;
  cooldownSeconds: number;
  couponMinSpend: number;
  couponMaxDiscount: number;
  requireLoginForRewards: boolean;
}

export interface AdminArcadePlayEntry {
  id: number;
  discordUserId: string;
  playerLabel: string;
  gameMode: string;
  score: number;
  combo: number;
  rewardType: string;
  rewardValue: number;
  rewardCode: string;
  createdAt: string;
}

export interface ArcadeBanEntry {
  discordUserId: string;
  reason: string;
  bannedBy: string;
  createdAt: string;
}

export interface EconomyConfig {
  checkinEnabled: boolean;
  checkinSchedule: number[];
  referralEnabled: boolean;
  referralRatePercent: number;
  referralMinOrder: number;
  referralMaxPayout: number;
}

export interface ArcadeMission {
  id: string;
  title: string;
  current: number;
  target: number;
  done: boolean;
}

export interface ArcadeRankTier {
  id: string;
  label: string;
  accent: string;
  xp: number;
  nextLabel: string | null;
  nextXp: number | null;
  progressPct: number;
}

export interface PlayerArcadeProfile {
  authenticated: boolean;
  todayPlays: number;
  remainingToday: number;
  dailyUserLimit: number;
  cooldownSeconds: number;
  cooldownRemainingSec: number;
  banned: boolean;
  banReason: string;
  totalPlays: number;
  bestScore: number;
  rank: ArcadeRankTier;
  missions: ArcadeMission[];
  checkedInToday: boolean;
}

export interface AdminArcadeOverview {
  config: ArcadeConfig;
  todayStats: {
    totalPlays: number;
    uniquePlayers: number;
    couponsIssued: number;
    practicePlays: number;
    totalWalletCredited: number;
    budgetRemaining: number;
  };
  gameCouponCount: number;
  recentPlays: AdminArcadePlayEntry[];
  bans?: ArcadeBanEntry[];
}

export interface MinigameReward {
  tier: string;
  rewardType: 'coupon' | 'wallet' | 'xp';
  rewardValue: number;
  walletCredit: number;
  label: string;
  rewardCode?: string;
  walletCredited?: number;
  walletAfter?: number | null;
  remainingToday?: number;
  dailyUserLimit?: number;
  scoreAwarded?: number;
  minSpend?: number;
  maxDiscount?: number;
  needsDiscordLoginForWallet?: boolean;
  practiceOnly?: boolean;
  practiceReason?: string;
  isChanceMode?: boolean;
  spinOutcome?: { sliceIndex: number; label: string } | null;
  chestOutcome?: {
    chosenChestIndex: number;
    chests: {
      id: number;
      tierLabel: string;
      rewardBadge: string;
      score: number;
      combo: number;
      tone: 'gold' | 'pink' | 'sky';
    }[];
  } | null;
}

export interface MinigameLeaderEntry {
  rank: number;
  discordUserId: string;
  label: string;
  bestScore: number;
  bestCombo: number;
  plays: number;
  gameMode?: string;
}

export interface CommunityTemplate {
  id: string;
  kind: 'blueprint' | 'card';
  title: string;
  description: string;
  authorTag: string;
  payload: Record<string, unknown>;
  usesCount: number;
  createdAt: string;
  canDelete?: boolean;
}

export interface ScheduledEmbed {
  id: number;
  guildId: string;
  channelId: string;
  title: string;
  intervalHours: number;
  nextRunAt: string;
  lastSentAt: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
}

export interface GuildXpEntry {
  rank: number;
  discordUserId: string;
  username: string;
  xp: number;
  level: number;
  messages: number;
}

export interface GuildInviteEntry {
  rank: number;
  inviterId: string;
  inviterTag: string;
  totalJoins: number;
  realJoins: number;
  fakeLeaves: number;
}

export interface StaffMember {
  discordUserId: string;
  displayName: string;
  role: 'manager' | 'cashier' | 'support';
  permissions: string[];
  addedBy: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: number;
  actorId: string;
  actorTag: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface AdvertisedCouponTerms {
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minSpend: number;
  maxDiscount: number;
  expiresAt: string;
}

export interface SiteConfig {
  announcement: string;
  announcementUrl: string;
  promoCouponCode: string;
  promoCoupon?: AdvertisedCouponTerms | null;
  eventCoupon?: AdvertisedCouponTerms | null;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  showDecos?: boolean;
  eventActive?: boolean;
  eventTitle?: string;
  eventEndsAt?: string;
  eventCouponCode?: string;
}

export interface ArcadeSeasonConfig {
  title: string;
  firstPrizeLabel: string;
  secondPrizeLabel: string;
  thirdPrizeLabel: string;
}

export interface ArcadeSeasonEntry {
  rank: number;
  label: string;
  isSelf: boolean;
  totalScore: number;
  bestScore: number;
  plays: number;
  prizeLabel: string;
}

export interface ArcadeSeasonData {
  seasonKey: string;
  startedAtIso: string;
  endsAtIso: string;
  config: ArcadeSeasonConfig;
  podium: ArcadeSeasonEntry[];
  leaderboard: ArcadeSeasonEntry[];
  myEntry: ArcadeSeasonEntry | null;
}

export interface CheckinStatus {
  authenticated: boolean;
  enabled?: boolean;
  streak: number;
  totalCheckins: number;
  lastCheckinDate: string;
  claimedToday: boolean;
  nextReward: number;
  nextCycleDay: number;
  schedule: number[];
}

export interface UserRoleGrant {
  id: number;
  guildId: string;
  guildName?: string;
  discordUserId: string;
  roleId: string;
  roleTitle: string;
  orderRef: string;
  durationDays: number;
  expiresAt: string;
  daysLeft: number | null;
  revokedAt: string;
  createdAt: string;
}

export interface GuildAutoReply {
  id: number;
  guildId: string;
  triggerText: string;
  matchMode: 'exact' | 'contains';
  responseText: string;
  useEmbed: boolean;
  createdAt: string;
}

export interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warn' | 'error';
}


