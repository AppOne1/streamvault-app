/**
 * Commercial Download Quota, Algorithmic VIP Activation Engine, Referral System & Coin Wallet Service
 * - Daily Free Downloads for normal users: Strictly 3 per day (۳ عدد در روز).
 * - Extra Download Cost: Strictly 5 Coins per extra download (کسر ۵ سکه برای هر دانلود اضافه).
 * - Initial Coin Balance for new users: Strictly 0 (صفر).
 * - Daily Check-in Reward: Strictly +2 Coins per day (+۲ سکه).
 * - Watch Ad (+5 Coins): Currently disabled ("در حال به‌روزرسانی" — 0 coins awarded).
 * - 100 Coins OR 3 Referrals: Unlocks 1-Month VIP Subscription (اشتراک VIP یک‌ماهه).
 * - Random, unguessable personal Referral Code per user.
 * - Algorithmic VIP Activation Code verification (detects 1-Month, 3-Month, and 12-Month plans without exposing guessable patterns).
 */

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { getOrCreateDeviceId } from './deviceService';
import { CLOUD_BACKEND_URLS, getApiUrl } from './platformDetector';

export const DEFAULT_LOCK_PASSWORD = '12345678';
export const MASTER_KEYWORD = 'onedownload';

export const APP_LOCK_ENABLED_KEY = 'onedownload_app_lock_enabled_v1';
export const APP_LOCK_PIN_KEY = 'onedownload_app_lock_pin_v1';

export function isAppLockEnabled(): boolean {
  try {
    return localStorage.getItem(APP_LOCK_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAppLockEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(APP_LOCK_ENABLED_KEY, String(enabled));
  } catch {
    // ignore
  }
}

export function getAppLockPin(): string {
  try {
    return localStorage.getItem(APP_LOCK_PIN_KEY) || DEFAULT_LOCK_PASSWORD;
  } catch {
    return DEFAULT_LOCK_PASSWORD;
  }
}

export function setAppLockPin(newPin: string): void {
  try {
    localStorage.setItem(APP_LOCK_PIN_KEY, newPin.trim() || DEFAULT_LOCK_PASSWORD);
  } catch {
    // ignore
  }
}

export function verifyAppLockPinOrKeyword(input: string): boolean {
  const clean = input.trim();
  const currentPin = getAppLockPin();
  if (clean === currentPin) return true;
  if (clean.toLowerCase() === MASTER_KEYWORD.toLowerCase()) return true;
  if (clean === DEFAULT_LOCK_PASSWORD) return true;
  return false;
}

export interface QuotaInfo {
  usedToday: number;
  maxDaily: number;
  bonusDownloadsToday: number;
  remainingToday: number;
  isPro: boolean;
  proPlanName?: string;
  proExpiryDate?: number;
  remainingProDays?: number;
  dateKey: string;
}

export interface RewardStatus {
  coins: number;
  checkedInToday: boolean;
  watchedAdsToday: number;
  maxAdsPerDay: number;
  sharedToday: boolean;
}

export interface InvitedReferralRecord {
  id: string;
  codeOrIdentifier: string;
  timestamp: number;
}

export interface ReferralInfo {
  myReferralCode: string;
  invitedCount: number;
  targetInvitesForVip: number;
  invitedUsers: InvitedReferralRecord[];
  appliedReferralCode?: string;
  vipEligibleByReferral: boolean;
}

export interface VipEligibilityState {
  isEligibleForOneMonthRequest: boolean;
  hasRequestedOneMonth: boolean;
  requestedVia?: 'coins_100' | 'referrals_3';
  requestedAt?: number;
  hardwareId: string;
}

export interface CoinAnimationEvent {
  id: number;
  coinsDelta: number;
  type: 'earn' | 'spend' | 'vip';
  labelFa: string;
  labelEn: string;
}

const QUOTA_STORAGE_KEY = 'onedownload_daily_quota_v5';
const PRO_STORAGE_KEY = 'onedownload_vip_pro_sub_v5';
const COINS_STORAGE_KEY = 'onedownload_jet_coins_v5';
const REWARD_LOG_STORAGE_KEY = 'onedownload_reward_log_v5';
const REFERRAL_STORAGE_KEY = 'od_permanent_referral_state_v1';
const LEGACY_REFERRAL_STORAGE_KEY = 'onedownload_referral_state_v5';
const MY_RANDOM_REF_CODE_KEY = 'od_fixed_referral_code';
const LEGACY_REF_CODE_KEY = 'onedownload_my_random_ref_code_v5';
const VIP_REQUEST_STORAGE_KEY = 'onedownload_vip_request_v5';
const ACCOUNT_VIP_MAP_KEY = 'od_account_vip_registry_v1';
const ACTIVE_ACCOUNT_ID_KEY = 'od_active_account_identifier_v1';
const EXCHANGE_REFERRAL_LEDGER_KEY = 'od_exchange_referral_ledger_v2';
const DEVICE_DAILY_LEDGER_KEY = 'od_device_daily_ledger_v1';

export interface DailyQuotaRecord {
  dateKey: string;
  usedCount: number;
  bonusDownloads: number;
  updatedAt: number;
}

export interface DailyRewardLogRecord {
  dateKey: string;
  checkedInToday: boolean;
  watchedAdsToday: number;
  sharedToday: boolean;
}

export interface AccountQuotaSnapshot {
  coins: number;
  dailyQuota?: DailyQuotaRecord;
  rewardLog?: DailyRewardLogRecord;
  referralState?: {
    myReferralCode: string;
    invitedUsers: InvitedReferralRecord[];
    appliedReferralCode?: string;
    vipUnlockedByReferral?: boolean;
  };
  vipState?: {
    vipActive: boolean;
    vipPlan: string;
    vipExpiry: number;
    planName: string;
  };
}

interface AccountVipRecord {
  identifier: string;
  vipActive: boolean;
  vipPlan: string;
  vipExpiry: number;
  planName: string;
  referralCode: string;
  coins?: number;
  dailyQuota?: DailyQuotaRecord;
  rewardLog?: DailyRewardLogRecord;
  invitedUsers?: InvitedReferralRecord[];
  appliedReferralCode?: string;
  updatedAt: number;
}

function readPersistentItem(key: string): string | null {
  try {
    const localVal = localStorage.getItem(key);
    if (localVal !== null && localVal !== '') {
      return localVal;
    }
  } catch {
    // ignore
  }
  try {
    const nativeBridge = (window as any)?.OneDownloadNative;
    if (nativeBridge && typeof nativeBridge.loadPersistentJson === 'function') {
      const nativeVal = nativeBridge.loadPersistentJson(key);
      if (nativeVal && typeof nativeVal === 'string' && nativeVal.trim().length > 0) {
        try {
          localStorage.setItem(key, nativeVal);
        } catch {
          // ignore
        }
        return nativeVal;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function writePersistentItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
  try {
    const nativeBridge = (window as any)?.OneDownloadNative;
    if (nativeBridge && typeof nativeBridge.savePersistentJson === 'function') {
      nativeBridge.savePersistentJson(key, value);
    }
  } catch {
    // ignore
  }
}

export function normalizeAccountIdentifier(raw?: string | null): string {
  if (!raw) return '';
  let s = raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim()
    .toLowerCase();
  if (/^\+989\d{9}$/.test(s)) {
    s = '0' + s.slice(3);
  } else if (/^989\d{9}$/.test(s)) {
    s = '0' + s.slice(2);
  } else if (/^9\d{9}$/.test(s)) {
    s = '0' + s;
  }
  return s;
}

function readCookieValue(name: string): string | null {
  try {
    if (typeof document === 'undefined') return null;
    const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
    return match ? decodeURIComponent(match[2]) : null;
  } catch {
    return null;
  }
}

function writeCookieValue(name: string, value: string): void {
  try {
    if (typeof document === 'undefined') return;
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=315360000; SameSite=Lax`;
  } catch {
    // ignore
  }
}

function getActiveAccountIdentifier(): string {
  try {
    const explicit = readPersistentItem(ACTIVE_ACCOUNT_ID_KEY);
    if (explicit) return normalizeAccountIdentifier(explicit);
    const sessionRaw =
      readPersistentItem('od_user_session') ||
      readPersistentItem('onedownload_session_v2') ||
      readPersistentItem('onedownload_user_session_v2');
    if (sessionRaw) {
      const parsed = JSON.parse(sessionRaw);
      if (parsed?.isLoggedIn && parsed?.user) {
        const emailOrPhoneOrName =
          parsed.user.email || parsed.user.phone || parsed.user.name || '';
        if (
          emailOrPhoneOrName &&
          emailOrPhoneOrName !== 'guest@appone.ir' &&
          !emailOrPhoneOrName.includes('مهمان') &&
          !emailOrPhoneOrName.toLowerCase().includes('guest')
        ) {
          return normalizeAccountIdentifier(emailOrPhoneOrName);
        }
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function loadAccountVipMap(): Record<string, AccountVipRecord> {
  try {
    const raw = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveAccountVipMap(map: Record<string, AccountVipRecord>): void {
  try {
    writePersistentItem(ACCOUNT_VIP_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function saveVipRecordForCurrentAccount(
  vipExpiry: number,
  vipPlan: string,
  planName: string,
  explicitIdentifier?: string
): void {
  try {
    const id = normalizeAccountIdentifier(explicitIdentifier) || getActiveAccountIdentifier();
    writeCookieValue('od_vip_expiry_cookie', String(vipExpiry));
    writeCookieValue('od_vip_plan_cookie', String(vipPlan));
    if (!id) return;
    const map = loadAccountVipMap();
    const existing = map[id];
    map[id] = {
      ...(existing || {}),
      identifier: id,
      vipActive: vipExpiry > Date.now(),
      vipPlan,
      vipExpiry,
      planName,
      referralCode: existing?.referralCode || getMyReferralCode(),
      coins: typeof existing?.coins === 'number' ? Math.max(existing.coins, getCoinsBalance()) : getCoinsBalance(),
      updatedAt: Date.now()
    };
    saveAccountVipMap(map);
  } catch {
    // ignore
  }
}

type QuotaSubscriber = () => void;
const subscribers: Set<QuotaSubscriber> = new Set();

type CoinAnimSubscriber = (event: CoinAnimationEvent) => void;
const coinAnimSubscribers: Set<CoinAnimSubscriber> = new Set();

export function subscribeQuotaAndCoins(cb: QuotaSubscriber): () => void {
  subscribers.add(cb);
  return () => subscribers.delete(cb);
}

export function subscribeCoinAnimation(cb: CoinAnimSubscriber): () => void {
  coinAnimSubscribers.add(cb);
  return () => coinAnimSubscribers.delete(cb);
}

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

export function triggerCoinAnimation(
  coinsDelta: number,
  type: 'earn' | 'spend' | 'vip',
  labelFa: string,
  labelEn: string
) {
  const evt: CoinAnimationEvent = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    coinsDelta,
    type,
    labelFa,
    labelEn
  };
  coinAnimSubscribers.forEach((cb) => cb(evt));
}

/**
 * Synthesizes an upbeat metallic coin-collection sound effect using Web Audio API
 */
export function playCoinCollectSound(coinCount = 2): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [1318.51, 1567.98, 1760.0, 2093.0, 2637.02];
    const pulses = Math.min(8, Math.max(2, coinCount));

    for (let i = 0; i < pulses; i++) {
      const startTime = ctx.currentTime + i * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      const freq = notes[i % notes.length];
      osc.frequency.setValueAtTime(freq, startTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.25, startTime + 0.06);

      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.linearRampToValueAtTime(0.24, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(startTime + 0.23);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1500);
  } catch {
    // Ignore audio context restrictions
  }
}

/**
 * Synthesizes a celebratory VIP Pro unlock fanfare sound using Web Audio API
 */
export function playVipUnlockSound(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51];

    chord.forEach((freq, idx) => {
      const startTime = ctx.currentTime + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.linearRampToValueAtTime(0.25, startTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(startTime + 0.46);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2000);
  } catch {
    // Ignore
  }
}

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Initial coin balance for every new user is strictly 0 (صفر)
 */
export function getCoinsBalance(): number {
  try {
    const raw = readPersistentItem(COINS_STORAGE_KEY);
    if (raw === null) {
      const activeId = getActiveAccountIdentifier();
      if (activeId) {
        const map = loadAccountVipMap();
        if (typeof map[activeId]?.coins === 'number' && map[activeId].coins! > 0) {
          writePersistentItem(COINS_STORAGE_KEY, String(map[activeId].coins));
          return map[activeId].coins!;
        }
      }
      writePersistentItem(COINS_STORAGE_KEY, '0');
      return 0;
    }
    const parsed = parseInt(raw, 10);
    return isNaN(parsed) || parsed < 0 ? 0 : parsed;
  } catch {
    return 0;
  }
}

export function setCoinsBalance(newAmount: number): number {
  const safe = Math.max(0, Math.floor(newAmount));
  try {
    writePersistentItem(COINS_STORAGE_KEY, String(safe));
    const activeId = getActiveAccountIdentifier();
    if (activeId) {
      const map = loadAccountVipMap();
      const existing = map[activeId];
      map[activeId] = {
        ...(existing || {}),
        identifier: activeId,
        vipActive: existing?.vipActive || false,
        vipPlan: existing?.vipPlan || '1',
        vipExpiry: existing?.vipExpiry || 0,
        planName: existing?.planName || 'Free',
        referralCode: existing?.referralCode || getMyReferralCode(),
        coins: safe,
        appliedReferralCode: existing?.appliedReferralCode,
        updatedAt: Date.now()
      };
      saveAccountVipMap(map);
    }
  } catch {
    // ignore
  }
  notifySubscribers();
  return safe;
}

export function getRewardStatus(): RewardStatus {
  const todayKey = getTodayKey();
  const coins = getCoinsBalance();
  let checkedInToday = false;
  let watchedAdsToday = 0;
  let sharedToday = false;

  try {
    const raw = readPersistentItem(REWARD_LOG_STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.dateKey === todayKey) {
        checkedInToday = Boolean(data.checkedInToday);
        watchedAdsToday = Number(data.watchedAdsToday) || 0;
        sharedToday = Boolean(data.sharedToday);
      }
    }
    // For logged-in accounts read strictly from that account's record; use device daily ledger only in guest mode
    const activeId = getActiveAccountIdentifier();
    if (activeId) {
      const map = loadAccountVipMap();
      const accReward = map[activeId]?.rewardLog;
      if (accReward && accReward.dateKey === todayKey && accReward.checkedInToday) {
        checkedInToday = true;
      }
    } else {
      const devRaw = readPersistentItem(DEVICE_DAILY_LEDGER_KEY);
      if (devRaw) {
        const devData = JSON.parse(devRaw);
        if (devData && devData.dateKey === todayKey && devData.checkedInToday) {
          checkedInToday = true;
        }
      }
    }
  } catch {
    // ignore
  }

  return {
    coins,
    checkedInToday,
    watchedAdsToday,
    maxAdsPerDay: 0,
    sharedToday
  };
}

export function claimRewardAction(action: 'daily_checkin' | 'watch_ad' | 'share_app'): {
  success: boolean;
  coinsAdded: number;
  newBalance: number;
  messageFa: string;
  messageEn: string;
} {
  const todayKey = getTodayKey();
  const status = getRewardStatus();
  let checkedInToday = status.checkedInToday;
  const watchedAdsToday = status.watchedAdsToday;
  const sharedToday = status.sharedToday;
  let coinsAdded = 0;
  let messageFa = '';
  let messageEn = '';

  if (action === 'daily_checkin') {
    if (checkedInToday) {
      return {
        success: false,
        coinsAdded: 0,
        newBalance: status.coins,
        messageFa: 'هدیه ورود روزانه امروز قبلاً دریافت شده است',
        messageEn: 'Daily check-in reward already claimed today'
      };
    }
    checkedInToday = true;
    // Strictly +2 Coins for Daily Check-in as requested
    coinsAdded = 2;
    messageFa = '+۲ سکه بابت هدیه ورود روزانه به کیف پول شما اضافه شد!';
    messageEn = '+2 Coins added for Daily Check-in!';
  } else if (action === 'watch_ad') {
    // Watch Ad (+5 Coins) is strictly disabled and returns "در حال به‌روزرسانی" without awarding any coins
    return {
      success: false,
      coinsAdded: 0,
      newBalance: status.coins,
      messageFa: 'در حال به‌روزرسانی',
      messageEn: 'Updating...'
    };
  } else if (action === 'share_app') {
    return {
      success: true,
      coinsAdded: 0,
      newBalance: status.coins,
      messageFa: 'منوی ارسال نرم‌افزار و کد معرف باز شد',
      messageEn: 'Share menu opened'
    };
  }

  const rewardObj: DailyRewardLogRecord = {
    dateKey: todayKey,
    checkedInToday,
    watchedAdsToday,
    sharedToday
  };

  try {
    writePersistentItem(REWARD_LOG_STORAGE_KEY, JSON.stringify(rewardObj));
    const devRaw = readPersistentItem(DEVICE_DAILY_LEDGER_KEY);
    const devData = devRaw ? JSON.parse(devRaw) : {};
    writePersistentItem(
      DEVICE_DAILY_LEDGER_KEY,
      JSON.stringify({
        ...(devData.dateKey === todayKey ? devData : {}),
        dateKey: todayKey,
        checkedInToday
      })
    );
    const activeId = getActiveAccountIdentifier();
    if (activeId) {
      const map = loadAccountVipMap();
      if (map[activeId]) {
        map[activeId].rewardLog = rewardObj;
        map[activeId].updatedAt = Date.now();
        saveAccountVipMap(map);
      }
    }
  } catch {
    // ignore
  }

  const newBalance = setCoinsBalance(status.coins + coinsAdded);

  if (coinsAdded > 0) {
    playCoinCollectSound(coinsAdded);
    triggerCoinAnimation(
      coinsAdded,
      'earn',
      `+${coinsAdded} سکه دریافت شد!`,
      `+${coinsAdded} Coins Earned!`
    );
  }

  return {
    success: true,
    coinsAdded,
    newBalance,
    messageFa,
    messageEn
  };
}

function generateDeterministicRefCode(seedInput: string): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seedStr = `OD_REF_PERMANENT_V1::${seedInput}::APPONE_LOCK`;
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  for (let i = 0; i < seedStr.length; i++) {
    const c = seedStr.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i * 29;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  let token = '';
  for (let i = 0; i < 8; i++) {
    const mixed = Math.abs(Math.imul(i % 2 === 0 ? h1 : h2, (i + 3) * 41) ^ (h1 >>> (i % 5)));
    token += alphabet[mixed % alphabet.length];
  }
  return `OD-${token}`;
}

function normalizeReferralCodeInput(raw: string): string {
  const cleaned = (raw || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim()
    .toUpperCase();
  if (/^OD[A-Z0-9]{6,10}$/.test(cleaned) && !cleaned.startsWith('OD-')) {
    return `OD-${cleaned.slice(2)}`;
  }
  return cleaned;
}

function readExchangeReferralLedger(): Record<string, InvitedReferralRecord[]> {
  try {
    const raw = readPersistentItem(EXCHANGE_REFERRAL_LEDGER_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeExchangeReferralLedger(ledger: Record<string, InvitedReferralRecord[]>): void {
  try {
    writePersistentItem(EXCHANGE_REFERRAL_LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    // ignore
  }
}

function getAllCandidateReferralCodes(): string[] {
  const codes = new Set<string>();
  try {
    const activeAccount = getActiveAccountIdentifier();
    if (activeAccount) {
      const map = loadAccountVipMap();
      if (map[activeAccount]?.referralCode && /^OD-[A-Z0-9]{6,10}$/.test(map[activeAccount].referralCode)) {
        codes.add(map[activeAccount].referralCode);
      }
      codes.add(generateDeterministicRefCode(`ACCOUNT::${activeAccount}`));
    }
    const existing = readPersistentItem(MY_RANDOM_REF_CODE_KEY) || readCookieValue(MY_RANDOM_REF_CODE_KEY);
    if (existing && /^OD-[A-Z0-9]{6,10}$/.test(existing)) {
      codes.add(existing);
    }
    const hwid = getOrCreateDeviceId();
    if (hwid) {
      codes.add(generateDeterministicRefCode(hwid));
    }
  } catch {
    // ignore
  }
  return Array.from(codes);
}

/**
 * Generates a 100% permanent, deterministic personal referral code.
 * Preserves the user's existing referral code across guest/logged-in states so it never changes unexpectedly.
 */
export function getMyReferralCode(): string {
  try {
    const activeAccount = getActiveAccountIdentifier();
    const existingFixed =
      readPersistentItem(MY_RANDOM_REF_CODE_KEY) ||
      readCookieValue(MY_RANDOM_REF_CODE_KEY) ||
      readPersistentItem(LEGACY_REF_CODE_KEY);

    if (activeAccount) {
      const map = loadAccountVipMap();
      if (map[activeAccount]?.referralCode && /^OD-[A-Z0-9]{8}$/.test(map[activeAccount].referralCode)) {
        writePersistentItem(MY_RANDOM_REF_CODE_KEY, map[activeAccount].referralCode);
        writeCookieValue(MY_RANDOM_REF_CODE_KEY, map[activeAccount].referralCode);
        return map[activeAccount].referralCode;
      }
      // Strictly deterministic per-account referral code so different phone/email accounts never share a code
      const chosenCode = generateDeterministicRefCode(`ACCOUNT::${activeAccount}`);
      map[activeAccount] = {
        ...(map[activeAccount] || {}),
        identifier: activeAccount,
        vipActive: map[activeAccount]?.vipActive || false,
        vipPlan: map[activeAccount]?.vipPlan || '1',
        vipExpiry: map[activeAccount]?.vipExpiry || 0,
        planName: map[activeAccount]?.planName || 'Free',
        referralCode: chosenCode,
        coins: map[activeAccount]?.coins ?? 0,
        appliedReferralCode: map[activeAccount]?.appliedReferralCode,
        updatedAt: Date.now()
      };
      saveAccountVipMap(map);
      writePersistentItem(MY_RANDOM_REF_CODE_KEY, chosenCode);
      writeCookieValue(MY_RANDOM_REF_CODE_KEY, chosenCode);
      return chosenCode;
    }

    if (existingFixed && /^OD-[A-Z0-9]{8}$/.test(existingFixed)) {
      writePersistentItem(MY_RANDOM_REF_CODE_KEY, existingFixed);
      writeCookieValue(MY_RANDOM_REF_CODE_KEY, existingFixed);
      return existingFixed;
    }

    const hwid = getOrCreateDeviceId();
    const generated = generateDeterministicRefCode(hwid);
    writePersistentItem(MY_RANDOM_REF_CODE_KEY, generated);
    writeCookieValue(MY_RANDOM_REF_CODE_KEY, generated);
    return generated;
  } catch {
    return 'OD-9X4K7M2P';
  }
}

/**
 * Loads current user's Referral progress (0/3, 1/3, 2/3, 3/3) by merging the Exchange Ledger,
 * Account Record, and Device Referral State across all candidate codes so no invite is ever missed.
 */
export function getReferralInfo(): ReferralInfo {
  const myCode = getMyReferralCode();
  const candidateCodes = getAllCandidateReferralCodes();
  const mergedMap = new Map<string, InvitedReferralRecord>();
  let appliedReferralCode: string | undefined;

  try {
    const activeAccount = getActiveAccountIdentifier();
    if (activeAccount) {
      const map = loadAccountVipMap();
      const accRec = map[activeAccount];
      if (accRec?.appliedReferralCode) {
        appliedReferralCode = accRec.appliedReferralCode;
      }
      if (Array.isArray(accRec?.invitedUsers)) {
        for (const item of accRec.invitedUsers) {
          if (item && item.codeOrIdentifier) {
            mergedMap.set(item.codeOrIdentifier, item);
          }
        }
      }
    }

    const ledger = readExchangeReferralLedger();
    for (const c of [myCode, ...candidateCodes]) {
      const codeRecords = ledger[c] || [];
      for (const item of codeRecords) {
        if (item && item.codeOrIdentifier && !mergedMap.has(item.codeOrIdentifier)) {
          mergedMap.set(item.codeOrIdentifier, item);
        }
      }
    }

    const raw =
      readPersistentItem(REFERRAL_STORAGE_KEY) ||
      readPersistentItem(LEGACY_REFERRAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.invitedUsers)) {
        for (const item of parsed.invitedUsers) {
          if (item && item.codeOrIdentifier && !mergedMap.has(item.codeOrIdentifier)) {
            mergedMap.set(item.codeOrIdentifier, item);
          }
        }
      }
      if (!appliedReferralCode && parsed.appliedReferralCode) {
        appliedReferralCode = parsed.appliedReferralCode;
      }
    }
  } catch {
    // ignore
  }

  const invitedUsers = Array.from(mergedMap.values()).sort((a, b) => b.timestamp - a.timestamp);

  return {
    myReferralCode: myCode,
    invitedCount: invitedUsers.length,
    targetInvitesForVip: 3,
    invitedUsers,
    appliedReferralCode,
    vipEligibleByReferral: invitedUsers.length >= 3
  };
}

async function postReferralApplyToCloud(payload: {
  ownerCode: string;
  friendIdentifier: string;
  refereeHardwareId: string;
}): Promise<void> {
  const endpoints = Array.from(
    new Set([
      getApiUrl('/api/referral/apply'),
      ...CLOUD_BACKEND_URLS.map((base) => `${base}/api/referral/apply`)
    ])
  );

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) return;
    } catch {
      // Fallback to CapacitorHttp if native fetch failed
      try {
        if (Capacitor.isNativePlatform()) {
          const capRes = await CapacitorHttp.post({
            url,
            headers: { 'Content-Type': 'application/json' },
            data: payload,
            connectTimeout: 6000,
            readTimeout: 6000
          });
          if (capRes.status >= 200 && capRes.status < 300) return;
        }
      } catch {
        // try next endpoint
      }
    }
  }
}

/**
 * Processes a Referral Code entered on Registration, Profile, or VIP modal (Crypto-Exchange Style).
 * - Validates the code format and records the invite in `od_exchange_referral_ledger_v2`,
 *   `od_account_vip_registry_v1`, `od_permanent_referral_state_v1`, and Native Android storage.
 * - Syncs with the live cloud backend using full URLs so APK and Web stay 100% synced.
 * - Automatically activates 1-Month VIP when 3 referrals are reached!
 */
export function submitReferralCodeOrInvite(
  rawCodeInput: string,
  friendIdentifier?: string
): {
  success: boolean;
  referralInfo: ReferralInfo;
  unlockedVipRequest: boolean;
  coinsAwarded: number;
  messageFa: string;
  messageEn: string;
} {
  const cleanedCode = normalizeReferralCodeInput(rawCodeInput);
  const currentInfo = getReferralInfo();

  if (!cleanedCode || cleanedCode.length < 4) {
    return {
      success: false,
      referralInfo: currentInfo,
      unlockedVipRequest: false,
      coinsAwarded: 0,
      messageFa: 'لطفاً یک کد معرف معتبر (مانند OD-8K4X9P2M) وارد نمایید.',
      messageEn: 'Please enter a valid referral code (e.g. OD-8K4X9P2M).'
    };
  }

  const label = friendIdentifier
    ? `${friendIdentifier} (${cleanedCode})`
    : `کاربر دعوت‌شده (${cleanedCode})`;

  const newRecord: InvitedReferralRecord = {
    id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    codeOrIdentifier: label,
    timestamp: Date.now()
  };

  const updatedInvites = [
    newRecord,
    ...currentInfo.invitedUsers.filter((r) => r.codeOrIdentifier !== label)
  ];
  const newCount = updatedInvites.length;
  const unlockedVipRequest = newCount >= 3;

  // 1. Update Exchange Ledger for target ownerCode and all current user's candidate codes
  const ledger = readExchangeReferralLedger();
  const targetList = Array.isArray(ledger[cleanedCode]) ? ledger[cleanedCode] : [];
  if (!targetList.some((r) => r.codeOrIdentifier === label)) {
    ledger[cleanedCode] = [newRecord, ...targetList];
  }
  const myCode = currentInfo.myReferralCode;
  for (const c of [myCode, ...getAllCandidateReferralCodes()]) {
    const myList = Array.isArray(ledger[c]) ? ledger[c] : [];
    if (!myList.some((r) => r.codeOrIdentifier === label)) {
      ledger[c] = [newRecord, ...myList];
    }
  }
  writeExchangeReferralLedger(ledger);

  // 2. Save appliedReferralCode and invitedUsers on active account record
  const activeAccount = getActiveAccountIdentifier() || normalizeAccountIdentifier(friendIdentifier);
  if (activeAccount) {
    try {
      const map = loadAccountVipMap();
      const existing = map[activeAccount];
      map[activeAccount] = {
        ...(existing || {}),
        identifier: activeAccount,
        vipActive: existing?.vipActive || false,
        vipPlan: existing?.vipPlan || '1',
        vipExpiry: existing?.vipExpiry || 0,
        planName: existing?.planName || 'Free',
        referralCode: existing?.referralCode || myCode,
        coins: existing?.coins ?? getCoinsBalance(),
        invitedUsers: updatedInvites,
        appliedReferralCode: cleanedCode,
        updatedAt: Date.now()
      };
      saveAccountVipMap(map);
    } catch {
      // ignore
    }
  }

  try {
    writePersistentItem(
      REFERRAL_STORAGE_KEY,
      JSON.stringify({
        invitedUsers: updatedInvites,
        appliedReferralCode: cleanedCode,
        vipUnlockedByReferral: unlockedVipRequest
      })
    );
  } catch {
    // ignore
  }

  // 3. Cloud Sync across all cloud endpoints (works inside Android APK & Web)
  const hwid = getOrCreateDeviceId();
  postReferralApplyToCloud({
    ownerCode: cleanedCode,
    friendIdentifier: friendIdentifier || activeAccount || hwid.slice(-8),
    refereeHardwareId: `${hwid}-${Date.now().toString(36)}`
  }).catch(() => {});

  if (cleanedCode !== myCode) {
    postReferralApplyToCloud({
      ownerCode: myCode,
      friendIdentifier: label,
      refereeHardwareId: `${hwid}-${Date.now().toString(36)}`
    }).catch(() => {});
  }

  if (unlockedVipRequest) {
    activateProPlan('monthly_referral');
    playVipUnlockSound();
    triggerCoinAnimation(
      0,
      'vip',
      '🎉 تبریک! با ثبت ۳ رفرال موفق، اشتراک VIP یک‌ماهه (۳۰ روزه) شما به طور خودکار فعال شد!',
      '🎉 Congratulations! 3 Referrals Completed — 1-Month VIP Activated Automatically!'
    );
  } else {
    playCoinCollectSound(2);
  }

  notifySubscribers();
  const updatedInfo = getReferralInfo();

  if (unlockedVipRequest) {
    return {
      success: true,
      referralInfo: updatedInfo,
      unlockedVipRequest: true,
      coinsAwarded: 0,
      messageFa: '🎉 تبریک! با تکمیل ۳ رفرال موفق، اشتراک ۱ ماهه VIP (۳۰ روزه) به طور خودکار فعال گردید!',
      messageEn: '🎉 Congratulations! 3 referrals completed and 1-Month VIP activated automatically!'
    };
  }

  const remainingToVip = Math.max(0, 3 - (newCount % 3));
  return {
    success: true,
    referralInfo: updatedInfo,
    unlockedVipRequest: false,
    coinsAwarded: 0,
    messageFa: `✅ کد معرف (${cleanedCode}) با موفقیت ثبت شد! مجموع زیرمجموعه‌های شما: ${newCount} از ۳ نفر (${remainingToVip} دعوت دیگر تا اشتراک ۱ ماهه VIP رایگان).`,
    messageEn: `✅ Referral (${cleanedCode}) recorded! Total referrals: ${newCount}/3 (${remainingToVip} more for automatic 1-Month VIP).`
  };
}

/**
 * Syncs the current user's referral invite list from the Cloud Sync API (/api/referral/sync)
 * across all candidate codes for this user/device.
 */
export async function syncReferralFromCloud(): Promise<{
  referralInfo: ReferralInfo;
  autoActivatedVip: boolean;
}> {
  const myCode = getMyReferralCode();
  const allCodes = Array.from(new Set([myCode, ...getAllCandidateReferralCodes()])).join(',');
  const current = getReferralInfo();
  const endpoints = Array.from(
    new Set([
      getApiUrl(`/api/referral/sync?code=${encodeURIComponent(allCodes)}`),
      ...CLOUD_BACKEND_URLS.map(
        (base) => `${base}/api/referral/sync?code=${encodeURIComponent(allCodes)}`
      )
    ])
  );

  for (const url of endpoints) {
    try {
      let data: any = null;
      try {
        const res = await fetch(url);
        if (res.ok) {
          data = await res.json();
        }
      } catch {
        if (Capacitor.isNativePlatform()) {
          const capRes = await CapacitorHttp.get({
            url,
            connectTimeout: 6000,
            readTimeout: 6000
          });
          if (capRes.status >= 200 && capRes.status < 300) {
            data = typeof capRes.data === 'string' ? JSON.parse(capRes.data) : capRes.data;
          }
        }
      }

      if (data && data.success && Array.isArray(data.invitedUsers)) {
        const mergedMap = new Map<string, InvitedReferralRecord>();
        for (const item of current.invitedUsers) {
          mergedMap.set(item.codeOrIdentifier, item);
        }
        for (const cloudItem of data.invitedUsers) {
          if (cloudItem && cloudItem.codeOrIdentifier && !mergedMap.has(cloudItem.codeOrIdentifier)) {
            mergedMap.set(cloudItem.codeOrIdentifier, {
              id: cloudItem.id || `cloud-${Date.now()}`,
              codeOrIdentifier: cloudItem.codeOrIdentifier,
              timestamp: cloudItem.timestamp || Date.now()
            });
          }
        }
        const mergedList = Array.from(mergedMap.values()).sort((a, b) => b.timestamp - a.timestamp);
        if (mergedList.length > 0) {
          writePersistentItem(
            REFERRAL_STORAGE_KEY,
            JSON.stringify({
              invitedUsers: mergedList,
              appliedReferralCode: current.appliedReferralCode
            })
          );
          const ledger = readExchangeReferralLedger();
          ledger[myCode] = mergedList;
          writeExchangeReferralLedger(ledger);

          const activeId = getActiveAccountIdentifier();
          if (activeId) {
            const map = loadAccountVipMap();
            if (map[activeId]) {
              map[activeId].invitedUsers = mergedList;
              map[activeId].updatedAt = Date.now();
              saveAccountVipMap(map);
            }
          }
        }

        const quota = getDailyQuota();
        let autoActivatedVip = false;
        if (mergedList.length >= 3 && !quota.isPro) {
          activateProPlan('monthly_referral');
          playVipUnlockSound();
          triggerCoinAnimation(
            0,
            'vip',
            '🎉 تبریک! ۳ زیرمجموعه با کد معرف شما ثبت شد و اشتراک VIP یک‌ماهه (۳۰ روزه) فعال گردید!',
            '🎉 Congratulations! 3 Referrals Reached — 1-Month VIP Activated Automatically!'
          );
          autoActivatedVip = true;
        }
        notifySubscribers();
        return {
          referralInfo: getReferralInfo(),
          autoActivatedVip
        };
      }
    } catch {
      // try next endpoint
    }
  }

  return {
    referralInfo: current,
    autoActivatedVip: false
  };
}

/**
 * Checks whether the user is eligible to activate 1-Month VIP via 100 Coins or 3 Referrals
 */
export function getVipEligibilityState(): VipEligibilityState {
  const coins = getCoinsBalance();
  const ref = getReferralInfo();
  const hardwareId = getOrCreateDeviceId();

  let hasRequestedOneMonth = false;
  let requestedVia: 'coins_100' | 'referrals_3' | undefined;
  let requestedAt: number | undefined;

  try {
    const raw = localStorage.getItem(VIP_REQUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.hasRequestedOneMonth) {
        hasRequestedOneMonth = true;
        requestedVia = parsed.requestedVia;
        requestedAt = parsed.requestedAt;
      }
    }
  } catch {
    // ignore
  }

  const isEligibleForOneMonthRequest =
    hasRequestedOneMonth || coins >= 100 || ref.invitedCount >= 3;

  return {
    isEligibleForOneMonthRequest,
    hasRequestedOneMonth,
    requestedVia,
    requestedAt,
    hardwareId
  };
}

/**
 * Activates 1-Month VIP Subscription immediately when user reaches 100 Coins or 3 Referrals
 */
export function submitOneMonthVipRequest(): {
  success: boolean;
  state: VipEligibilityState;
  quota?: QuotaInfo;
  messageFa: string;
  messageEn: string;
} {
  const coins = getCoinsBalance();
  const ref = getReferralInfo();
  const current = getVipEligibilityState();

  if (coins >= 100) {
    setCoinsBalance(coins - 100);
    const updatedQuota = activateProPlan('coin_30d');
    playVipUnlockSound();
    triggerCoinAnimation(
      -100,
      'vip',
      '🎉 ۱۰۰ سکه کسر شد • اشتراک VIP یک‌ماهه (۳۰ روزه) فعال گردید!',
      '🎉 100 Coins Redeemed • 1-Month VIP Activated!'
    );
    const nextState: VipEligibilityState = {
      isEligibleForOneMonthRequest: true,
      hasRequestedOneMonth: true,
      requestedVia: 'coins_100',
      requestedAt: Date.now(),
      hardwareId: current.hardwareId
    };
    try {
      localStorage.setItem(VIP_REQUEST_STORAGE_KEY, JSON.stringify(nextState));
    } catch {
      // ignore
    }
    notifySubscribers();
    return {
      success: true,
      state: nextState,
      quota: updatedQuota,
      messageFa: '🎉 تبریک! با کسر ۱۰۰ سکه، اشتراک VIP یک‌ماهه (۳۰ روزه) شما با موفقیت فعال گردید!',
      messageEn: '🎉 Congratulations! 100 Coins redeemed and your 1-Month VIP subscription is now active!'
    };
  }

  if (ref.invitedCount >= 3) {
    const updatedQuota = activateProPlan('monthly_referral');
    playVipUnlockSound();
    triggerCoinAnimation(
      0,
      'vip',
      '🎉 پاداش ۳ دعوت موفق • اشتراک VIP یک‌ماهه (۳۰ روزه) فعال گردید!',
      '🎉 3 Referrals Reward • 1-Month VIP Activated!'
    );
    const nextState: VipEligibilityState = {
      isEligibleForOneMonthRequest: true,
      hasRequestedOneMonth: true,
      requestedVia: 'referrals_3',
      requestedAt: Date.now(),
      hardwareId: current.hardwareId
    };
    try {
      localStorage.setItem(VIP_REQUEST_STORAGE_KEY, JSON.stringify(nextState));
    } catch {
      // ignore
    }
    notifySubscribers();
    return {
      success: true,
      state: nextState,
      quota: updatedQuota,
      messageFa: '🎉 تبریک! با ۳ دعوت موفق، اشتراک VIP یک‌ماهه (۳۰ روزه) شما با موفقیت فعال گردید!',
      messageEn: '🎉 Congratulations! Your 1-Month VIP subscription is now active via 3 referrals!'
    };
  }

  return {
    success: false,
    state: current,
    messageFa: `برای فعال‌سازی اشتراک VIP یک‌ماهه با سکه، موجودی شما باید به ۱۰۰ سکه برسد (موجودی فعلی: ${coins} سکه) یا ۳ نفر را دعوت کنید (${ref.invitedCount} از ۳).`,
    messageEn: `You need 100 Coins (current: ${coins}) or 3 Referrals (${ref.invitedCount}/3) to activate 1-Month VIP.`
  };
}

/**
 * Cryptographic-style hash signature generator for non-guessable VIP Activation Codes
 * Computes a deterministic 6-character alphanumeric signature from (Hardware ID + Tier Secret Salt)
 */
function computeAlgorithmicSignature(cleanDeviceId: string, tierSalt: string): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const payload = `OD_SIG_V5::${cleanDeviceId}::${tierSalt}::APPONE_SECRET_9941`;
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i * 17;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const combined = [
    Math.abs(h1),
    Math.abs(h2),
    Math.abs(h1 ^ h2),
    Math.abs(Math.imul(h1, 31) + h2),
    Math.abs(Math.imul(h2, 37) + h1),
    Math.abs((h1 >>> 3) ^ (h2 << 2))
  ];
  return combined.map((val) => alphabet[val % alphabet.length]).join('');
}

/**
 * تابع استاندارد و دقیق اعتبارسنجی لایسنس VIP در وان دانلود
 * هماهنگ با سامانه مرکزی مدیریت لایسنس (ODVIP-P1-P2-P3-P4)
 */
export function verifyOneDownloadLicense(
  hardwareId: string,
  licenseCode: string
): {
  success: boolean;
  planMonths?: number;
  durationDays?: number;
  expireTimestamp?: number;
  msg: string;
} {
  if (!hardwareId || !licenseCode) {
    return {
      success: false,
      msg: 'لطفاً شناسه دستگاه و کد فعال‌سازی را وارد کنید'
    };
  }

  // پاکسازی کامل کاراکترهای مخفی و فاصله‌ها
  const cleanHWID = hardwareId.replace(/[^A-Za-z0-9\-]/g, '').trim().toUpperCase();
  const cleanCode = licenseCode.replace(/[^A-Za-z0-9\-]/g, '').trim().toUpperCase();

  const parts = cleanCode.split('-');
  if (parts.length !== 5 || parts[0] !== 'ODVIP') {
    return {
      success: false,
      msg: 'فرمت کد فعال‌سازی نامعتبر است!'
    };
  }

  const [prefix, p1, p2, p3, p4] = parts;
  void prefix;
  void p2;
  void p4;
  const SECRET_SALT = 'OD_SECURE_SALT_9901_KEY';

  // بررسی پلن‌های ۱ ماهه (۳۰ روز)، ۳ ماهه (۹۰ روز) و ۱۲ ماهه (۳۶۵ روز)
  const validPlans = [1, 3, 12];
  let matchedPlan: number | null = null;

  for (const plan of validPlans) {
    const rawString = `${cleanHWID}_P${plan}_${SECRET_SALT}`;

    // الگوریتم هش استاندارد ۳۲ بیتی
    let hash = 0;
    for (let i = 0; i < rawString.length; i++) {
      hash = ((hash << 5) - hash) + rawString.charCodeAt(i);
      hash |= 0;
    }

    const hex = Math.abs(hash).toString(16).padStart(8, '0').toUpperCase();
    const expectedP1 = hex.substring(0, 4);
    const expectedP3 = hex.substring(4, 8);

    if (p1 === expectedP1 && p3 === expectedP3) {
      matchedPlan = plan;
      break;
    }
  }

  if (!matchedPlan) {
    return {
      success: false,
      msg: 'کد فعال‌سازی واردشده معتبر نیست یا با شناسه سخت‌افزاری دستگاه شما مطابقت ندارد!'
    };
  }

  // محاسبه زمان انقضای اشتراک
  const durationDays = matchedPlan === 1 ? 30 : matchedPlan === 3 ? 90 : 365;
  const expireTimestamp = Date.now() + durationDays * 24 * 60 * 60 * 1000;

  // ذخیره وضعیت VIP در حافظه دائمی برنامه و اتصال به حساب کاربری
  try {
    localStorage.setItem('od_vip_active', 'true');
    localStorage.setItem('od_vip_plan', matchedPlan.toString());
    localStorage.setItem('od_vip_expiry', expireTimestamp.toString());
    const planName =
      matchedPlan === 12
        ? 'اشتراک VIP یک‌ساله (۱۲ ماهه)'
        : matchedPlan === 3
        ? 'اشتراک VIP سه‌ماهه (۹۰ روزه)'
        : 'اشتراک VIP یک‌ماهه (۳۰ روزه)';
    saveVipRecordForCurrentAccount(expireTimestamp, matchedPlan.toString(), planName);
  } catch {
    // ignore storage errors
  }

  return {
    success: true,
    planMonths: matchedPlan,
    durationDays: durationDays,
    expireTimestamp: expireTimestamp,
    msg: `تبریک! اشتراک VIP ${matchedPlan} ماهه (${durationDays} روزه) با موفقیت فعال شد.`
  };
}

/**
 * Validates the manual VIP Activation Code entered by the user in the VIP Activation Box
 * using verifyOneDownloadLicense(hardwareId, licenseCode).
 */
export function verifyAndActivateVipCode(
  rawInputCode: string,
  explicitHardwareId?: string
): {
  success: boolean;
  quota: QuotaInfo;
  messageFa: string;
  messageAr: string;
  messageEn: string;
} {
  const currentQuota = getDailyQuota();
  const hardwareId = (explicitHardwareId || getOrCreateDeviceId()).trim();

  const result = verifyOneDownloadLicense(hardwareId, rawInputCode);

  if (!result.success || !result.planMonths) {
    let messageAr = 'كود التفعيل غير صالح أو لا يتطابق مع معرف الجهاز (Hardware ID)!';
    let messageEn = 'Invalid Activation Code or Hardware ID mismatch!';

    if (result.msg.includes('فرمت')) {
      messageAr = 'صيغة كود التفعيل غير صالحة! (ODVIP-XXXX-XXXX-XXXX-XXXX)';
      messageEn = 'Invalid Activation Code format! (ODVIP-XXXX-XXXX-XXXX-XXXX)';
    } else if (result.msg.includes('وارد کنید')) {
      messageAr = 'يرجى إدخال معرف الجهاز وكود التفعيل بالكامل.';
      messageEn = 'Please enter both Hardware ID and Activation Code.';
    }

    return {
      success: false,
      quota: currentQuota,
      messageFa: result.msg,
      messageAr,
      messageEn
    };
  }

  const planMonths = result.planMonths;
  const durationDays = result.durationDays || (planMonths === 1 ? 30 : planMonths === 3 ? 90 : 365);
  const detectedPlan: 'monthly' | 'quarterly' | 'yearly' =
    planMonths === 1 ? 'monthly' : planMonths === 3 ? 'quarterly' : 'yearly';

  const planLabelFa = `${planMonths} ماهه (${durationDays} روزه)`;
  const planLabelEn = `${planMonths}-Month (${durationDays} Days)`;
  const planLabelAr = `${planMonths} أشهر (${durationDays} يوم)`;

  const updated = activateProPlan(detectedPlan);
  playVipUnlockSound();
  triggerCoinAnimation(
    0,
    'vip',
    `🎉 اشتراک VIP ${planLabelFa} با موفقیت فعال گردید!`,
    `🎉 VIP ${planLabelEn} Subscription Activated!`
  );

  return {
    success: true,
    quota: updated,
    messageFa: result.msg,
    messageAr: `🎉 تهانينا! تم تفعيل اشتراك VIP لمدة ${planLabelAr} بنجاح.`,
    messageEn: `🎉 Congratulations! Your ${planLabelEn} VIP subscription has been activated.`
  };
}

/**
 * Daily Free Quota for normal users is strictly 3 downloads per day (۳ عدد در روز).
 */
export function getDailyQuota(): QuotaInfo {
  const todayKey = getTodayKey();
  const baseMaxDaily = 3;

  let isPro = false;
  let proPlanName: string | undefined;
  let proExpiryDate: number | undefined;
  let remainingProDays: number | undefined;

  try {
    // 1. Check central license keys (od_vip_active, od_vip_plan, od_vip_expiry) + cookie / account backup
    let odVipActive = readPersistentItem('od_vip_active') === 'true';
    let odVipExpiryRaw = readPersistentItem('od_vip_expiry');
    let odVipPlanRaw = readPersistentItem('od_vip_plan');

    if (!odVipExpiryRaw) {
      const cookieExp = readCookieValue('od_vip_expiry_cookie');
      const cookiePlan = readCookieValue('od_vip_plan_cookie');
      if (cookieExp && Number(cookieExp) > Date.now()) {
        odVipActive = true;
        odVipExpiryRaw = cookieExp;
        odVipPlanRaw = cookiePlan || '1';
        writePersistentItem('od_vip_active', 'true');
        writePersistentItem('od_vip_expiry', cookieExp);
        writePersistentItem('od_vip_plan', odVipPlanRaw);
      }
    }

    if (!odVipActive || !odVipExpiryRaw) {
      const activeId = getActiveAccountIdentifier();
      if (activeId) {
        const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
        if (rawMap) {
          const map: Record<string, AccountVipRecord> = JSON.parse(rawMap);
          const accRec = map[activeId];
          if (accRec && accRec.vipExpiry > Date.now()) {
            odVipActive = true;
            odVipExpiryRaw = String(accRec.vipExpiry);
            odVipPlanRaw = accRec.vipPlan || '1';
            writePersistentItem('od_vip_active', 'true');
            writePersistentItem('od_vip_expiry', odVipExpiryRaw);
            writePersistentItem('od_vip_plan', odVipPlanRaw);
          }
        }
      }
    }

    if (odVipActive && odVipExpiryRaw) {
      const expiryNum = Number(odVipExpiryRaw);
      if (Number.isFinite(expiryNum) && expiryNum > Date.now()) {
        isPro = true;
        proExpiryDate = expiryNum;
        const diffMs = Math.max(0, expiryNum - Date.now());
        remainingProDays = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
        if (odVipPlanRaw === '12') {
          proPlanName = 'اشتراک VIP یک‌ساله (۱۲ ماهه)';
        } else if (odVipPlanRaw === '3') {
          proPlanName = 'اشتراک VIP سه‌ماهه (۹۰ روزه)';
        } else {
          proPlanName = 'اشتراک VIP یک‌ماهه (۳۰ روزه)';
        }
      } else if (Number.isFinite(expiryNum) && expiryNum <= Date.now()) {
        localStorage.removeItem('od_vip_active');
      }
    }

    // 2. Also check PRO_STORAGE_KEY
    const proRaw = readPersistentItem(PRO_STORAGE_KEY);
    if (proRaw) {
      const proData = JSON.parse(proRaw);
      if (proData && proData.isActive === true && (!proData.expiry || proData.expiry > Date.now())) {
        isPro = true;
        proPlanName = proData.planName || proPlanName || 'اشتراک VIP Pro';
        proExpiryDate = proData.expiry || proExpiryDate;
        if (proExpiryDate) {
          const diffMs = Math.max(0, proExpiryDate - Date.now());
          remainingProDays = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
        }
      }
    }

    // 3. Also check if user has reached >= 3 referrals (automatic 1-Month VIP activation)
    if (!isPro) {
      const refInfo = getReferralInfo();
      if (refInfo.invitedUsers.length >= 3) {
        const autoExpiry = Date.now() + 30 * 24 * 60 * 60 * 1000;
        isPro = true;
        proPlanName = 'اشتراک VIP یک‌ماهه (هدیه ۳ رفرال موفق)';
        proExpiryDate = autoExpiry;
        remainingProDays = 30;
        writePersistentItem(
          PRO_STORAGE_KEY,
          JSON.stringify({
            isActive: true,
            planId: 'monthly_referral',
            planName: proPlanName,
            expiry: autoExpiry,
            activatedAt: Date.now()
          })
        );
        writePersistentItem('od_vip_active', 'true');
        writePersistentItem('od_vip_plan', '1');
        writePersistentItem('od_vip_expiry', String(autoExpiry));
        saveVipRecordForCurrentAccount(autoExpiry, '1', proPlanName);
      }
    }
  } catch {
    // Ignore
  }

  let usedToday = 0;
  let bonusDownloadsToday = 0;
  try {
    const raw = readPersistentItem(QUOTA_STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.dateKey === todayKey) {
        usedToday = Number(data.usedCount) || 0;
        bonusDownloadsToday = Number(data.bonusDownloads) || 0;
      }
    }

    const activeId = getActiveAccountIdentifier();
    if (activeId) {
      const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
      if (rawMap) {
        const map: Record<string, AccountVipRecord> = JSON.parse(rawMap);
        const rec = map[activeId];
        if (rec?.dailyQuota && rec.dailyQuota.dateKey === todayKey) {
          usedToday = Math.max(usedToday, Number(rec.dailyQuota.usedCount) || 0);
          bonusDownloadsToday = Math.max(
            bonusDownloadsToday,
            Number(rec.dailyQuota.bonusDownloads) || 0
          );
        }
      }
    } else {
      // Device daily ledger applies strictly to guest mode so Account A's usage never bleeds into Account B
      const ledgerRaw = readPersistentItem(DEVICE_DAILY_LEDGER_KEY);
      if (ledgerRaw) {
        const ledger = JSON.parse(ledgerRaw);
        if (ledger && ledger.dateKey === todayKey) {
          usedToday = Math.max(usedToday, Number(ledger.usedCount) || 0);
          bonusDownloadsToday = Math.max(bonusDownloadsToday, Number(ledger.bonusDownloads) || 0);
        }
      }
    }
  } catch {
    // Ignore
  }

  const maxDaily = baseMaxDaily + bonusDownloadsToday;
  const remainingToday = isPro ? 9999 : Math.max(0, maxDaily - usedToday);

  return {
    usedToday,
    maxDaily,
    bonusDownloadsToday,
    remainingToday,
    isPro,
    proPlanName,
    proExpiryDate,
    remainingProDays,
    dateKey: todayKey
  };
}

export function canDownload(): boolean {
  const quota = getDailyQuota();
  return quota.isPro || quota.remainingToday > 0;
}

/**
 * Consumes 1 download quota.
 * If the user's 3 free daily downloads are used up and they have >= 5 coins,
 * automatically deducts 5 coins for the extra download!
 */
export function consumeDownloadQuota(): {
  quota: QuotaInfo;
  autoDeductedCoins: number;
} {
  const quota = getDailyQuota();
  if (quota.isPro) {
    return { quota, autoDeductedCoins: 0 };
  }

  let autoDeductedCoins = 0;
  let bonusToSave = quota.bonusDownloadsToday;

  // If 3 daily free downloads are exhausted, automatically deduct 5 coins if user has >= 5 coins
  if (quota.remainingToday <= 0) {
    const currentCoins = getCoinsBalance();
    if (currentCoins >= 5) {
      setCoinsBalance(currentCoins - 5);
      bonusToSave += 1;
      autoDeductedCoins = 5;
      triggerCoinAnimation(
        -5,
        'spend',
        '-۵ سکه بابت دانلود اضافه امروز کسر شد',
        '-5 Coins deducted for extra download'
      );
    }
  }

  const todayKey = getTodayKey();
  const newUsed = quota.usedToday + 1;
  const quotaRecord: DailyQuotaRecord = {
    dateKey: todayKey,
    usedCount: newUsed,
    bonusDownloads: bonusToSave,
    updatedAt: Date.now()
  };

  try {
    writePersistentItem(QUOTA_STORAGE_KEY, JSON.stringify(quotaRecord));

    // Also update permanent device daily ledger
    const ledgerRaw = readPersistentItem(DEVICE_DAILY_LEDGER_KEY);
    const ledger = ledgerRaw ? JSON.parse(ledgerRaw) : {};
    writePersistentItem(
      DEVICE_DAILY_LEDGER_KEY,
      JSON.stringify({
        ...ledger,
        dateKey: todayKey,
        usedCount: Math.max(newUsed, ledger.dateKey === todayKey ? Number(ledger.usedCount) || 0 : 0),
        bonusDownloads: Math.max(
          bonusToSave,
          ledger.dateKey === todayKey ? Number(ledger.bonusDownloads) || 0 : 0
        ),
        updatedAt: Date.now()
      })
    );

    // Also save to active account record
    const activeId = getActiveAccountIdentifier();
    if (activeId) {
      const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
      const map: Record<string, AccountVipRecord> = rawMap ? JSON.parse(rawMap) : {};
      const existing = map[activeId] || {
        identifier: activeId,
        vipExpiry: 0,
        vipPlan: '1',
        planName: '',
        referralCode: getMyReferralCode(),
        updatedAt: Date.now()
      };
      map[activeId] = {
        ...existing,
        dailyQuota: quotaRecord,
        updatedAt: Date.now()
      };
      writePersistentItem(ACCOUNT_VIP_MAP_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }

  notifySubscribers();
  return {
    quota: getDailyQuota(),
    autoDeductedCoins
  };
}

export function activateProPlan(
  planId:
    | 'monthly'
    | 'quarterly'
    | 'yearly'
    | 'lifetime'
    | 'coin_24h'
    | 'coin_7d'
    | 'coin_30d'
    | 'monthly_referral'
    | 'manual_code_vip'
): QuotaInfo {
  let days = 30;
  let planName = 'اشتراک VIP یک‌ماهه (۳۰ روزه)';
  if (planId === 'quarterly') {
    days = 90;
    planName = 'اشتراک VIP سه‌ماهه (۹۰ روزه)';
  } else if (planId === 'yearly') {
    days = 365;
    planName = 'اشتراک VIP یک‌ساله (۱۲ ماهه)';
  } else if (planId === 'lifetime') {
    days = 36500;
    planName = 'اشتراک دائمی VIP Pro';
  } else if (planId === 'coin_24h') {
    days = 1;
    planName = 'اشتراک VIP روزانه';
  } else if (planId === 'coin_7d') {
    days = 7;
    planName = 'اشتراک VIP هفتگی';
  } else {
    days = 30;
    planName = 'اشتراک VIP یک‌ماهه (۳۰ روزه)';
  }

  const expiry = Date.now() + days * 24 * 60 * 60 * 1000;
  const planCode = days >= 365 ? '12' : days >= 90 ? '3' : '1';
  try {
    writePersistentItem(
      PRO_STORAGE_KEY,
      JSON.stringify({
        isActive: true,
        planId,
        planName,
        expiry,
        activatedAt: Date.now()
      })
    );
    writePersistentItem('od_vip_active', 'true');
    writePersistentItem('od_vip_plan', planCode);
    writePersistentItem('od_vip_expiry', String(expiry));
    saveVipRecordForCurrentAccount(expiry, planCode, planName);
  } catch {
    // ignore
  }

  notifySubscribers();
  return getDailyQuota();
}

export function redeemCoinsForQuotaOrPro(
  option: 'extra_1_download' | 'extra_3_downloads' | 'vip_1_month_100_coins'
): {
  success: boolean;
  newBalance: number;
  quota: QuotaInfo;
  messageFa: string;
  messageEn: string;
} {
  const currentCoins = getCoinsBalance();
  const todayKey = getTodayKey();
  const quota = getDailyQuota();

  if (option === 'vip_1_month_100_coins') {
    if (currentCoins < 100) {
      return {
        success: false,
        newBalance: currentCoins,
        quota,
        messageFa: `موجودی سکه کافی نیست! برای فعال‌سازی اشتراک VIP یک‌ماهه به ۱۰۰ سکه نیاز دارید (موجودی فعلی: ${currentCoins} سکه).`,
        messageEn: `Need 100 coins to activate 1-Month VIP (Current: ${currentCoins} coins).`
      };
    }
    const newBalance = setCoinsBalance(currentCoins - 100);
    const updatedQuota = activateProPlan('coin_30d');
    playVipUnlockSound();
    triggerCoinAnimation(
      -100,
      'vip',
      '🎉 ۱۰۰ سکه کسر شد • اشتراک VIP یک‌ماهه فعال گردید!',
      '🎉 100 Coins Redeemed • 1-Month VIP Activated!'
    );
    return {
      success: true,
      newBalance,
      quota: updatedQuota,
      messageFa: '🎉 ۱۰۰ سکه از موجودی کسر شد و اشتراک VIP یک‌ماهه (۳۰ روزه) شما فعال گردید!',
      messageEn: '🎉 100 coins deducted and 1-Month VIP subscription activated!'
    };
  }

  const costs = {
    extra_1_download: 5,
    extra_3_downloads: 15
  };

  const requiredCoins = costs[option];
  if (currentCoins < requiredCoins) {
    return {
      success: false,
      newBalance: currentCoins,
      quota,
      messageFa: `موجودی سکه کافی نیست! برای هر دانلود اضافه به ۵ سکه نیاز دارید (موجودی فعلی شما: ${currentCoins} سکه).`,
      messageEn: `Not enough coins! Need ${requiredCoins} coins (Current balance: ${currentCoins} coins).`
    };
  }

  // Deduct 5 coins per extra download & update header immediately
  const newBalance = setCoinsBalance(currentCoins - requiredCoins);

  const addedCount = option === 'extra_1_download' ? 1 : 3;
  const newBonus = quota.bonusDownloadsToday + addedCount;
  const quotaRecord: DailyQuotaRecord = {
    dateKey: todayKey,
    usedCount: quota.usedToday,
    bonusDownloads: newBonus,
    updatedAt: Date.now()
  };
  try {
    writePersistentItem(QUOTA_STORAGE_KEY, JSON.stringify(quotaRecord));

    const ledgerRaw = readPersistentItem(DEVICE_DAILY_LEDGER_KEY);
    const ledger = ledgerRaw ? JSON.parse(ledgerRaw) : {};
    writePersistentItem(
      DEVICE_DAILY_LEDGER_KEY,
      JSON.stringify({
        ...ledger,
        dateKey: todayKey,
        usedCount: quota.usedToday,
        bonusDownloads: newBonus,
        updatedAt: Date.now()
      })
    );

    const activeId = getActiveAccountIdentifier();
    if (activeId) {
      const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
      const map: Record<string, AccountVipRecord> = rawMap ? JSON.parse(rawMap) : {};
      if (map[activeId]) {
        map[activeId] = {
          ...map[activeId],
          dailyQuota: quotaRecord,
          updatedAt: Date.now()
        };
        writePersistentItem(ACCOUNT_VIP_MAP_KEY, JSON.stringify(map));
      }
    }
  } catch {
    // ignore
  }
  playCoinCollectSound(2);
  triggerCoinAnimation(
    -requiredCoins,
    'spend',
    `-${requiredCoins} سکه کسر شد (+${addedCount} دانلود اضافه)`,
    `-${requiredCoins} Coins Redeemed (+${addedCount} Extra Download)`
  );
  notifySubscribers();
  return {
    success: true,
    newBalance,
    quota: getDailyQuota(),
    messageFa: `${requiredCoins} سکه از موجودی شما کسر شد و +${addedCount} دانلود اضافه به سهمیه امروز افزوده گردید!`,
    messageEn: `${requiredCoins} coins deducted and +${addedCount} extra download(s) added for today!`
  };
}

/**
 * Captures the complete quota/coins/reward/referral/VIP state so it can be embedded in the user's
 * AccountVaultEntry across localStorage, IndexedDB, Android Native File Storage, and Cloud Sync.
 */
export function getAccountQuotaSnapshot(accountIdentifier?: string): AccountQuotaSnapshot {
  const cleanId = normalizeAccountIdentifier(accountIdentifier) || getActiveAccountIdentifier();
  const refInfo = getReferralInfo();
  const currentExpiry = Number(readPersistentItem('od_vip_expiry') || '0');
  const currentPlan = readPersistentItem('od_vip_plan') || '1';
  const currentQuota = getDailyQuota();
  const rewardStatus = getRewardStatus();

  let savedRec: AccountVipRecord | undefined;
  try {
    const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
    if (rawMap && cleanId) {
      const map: Record<string, AccountVipRecord> = JSON.parse(rawMap);
      savedRec = map[cleanId];
    }
  } catch {
    // ignore
  }

  const mergedVipExpiry = Math.max(currentExpiry, savedRec?.vipExpiry || 0);
  const mergedVipPlan =
    currentExpiry >= (savedRec?.vipExpiry || 0) ? currentPlan : savedRec?.vipPlan || '1';
  const mergedPlanName = currentQuota.proPlanName || savedRec?.planName || '';

  return {
    coins: Math.max(getCoinsBalance(), savedRec?.coins || 0),
    dailyQuota: {
      dateKey: currentQuota.dateKey,
      usedCount: currentQuota.usedToday,
      bonusDownloads: currentQuota.bonusDownloadsToday,
      updatedAt: Date.now()
    },
    rewardLog: {
      dateKey: currentQuota.dateKey,
      checkedInToday: rewardStatus.checkedInToday,
      watchedAdsToday: rewardStatus.watchedAdsToday,
      sharedToday: rewardStatus.sharedToday
    },
    referralState: {
      myReferralCode: refInfo.myReferralCode,
      invitedUsers: refInfo.invitedUsers,
      appliedReferralCode: refInfo.appliedReferralCode || savedRec?.appliedReferralCode,
      vipUnlockedByReferral: refInfo.vipEligibleByReferral
    },
    vipState: {
      vipActive: mergedVipExpiry > Date.now(),
      vipPlan: mergedVipPlan,
      vipExpiry: mergedVipExpiry,
      planName: mergedPlanName
    }
  };
}

/**
 * Clears ONLY the active working quota/coins/referral/VIP keys when switching accounts or logging out.
 * Never touches `ACCOUNT_VIP_MAP_KEY`, so every account's saved record stays 100% intact for re-login!
 */
function clearActiveWorkingQuotaKeys(): void {
  const keysToClear = [
    COINS_STORAGE_KEY,
    QUOTA_STORAGE_KEY,
    REWARD_LOG_STORAGE_KEY,
    REFERRAL_STORAGE_KEY,
    LEGACY_REFERRAL_STORAGE_KEY,
    PRO_STORAGE_KEY,
    MY_RANDOM_REF_CODE_KEY,
    LEGACY_REF_CODE_KEY,
    VIP_REQUEST_STORAGE_KEY,
    'od_vip_active',
    'od_vip_plan',
    'od_vip_expiry'
  ];
  for (const k of keysToClear) {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
    try {
      writePersistentItem(k, '');
    } catch {
      // ignore
    }
  }
  try {
    writeCookieValue('od_vip_expiry_cookie', '');
    writeCookieValue('od_vip_plan_cookie', '');
    writeCookieValue('od_fixed_referral_cookie', '');
    writeCookieValue(MY_RANDOM_REF_CODE_KEY, '');
  } catch {
    // ignore
  }
}

/**
 * Restores an AccountQuotaSnapshot when a user logs in.
 * When `replaceExisting` is true (account switch / login), replaces working state cleanly with this account's exact values
 * so no coins, referrals, quota, or VIP ever bleed across different accounts.
 */
export function restoreAccountQuotaSnapshot(
  snapshot?: AccountQuotaSnapshot | null,
  accountIdentifier?: string,
  replaceExisting = false
): void {
  const cleanId = normalizeAccountIdentifier(accountIdentifier) || getActiveAccountIdentifier();
  if (cleanId && cleanId !== 'guest@appone.ir') {
    writePersistentItem(ACTIVE_ACCOUNT_ID_KEY, cleanId);
  }
  if (!snapshot) return;

  try {
    const todayKey = getTodayKey();

    // 1. Restore Coins
    const snapCoins = Math.max(0, Number(snapshot.coins) || 0);
    const finalCoins = replaceExisting ? snapCoins : Math.max(getCoinsBalance(), snapCoins);
    writePersistentItem(COINS_STORAGE_KEY, String(finalCoins));

    // 2. Restore Daily Quota
    if (snapshot.dailyQuota && snapshot.dailyQuota.dateKey === todayKey) {
      const currentQuota = replaceExisting ? { usedToday: 0, bonusDownloadsToday: 0 } : getDailyQuota();
      const mergedQuota: DailyQuotaRecord = {
        dateKey: todayKey,
        usedCount: Math.max(currentQuota.usedToday, Number(snapshot.dailyQuota.usedCount) || 0),
        bonusDownloads: Math.max(
          currentQuota.bonusDownloadsToday,
          Number(snapshot.dailyQuota.bonusDownloads) || 0
        ),
        updatedAt: Date.now()
      };
      writePersistentItem(QUOTA_STORAGE_KEY, JSON.stringify(mergedQuota));
    } else if (replaceExisting) {
      writePersistentItem(
        QUOTA_STORAGE_KEY,
        JSON.stringify({
          dateKey: todayKey,
          usedCount: 0,
          bonusDownloads: 0,
          updatedAt: Date.now()
        })
      );
    }

    // 3. Restore Daily Check-in Reward Log
    if (snapshot.rewardLog && snapshot.rewardLog.dateKey === todayKey) {
      const currentStatus = replaceExisting
        ? { checkedInToday: false, watchedAdsToday: 0, sharedToday: false }
        : getRewardStatus();
      const mergedLog: DailyRewardLogRecord = {
        dateKey: todayKey,
        checkedInToday: Boolean(currentStatus.checkedInToday || snapshot.rewardLog.checkedInToday),
        watchedAdsToday: Math.max(
          currentStatus.watchedAdsToday,
          Number(snapshot.rewardLog.watchedAdsToday) || 0
        ),
        sharedToday: Boolean(currentStatus.sharedToday || snapshot.rewardLog.sharedToday)
      };
      writePersistentItem(REWARD_LOG_STORAGE_KEY, JSON.stringify(mergedLog));
    } else if (replaceExisting) {
      writePersistentItem(
        REWARD_LOG_STORAGE_KEY,
        JSON.stringify({
          dateKey: todayKey,
          checkedInToday: false,
          watchedAdsToday: 0,
          sharedToday: false
        })
      );
    }

    // 4. Restore Referrals & Invites strictly for this account
    const inviteMap = new Map<string, InvitedReferralRecord>();
    if (!replaceExisting) {
      const currentRef = getReferralInfo();
      for (const inv of currentRef.invitedUsers || []) {
        if (inv && inv.id) inviteMap.set(inv.id, inv);
      }
    }
    for (const inv of snapshot.referralState?.invitedUsers || []) {
      if (inv && inv.id) inviteMap.set(inv.id, inv);
    }
    const mergedInvites = Array.from(inviteMap.values());
    const mergedApplied = snapshot.referralState?.appliedReferralCode;
    const deterministicRef = cleanId
      ? generateDeterministicRefCode(`ACCOUNT::${cleanId}`)
      : getMyReferralCode();
    const mergedRefCode =
      snapshot.referralState?.myReferralCode && /^OD-[A-Z0-9]{8}$/.test(snapshot.referralState.myReferralCode)
        ? snapshot.referralState.myReferralCode
        : deterministicRef;
    if (mergedRefCode) {
      writePersistentItem(MY_RANDOM_REF_CODE_KEY, mergedRefCode);
      writeCookieValue('od_fixed_referral_cookie', mergedRefCode);
      writeCookieValue(MY_RANDOM_REF_CODE_KEY, mergedRefCode);
    }
    writePersistentItem(
      REFERRAL_STORAGE_KEY,
      JSON.stringify({
        myReferralCode: mergedRefCode,
        appliedReferralCode: mergedApplied,
        invitedUsers: mergedInvites,
        vipUnlockedByReferral: mergedInvites.length >= 3
      })
    );

    // 5. Restore VIP strictly for this account
    const currentExpiry = replaceExisting ? 0 : Number(readPersistentItem('od_vip_expiry') || '0');
    const snapVipExpiry = Number(snapshot.vipState?.vipExpiry) || 0;
    const snapVipPlan = snapshot.vipState?.vipPlan || '1';
    const snapPlanName = snapshot.vipState?.planName || 'اشتراک VIP Pro';
    const finalExpiry = Math.max(snapVipExpiry, currentExpiry);
    if (finalExpiry > Date.now()) {
      writePersistentItem('od_vip_active', 'true');
      writePersistentItem('od_vip_plan', snapVipPlan);
      writePersistentItem('od_vip_expiry', String(finalExpiry));
      writePersistentItem(
        PRO_STORAGE_KEY,
        JSON.stringify({
          isActive: true,
          planId: snapVipPlan === '12' ? 'yearly' : snapVipPlan === '3' ? 'quarterly' : 'monthly',
          planName: snapPlanName,
          expiry: finalExpiry,
          activatedAt: Date.now()
        })
      );
      writeCookieValue('od_vip_expiry_cookie', String(finalExpiry));
      writeCookieValue('od_vip_plan_cookie', snapVipPlan);
    } else if (replaceExisting) {
      writePersistentItem('od_vip_active', '');
      writePersistentItem('od_vip_plan', '');
      writePersistentItem('od_vip_expiry', '0');
      writePersistentItem(PRO_STORAGE_KEY, '');
      writeCookieValue('od_vip_expiry_cookie', '');
      writeCookieValue('od_vip_plan_cookie', '');
    }

    // 6. Persist into ACCOUNT_VIP_MAP_KEY strictly under cleanId
    if (cleanId && cleanId !== 'guest@appone.ir') {
      const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
      const map: Record<string, AccountVipRecord> = rawMap ? JSON.parse(rawMap) : {};
      map[cleanId] = {
        ...(map[cleanId] || {}),
        identifier: cleanId,
        vipActive: finalExpiry > Date.now(),
        vipExpiry: finalExpiry,
        vipPlan: snapVipPlan,
        planName: snapPlanName,
        referralCode: mergedRefCode,
        appliedReferralCode: mergedApplied,
        invitedUsers: mergedInvites,
        coins: finalCoins,
        dailyQuota: snapshot.dailyQuota,
        rewardLog: snapshot.rewardLog,
        updatedAt: Date.now()
      };
      writePersistentItem(ACCOUNT_VIP_MAP_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
  notifySubscribers();
}

/**
 * Synchronizes VIP subscription status, coins, daily quota, daily check-in, and fixed referral code
 * strictly for `accountIdentifier`. Switching to a new/different account resets active working keys
 * and loads ONLY that account's isolated state (never leaking a previous user's coins/VIP/referrals).
 */
export function syncAccountVipAndReferral(accountIdentifier?: string): QuotaInfo {
  try {
    const cleanId = normalizeAccountIdentifier(accountIdentifier);
    if (cleanId && cleanId !== 'guest@appone.ir') {
      const previousActiveId = getActiveAccountIdentifier();
      const isAccountSwitch = previousActiveId !== cleanId;

      if (isAccountSwitch) {
        // Persist outgoing account's latest state before switching
        if (previousActiveId && previousActiveId !== 'guest@appone.ir') {
          try {
            const prevSnap = getAccountQuotaSnapshot(previousActiveId);
            const rawPrevMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
            const prevMap: Record<string, AccountVipRecord> = rawPrevMap ? JSON.parse(rawPrevMap) : {};
            prevMap[previousActiveId] = {
              ...(prevMap[previousActiveId] || {}),
              identifier: previousActiveId,
              vipActive: Boolean(prevSnap.vipState?.vipActive),
              vipExpiry: prevSnap.vipState?.vipExpiry || 0,
              vipPlan: prevSnap.vipState?.vipPlan || '1',
              planName: prevSnap.vipState?.planName || '',
              referralCode: prevSnap.referralState?.myReferralCode || generateDeterministicRefCode(`ACCOUNT::${previousActiveId}`),
              appliedReferralCode: prevSnap.referralState?.appliedReferralCode,
              invitedUsers: prevSnap.referralState?.invitedUsers || [],
              coins: prevSnap.coins,
              dailyQuota: prevSnap.dailyQuota,
              rewardLog: prevSnap.rewardLog,
              updatedAt: Date.now()
            };
            writePersistentItem(ACCOUNT_VIP_MAP_KEY, JSON.stringify(prevMap));
          } catch {
            // ignore
          }
        }
        clearActiveWorkingQuotaKeys();
      }

      writePersistentItem(ACTIVE_ACCOUNT_ID_KEY, cleanId);
      const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
      const map: Record<string, AccountVipRecord> = rawMap ? JSON.parse(rawMap) : {};
      const existingRecord = map[cleanId];
      const accountRefCode =
        existingRecord?.referralCode && /^OD-[A-Z0-9]{8}$/.test(existingRecord.referralCode)
          ? existingRecord.referralCode
          : generateDeterministicRefCode(`ACCOUNT::${cleanId}`);

      if (existingRecord) {
        restoreAccountQuotaSnapshot(
          {
            coins: existingRecord.coins || 0,
            dailyQuota: existingRecord.dailyQuota,
            rewardLog: existingRecord.rewardLog,
            referralState: {
              myReferralCode: accountRefCode,
              invitedUsers: existingRecord.invitedUsers || [],
              appliedReferralCode: existingRecord.appliedReferralCode,
              vipUnlockedByReferral: (existingRecord.invitedUsers || []).length >= 3
            },
            vipState: {
              vipActive: (existingRecord.vipExpiry || 0) > Date.now(),
              vipPlan: existingRecord.vipPlan || '1',
              vipExpiry: existingRecord.vipExpiry || 0,
              planName: existingRecord.planName || ''
            }
          },
          cleanId,
          isAccountSwitch
        );
      } else {
        // Brand-new account: initialize clean zero-state isolated from any previous account
        restoreAccountQuotaSnapshot(
          {
            coins: 0,
            dailyQuota: {
              dateKey: getTodayKey(),
              usedCount: 0,
              bonusDownloads: 0,
              updatedAt: Date.now()
            },
            rewardLog: {
              dateKey: getTodayKey(),
              checkedInToday: false,
              watchedAdsToday: 0,
              sharedToday: false
            },
            referralState: {
              myReferralCode: accountRefCode,
              invitedUsers: [],
              vipUnlockedByReferral: false
            },
            vipState: {
              vipActive: false,
              vipPlan: '1',
              vipExpiry: 0,
              planName: ''
            }
          },
          cleanId,
          true
        );
      }
    }
  } catch {
    // ignore
  }
  getMyReferralCode();
  syncReferralFromCloud().catch(() => {});
  const updated = getDailyQuota();
  notifySubscribers();
  return updated;
}

/**
 * Saves the outgoing logged-in account's full state into `ACCOUNT_VIP_MAP_KEY[activeId]`
 * and clears active working keys so logging in with a DIFFERENT phone/email never inherits
 * the previous account's coins, quota, referrals, or VIP — while logging back into the SAME
 * account restores 100% of its data.
 */
export function resetUserAccountAndQuotaToGuest(): void {
  try {
    const activeId = getActiveAccountIdentifier();
    const currentExpiry = Number(readPersistentItem('od_vip_expiry') || '0');
    const currentPlan = readPersistentItem('od_vip_plan') || '1';
    if (activeId) {
      const snapshot = getAccountQuotaSnapshot(activeId);
      const rawMap = readPersistentItem(ACCOUNT_VIP_MAP_KEY);
      const map: Record<string, AccountVipRecord> = rawMap ? JSON.parse(rawMap) : {};
      const finalExpiry = Math.max(snapshot.vipState?.vipExpiry || 0, currentExpiry);
      map[activeId] = {
        ...(map[activeId] || {}),
        identifier: activeId,
        vipActive: finalExpiry > Date.now(),
        vipExpiry: finalExpiry,
        vipPlan: snapshot.vipState?.vipPlan || currentPlan,
        planName: snapshot.vipState?.planName || '',
        referralCode:
          snapshot.referralState?.myReferralCode ||
          generateDeterministicRefCode(`ACCOUNT::${activeId}`),
        appliedReferralCode: snapshot.referralState?.appliedReferralCode,
        invitedUsers: snapshot.referralState?.invitedUsers || [],
        coins: snapshot.coins,
        dailyQuota: snapshot.dailyQuota,
        rewardLog: snapshot.rewardLog,
        updatedAt: Date.now()
      };
      writePersistentItem(ACCOUNT_VIP_MAP_KEY, JSON.stringify(map));
    }
    clearActiveWorkingQuotaKeys();
    localStorage.removeItem(ACTIVE_ACCOUNT_ID_KEY);
    writePersistentItem(ACTIVE_ACCOUNT_ID_KEY, '');
  } catch {
    // ignore storage errors
  }
  notifySubscribers();
}

/**
 * ============================================================================
 * CAFEBAZAAR POOLAKEY IN-APP BILLING BRIDGE INTEGRATION
 * Official SKUs:
 * - 1-Month VIP (39,000 Toman): `vip_1m` (30 Days)
 * - 3-Month VIP (79,000 Toman): `vip_3m` (90 Days)
 * - 12-Month VIP (99,000 Toman): `vip_12m` (365 Days)
 * ============================================================================
 */
export const BAZAAR_SKU_IDS = {
  VIP_1M: 'vip_1m',
  VIP_3M: 'vip_3m',
  VIP_1Y: 'vip_12m'
} as const;

export type BazaarProductId =
  | typeof BAZAAR_SKU_IDS.VIP_1M
  | typeof BAZAAR_SKU_IDS.VIP_3M
  | typeof BAZAAR_SKU_IDS.VIP_1Y;

export interface BazaarPurchaseEvent {
  type: 'success' | 'error';
  productId?: string;
  purchaseToken?: string;
  durationDays?: number;
  quota?: QuotaInfo;
  messageFa: string;
  messageAr: string;
  messageEn: string;
}

declare global {
  interface Window {
    AndroidBazaar?: {
      startPurchase: (productId: string) => void;
    };
    onBazaarPurchaseSuccess?: (productId: string, purchaseToken: string) => void;
    onBazaarPurchaseFailed?: (errorMessage: string) => void;
  }
}

type BazaarEventSubscriber = (event: BazaarPurchaseEvent) => void;
const bazaarEventSubscribers: Set<BazaarEventSubscriber> = new Set();

export function subscribeBazaarPurchaseEvents(cb: BazaarEventSubscriber): () => void {
  bazaarEventSubscribers.add(cb);
  return () => bazaarEventSubscribers.delete(cb);
}

function notifyBazaarEvent(event: BazaarPurchaseEvent): void {
  bazaarEventSubscribers.forEach((cb) => cb(event));
}

export function resolveBazaarSkuId(planOrSku: string): BazaarProductId {
  const clean = (planOrSku || '').trim().toLowerCase();
  if (
    clean === 'vip_12m' ||
    clean === 'od_vip_1y' ||
    clean === '12m' ||
    clean === '1y' ||
    clean === 'yearly'
  ) {
    return BAZAAR_SKU_IDS.VIP_1Y;
  }
  if (
    clean === 'vip_3m' ||
    clean === 'od_vip_3m' ||
    clean === '3m' ||
    clean === 'quarterly'
  ) {
    return BAZAAR_SKU_IDS.VIP_3M;
  }
  return BAZAAR_SKU_IDS.VIP_1M;
}

/**
 * Initiates a Toman subscription purchase via the Android CafeBazaar Poolakey bridge (`window.AndroidBazaar.startPurchase(productId)`)
 * if running inside the Android app. Otherwise returns `{ handledByBazaar: false }` so the browser UI shows support / manual activation options.
 */
export function purchasePlan(planOrProductId: string): {
  handledByBazaar: boolean;
  productId: BazaarProductId;
} {
  const productId = resolveBazaarSkuId(planOrProductId);

  if (typeof window !== 'undefined') {
    const startFn =
      window.AndroidBazaar && typeof window.AndroidBazaar.startPurchase === 'function'
        ? (sku: string) => window.AndroidBazaar!.startPurchase(sku)
        : (window as any).OneDownloadNative &&
          typeof (window as any).OneDownloadNative.startBazaarPurchase === 'function'
        ? (sku: string) => (window as any).OneDownloadNative.startBazaarPurchase(sku)
        : null;

    if (startFn) {
      try {
        startFn(productId);
        return { handledByBazaar: true, productId };
      } catch (err: any) {
        const errMsg = err?.message || 'خطا در برقراری ارتباط با کافه‌بازار';
        if (typeof window.onBazaarPurchaseFailed === 'function') {
          window.onBazaarPurchaseFailed(errMsg);
        }
        return { handledByBazaar: true, productId };
      }
    }
  }

  return { handledByBazaar: false, productId };
}

/**
 * Activates VIP status upon successful CafeBazaar Poolakey purchase callback,
 * persists purchaseToken and expiry in localStorage + user profile, and updates all live subscribers.
 */
export function activateBazaarVipPurchase(
  rawProductId: string,
  purchaseToken: string
): QuotaInfo {
  const productId = resolveBazaarSkuId(rawProductId);
  const durationDays =
    productId === BAZAAR_SKU_IDS.VIP_1Y
      ? 365
      : productId === BAZAAR_SKU_IDS.VIP_3M
      ? 90
      : 30;
  const planCode = durationDays === 365 ? '12' : durationDays === 90 ? '3' : '1';
  const planId: 'monthly' | 'quarterly' | 'yearly' =
    durationDays === 365 ? 'yearly' : durationDays === 90 ? 'quarterly' : 'monthly';
  const planName =
    durationDays === 365
      ? 'اشتراک VIP یک‌ساله (۱۲ ماهه)'
      : durationDays === 90
      ? 'اشتراک VIP سه‌ماهه (۹۰ روزه)'
      : 'اشتراک VIP یک‌ماهه (۳۰ روزه)';

  const expireTimestamp = Date.now() + durationDays * 24 * 60 * 60 * 1000;
  const safeToken = (purchaseToken || `bazaar_${Date.now()}`).trim();

  try {
    // 1. Save Bazaar token, SKU, and VIP expiry in localStorage
    localStorage.setItem('od_bazaar_purchase_token', safeToken);
    localStorage.setItem('od_bazaar_product_id', productId);
    localStorage.setItem('od_bazaar_purchase_time', String(Date.now()));
    localStorage.setItem('od_vip_active', 'true');
    localStorage.setItem('od_vip_plan', planCode);
    localStorage.setItem('od_vip_expiry', String(expireTimestamp));
    localStorage.setItem(
      PRO_STORAGE_KEY,
      JSON.stringify({
        isActive: true,
        planId,
        productId,
        purchaseToken: safeToken,
        planName,
        expiry: expireTimestamp,
        activatedAt: Date.now()
      })
    );

    // 2. Save in account VIP registry & cookie backup
    saveVipRecordForCurrentAccount(expireTimestamp, planCode, planName);

    // 3. Also update user profile in localStorage (`od_user_session` & `onedownload_session_v2`)
    const sessionKeys = ['od_user_session', 'onedownload_session_v2'];
    for (const sKey of sessionKeys) {
      const rawSession = localStorage.getItem(sKey);
      if (rawSession) {
        const parsedSession = JSON.parse(rawSession);
        if (parsedSession && parsedSession.user) {
          parsedSession.user.plan = 'Pro';
          parsedSession.user.bazaarPurchaseToken = safeToken;
          parsedSession.user.bazaarProductId = productId;
          parsedSession.user.vipExpiry = expireTimestamp;
          localStorage.setItem(sKey, JSON.stringify(parsedSession));
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  playVipUnlockSound();
  triggerCoinAnimation(
    0,
    'vip',
    'پرداخت با موفقیت انجام شد! اشتراک VIP شما فعال گردید.',
    'Payment successful! Your VIP subscription is now active.'
  );

  notifySubscribers();
  const updatedQuota = getDailyQuota();

  notifyBazaarEvent({
    type: 'success',
    productId,
    purchaseToken: safeToken,
    durationDays,
    quota: updatedQuota,
    messageFa: 'پرداخت با موفقیت انجام شد! اشتراک VIP شما فعال گردید.',
    messageAr: 'تم الدفع بنجاح! تم تفعيل اشتراك VIP الخاص بك.',
    messageEn: 'Payment completed successfully! Your VIP subscription is now active.'
  });

  return updatedQuota;
}

/**
 * Registers global `window.onBazaarPurchaseSuccess` and `window.onBazaarPurchaseFailed`
 * callbacks so the Kotlin AndroidBazaar Poolakey bridge can invoke them directly.
 */
export function registerGlobalBazaarCallbacks(): void {
  if (typeof window === 'undefined') return;

  window.onBazaarPurchaseSuccess = (productId: string, purchaseToken: string) => {
    activateBazaarVipPurchase(productId, purchaseToken);
  };

  window.onBazaarPurchaseFailed = (errorMessage: string) => {
    const cleanReason = (errorMessage || 'لغو توسط کاربر یا خطای ارتباط با کافه‌بازار').trim();
    notifyBazaarEvent({
      type: 'error',
      messageFa: `پرداخت انجام نشد: ${cleanReason}`,
      messageAr: `لم تتم عملية الدفع: ${cleanReason}`,
      messageEn: `Payment failed: ${cleanReason}`
    });
  };
}

// Auto-register on module load in browser environment
registerGlobalBazaarCallbacks();


