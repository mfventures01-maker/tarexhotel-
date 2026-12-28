import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import QRCode from 'qrcode';
import { createServer as createViteServer } from 'vite';
import {
  addDaysIsoDate,
  appendAudit,
  computeNights,
  createInitialSeedState,
  getAllowedOrderTransitions,
  getAvailableRoomsForDates,
  getEffectiveRoomRate,
  getEnvAdminConfig,
  getReceiptsDir,
  getSellableCategoryCount,
  hashPassword,
  HOLD_DURATION_MS,
  isRoomBlockedByBooking,
  loadPersistedSessions,
  loadStore,
  nextRef,
  PAYMENT_REVIEW_HOLD_MS,
  pruneExpiredHolds,
  recordIdempotency,
  resolveSafeReceiptPath,
  sanitizeStaffSummary,
  savePersistedSessions,
  saveStore,
  todayIsoDate,
  validateQRRouteConfig,
  verifyPassword,
  withStoreLock,
  type StoredSessionEntry,
  type StoredStaffAccount,
} from './server/store.js';
import { buildGroundedConciergeReply } from './server/conciergeFallback.js';
import type {
  ConciergeAction,
  DepartmentKey,
  HousekeepingStatus,
  OrderItemLine,
  OrderStatus,
  PaymentDepartmentScope,
  PaymentMethod,
  PaymentStatus,
  QRDepartmentKey,
  QRRouteRecord,
  RoomCategoryKey,
  RoomStatus,
  StaffAccountSummary,
  StaffRole,
} from './src/types/hospitality.js';

const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_COOKIE_NAME = 'tarex_staff_session';

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const sessions = new Map<string, StoredSessionEntry>(
  loadPersistedSessions().map((entry) => [entry.tokenHash, entry]),
);

function persistSessions(): void {
  savePersistedSessions(Array.from(sessions.values()));
}

function pruneSessions(): void {
  const now = Date.now();
  let removed = false;
  for (const [k, v] of sessions.entries()) {
    if (v.expiresAt <= now) {
      sessions.delete(k);
      removed = true;
    }
  }
  if (removed) persistSessions();
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const pair of raw.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length >= 24 ? token : null;
}

function extractRequestToken(req: Request): { token: string | null; viaCookie: boolean } {
  const bearer = getBearerToken(req);
  if (bearer) return { token: bearer, viaCookie: false };
  const cookies = parseCookies(req);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.length >= 24) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

function isRequestHttps(req: Request): boolean {
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string') return xfProto.split(',')[0].trim().toLowerCase() === 'https';
  return req.protocol === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const secure = isRequestHttps(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
    secure ? 'Secure' : '',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    secure ? 'Partitioned' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isRequestHttps(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'Secure' : '',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    secure ? 'Partitioned' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function isSameOriginForCookieMutation(req: Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = (
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : req.get('host')) || ''
    ).toLowerCase();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

interface AuthedRequest extends Request {
  staffUser?: StaffAccountSummary;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  pruneSessions();
  const { token, viaCookie } = extractRequestToken(req);
  if (!token) {
    res.status(401).json({ error: 'Staff sign-in required.' });
    return;
  }
  if (viaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (!isSameOriginForCookieMutation(req)) {
      res.status(403).json({ error: 'Cross-origin session mutation blocked.' });
      return;
    }
  }
  const tokenHash = hashSessionToken(token);
  const session = sessions.get(tokenHash);
  if (!session || session.expiresAt <= Date.now()) {
    if (sessions.delete(tokenHash)) persistSessions();
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  req.staffUser = session.user;
  next();
}

function requireRoles(...roles: StaffRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.staffUser) {
      res.status(401).json({ error: 'Staff sign-in required.' });
      return;
    }
    if (!roles.includes(req.staffUser.role)) {
      res.status(403).json({ error: `Role ${req.staffUser.role} is not authorised for this action.` });
      return;
    }
    next();
  };
}

function createSession(req: Request, res: Response, user: StaffAccountSummary): string {
  pruneSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  sessions.set(hashSessionToken(token), {
    tokenHash: hashSessionToken(token),
    user,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  persistSessions();
  setSessionCookie(req, res, token);
  return token;
}

function resolvePublicBaseUrl(req: Request): { baseUrl: string; isHttps: boolean; source: 'TAREX_PUBLIC_BASE_URL' | 'APP_URL' | 'REQUEST_HOST' } {
  const custom = process.env.TAREX_PUBLIC_BASE_URL?.trim();
  if (custom && /^https?:\/\//i.test(custom)) {
    const clean = custom.replace(/\/+$/, '');
    return { baseUrl: clean, isHttps: clean.toLowerCase().startsWith('https://'), source: 'TAREX_PUBLIC_BASE_URL' };
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(appUrl)) {
    const clean = appUrl.replace(/\/+$/, '');
    return { baseUrl: clean, isHttps: clean.toLowerCase().startsWith('https://'), source: 'APP_URL' };
  }
  const xfProto = typeof req.headers['x-forwarded-proto'] === 'string'
    ? req.headers['x-forwarded-proto'].split(',')[0].trim()
    : req.protocol;
  const xfHost = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim()
    : req.get('host');
  const baseUrl = `${xfProto}://${xfHost}`.replace(/\/+$/, '');
  return { baseUrl, isHttps: baseUrl.toLowerCase().startsWith('https://'), source: 'REQUEST_HOST' };
}

function getIdempotencyKey(req: Request): string | null {
  const header = req.headers['idempotency-key'];
  const raw = typeof header === 'string' ? header : typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';
  const cleaned = raw.trim().slice(0, 100);
  return cleaned.length >= 8 ? cleaned : null;
}

function safeString(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime());
}

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isSafeHttpsOrRelativeUrl(url: string): boolean {
  if (url.startsWith('/')) return !url.startsWith('//');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function detectReceiptMime(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: '.png' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: '.webp' };
  }
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') {
    return { mime: 'application/pdf', ext: '.pdf' };
  }
  return null;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/public/payments/receipt', express.json({ limit: '7mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers (no X-Frame-Options because AI Studio preview runs inside an iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // =========================================================================
  // AUTH ROUTES
  // =========================================================================

  app.get('/api/auth/status', (_req, res) => {
    const state = loadStore();
    const envAdmin = getEnvAdminConfig();
    const needsAdminClaim = !envAdmin.password && !state.adminClaimed;
    res.json({
      needsAdminClaim,
      envAdminActive: Boolean(envAdmin.password),
      defaultAdminEmail: envAdmin.email,
      demoMode: true,
    });
  });

  app.post('/api/auth/claim-admin', (req, res) => {
    const state = loadStore();
    const envAdmin = getEnvAdminConfig();
    if (envAdmin.password) {
      res.status(409).json({ error: 'Admin password is already managed by server environment configuration.' });
      return;
    }
    if (state.adminClaimed) {
      res.status(409).json({ error: 'Admin account has already been claimed. Please sign in.' });
      return;
    }
    const name = safeString(req.body?.name, 80) || 'Tarex Administrator';
    const email = (safeString(req.body?.email, 120) || envAdmin.email).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Choose an admin password of at least 8 characters.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const adminAccount: StoredStaffAccount = {
      id: `stf-admin-${Date.now()}`,
      name,
      email,
      role: 'ADMIN',
      active: true,
      createdAt: new Date().toISOString(),
      passwordHash: hash,
      passwordSalt: salt,
    };

    state.staffAccounts.push(adminAccount);
    state.adminClaimed = true;
    appendAudit(state, {
      entityType: 'AUTH',
      entityRef: adminAccount.id,
      action: 'ADMIN_CLAIMED',
      summary: `Initial administrator account claimed (${email}).`,
      actorName: name,
      actorEmail: email,
      actorRole: 'ADMIN',
    });
    saveStore(state);

    const summary = sanitizeStaffSummary(adminAccount);
    const token = createSession(req, res, summary);
    res.status(201).json({ token, user: summary });
  });

  app.post('/api/auth/login', (req, res) => {
    const state = loadStore();
    const email = safeString(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    // Env admin password overrides claimed hash when configured
    const envAdmin = getEnvAdminConfig();
    if (envAdmin.password && email === envAdmin.email) {
      const a = Buffer.from(password);
      const b = Buffer.from(envAdmin.password);
      const matches = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!matches) {
        res.status(401).json({ error: 'Invalid staff email or password.' });
        return;
      }
      const user: StaffAccountSummary = {
        id: 'stf-env-admin',
        name: 'Tarex Administrator',
        email: envAdmin.email,
        role: 'ADMIN',
        active: true,
        createdAt: new Date().toISOString(),
      };
      const token = createSession(req, res, user);
      appendAudit(state, {
        entityType: 'AUTH',
        entityRef: user.id,
        action: 'STAFF_LOGIN',
        summary: `Administrator signed in (${user.email}).`,
        actorName: user.name,
        actorEmail: user.email,
        actorRole: 'ADMIN',
      });
      saveStore(state);
      res.json({ token, user });
      return;
    }

    const account = state.staffAccounts.find((a) => a.email.toLowerCase() === email);
    if (!account || !account.active || !verifyPassword(password, account.passwordHash, account.passwordSalt)) {
      res.status(401).json({ error: 'Invalid staff email or password.' });
      return;
    }

    const summary = sanitizeStaffSummary(account);
    const token = createSession(req, res, summary);
    appendAudit(state, {
      entityType: 'AUTH',
      entityRef: summary.id,
      action: 'STAFF_LOGIN',
      summary: `${summary.role} staff signed in (${summary.email}).`,
      actorName: summary.name,
      actorEmail: summary.email,
      actorRole: summary.role,
    });
    saveStore(state);
    res.json({ token, user: summary });
  });

  app.post('/api/auth/logout', (req, res) => {
    const { token } = extractRequestToken(req);
    if (token && sessions.delete(hashSessionToken(token))) {
      persistSessions();
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.staffUser });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
    const state = loadStore();
    const envAdmin = getEnvAdminConfig();
    if (envAdmin.password && req.staffUser!.email.toLowerCase() === envAdmin.email) {
      res.status(409).json({
        error: 'This administrator password is managed by TAREX_ADMIN_PASSWORD in Settings > Secrets. Update it there.',
      });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'Current password and a new password of at least 8 characters are required.' });
      return;
    }
    const account = state.staffAccounts.find((a) => a.id === req.staffUser!.id);
    if (!account) {
      res.status(404).json({ error: 'Staff account not found.' });
      return;
    }
    if (!verifyPassword(currentPassword, account.passwordHash, account.passwordSalt)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const { hash, salt } = hashPassword(newPassword);
    account.passwordHash = hash;
    account.passwordSalt = salt;
    appendAudit(state, {
      entityType: 'AUTH',
      entityRef: account.id,
      action: 'PASSWORD_CHANGED',
      summary: `${account.name} (${account.role}) updated their account password.`,
      actorName: account.name,
      actorEmail: account.email,
      actorRole: account.role,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  // =========================================================================
  // PUBLIC GUEST ROUTES (zero PII leakage, server-computed totals)
  // =========================================================================

  app.get('/api/public/config', (_req, res) => {
    const state = loadStore();
    if (pruneExpiredHolds(state)) saveStore(state);
    const today = todayIsoDate();
    const tomorrowStr = addDaysIsoDate(today, 1);

    const categoryAvailability = state.categories.map((cat) => {
      const totalInCategory = state.rooms.filter((r) => r.categoryKey === cat.key).length;
      const { availableCount } = getSellableCategoryCount(state, today, tomorrowStr, 1, cat.key);
      return {
        ...cat,
        totalInCategory,
        availableToday: availableCount,
      };
    });

    res.json({
      config: state.config,
      categories: categoryAvailability,
      qrDirectory: state.qrRoutes
        .filter((r) => validateQRRouteConfig(state, r).status === 'ACTIVE')
        .map((r) => ({
          code: r.code,
          department: r.department,
          targetLabel: r.targetLabel,
          destinationPath: r.destinationPath,
        })),
    });
  });

  app.get('/api/public/rooms-directory', (_req, res) => {
    const state = loadStore();
    res.json({
      rooms: state.rooms.map((r) => ({
        id: r.id,
        roomNumber: r.roomNumber,
        floor: r.floor,
        categoryKey: r.categoryKey,
      })),
    });
  });

  app.get('/api/public/availability', (req, res) => {
    const state = loadStore();
    if (pruneExpiredHolds(state)) saveStore(state);
    const checkInDate = safeString(req.query.checkInDate, 20) || todayIsoDate();
    const checkOutDate = safeString(req.query.checkOutDate, 20);
    const guests = Math.max(1, Math.min(8, Number(req.query.guests) || 1));

    if (!isIsoDate(checkInDate) || !isIsoDate(checkOutDate)) {
      res.status(400).json({ error: 'Please provide valid check-in and check-out dates.' });
      return;
    }
    const nights = computeNights(checkInDate, checkOutDate);
    if (nights < 1) {
      res.status(400).json({ error: 'Check-out date must be after check-in date.' });
      return;
    }

    const categories = state.categories.map((cat) => {
      const { eligibleRooms, unassignedHolds, availableCount } = getSellableCategoryCount(
        state,
        checkInDate,
        checkOutDate,
        guests,
        cat.key,
      );
      return {
        ...cat,
        nights,
        availableCount,
        unassignedHolds,
        estimatedTotal: cat.nightlyRate * nights,
        eligibleRooms: eligibleRooms.map((r) => ({
          id: r.id,
          roomNumber: r.roomNumber,
          categoryKey: r.categoryKey,
          floor: r.floor,
          maxGuests: r.maxGuests,
          effectiveRate: getEffectiveRoomRate(state, r),
          description: r.description || cat.description,
          amenities: r.amenities && r.amenities.length > 0 ? r.amenities : cat.amenities,
          imageUrl: r.imageUrl || cat.imageUrl,
        })),
      };
    });

    res.json({ checkInDate, checkOutDate, guests, nights, categories });
  });

  app.post('/api/public/bookings', async (req, res) => {
    await withStoreLock(() => {
      const state = loadStore();
      pruneExpiredHolds(state);

      const idemKey = getIdempotencyKey(req);
      if (idemKey && state.idempotencyRecords?.[`bk:${idemKey}`]) {
        const hit = state.idempotencyRecords[`bk:${idemKey}`];
        res.status(hit.status).json(hit.body);
        return;
      }

      const categoryKey = safeString(req.body?.categoryKey, 30) as RoomCategoryKey;
      const preferredRoomId = safeString(req.body?.preferredRoomId, 40) || null;
      const checkInDate = safeString(req.body?.checkInDate, 20);
      const checkOutDate = safeString(req.body?.checkOutDate, 20);
      const guests = Math.max(1, Math.min(8, Math.floor(Number(req.body?.guests) || 1)));
      const guestName = safeString(req.body?.guestName, 100);
      const guestPhone = safeString(req.body?.guestPhone, 40);
      const guestEmail = safeString(req.body?.guestEmail, 120);
      const specialRequests = safeString(req.body?.specialRequests, 300);

      const category = state.categories.find((c) => c.key === categoryKey);
      if (!category) {
        res.status(400).json({ error: 'Selected room category does not exist.' });
        return;
      }
      if (!isIsoDate(checkInDate) || !isIsoDate(checkOutDate)) {
        res.status(400).json({ error: 'Please provide valid check-in and check-out dates.' });
        return;
      }
      const nights = computeNights(checkInDate, checkOutDate);
      if (nights < 1) {
        res.status(400).json({ error: 'Check-out date must be at least one night after check-in.' });
        return;
      }
      if (guests > category.maxGuests) {
        res.status(400).json({ error: `${category.name} accommodates up to ${category.maxGuests} guests.` });
        return;
      }
      if (!guestName || !guestPhone || !guestEmail || !guestEmail.includes('@')) {
        res.status(400).json({ error: 'Guest name, phone number, and a valid email address are required.' });
        return;
      }

      const rawMethod = safeString(req.body?.paymentMethodIntended, 40).toUpperCase() as PaymentMethod;
      const allowedBookingMethods = (state.config.paymentMethods || []).filter(
        (m) => m.enabled && m.departments.includes('HOTEL'),
      );
      if (rawMethod && !allowedBookingMethods.some((m) => m.id === rawMethod) && rawMethod !== 'CARD_TRANSFER') {
        res.status(400).json({ error: 'Selected payment intention is not enabled for room bookings.' });
        return;
      }
      const paymentMethodIntended: PaymentMethod | null = rawMethod || null;

      const { eligibleRooms, availableCount } = getSellableCategoryCount(
        state,
        checkInDate,
        checkOutDate,
        guests,
        categoryKey,
      );
      if (availableCount <= 0 || eligibleRooms.length === 0) {
        res.status(409).json({ error: `No ${category.name} rooms are currently available for those dates.` });
        return;
      }

      let chosenRoom = null;
      if (preferredRoomId) {
        chosenRoom = eligibleRooms.find((r) => r.id === preferredRoomId) || null;
        if (!chosenRoom) {
          res.status(409).json({
            error: 'The selected room is no longer available for those dates (it may be held, booked, dirty, or blocked). Please choose another room.',
          });
          return;
        }
      }

      // Server-authoritative pricing & temporary 30-minute reservation hold
      const nightlyRateApplied = chosenRoom ? getEffectiveRoomRate(state, chosenRoom) : category.nightlyRate;
      const totalAmount = nightlyRateApplied * nights;
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const holdExpiresAt = new Date(nowMs + HOLD_DURATION_MS).toISOString();
      const ref = nextRef(state, 'booking');

      const subtotalAmount = totalAmount;
      const chargesAmount = 0;

      let initialPaymentStatus: PaymentStatus = 'UNPAID';
      let initialPaymentRef: string | null = null;
      if (paymentMethodIntended) {
        const payRef = nextRef(state, 'payment');
        initialPaymentRef = payRef;
        initialPaymentStatus = 'PAYMENT_INTENDED';
        state.payments.unshift({
          ref: payRef,
          targetType: 'BOOKING',
          targetRef: ref,
          department: 'HOTEL',
          amountDue: totalAmount,
          amountSubmitted: 0,
          paymentMethod: paymentMethodIntended,
          customerReference: 'AWAITING_PAYMENT',
          payerName: guestName,
          status: 'PAYMENT_INTENDED',
          submittedAt: now,
          history: [
            {
              action: 'Payment intention recorded',
              status: 'PAYMENT_INTENDED',
              actor: guestName,
              note: `Guest selected ${paymentMethodIntended.replace(/_/g, ' ')} for ₦${totalAmount.toLocaleString()} (unverified).`,
              timestamp: now,
            },
          ],
        });
      }

      const booking = {
        ref,
        categoryKey,
        assignedRoomId: chosenRoom ? chosenRoom.id : null,
        assignedRoomNumber: chosenRoom ? chosenRoom.roomNumber : null,
        checkInDate,
        checkOutDate,
        nights,
        guests,
        nightlyRateApplied,
        subtotalAmount,
        chargesAmount,
        totalAmount,
        guestName,
        guestPhone,
        guestEmail,
        specialRequests: specialRequests || undefined,
        bookingStatus: 'AWAITING_PAYMENT' as const,
        paymentMethodIntended,
        paymentStatus: initialPaymentStatus,
        paymentRef: initialPaymentRef,
        holdExpiresAt,
        createdAt: now,
        updatedAt: now,
        checkedInAt: null,
        checkedOutAt: null,
      };

      state.bookings.unshift(booking);
      appendAudit(state, {
        entityType: 'BOOKING',
        entityRef: ref,
        action: 'BOOKING_CREATED',
        summary: `${guestName} requested ${category.name}${chosenRoom ? ` (Room ${chosenRoom.roomNumber} held)` : ' (category hold)'} for ${nights} night(s) (${checkInDate} → ${checkOutDate}), total ₦${totalAmount.toLocaleString()}${paymentMethodIntended ? ` · Payment intention: ${paymentMethodIntended}` : ''}. Hold expires ${holdExpiresAt}.`,
        actorName: guestName,
        actorEmail: guestEmail,
        actorRole: 'GUEST',
      });

      const responseBody = {
        booking: {
          ref: booking.ref,
          categoryKey: booking.categoryKey,
          categoryName: category.name,
          checkInDate: booking.checkInDate,
          checkOutDate: booking.checkOutDate,
          nights: booking.nights,
          guests: booking.guests,
          nightlyRateApplied: booking.nightlyRateApplied,
          subtotalAmount: booking.subtotalAmount,
          chargesAmount: booking.chargesAmount,
          totalAmount: booking.totalAmount,
          bookingStatus: booking.bookingStatus,
          paymentMethodIntended: booking.paymentMethodIntended,
          paymentStatus: booking.paymentStatus,
          paymentRef: booking.paymentRef,
          assignedRoomNumber: booking.assignedRoomNumber,
          holdExpiresAt: booking.holdExpiresAt,
          createdAt: booking.createdAt,
        },
        bankDetails: state.config.bankDetails,
      };
      if (idemKey) recordIdempotency(state, `bk:${idemKey}`, 201, responseBody);
      saveStore(state);
      res.status(201).json(responseBody);
    });
  });

  app.get('/api/public/bookings/:ref', (req, res) => {
    const state = loadStore();
    const ref = safeString(req.params.ref, 40).toUpperCase();
    const booking = state.bookings.find((b) => b.ref.toUpperCase() === ref);
    if (!booking) {
      res.status(404).json({ error: 'Reservation reference not found.' });
      return;
    }
    const category = state.categories.find((c) => c.key === booking.categoryKey);
    const payment = booking.paymentRef
      ? state.payments.find((p) => p.ref === booking.paymentRef)
      : null;

    // Return only non-sensitive status fields for public reference lookup
    res.json({
      booking: {
        ref: booking.ref,
        categoryKey: booking.categoryKey,
        categoryName: category?.name ?? booking.categoryKey,
        checkInDate: booking.checkInDate,
        checkOutDate: booking.checkOutDate,
        nights: booking.nights,
        guests: booking.guests,
        nightlyRateApplied: booking.nightlyRateApplied,
        subtotalAmount: booking.subtotalAmount ?? booking.totalAmount,
        chargesAmount: booking.chargesAmount ?? 0,
        totalAmount: booking.totalAmount,
        bookingStatus: booking.bookingStatus,
        paymentMethodIntended: booking.paymentMethodIntended ?? null,
        paymentStatus: booking.paymentStatus,
        assignedRoomNumber: booking.assignedRoomNumber,
        paymentRef: booking.paymentRef,
        holdExpiresAt: booking.holdExpiresAt ?? null,
        rejectionReason: payment?.status === 'REJECTED' ? payment.rejectionReason : null,
        createdAt: booking.createdAt,
        updatedAt: booking.updatedAt,
      },
    });
  });

  app.get('/api/public/menu/:department', (req, res) => {
    const state = loadStore();
    const rawDept = safeString(req.params.department, 30).toUpperCase();
    const department = (['RESTAURANT', 'BAR', 'ROOM_SERVICE'].includes(rawDept)
      ? rawDept
      : 'RESTAURANT') as DepartmentKey;

    const items = state.menuItems
      .filter((m) => m.department === department && m.isActive)
      .map((m) => ({
        id: m.id,
        department: m.department,
        category: m.category,
        name: m.name,
        description: m.description,
        priceNgn: m.priceNgn,
        imageUrl: m.imageUrl,
        isAvailable: m.isAvailable,
        prepTimeMinutes: m.prepTimeMinutes,
        fulfilmentInfo: m.fulfilmentInfo,
        isDemoData: m.isDemoData,
        updatedAt: m.updatedAt,
      }));

    res.json({ department, items });
  });

  app.get('/api/public/qr/:department/:code', async (req, res) => {
    await withStoreLock(() => {
      const state = loadStore();
      const code = safeString(req.params.code, 40).toUpperCase();
      const dept = safeString(req.params.department, 20).toLowerCase() as QRDepartmentKey;

      const route = state.qrRoutes.find((r) => r.code.toUpperCase() === code);
      if (!route) {
        res.status(404).json({ error: 'QR destination not recognised.' });
        return;
      }
      if (route.department !== dept) {
        res.status(404).json({ error: 'QR department does not match this code configuration.' });
        return;
      }

      const validation = validateQRRouteConfig(state, route);
      if (validation.status === 'INVALID_CONFIG') {
        res.status(409).json({
          error: `This QR destination has an invalid configuration: ${validation.issue}`,
          code: route.code,
          targetLabel: route.targetLabel,
          isActive: false,
          configStatus: 'INVALID_CONFIG',
        });
        return;
      }
      if (validation.status === 'DEACTIVATED') {
        res.status(403).json({
          error: 'This QR destination is currently unavailable. Please contact hotel staff or reach our WhatsApp desk for assistance.',
          code: route.code,
          targetLabel: route.targetLabel,
          isActive: false,
          configStatus: 'DEACTIVATED',
        });
        return;
      }

      route.scanCount += 1;
      const now = new Date().toISOString();
      route.updatedAt = now;
      if (!Array.isArray(route.auditHistory)) route.auditHistory = [];
      // Record compact scan heartbeat without bloating history forever
      route.auditHistory.push({
        action: 'SCAN',
        actor: 'Guest QR Scan',
        note: `Resolved ${route.targetLabel} (scan #${route.scanCount})`,
        timestamp: now,
      });
      if (route.auditHistory.length > 40) {
        route.auditHistory = route.auditHistory.slice(-40);
      }
      saveStore(state);

      const menuDepartment: DepartmentKey =
        route.customMenuDepartment ??
        (route.department === 'bar' ? 'BAR' : route.department === 'room' ? 'ROOM_SERVICE' : 'RESTAURANT');

      res.json({
        resolution: {
          code: route.code,
          department: route.department,
          menuDepartment,
          targetLabel: route.targetLabel,
          roomId: route.roomId ?? null,
          isActive: route.isActive,
          destinationPath: route.destinationPath,
          hotelName: state.config.hotelName,
          tagline: state.config.tagline,
          whatsappNumber: state.config.whatsappNumber,
          whatsappE164: state.config.whatsappE164,
        },
      });
    });
  });

  app.post('/api/public/orders', async (req, res) => {
    await withStoreLock(() => {
      const state = loadStore();

      const idemKey = getIdempotencyKey(req);
      if (idemKey && state.idempotencyRecords?.[`ord:${idemKey}`]) {
        const hit = state.idempotencyRecords[`ord:${idemKey}`];
        res.status(hit.status).json(hit.body);
        return;
      }

      const rawDept = safeString(req.body?.department, 30).toUpperCase();
      const qrCode = safeString(req.body?.qrCode, 40).toUpperCase() || null;
      const guestName = safeString(req.body?.guestName, 80) || 'Guest';
      const guestPhone = safeString(req.body?.guestPhone, 40);
      const notes = safeString(req.body?.notes, 280);
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!['RESTAURANT', 'BAR', 'ROOM_SERVICE'].includes(rawDept)) {
        res.status(400).json({ error: 'Invalid department.' });
        return;
      }

      let department = rawDept as DepartmentKey;
      let locationLabel = safeString(req.body?.locationLabel, 60);

      if (qrCode) {
        const route = state.qrRoutes.find((r) => r.code.toUpperCase() === qrCode);
        if (!route) {
          res.status(404).json({ error: 'QR route not found and cannot accept orders.' });
          return;
        }
        const validation = validateQRRouteConfig(state, route);
        if (validation.status !== 'ACTIVE') {
          res.status(403).json({
            error:
              validation.status === 'INVALID_CONFIG'
                ? `This QR route has an invalid configuration (${validation.issue}) and cannot accept orders.`
                : 'This QR route is deactivated and cannot accept new orders.',
          });
          return;
        }
        const authoritativeDept: DepartmentKey =
          route.customMenuDepartment ??
          (route.department === 'bar' ? 'BAR' : route.department === 'room' ? 'ROOM_SERVICE' : 'RESTAURANT');

        // Reject client tampering with department against QR route
        if (department !== authoritativeDept) {
          res.status(403).json({
            error: `Department mismatch: QR ${route.code} is assigned to ${authoritativeDept}, not ${department}.`,
          });
          return;
        }
        department = authoritativeDept;
        locationLabel = route.targetLabel;
      } else if (department === 'ROOM_SERVICE') {
        // Direct room-service access without a room QR MUST identify a real room number
        const cleaned = locationLabel.trim();
        const normalizedRoom = cleaned.replace(/^room\s+/i, '').trim();
        const matchedRoom = state.rooms.find(
          (r) =>
            r.roomNumber.toLowerCase() === normalizedRoom.toLowerCase() ||
            `room ${r.roomNumber}`.toLowerCase() === cleaned.toLowerCase(),
        );
        if (!matchedRoom) {
          res.status(400).json({
            error: 'Please select a valid room number before submitting a room-service order.',
          });
          return;
        }
        locationLabel = `Room ${matchedRoom.roomNumber}`;
      }

      if (!locationLabel) {
        locationLabel =
          department === 'BAR' ? 'Bar Counter' : 'Restaurant Dine-In';
      }

      if (rawItems.length === 0) {
        res.status(400).json({ error: 'Please select at least one item to place an order.' });
        return;
      }

      const lines: OrderItemLine[] = [];
      let totalAmount = 0;

      for (const raw of rawItems) {
        const menuItemId = safeString(raw?.menuItemId, 40);
        const quantity = Math.floor(Number(raw?.quantity) || 0);
        if (!menuItemId || quantity < 1 || quantity > 30) {
          res.status(400).json({ error: 'Invalid order item or quantity (must be between 1 and 30).' });
          return;
        }
        const item = state.menuItems.find((m) => m.id === menuItemId);
        if (!item) {
          res.status(404).json({ error: 'One or more selected menu items do not exist.' });
          return;
        }
        if (item.department !== department) {
          res.status(403).json({
            error: `Department isolation: "${item.name}" belongs to ${item.department} and cannot be ordered through ${department}.`,
          });
          return;
        }
        if (!item.isActive || !item.isAvailable) {
          res.status(409).json({ error: `"${item.name}" is currently unavailable.` });
          return;
        }
        // Server-authoritative unit price
        const lineTotalNgn = item.priceNgn * quantity;
        totalAmount += lineTotalNgn;
        lines.push({
          menuItemId: item.id,
          name: item.name,
          unitPriceNgn: item.priceNgn,
          quantity,
          lineTotalNgn,
        });
      }

      const rawPaymentMethod = safeString(req.body?.paymentMethodIntended, 40).toUpperCase() as PaymentMethod;
      const scope = department as PaymentDepartmentScope;
      const allowedOrderMethods = (state.config.paymentMethods || []).filter(
        (m) => m.enabled && m.departments.includes(scope),
      );
      if (rawPaymentMethod && !allowedOrderMethods.some((m) => m.id === rawPaymentMethod) && rawPaymentMethod !== 'CARD_TRANSFER') {
        res.status(400).json({ error: `Selected payment method is not enabled for ${department}.` });
        return;
      }
      const paymentMethodIntended: PaymentMethod | null = rawPaymentMethod || null;

      const now = new Date().toISOString();
      const ref = nextRef(state, 'order');
      const subtotalAmount = totalAmount;
      const chargesAmount = 0;

      let initialPaymentStatus: PaymentStatus = 'UNPAID';
      let initialPaymentRef: string | null = null;
      if (paymentMethodIntended) {
        const payRef = nextRef(state, 'payment');
        initialPaymentRef = payRef;
        initialPaymentStatus = 'PAYMENT_INTENDED';
        state.payments.unshift({
          ref: payRef,
          targetType: 'ORDER',
          targetRef: ref,
          department,
          amountDue: totalAmount,
          amountSubmitted: 0,
          paymentMethod: paymentMethodIntended,
          customerReference: 'AWAITING_PAYMENT',
          payerName: guestName,
          status: 'PAYMENT_INTENDED',
          submittedAt: now,
          history: [
            {
              action: 'Payment intention recorded',
              status: 'PAYMENT_INTENDED',
              actor: guestName,
              note: `Guest selected ${paymentMethodIntended.replace(/_/g, ' ')} for ${department} (${locationLabel}), ₦${totalAmount.toLocaleString()} (unverified).`,
              timestamp: now,
            },
          ],
        });
      }

      const order = {
        ref,
        department,
        qrCode,
        locationLabel,
        guestName,
        guestPhone: guestPhone || undefined,
        notes: notes || undefined,
        items: lines,
        subtotalAmount,
        chargesAmount,
        totalAmount,
        orderStatus: 'NEW' as OrderStatus,
        paymentMethodIntended,
        paymentStatus: initialPaymentStatus,
        paymentRef: initialPaymentRef,
        createdAt: now,
        updatedAt: now,
      };

      state.orders.unshift(order);
      appendAudit(state, {
        entityType: 'ORDER',
        entityRef: ref,
        action: 'ORDER_CREATED',
        summary: `${department} order from ${locationLabel}${qrCode ? ` (${qrCode})` : ''} — ${lines.length} line(s), total ₦${totalAmount.toLocaleString()}${paymentMethodIntended ? ` · Payment intention: ${paymentMethodIntended}` : ''}.`,
        actorName: guestName,
        actorEmail: 'guest@qr.local',
        actorRole: 'GUEST',
      });

      const responseBody = { order, bankDetails: state.config.bankDetails };
      if (idemKey) recordIdempotency(state, `ord:${idemKey}`, 201, responseBody);
      saveStore(state);
      res.status(201).json(responseBody);
    });
  });

  app.get('/api/public/orders/:ref', (req, res) => {
    const state = loadStore();
    const ref = safeString(req.params.ref, 40).toUpperCase();
    const order = state.orders.find((o) => o.ref.toUpperCase() === ref);
    if (!order) {
      res.status(404).json({ error: 'Order reference not found.' });
      return;
    }
    const payment = order.paymentRef ? state.payments.find((p) => p.ref === order.paymentRef) : null;
    res.json({
      order: {
        ref: order.ref,
        department: order.department,
        locationLabel: order.locationLabel,
        items: order.items,
        subtotalAmount: order.subtotalAmount ?? order.totalAmount,
        chargesAmount: order.chargesAmount ?? 0,
        totalAmount: order.totalAmount,
        notes: order.notes,
        orderStatus: order.orderStatus,
        paymentMethodIntended: order.paymentMethodIntended ?? null,
        paymentStatus: order.paymentStatus,
        paymentRef: order.paymentRef,
        rejectionReason: payment?.status === 'REJECTED' ? payment.rejectionReason : null,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      },
    });
  });

  // Deduped WhatsApp handoff audit logger (never creates orders, bookings, or payments; never changes status)
  app.post('/api/public/whatsapp-handoff', async (req, res) => {
    await withStoreLock(() => {
      const state = loadStore();
      const targetType = safeString(req.body?.targetType, 20).toUpperCase();
      const targetRef = safeString(req.body?.targetRef, 40).toUpperCase();
      if (!['BOOKING', 'ORDER'].includes(targetType) || !targetRef) {
        res.status(400).json({ error: 'Valid targetType and targetRef are required.' });
        return;
      }
      const target =
        targetType === 'BOOKING'
          ? state.bookings.find((b) => b.ref.toUpperCase() === targetRef)
          : state.orders.find((o) => o.ref.toUpperCase() === targetRef);
      if (!target) {
        res.status(404).json({ error: `${targetType} reference not found.` });
        return;
      }
      // Deduplicate repeated clicks within 60 seconds
      const cutoff = Date.now() - 60_000;
      const recentlyLogged = state.auditLogs.some(
        (l) =>
          l.entityRef === target.ref &&
          l.action === 'WHATSAPP_HANDOFF_OPENED' &&
          new Date(l.timestamp).getTime() >= cutoff,
      );
      if (!recentlyLogged) {
        appendAudit(state, {
          entityType: targetType === 'BOOKING' ? 'BOOKING' : 'ORDER',
          entityRef: target.ref,
          action: 'WHATSAPP_HANDOFF_OPENED',
          summary: `Guest opened WhatsApp click-to-chat handoff for ${target.ref} (status unchanged: ${target.paymentStatus}).`,
          actorName: target.guestName || 'Guest',
          actorEmail: 'guest@whatsapp.handoff',
          actorRole: 'GUEST',
        });
        saveStore(state);
      }
      res.json({ ok: true, ref: target.ref, logged: !recentlyLogged });
    });
  });

  // Genuine receipt image/PDF upload endpoint (strict magic-byte check, max 4 MB decoded, saved to disk)
  app.post('/api/public/payments/receipt', async (req, res) => {
    await withStoreLock(() => {
      const state = loadStore();
      const targetType = safeString(req.body?.targetType, 20).toUpperCase();
      const targetRef = safeString(req.body?.targetRef, 40).toUpperCase();
      const originalName = safeString(req.body?.filename, 120) || 'receipt';
      const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';

      if (!['BOOKING', 'ORDER'].includes(targetType) || !targetRef) {
        res.status(400).json({ error: 'Valid targetType and targetRef are required.' });
        return;
      }
      const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        res.status(400).json({ error: 'Receipt must be uploaded as a valid image (PNG, JPG, WEBP) or PDF.' });
        return;
      }

      const targetExists =
        targetType === 'BOOKING'
          ? state.bookings.some((b) => b.ref.toUpperCase() === targetRef)
          : state.orders.some((o) => o.ref.toUpperCase() === targetRef);
      if (!targetExists) {
        res.status(404).json({ error: `${targetType} reference not found.` });
        return;
      }

      const buf = Buffer.from(match[2], 'base64');
      if (buf.length < 32 || buf.length > 4 * 1024 * 1024) {
        res.status(400).json({ error: 'Receipt file size must be between 32 bytes and 4 MB.' });
        return;
      }

      const detected = detectReceiptMime(buf);
      if (!detected) {
        res.status(400).json({ error: 'Unsupported file format. Upload PNG, JPG, WEBP, or PDF.' });
        return;
      }

      const storedFilename = `rcpt-${targetRef.replace(/[^A-Z0-9-]/g, '')}-${crypto.randomUUID()}${detected.ext}`;
      getReceiptsDir();
      const fullPath = resolveSafeReceiptPath(storedFilename);
      fs.writeFileSync(fullPath, buf);

      res.status(201).json({
        receipt: {
          storedFilename,
          originalName,
          mimeType: detected.mime,
          sizeBytes: buf.length,
        },
      });
    });
  });

  // Guest submits payment reference — NEVER auto-verifies!
  app.post('/api/public/payments/submit', async (req, res) => {
    await withStoreLock(() => {
      const state = loadStore();

      const idemKey = getIdempotencyKey(req);
      if (idemKey && state.idempotencyRecords?.[`pay:${idemKey}`]) {
        const hit = state.idempotencyRecords[`pay:${idemKey}`];
        res.status(hit.status).json(hit.body);
        return;
      }

      const targetType = safeString(req.body?.targetType, 20).toUpperCase();
      const targetRef = safeString(req.body?.targetRef, 40).toUpperCase();
      const paymentMethod = safeString(req.body?.paymentMethod, 30).toUpperCase() as PaymentMethod;
      const customerReference = safeString(req.body?.customerReference, 80);
      const amountSubmitted = Math.round(Number(req.body?.amountSubmitted) || 0);
      const payerName = safeString(req.body?.payerName, 100) || 'Guest';
      const evidenceNote = safeString(req.body?.evidenceNote, 240);
      const evidenceFilenameRaw = safeString(req.body?.evidenceFilename, 140);
      const evidenceStoredRef = safeString(req.body?.evidenceStoredFilename, 140);

      // Verify claimed stored receipt actually exists on disk inside receipts dir
      let evidenceStored = false;
      let evidenceMimeType: string | undefined;
      let evidenceSizeBytes: number | undefined;
      let evidenceFilename = evidenceFilenameRaw || undefined;

      if (evidenceStoredRef && /^rcpt-[A-Z0-9-]+-[a-f0-9-]+\.(png|jpg|webp|pdf)$/i.test(evidenceStoredRef)) {
        try {
          const full = resolveSafeReceiptPath(evidenceStoredRef);
          if (fs.existsSync(full)) {
            const stat = fs.statSync(full);
            evidenceStored = true;
            evidenceFilename = evidenceStoredRef;
            evidenceSizeBytes = stat.size;
            evidenceMimeType = evidenceStoredRef.endsWith('.pdf')
              ? 'application/pdf'
              : evidenceStoredRef.endsWith('.png')
                ? 'image/png'
                : evidenceStoredRef.endsWith('.webp')
                  ? 'image/webp'
                  : 'image/jpeg';
          }
        } catch {
          // Ignore unsafe path
        }
      }

      if (!['BOOKING', 'ORDER'].includes(targetType)) {
        res.status(400).json({ error: 'Invalid payment target type.' });
        return;
      }
      const allowedAllMethods: PaymentMethod[] = [
        'BANK_TRANSFER',
        'POS_FRONT_DESK',
        'CASH_FRONT_DESK',
        'CASH_DEPARTMENT',
        'WHATSAPP_ASSISTANCE',
        'CARD_TRANSFER',
      ];
      if (!allowedAllMethods.includes(paymentMethod)) {
        res.status(400).json({ error: 'Invalid payment method.' });
        return;
      }
      if (!customerReference || customerReference.length < 3) {
        res.status(400).json({ error: 'Please enter a payment or transfer reference.' });
        return;
      }
      if (amountSubmitted <= 0) {
        res.status(400).json({ error: 'Please enter a valid payment amount in NGN.' });
        return;
      }

      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      let amountDue = 0;
      let department: 'HOTEL' | DepartmentKey = 'HOTEL';

      if (targetType === 'BOOKING') {
        const booking = state.bookings.find((b) => b.ref.toUpperCase() === targetRef);
        if (!booking) {
          res.status(404).json({ error: 'Reservation reference not found.' });
          return;
        }
        if (booking.paymentStatus === 'VERIFIED') {
          res.status(409).json({ error: 'Payment for this reservation is already verified.' });
          return;
        }
        if (booking.bookingStatus === 'EXPIRED' || booking.bookingStatus === 'CANCELLED') {
          res.status(409).json({ error: 'This reservation has expired or been cancelled. Please create a new reservation.' });
          return;
        }
        amountDue = booking.totalAmount;
        department = 'HOTEL';

        const existingPayment = booking.paymentRef
          ? state.payments.find((p) => p.ref === booking.paymentRef)
          : null;
        if (
          existingPayment &&
          existingPayment.status === 'PAYMENT_SUBMITTED' &&
          existingPayment.customerReference.toLowerCase() === customerReference.toLowerCase()
        ) {
          const dupBody = {
            payment: {
              ref: existingPayment.ref,
              status: existingPayment.status,
              amountDue: existingPayment.amountDue,
              amountSubmitted: existingPayment.amountSubmitted,
              evidenceStored: Boolean(existingPayment.evidenceStored),
            },
          };
          if (idemKey) recordIdempotency(state, `pay:${idemKey}`, 200, dupBody);
          res.status(200).json(dupBody);
          return;
        }

        let payment;
        if (existingPayment && existingPayment.status === 'PAYMENT_INTENDED') {
          existingPayment.paymentMethod = paymentMethod;
          existingPayment.customerReference = customerReference;
          existingPayment.amountSubmitted = amountSubmitted;
          existingPayment.payerName = payerName;
          existingPayment.evidenceNote = evidenceNote || existingPayment.evidenceNote;
          existingPayment.evidenceFilename = evidenceFilename || existingPayment.evidenceFilename;
          existingPayment.evidenceStored = evidenceStored || existingPayment.evidenceStored;
          existingPayment.evidenceMimeType = evidenceMimeType || existingPayment.evidenceMimeType;
          existingPayment.evidenceSizeBytes = evidenceSizeBytes || existingPayment.evidenceSizeBytes;
          existingPayment.status = 'PAYMENT_SUBMITTED';
          existingPayment.submittedAt = now;
          existingPayment.history.push({
            action: 'Payment reference submitted by guest',
            status: 'PAYMENT_SUBMITTED',
            actor: payerName,
            note: `Ref ${customerReference} · ₦${amountSubmitted.toLocaleString()}${evidenceStored ? ' (receipt uploaded)' : ''} (awaiting staff verification)`,
            timestamp: now,
          });
          payment = existingPayment;
        } else {
          const ref = nextRef(state, 'payment');
          payment = {
            ref,
            targetType: 'BOOKING' as const,
            targetRef: booking.ref,
            department,
            amountDue,
            amountSubmitted,
            paymentMethod,
            customerReference,
            evidenceNote: evidenceNote || undefined,
            evidenceFilename,
            evidenceStored,
            evidenceMimeType,
            evidenceSizeBytes,
            payerName,
            status: 'PAYMENT_SUBMITTED' as PaymentStatus,
            submittedAt: now,
            history: [
              {
                action: 'Payment reference submitted by guest',
                status: 'PAYMENT_SUBMITTED' as PaymentStatus,
                actor: payerName,
                note: `Ref ${customerReference} · ₦${amountSubmitted.toLocaleString()}${evidenceStored ? ' (receipt uploaded)' : ''} (awaiting staff verification)`,
                timestamp: now,
              },
            ],
          };
          state.payments.unshift(payment);
        }

        booking.paymentRef = payment.ref;
        booking.paymentMethodIntended = paymentMethod;
        booking.paymentStatus = 'PAYMENT_SUBMITTED';
        if (booking.bookingStatus === 'PENDING' || booking.bookingStatus === 'AWAITING_PAYMENT') {
          booking.bookingStatus = 'PAYMENT_SUBMITTED';
          booking.holdExpiresAt = new Date(nowMs + PAYMENT_REVIEW_HOLD_MS).toISOString();
        }
        booking.updatedAt = now;

        appendAudit(state, {
          entityType: 'PAYMENT',
          entityRef: payment.ref,
          action: 'PAYMENT_SUBMITTED',
          summary: `Booking ${booking.ref} payment reference submitted (${customerReference}, ₦${amountSubmitted.toLocaleString()}${evidenceStored ? ', receipt file stored' : ''}). Awaiting staff verification.`,
          actorName: payerName,
          actorEmail: booking.guestEmail,
          actorRole: 'GUEST',
        });
        const responseBody = {
          payment: {
            ref: payment.ref,
            status: payment.status,
            amountDue,
            amountSubmitted,
            evidenceStored: Boolean(payment.evidenceStored),
          },
        };
        if (idemKey) recordIdempotency(state, `pay:${idemKey}`, 201, responseBody);
        saveStore(state);
        res.status(201).json(responseBody);
        return;
      }

      const order = state.orders.find((o) => o.ref.toUpperCase() === targetRef);
      if (!order) {
        res.status(404).json({ error: 'Order reference not found.' });
        return;
      }
      if (order.paymentStatus === 'VERIFIED') {
        res.status(409).json({ error: 'Payment for this order is already verified.' });
        return;
      }
      amountDue = order.totalAmount;
      department = order.department;

      const existingOrdPayment = order.paymentRef
        ? state.payments.find((p) => p.ref === order.paymentRef)
        : null;
      if (
        existingOrdPayment &&
        existingOrdPayment.status === 'PAYMENT_SUBMITTED' &&
        existingOrdPayment.customerReference.toLowerCase() === customerReference.toLowerCase()
      ) {
        const dupBody = {
          payment: {
            ref: existingOrdPayment.ref,
            status: existingOrdPayment.status,
            amountDue: existingOrdPayment.amountDue,
            amountSubmitted: existingOrdPayment.amountSubmitted,
            evidenceStored: Boolean(existingOrdPayment.evidenceStored),
          },
        };
        if (idemKey) recordIdempotency(state, `pay:${idemKey}`, 200, dupBody);
        res.status(200).json(dupBody);
        return;
      }

      let payment;
      if (existingOrdPayment && existingOrdPayment.status === 'PAYMENT_INTENDED') {
        existingOrdPayment.paymentMethod = paymentMethod;
        existingOrdPayment.customerReference = customerReference;
        existingOrdPayment.amountSubmitted = amountSubmitted;
        existingOrdPayment.payerName = payerName;
        existingOrdPayment.evidenceNote = evidenceNote || existingOrdPayment.evidenceNote;
        existingOrdPayment.evidenceFilename = evidenceFilename || existingOrdPayment.evidenceFilename;
        existingOrdPayment.evidenceStored = evidenceStored || existingOrdPayment.evidenceStored;
        existingOrdPayment.evidenceMimeType = evidenceMimeType || existingOrdPayment.evidenceMimeType;
        existingOrdPayment.evidenceSizeBytes = evidenceSizeBytes || existingOrdPayment.evidenceSizeBytes;
        existingOrdPayment.status = 'PAYMENT_SUBMITTED';
        existingOrdPayment.submittedAt = now;
        existingOrdPayment.history.push({
          action: 'Payment reference submitted by guest',
          status: 'PAYMENT_SUBMITTED',
          actor: payerName,
          note: `Ref ${customerReference} · ₦${amountSubmitted.toLocaleString()}${evidenceStored ? ' (receipt uploaded)' : ''} (awaiting staff verification)`,
          timestamp: now,
        });
        payment = existingOrdPayment;
      } else {
        const ref = nextRef(state, 'payment');
        payment = {
          ref,
          targetType: 'ORDER' as const,
          targetRef: order.ref,
          department,
          amountDue,
          amountSubmitted,
          paymentMethod,
          customerReference,
          evidenceNote: evidenceNote || undefined,
          evidenceFilename,
          evidenceStored,
          evidenceMimeType,
          evidenceSizeBytes,
          payerName,
          status: 'PAYMENT_SUBMITTED' as PaymentStatus,
          submittedAt: now,
          history: [
            {
              action: 'Payment reference submitted by guest',
              status: 'PAYMENT_SUBMITTED' as PaymentStatus,
              actor: payerName,
              note: `Ref ${customerReference} · ₦${amountSubmitted.toLocaleString()}${evidenceStored ? ' (receipt uploaded)' : ''} (awaiting staff verification)`,
              timestamp: now,
            },
          ],
        };
        state.payments.unshift(payment);
      }

      order.paymentRef = payment.ref;
      order.paymentMethodIntended = paymentMethod;
      order.paymentStatus = 'PAYMENT_SUBMITTED';
      order.updatedAt = now;

      appendAudit(state, {
        entityType: 'PAYMENT',
        entityRef: payment.ref,
        action: 'PAYMENT_SUBMITTED',
        summary: `${order.department} order ${order.ref} payment reference submitted (${customerReference}, ₦${amountSubmitted.toLocaleString()}${evidenceStored ? ', receipt file stored' : ''}). Awaiting staff verification.`,
        actorName: payerName,
        actorEmail: 'guest@qr.local',
        actorRole: 'GUEST',
      });
      const responseBody = {
        payment: {
          ref: payment.ref,
          status: payment.status,
          amountDue,
          amountSubmitted,
          evidenceStored: Boolean(payment.evidenceStored),
        },
      };
      if (idemKey) recordIdempotency(state, `pay:${idemKey}`, 201, responseBody);
      saveStore(state);
      res.status(201).json(responseBody);
    });
  });

  // =========================================================================
  // BRANAMA AI GUEST CONCIERGE (Server-side Gemini Interactions API)
  // =========================================================================

  app.post('/api/public/concierge', async (req, res) => {
    const state = loadStore();
    const message = safeString(req.body?.message, 600);
    const context = safeString(req.body?.context, 60) || 'Hotel Lobby';
    const locationLabel = safeString(req.body?.locationLabel, 60);

    if (!message) {
      res.status(400).json({ error: 'Please type a question for the Branama AI concierge.' });
      return;
    }

    const today = todayIsoDate();
    const tomorrowDate = new Date(`${today}T00:00:00Z`);
    tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
    const tomorrow = tomorrowDate.toISOString().slice(0, 10);

    const roomSnapshot = state.categories.map((cat) => {
      const avail = getAvailableRoomsForDates(state, today, tomorrow, 1, cat.key).length;
      return `- ${cat.name} (${cat.key}): ₦${cat.nightlyRate.toLocaleString()}/night, max ${cat.maxGuests} guests, ${avail} currently sellable tonight.`;
    }).join('\n');

    const menuSnapshot = (['RESTAURANT', 'BAR', 'ROOM_SERVICE'] as DepartmentKey[])
      .map((dept) => {
        const items = state.menuItems
          .filter((m) => m.department === dept && m.isActive && m.isAvailable)
          .map((m) => `  • ${m.name} (${m.category}): ₦${m.priceNgn.toLocaleString()} — ${m.prepTimeMinutes} mins`)
          .join('\n');
        return `${dept} (Demo menu):\n${items || '  • No active items'}`;
      })
      .join('\n\n');

    // Optional exact-reference lookup for order/booking status questions (no PII leaked)
    const ordMatch = message.match(/TAREX-ORD-\d+/i);
    const bkMatch = message.match(/TAREX-BK-\d+/i);
    let refSnapshot = '';
    if (ordMatch) {
      const ord = state.orders.find((o) => o.ref.toUpperCase() === ordMatch[0].toUpperCase());
      if (ord) {
        refSnapshot += `\nLIVE ORDER LOOKUP (${ord.ref}): Department ${ord.department}, Location ${ord.locationLabel}, Status ${ord.orderStatus}, Payment ${ord.paymentStatus}, Total ₦${ord.totalAmount.toLocaleString()}.`;
      } else {
        refSnapshot += `\nLIVE ORDER LOOKUP (${ordMatch[0].toUpperCase()}): Not found.`;
      }
    }
    if (bkMatch) {
      const bk = state.bookings.find((b) => b.ref.toUpperCase() === bkMatch[0].toUpperCase());
      if (bk) {
        refSnapshot += `\nLIVE BOOKING LOOKUP (${bk.ref}): Category ${bk.categoryKey}, Room ${bk.assignedRoomNumber || 'Pending assignment'}, Dates ${bk.checkInDate} to ${bk.checkOutDate}, Booking Status ${bk.bookingStatus}, Payment ${bk.paymentStatus}, Total ₦${bk.totalAmount.toLocaleString()}.`;
      } else {
        refSnapshot += `\nLIVE BOOKING LOOKUP (${bkMatch[0].toUpperCase()}): Not found.`;
      }
    }

    const systemInstruction = `You are the Branama AI Guest Concierge for ${state.config.hotelName}, located in ${state.config.cityState}. Tagline: "${state.config.tagline}".
Current guest context: ${context}${locationLabel ? ` (${locationLabel})` : ''}.

OFFICIAL HOTEL POLICIES (from Front Office Tariff Sheet):
${state.config.policies.map((p) => `- ${p}`).join('\n')}

LIVE ROOM INVENTORY & CONFIGURED RATES (${state.config.totalRooms} rooms total):
${roomSnapshot}

LIVE MENU ITEMS & PRICES (All menu items are clearly marked sample demonstration data):
${menuSnapshot}${refSnapshot}

STRICT RULES:
1. Answer warmly, concisely, and accurately in 2–5 short sentences or clean bullet points using ONLY the live data above.
2. NEVER invent room availability, prices, discounts, confirmation numbers, or claim that a payment or booking is confirmed.
3. For booking requests, invite the guest to open the Hotel Booking flow.
4. For food/drinks/room-service orders, route the guest to the exact department menu (Restaurant, Bar, or Room Service).
5. If asked about reception or payment verification, note that all payments are deliberately verified by authorised Front Office staff and guests must present valid ID at check-in.
6. Also return a clean JSON object with keys: "reply" (string) and "actions" (array of 0-3 suggested buttons).`;

    const contextUsed = locationLabel ? `${context} · ${locationLabel}` : context;
    const ai = getGeminiClient();
    if (!ai) {
      const grounded = buildGroundedConciergeReply(state, message, context, locationLabel);
      res.json({
        reply: grounded.reply,
        actions: grounded.actions,
        source: 'LOCAL_GROUNDED',
        contextUsed,
        fallbackNotice: 'Answered directly from live Tarex hotel records.',
      });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: message,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string', description: 'Concise hospitality answer grounded strictly in live data.' },
              actions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    type: {
                      type: 'string',
                      enum: ['OPEN_BOOKING', 'OPEN_MENU', 'OPEN_TRACKER', 'OPEN_RECEPTION'],
                    },
                    department: {
                      type: 'string',
                      enum: ['RESTAURANT', 'BAR', 'ROOM_SERVICE'],
                    },
                    categoryKey: {
                      type: 'string',
                      enum: ['STANDARD', 'DELUXE', 'EXECUTIVE_DELUXE', 'STUDIO'],
                    },
                  },
                  required: ['label', 'type'],
                },
              },
            },
            required: ['reply', 'actions'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as { reply?: string; actions?: ConciergeAction[] };
      const safeActions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 3) : [];
      res.json({
        reply: parsed.reply || 'I can help you browse rooms, restaurant dishes, bar drinks, or room service.',
        actions: safeActions,
        source: 'GEMINI',
        contextUsed,
      });
    } catch {
      // Deterministic grounded fallback eliminates HTTP 502 whenever Gemini is unavailable
      const grounded = buildGroundedConciergeReply(state, message, context, locationLabel);
      res.json({
        reply: grounded.reply,
        actions: grounded.actions,
        source: 'LOCAL_GROUNDED',
        contextUsed,
        fallbackNotice: 'Answered directly from live Tarex hotel records (AI provider unavailable).',
      });
    }
  });

  // =========================================================================
  // STAFF PROTECTED ROUTES
  // =========================================================================

  app.get('/api/staff/overview', requireAuth, (req: AuthedRequest, res) => {
    const state = loadStore();
    if (pruneExpiredHolds(state)) saveStore(state);
    const today = todayIsoDate();
    const roomCounts: Record<RoomStatus, number> = {
      AVAILABLE: 0,
      RESERVED: 0,
      OCCUPIED: 0,
      EMPTY: 0,
      UNAVAILABLE: 0,
    };
    let housekeepingPending = 0;

    for (const r of state.rooms) {
      roomCounts[r.status] += 1;
      if (r.housekeepingStatus === 'DIRTY' || r.housekeepingStatus === 'IN_PROGRESS') {
        housekeepingPending += 1;
      }
    }

    const todaysArrivals = state.bookings.filter(
      (b) => b.checkInDate === today && ['CONFIRMED', 'PAYMENT_VERIFIED', 'PAYMENT_SUBMITTED'].includes(b.bookingStatus),
    ).length;
    const todaysDepartures = state.bookings.filter(
      (b) => b.checkOutDate === today && b.bookingStatus === 'CHECKED_IN',
    ).length;
    const pendingBookings = state.bookings.filter(
      (b) => ['PENDING', 'AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAYMENT_VERIFIED'].includes(b.bookingStatus),
    ).length;
    const paymentsAwaitingVerification = state.payments.filter(
      (p) => p.status === 'PAYMENT_SUBMITTED',
    ).length;

    const openOrders = {
      RESTAURANT: state.orders.filter((o) => o.department === 'RESTAURANT' && !['COMPLETED', 'CANCELLED'].includes(o.orderStatus)).length,
      BAR: state.orders.filter((o) => o.department === 'BAR' && !['COMPLETED', 'CANCELLED'].includes(o.orderStatus)).length,
      ROOM_SERVICE: state.orders.filter((o) => o.department === 'ROOM_SERVICE' && !['COMPLETED', 'CANCELLED'].includes(o.orderStatus)).length,
    };

    const verifiedRevenueNgn = state.payments
      .filter((p) => p.status === 'VERIFIED')
      .reduce((sum, p) => sum + p.amountDue, 0);

    res.json({
      summary: {
        totalRooms: state.rooms.length,
        roomCounts,
        housekeepingPending,
        todaysArrivals,
        todaysDepartures,
        pendingBookings,
        paymentsAwaitingVerification,
        openOrders,
        verifiedRevenueNgn,
        demoMode: true,
        backendLabel: state.config.backendLabel,
      },
      viewerRole: req.staffUser?.role,
    });
  });

  app.get('/api/staff/rooms', requireAuth, (_req, res) => {
    const state = loadStore();
    res.json({
      categories: state.categories,
      rooms: state.rooms.map((r) => ({
        ...r,
        effectiveRate: getEffectiveRoomRate(state, r),
      })),
    });
  });

  app.patch(
    '/api/staff/categories/:key',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const key = safeString(req.params.key, 30).toUpperCase() as RoomCategoryKey;
      const cat = state.categories.find((c) => c.key === key);
      if (!cat) {
        res.status(404).json({ error: 'Room category not found.' });
        return;
      }
      const now = new Date().toISOString();
      const changes: string[] = [];

      if (req.body?.nightlyRate !== undefined) {
        const nextRate = Math.round(Number(req.body.nightlyRate));
        if (!Number.isFinite(nextRate) || nextRate < 1000 || nextRate > 10000000) {
          res.status(400).json({ error: 'Please enter a valid nightly rate in NGN.' });
          return;
        }
        const oldPrice = cat.nightlyRate;
        if (oldPrice !== nextRate) {
          cat.nightlyRate = nextRate;
          state.priceHistory.unshift({
            id: `ph-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            targetType: 'ROOM_CATEGORY',
            targetId: cat.key,
            targetName: cat.name,
            oldPrice,
            newPrice: nextRate,
            staffEmail: req.staffUser!.email,
            staffName: req.staffUser!.name,
            staffRole: req.staffUser!.role,
            createdAt: now,
          });
          changes.push(`rate ₦${oldPrice.toLocaleString()}→₦${nextRate.toLocaleString()}`);
        }
      }

      if (typeof req.body?.description === 'string' && req.body.description.trim()) {
        cat.description = safeString(req.body.description, 320);
        changes.push('description');
      }
      if (Array.isArray(req.body?.amenities)) {
        cat.amenities = req.body.amenities
          .map((a: unknown) => safeString(a, 50))
          .filter(Boolean)
          .slice(0, 12);
        changes.push('amenities');
      }
      if (typeof req.body?.imageUrl === 'string') {
        const img = safeString(req.body.imageUrl, 400);
        if (img === '') {
          cat.imageUrl = undefined;
          changes.push('cleared image');
        } else if (isSafeHttpsOrRelativeUrl(img)) {
          cat.imageUrl = img;
          changes.push('photo');
        } else {
          res.status(400).json({ error: 'Image URL must start with https://, http://, or /.' });
          return;
        }
      }

      cat.updatedAt = now;
      cat.updatedBy = req.staffUser!.name;
      if (changes.length > 0) {
        appendAudit(state, {
          entityType: 'RATE',
          entityRef: cat.key,
          action: 'CATEGORY_UPDATED',
          summary: `${cat.name} updated: ${changes.join(', ')}.`,
          actorName: req.staffUser!.name,
          actorEmail: req.staffUser!.email,
          actorRole: req.staffUser!.role,
        });
      }
      saveStore(state);
      res.json({ category: cat });
    },
  );

  app.patch(
    '/api/staff/rooms/:id',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const room = state.rooms.find((r) => r.id === req.params.id);
      if (!room) {
        res.status(404).json({ error: 'Room not found.' });
        return;
      }
      const now = new Date().toISOString();
      const changes: string[] = [];

      if (typeof req.body?.roomNumber === 'string' && req.body.roomNumber.trim()) {
        if (!['ADMIN', 'MANAGEMENT'].includes(req.staffUser!.role)) {
          res.status(403).json({ error: 'Only Management or Admin can rename room numbers.' });
          return;
        }
        const nextNum = safeString(req.body.roomNumber, 16);
        const dup = state.rooms.find((r) => r.id !== room.id && r.roomNumber.toLowerCase() === nextNum.toLowerCase());
        if (dup) {
          res.status(409).json({ error: `Room number ${nextNum} is already assigned.` });
          return;
        }
        if (nextNum !== room.roomNumber) {
          changes.push(`number ${room.roomNumber}→${nextNum}`);
          room.roomNumber = nextNum;
          room.isDemoNumber = false;
        }
      }

      if (req.body?.nightlyRateOverride !== undefined) {
        if (!['ADMIN', 'MANAGEMENT'].includes(req.staffUser!.role)) {
          res.status(403).json({ error: 'Only Management or Admin can change room rates.' });
          return;
        }
        const rawOverride = req.body.nightlyRateOverride;
        const oldRate = getEffectiveRoomRate(state, room);
        if (rawOverride === null || rawOverride === '') {
          room.nightlyRateOverride = null;
          changes.push('cleared rate override');
        } else {
          const num = Math.round(Number(rawOverride));
          if (!Number.isFinite(num) || num < 1000) {
            res.status(400).json({ error: 'Invalid room rate override.' });
            return;
          }
          room.nightlyRateOverride = num;
          state.priceHistory.unshift({
            id: `ph-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            targetType: 'ROOM_OVERRIDE',
            targetId: room.id,
            targetName: `Room ${room.roomNumber}`,
            oldPrice: oldRate,
            newPrice: num,
            staffEmail: req.staffUser!.email,
            staffName: req.staffUser!.name,
            staffRole: req.staffUser!.role,
            createdAt: now,
          });
          changes.push(`rate override ₦${num.toLocaleString()}`);
        }
      }

      if (typeof req.body?.description === 'string') {
        if (!['ADMIN', 'MANAGEMENT'].includes(req.staffUser!.role)) {
          res.status(403).json({ error: 'Only Management or Admin can edit room descriptions.' });
          return;
        }
        room.description = safeString(req.body.description, 320) || undefined;
        changes.push('description');
      }
      if (Array.isArray(req.body?.amenities)) {
        if (!['ADMIN', 'MANAGEMENT'].includes(req.staffUser!.role)) {
          res.status(403).json({ error: 'Only Management or Admin can edit room amenities.' });
          return;
        }
        room.amenities = req.body.amenities
          .map((a: unknown) => safeString(a, 50))
          .filter(Boolean)
          .slice(0, 12);
        changes.push('amenities');
      }
      if (typeof req.body?.imageUrl === 'string') {
        if (!['ADMIN', 'MANAGEMENT'].includes(req.staffUser!.role)) {
          res.status(403).json({ error: 'Only Management or Admin can change room photos.' });
          return;
        }
        const img = safeString(req.body.imageUrl, 400);
        if (img === '') {
          room.imageUrl = undefined;
          changes.push('cleared photo');
        } else if (isSafeHttpsOrRelativeUrl(img)) {
          room.imageUrl = img;
          changes.push('photo');
        } else {
          res.status(400).json({ error: 'Room photo URL must start with https://, http://, or /.' });
          return;
        }
      }

      if (typeof req.body?.housekeepingStatus === 'string') {
        const hk = req.body.housekeepingStatus.toUpperCase() as HousekeepingStatus;
        if (['CLEANED', 'INSPECTED', 'DIRTY', 'IN_PROGRESS', 'MAINTENANCE'].includes(hk)) {
          if (hk !== room.housekeepingStatus) {
            changes.push(`housekeeping ${room.housekeepingStatus}→${hk}`);
            room.housekeepingStatus = hk;
          }
        }
      }

      if (typeof req.body?.status === 'string') {
        const nextStatus = req.body.status.toUpperCase() as RoomStatus;
        if (!['AVAILABLE', 'RESERVED', 'OCCUPIED', 'EMPTY', 'UNAVAILABLE'].includes(nextStatus)) {
          res.status(400).json({ error: 'Invalid room status.' });
          return;
        }
        // Prevent returning dirty/maintenance room directly to AVAILABLE without clearing housekeeping
        if (nextStatus === 'AVAILABLE' && (room.housekeepingStatus === 'DIRTY' || room.housekeepingStatus === 'MAINTENANCE')) {
          res.status(409).json({
            error: `Room ${room.roomNumber} cannot become AVAILABLE while housekeeping is ${room.housekeepingStatus}. Clear housekeeping first.`,
          });
          return;
        }
        if (nextStatus !== room.status) {
          changes.push(`status ${room.status}→${nextStatus}`);
          room.status = nextStatus;
          if (nextStatus === 'AVAILABLE') {
            room.occupancyStatus = 'VACANT';
            room.reservationStatus = 'NONE';
            room.unavailableReason = undefined;
            room.activeBookingRef = null;
          } else if (nextStatus === 'EMPTY') {
            room.occupancyStatus = 'VACANT';
            room.reservationStatus = 'NONE';
            room.activeBookingRef = null;
          } else if (nextStatus === 'OCCUPIED') {
            room.occupancyStatus = 'OCCUPIED';
            room.reservationStatus = 'ASSIGNED';
          } else if (nextStatus === 'RESERVED') {
            room.occupancyStatus = 'VACANT';
            room.reservationStatus = 'ASSIGNED';
          } else if (nextStatus === 'UNAVAILABLE') {
            room.occupancyStatus = 'VACANT';
            room.unavailableReason = safeString(req.body?.unavailableReason, 180) || 'Blocked by management';
          }
        }
      }

      if (typeof req.body?.unavailableReason === 'string' && room.status === 'UNAVAILABLE') {
        room.unavailableReason = safeString(req.body.unavailableReason, 180) || 'Blocked by management';
      }
      if (typeof req.body?.notes === 'string') {
        room.notes = safeString(req.body.notes, 240);
      }

      room.updatedAt = now;
      if (changes.length > 0) {
        appendAudit(state, {
          entityType: 'ROOM',
          entityRef: room.roomNumber,
          action: 'ROOM_UPDATED',
          summary: `Room ${room.roomNumber}: ${changes.join(', ')}.`,
          actorName: req.staffUser!.name,
          actorEmail: req.staffUser!.email,
          actorRole: req.staffUser!.role,
        });
      }
      saveStore(state);
      res.json({ room: { ...room, effectiveRate: getEffectiveRoomRate(state, room) } });
    },
  );

  // Release room from EMPTY after housekeeping inspection
  app.post(
    '/api/staff/rooms/:id/release-housekeeping',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const room = state.rooms.find((r) => r.id === req.params.id);
      if (!room) {
        res.status(404).json({ error: 'Room not found.' });
        return;
      }
      const now = new Date().toISOString();
      room.housekeepingStatus = 'INSPECTED';
      room.status = 'AVAILABLE';
      room.occupancyStatus = 'VACANT';
      room.reservationStatus = 'NONE';
      room.unavailableReason = undefined;
      room.activeBookingRef = null;
      room.updatedAt = now;

      appendAudit(state, {
        entityType: 'ROOM',
        entityRef: room.roomNumber,
        action: 'HOUSEKEEPING_CLEARED',
        summary: `Room ${room.roomNumber} cleared housekeeping (INSPECTED) and returned to AVAILABLE.`,
        actorName: req.staffUser!.name,
        actorEmail: req.staffUser!.email,
        actorRole: req.staffUser!.role,
      });
      saveStore(state);
      res.json({ room: { ...room, effectiveRate: getEffectiveRoomRate(state, room) } });
    },
  );

  // BOOKINGS MANAGEMENT
  app.get(
    '/api/staff/bookings',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE'),
    (_req, res) => {
      const state = loadStore();
      if (pruneExpiredHolds(state)) saveStore(state);
      res.json({ bookings: state.bookings, categories: state.categories, rooms: state.rooms });
    },
  );

  app.post(
    '/api/staff/bookings/:ref/assign-room',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const booking = state.bookings.find((b) => b.ref === req.params.ref);
      if (!booking) {
        res.status(404).json({ error: 'Reservation not found.' });
        return;
      }
      const roomId = safeString(req.body?.roomId, 40);
      const room = state.rooms.find((r) => r.id === roomId);
      if (!room) {
        res.status(404).json({ error: 'Selected room not found.' });
        return;
      }
      if (room.status === 'UNAVAILABLE') {
        res.status(409).json({ error: `Room ${room.roomNumber} is UNAVAILABLE (${room.unavailableReason || 'blocked'}).` });
        return;
      }
      if (isRoomBlockedByBooking(state, room.id, booking.checkInDate, booking.checkOutDate, booking.ref)) {
        res.status(409).json({ error: `Room ${room.roomNumber} already has an overlapping reservation for those dates.` });
        return;
      }

      // Free previously assigned room if it was only reserved for this booking
      if (booking.assignedRoomId && booking.assignedRoomId !== room.id) {
        const prev = state.rooms.find((r) => r.id === booking.assignedRoomId);
        if (prev && prev.activeBookingRef === booking.ref && prev.status === 'RESERVED') {
          prev.status = 'AVAILABLE';
          prev.reservationStatus = 'NONE';
          prev.activeBookingRef = null;
        }
      }

      const now = new Date().toISOString();
      booking.assignedRoomId = room.id;
      booking.assignedRoomNumber = room.roomNumber;
      if (booking.paymentStatus === 'VERIFIED' || booking.bookingStatus === 'PAYMENT_VERIFIED') {
        booking.bookingStatus = 'CONFIRMED';
      }
      booking.updatedAt = now;

      if (room.status === 'AVAILABLE' || room.status === 'EMPTY') {
        room.status = 'RESERVED';
        room.reservationStatus = 'ASSIGNED';
        room.activeBookingRef = booking.ref;
        room.updatedAt = now;
      }

      appendAudit(state, {
        entityType: 'BOOKING',
        entityRef: booking.ref,
        action: 'ROOM_ASSIGNED',
        summary: `Assigned Room ${room.roomNumber} to ${booking.ref} (${booking.guestName}); room status set to ${room.status}.`,
        actorName: req.staffUser!.name,
        actorEmail: req.staffUser!.email,
        actorRole: req.staffUser!.role,
      });
      saveStore(state);
      res.json({ booking, room });
    },
  );

  app.post(
    '/api/staff/bookings/:ref/transition',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const booking = state.bookings.find((b) => b.ref === req.params.ref);
      if (!booking) {
        res.status(404).json({ error: 'Reservation not found.' });
        return;
      }
      const action = safeString(req.body?.action, 30).toUpperCase();
      const now = new Date().toISOString();

      if (action === 'CONFIRM') {
        if (!booking.assignedRoomId) {
          res.status(400).json({ error: 'Assign a room before confirming this reservation.' });
          return;
        }
        const room = state.rooms.find((r) => r.id === booking.assignedRoomId);
        if (!room || room.status === 'UNAVAILABLE') {
          res.status(409).json({ error: 'Assigned room is unavailable.' });
          return;
        }
        if (isRoomBlockedByBooking(state, room.id, booking.checkInDate, booking.checkOutDate, booking.ref)) {
          res.status(409).json({ error: 'Overlapping confirmed reservation detected on this room.' });
          return;
        }
        booking.bookingStatus = 'CONFIRMED';
        booking.updatedAt = now;
        if (room.status === 'AVAILABLE') {
          room.status = 'RESERVED';
          room.reservationStatus = 'ASSIGNED';
          room.activeBookingRef = booking.ref;
          room.updatedAt = now;
        }
      } else if (action === 'CHECK_IN') {
        if (!booking.assignedRoomId) {
          res.status(400).json({ error: 'Assign a room before checking in the guest.' });
          return;
        }
        if (booking.paymentStatus !== 'VERIFIED') {
          res.status(409).json({ error: 'Tariff policy: Please verify payment before check-in.' });
          return;
        }
        const room = state.rooms.find((r) => r.id === booking.assignedRoomId);
        if (!room || room.status === 'UNAVAILABLE') {
          res.status(409).json({ error: 'Assigned room is unavailable for check-in.' });
          return;
        }
        if (room.housekeepingStatus === 'DIRTY' || room.housekeepingStatus === 'MAINTENANCE') {
          res.status(409).json({ error: `Room ${room.roomNumber} requires housekeeping clearance before check-in.` });
          return;
        }
        booking.bookingStatus = 'CHECKED_IN';
        booking.checkedInAt = now;
        booking.updatedAt = now;
        room.status = 'OCCUPIED';
        room.occupancyStatus = 'OCCUPIED';
        room.reservationStatus = 'ASSIGNED';
        room.activeBookingRef = booking.ref;
        room.updatedAt = now;
      } else if (action === 'CHECK_OUT') {
        if (booking.bookingStatus !== 'CHECKED_IN') {
          res.status(409).json({ error: 'Only CHECKED_IN guests can be checked out.' });
          return;
        }
        booking.bookingStatus = 'CHECKED_OUT';
        booking.checkedOutAt = now;
        booking.updatedAt = now;
        if (booking.assignedRoomId) {
          const room = state.rooms.find((r) => r.id === booking.assignedRoomId);
          if (room) {
            // EMPTY is physical vacancy — NOT automatically AVAILABLE until housekeeping clears it!
            room.status = 'EMPTY';
            room.occupancyStatus = 'VACANT';
            room.reservationStatus = 'NONE';
            room.housekeepingStatus = 'DIRTY';
            room.activeBookingRef = null;
            room.notes = `Checked out ${booking.ref} — awaiting housekeeping clearance`;
            room.updatedAt = now;
          }
        }
      } else if (action === 'CANCEL') {
        booking.bookingStatus = 'CANCELLED';
        booking.updatedAt = now;
        if (booking.assignedRoomId) {
          const room = state.rooms.find((r) => r.id === booking.assignedRoomId);
          if (room && room.activeBookingRef === booking.ref && room.status === 'RESERVED') {
            room.status = 'AVAILABLE';
            room.reservationStatus = 'NONE';
            room.activeBookingRef = null;
            room.updatedAt = now;
          }
        }
      } else {
        res.status(400).json({ error: 'Unsupported booking transition.' });
        return;
      }

      appendAudit(state, {
        entityType: 'BOOKING',
        entityRef: booking.ref,
        action: `BOOKING_${action}`,
        summary: `Booking ${booking.ref} transitioned to ${booking.bookingStatus}${booking.assignedRoomNumber ? ` (Room ${booking.assignedRoomNumber})` : ''}.`,
        actorName: req.staffUser!.name,
        actorEmail: req.staffUser!.email,
        actorRole: req.staffUser!.role,
      });
      saveStore(state);
      res.json({ booking });
    },
  );

  // ORDERS MANAGEMENT (role-scoped)
  app.get('/api/staff/orders', requireAuth, (req: AuthedRequest, res) => {
    const state = loadStore();
    const role = req.staffUser!.role;
    let filtered = state.orders;
    if (role === 'RESTAURANT') {
      filtered = state.orders.filter((o) => o.department === 'RESTAURANT' || o.department === 'ROOM_SERVICE');
    } else if (role === 'BAR') {
      filtered = state.orders.filter((o) => o.department === 'BAR');
    }
    res.json({ orders: filtered });
  });

  app.post('/api/staff/orders/:ref/status', requireAuth, (req: AuthedRequest, res) => {
    const state = loadStore();
    const order = state.orders.find((o) => o.ref === req.params.ref);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const role = req.staffUser!.role;
    if (role === 'RESTAURANT' && order.department === 'BAR') {
      res.status(403).json({ error: 'Restaurant staff cannot modify Bar orders.' });
      return;
    }
    if (role === 'BAR' && order.department !== 'BAR') {
      res.status(403).json({ error: 'Bar staff can only modify Bar orders.' });
      return;
    }

    const nextStatus = safeString(req.body?.status, 30).toUpperCase() as OrderStatus;
    const allowed = getAllowedOrderTransitions(order.department, order.orderStatus);
    if (!allowed.includes(nextStatus)) {
      res.status(409).json({
        error: `Cannot move ${order.department} order from ${order.orderStatus} to ${nextStatus}. Allowed: ${allowed.join(', ') || 'none'}.`,
      });
      return;
    }

    const prev = order.orderStatus;
    order.orderStatus = nextStatus;
    order.updatedAt = new Date().toISOString();
    appendAudit(state, {
      entityType: 'ORDER',
      entityRef: order.ref,
      action: 'ORDER_STATUS_UPDATED',
      summary: `${order.department} order ${order.ref} (${order.locationLabel}): ${prev} → ${nextStatus}.`,
      actorName: req.staffUser!.name,
      actorEmail: req.staffUser!.email,
      actorRole: req.staffUser!.role,
    });
    saveStore(state);
    res.json({ order });
  });

  // PAYMENT VERIFICATION
  app.get('/api/staff/payments', requireAuth, (req: AuthedRequest, res) => {
    const state = loadStore();
    const role = req.staffUser!.role;
    let payments = state.payments;
    if (role === 'RESTAURANT') {
      payments = state.payments.filter((p) => p.department === 'RESTAURANT' || p.department === 'ROOM_SERVICE');
    } else if (role === 'BAR') {
      payments = state.payments.filter((p) => p.department === 'BAR');
    }
    res.json({ payments });
  });

  // Protected receipt preview/download — only authorised staff for the payment's department
  app.get(
    '/api/staff/payments/:ref/receipt',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE', 'RESTAURANT', 'BAR'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const payment = state.payments.find((p) => p.ref === req.params.ref);
      if (!payment) {
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }
      const role = req.staffUser!.role;
      if (role === 'RESTAURANT' && !['RESTAURANT', 'ROOM_SERVICE'].includes(payment.department)) {
        res.status(403).json({ error: 'Not authorised to view receipts outside Restaurant/Room Service.' });
        return;
      }
      if (role === 'BAR' && payment.department !== 'BAR') {
        res.status(403).json({ error: 'Not authorised to view receipts outside Bar.' });
        return;
      }
      if (!payment.evidenceStored || !payment.evidenceFilename) {
        res.status(404).json({ error: 'No stored receipt file is attached to this payment.' });
        return;
      }
      try {
        const fullPath = resolveSafeReceiptPath(payment.evidenceFilename);
        if (!fs.existsSync(fullPath)) {
          res.status(404).json({ error: 'Stored receipt file was not found on disk.' });
          return;
        }
        res.setHeader('Content-Type', payment.evidenceMimeType || 'application/octet-stream');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', `inline; filename="${path.basename(payment.evidenceFilename)}"`);
        res.sendFile(fullPath);
      } catch {
        res.status(400).json({ error: 'Invalid receipt path.' });
      }
    },
  );

  app.post(
    '/api/staff/payments/:ref/decide',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE', 'RESTAURANT', 'BAR'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const payment = state.payments.find((p) => p.ref === req.params.ref);
      if (!payment) {
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }
      const role = req.staffUser!.role;
      if (role === 'RESTAURANT' && !['RESTAURANT', 'ROOM_SERVICE'].includes(payment.department)) {
        res.status(403).json({ error: 'Not authorised to verify payments outside Restaurant/Room Service.' });
        return;
      }
      if (role === 'BAR' && payment.department !== 'BAR') {
        res.status(403).json({ error: 'Not authorised to verify payments outside Bar.' });
        return;
      }

      const decision = safeString(req.body?.decision, 20).toUpperCase();
      const reason = safeString(req.body?.reason, 240);
      const now = new Date().toISOString();

      if (decision === 'VERIFY') {
        const isInPersonIntended =
          payment.status === 'PAYMENT_INTENDED' &&
          ['POS_FRONT_DESK', 'CASH_FRONT_DESK', 'CASH_DEPARTMENT', 'WHATSAPP_ASSISTANCE'].includes(payment.paymentMethod);
        if (payment.status !== 'PAYMENT_SUBMITTED' && !isInPersonIntended) {
          res.status(409).json({
            error:
              payment.status === 'PAYMENT_INTENDED'
                ? 'Guest must submit a transfer reference before verifying a bank transfer.'
                : `Cannot verify payment from status ${payment.status}.`,
          });
          return;
        }
        if (isInPersonIntended) {
          payment.amountSubmitted = payment.amountDue;
          payment.customerReference = `${payment.paymentMethod}-CONFIRMED`;
        }
        if (payment.amountSubmitted < payment.amountDue) {
          res.status(409).json({
            error: `Amount submitted (₦${payment.amountSubmitted.toLocaleString()}) is less than amount due (₦${payment.amountDue.toLocaleString()}). Reject or collect balance first.`,
          });
          return;
        }
        payment.status = 'VERIFIED';
        payment.verifiedAt = now;
        payment.verifiedByName = req.staffUser!.name;
        payment.verifiedByEmail = req.staffUser!.email;
        payment.verifiedByRole = req.staffUser!.role;
        payment.rejectionReason = null;
        payment.history.push({
          action: isInPersonIntended ? 'In-person payment verified by staff' : 'Verified by authorised staff',
          status: 'VERIFIED',
          actor: `${req.staffUser!.name} (${req.staffUser!.role})`,
          note: reason || `Confirmed ₦${payment.amountDue.toLocaleString()} (${payment.paymentMethod.replace(/_/g, ' ')}).`,
          timestamp: now,
        });
      } else if (decision === 'REJECT') {
        if (!reason) {
          res.status(400).json({ error: 'A rejection reason is required.' });
          return;
        }
        payment.status = 'REJECTED';
        payment.verifiedAt = now;
        payment.verifiedByName = req.staffUser!.name;
        payment.verifiedByEmail = req.staffUser!.email;
        payment.verifiedByRole = req.staffUser!.role;
        payment.rejectionReason = reason;
        payment.history.push({
          action: 'Rejected by authorised staff',
          status: 'REJECTED',
          actor: `${req.staffUser!.name} (${req.staffUser!.role})`,
          note: reason,
          timestamp: now,
        });
      } else if (decision === 'REFUND') {
        if (!['ADMIN', 'MANAGEMENT', 'FRONT_OFFICE'].includes(role)) {
          res.status(403).json({ error: 'Only Front Office, Management, or Admin can mark refunds.' });
          return;
        }
        payment.status = 'REFUNDED';
        payment.history.push({
          action: 'Refund recorded',
          status: 'REFUNDED',
          actor: `${req.staffUser!.name} (${req.staffUser!.role})`,
          note: reason || 'Demo refund logged',
          timestamp: now,
        });
      } else {
        res.status(400).json({ error: 'Decision must be VERIFY, REJECT, or REFUND.' });
        return;
      }

      // Propagate payment status to target booking or order
      if (payment.targetType === 'BOOKING') {
        const booking = state.bookings.find((b) => b.ref === payment.targetRef);
        if (booking) {
          booking.paymentStatus = payment.status;
          if (payment.status === 'VERIFIED' && ['PENDING', 'AWAITING_PAYMENT', 'PAYMENT_SUBMITTED'].includes(booking.bookingStatus)) {
            booking.bookingStatus = booking.assignedRoomId ? 'CONFIRMED' : 'PAYMENT_VERIFIED';
            booking.holdExpiresAt = null;
          } else if (payment.status === 'REJECTED' && booking.bookingStatus === 'PAYMENT_SUBMITTED') {
            booking.bookingStatus = 'AWAITING_PAYMENT';
            booking.holdExpiresAt = new Date(Date.now() + HOLD_DURATION_MS).toISOString();
          } else if (payment.status === 'REFUNDED') {
            booking.holdExpiresAt = null;
          }
          booking.updatedAt = now;
        }
      } else {
        const order = state.orders.find((o) => o.ref === payment.targetRef);
        if (order) {
          order.paymentStatus = payment.status;
          order.updatedAt = now;
        }
      }

      appendAudit(state, {
        entityType: 'PAYMENT',
        entityRef: payment.ref,
        action: `PAYMENT_${decision}`,
        summary: `Payment ${payment.ref} for ${payment.targetRef} marked ${payment.status}${reason ? ` — ${reason}` : ''}.`,
        actorName: req.staffUser!.name,
        actorEmail: req.staffUser!.email,
        actorRole: req.staffUser!.role,
      });
      saveStore(state);
      res.json({ payment });
    },
  );

  // MENU MANAGEMENT & PRICE CONTROL
  app.get('/api/staff/menu', requireAuth, (_req, res) => {
    const state = loadStore();
    res.json({
      items: state.menuItems,
      priceHistory: state.priceHistory,
    });
  });

  app.post(
    '/api/staff/menu',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const rawDept = safeString(req.body?.department, 30).toUpperCase();
      if (!['RESTAURANT', 'BAR', 'ROOM_SERVICE'].includes(rawDept)) {
        res.status(400).json({ error: 'Department must be RESTAURANT, BAR, or ROOM_SERVICE.' });
        return;
      }
      const name = safeString(req.body?.name, 100);
      const category = safeString(req.body?.category, 60);
      const description = safeString(req.body?.description, 260);
      const priceNgn = Math.round(Number(req.body?.priceNgn));
      const prepTimeMinutes = Math.max(1, Math.min(180, Math.round(Number(req.body?.prepTimeMinutes) || 15)));
      const fulfilmentInfo = safeString(req.body?.fulfilmentInfo, 160) || 'Prepared to order';

      if (!name || !category || !Number.isFinite(priceNgn) || priceNgn <= 0) {
        res.status(400).json({ error: 'Product name, category, and positive NGN price are required.' });
        return;
      }

      const rawImageUrl = safeString(req.body?.imageUrl, 400);
      if (rawImageUrl && !isSafeHttpsOrRelativeUrl(rawImageUrl)) {
        res.status(400).json({ error: 'Image URL must start with https://, http://, or /.' });
        return;
      }

      const now = new Date().toISOString();
      const id = `${rawDept.slice(0, 3).toLowerCase()}-${Date.now()}`;
      const newItem = {
        id,
        department: rawDept as DepartmentKey,
        category,
        name,
        description: description || 'Demo menu item',
        priceNgn,
        imageUrl: rawImageUrl || undefined,
        isAvailable: req.body?.isAvailable !== false,
        isActive: req.body?.isActive !== false,
        prepTimeMinutes,
        fulfilmentInfo,
        isDemoData: true as const,
        updatedAt: now,
        updatedBy: req.staffUser!.name,
      };
      state.menuItems.push(newItem);
      appendAudit(state, {
        entityType: 'MENU',
        entityRef: id,
        action: 'MENU_ITEM_CREATED',
        summary: `Added ${name} (${rawDept}) at ₦${priceNgn.toLocaleString()}.`,
        actorName: req.staffUser!.name,
        actorEmail: req.staffUser!.email,
        actorRole: req.staffUser!.role,
      });
      saveStore(state);
      res.status(201).json({ item: newItem });
    },
  );

  app.patch(
    '/api/staff/menu/:id',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const item = state.menuItems.find((m) => m.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Menu item not found.' });
        return;
      }
      const now = new Date().toISOString();
      const changes: string[] = [];

      if (typeof req.body?.name === 'string' && req.body.name.trim()) {
        item.name = safeString(req.body.name, 100);
        changes.push('name');
      }
      if (typeof req.body?.description === 'string') {
        item.description = safeString(req.body.description, 260);
        changes.push('description');
      }
      if (typeof req.body?.category === 'string' && req.body.category.trim()) {
        item.category = safeString(req.body.category, 60);
        changes.push('category');
      }
      if (typeof req.body?.fulfilmentInfo === 'string') {
        item.fulfilmentInfo = safeString(req.body.fulfilmentInfo, 160);
      }
      if (typeof req.body?.prepTimeMinutes === 'number' && req.body.prepTimeMinutes > 0) {
        item.prepTimeMinutes = Math.round(req.body.prepTimeMinutes);
      }
      if (typeof req.body?.imageUrl === 'string') {
        const img = safeString(req.body.imageUrl, 400);
        if (img === '') {
          item.imageUrl = undefined;
          changes.push('cleared photo');
        } else if (isSafeHttpsOrRelativeUrl(img)) {
          item.imageUrl = img;
          changes.push('photo');
        } else {
          res.status(400).json({ error: 'Image URL must start with https://, http://, or /.' });
          return;
        }
      }
      if (typeof req.body?.isAvailable === 'boolean' && req.body.isAvailable !== item.isAvailable) {
        item.isAvailable = req.body.isAvailable;
        changes.push(item.isAvailable ? 'in stock' : 'out of stock');
      }
      if (typeof req.body?.isActive === 'boolean' && req.body.isActive !== item.isActive) {
        item.isActive = req.body.isActive;
        changes.push(item.isActive ? 'activated' : 'deactivated');
      }
      if (req.body?.priceNgn !== undefined) {
        const nextPrice = Math.round(Number(req.body.priceNgn));
        if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
          res.status(400).json({ error: 'Price must be a positive number in NGN.' });
          return;
        }
        if (nextPrice !== item.priceNgn) {
          const oldPrice = item.priceNgn;
          item.priceNgn = nextPrice;
          state.priceHistory.unshift({
            id: `ph-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            targetType: 'MENU_ITEM',
            targetId: item.id,
            targetName: `${item.name} (${item.department})`,
            oldPrice,
            newPrice: nextPrice,
            staffEmail: req.staffUser!.email,
            staffName: req.staffUser!.name,
            staffRole: req.staffUser!.role,
            createdAt: now,
          });
          changes.push(`price ₦${oldPrice.toLocaleString()}→₦${nextPrice.toLocaleString()}`);
        }
      }

      item.updatedAt = now;
      item.updatedBy = req.staffUser!.name;
      if (changes.length > 0) {
        appendAudit(state, {
          entityType: 'MENU',
          entityRef: item.id,
          action: 'MENU_ITEM_UPDATED',
          summary: `${item.name}: ${changes.join(', ')}.`,
          actorName: req.staffUser!.name,
          actorEmail: req.staffUser!.email,
          actorRole: req.staffUser!.role,
        });
      }
      saveStore(state);
      res.json({ item, priceHistory: state.priceHistory });
    },
  );

  // QR ROUTE MANAGEMENT & PRINTABLE QR CODE GENERATION
  app.get('/api/staff/qr', requireAuth, (req, res) => {
    const state = loadStore();
    const base = resolvePublicBaseUrl(req);
    const enriched = state.qrRoutes.map((r) => {
      const validation = validateQRRouteConfig(state, r);
      return {
        ...r,
        configStatus: validation.status,
        configIssue: validation.issue,
        fullUrl: `${base.baseUrl}${r.destinationPath}`,
      };
    });
    res.json({
      routes: enriched,
      publicBaseUrl: base.baseUrl,
      baseUrlSource: base.source,
      isProductionHttps: base.isHttps,
      rooms: state.rooms.map((rm) => ({ id: rm.id, roomNumber: rm.roomNumber, categoryKey: rm.categoryKey })),
    });
  });

  app.get('/api/staff/qr/bulk-images', requireAuth, async (req, res) => {
    const state = loadStore();
    const deptFilter = safeString(req.query.department, 20).toLowerCase();
    const base = resolvePublicBaseUrl(req);
    const selected: QRRouteRecord[] = state.qrRoutes.filter(
      (r) => !deptFilter || deptFilter === 'all' || r.department === deptFilter,
    );

    try {
      const cards = await Promise.all(
        selected.map(async (route) => {
          const validation = validateQRRouteConfig(state, route);
          const fullUrl = `${base.baseUrl}${route.destinationPath}`;
          const dataUrl = await QRCode.toDataURL(fullUrl, {
            width: 520,
            margin: 3,
            errorCorrectionLevel: 'M',
            color: { dark: '#121211', light: '#FFFFFF' },
          });
          return {
            id: route.id,
            code: route.code,
            department: route.department,
            menuDepartment:
              route.customMenuDepartment ??
              (route.department === 'bar' ? 'BAR' : route.department === 'room' ? 'ROOM_SERVICE' : 'RESTAURANT'),
            targetLabel: route.targetLabel,
            fullUrl,
            dataUrl,
            isActive: route.isActive,
            configStatus: validation.status,
          };
        }),
      );
      res.json({ cards, publicBaseUrl: base.baseUrl, isProductionHttps: base.isHttps });
    } catch {
      res.status(500).json({ error: 'Failed to generate bulk QR codes.' });
    }
  });

  app.patch(
    '/api/staff/qr/:id',
    requireAuth,
    requireRoles('ADMIN', 'MANAGEMENT'),
    (req: AuthedRequest, res) => {
      const state = loadStore();
      const route = state.qrRoutes.find((r) => r.id === req.params.id);
      if (!route) {
        res.status(404).json({ error: 'QR route not found.' });
        return;
      }
      const now = new Date().toISOString();
      const changes: string[] = [];

      if (typeof req.body?.isActive === 'boolean' && req.body.isActive !== route.isActive) {
        route.isActive = req.body.isActive;
        changes.push(route.isActive ? 'activated' : 'deactivated');
      }
      if (typeof req.body?.roomId === 'string' && route.department === 'room') {
        const roomId = safeString(req.body.roomId, 40);
        const room = state.rooms.find((rm) => rm.id === roomId);
        if (!room) {
          res.status(400).json({ error: 'Selected room does not exist in hotel inventory.' });
          return;
        }
        const conflict = state.qrRoutes.find((other) => other.id !== route.id && other.roomId === room.id);
        if (conflict) {
          res.status(409).json({ error: `Room ${room.roomNumber} is already assigned to ${conflict.code}.` });
          return;
        }
        if (route.roomId !== room.id) {
          const oldLabel = route.targetLabel;
          route.roomId = room.id;
          route.targetLabel = `Room ${room.roomNumber}`;
          changes.push(`reassigned room "${oldLabel}"→"Room ${room.roomNumber}"`);
        }
      } else if (typeof req.body?.targetLabel === 'string' && req.body.targetLabel.trim()) {
        const nextLabel = safeString(req.body.targetLabel, 60);
        if (nextLabel !== route.targetLabel) {
          changes.push(`label "${route.targetLabel}"→"${nextLabel}"`);
          route.targetLabel = nextLabel;
        }
      }
      if (typeof req.body?.customMenuDepartment === 'string') {
        const nextMenu = req.body.customMenuDepartment.toUpperCase();
        if (['RESTAURANT', 'BAR', 'ROOM_SERVICE'].includes(nextMenu) && nextMenu !== route.customMenuDepartment) {
          route.customMenuDepartment = nextMenu as DepartmentKey;
          changes.push(`destination menu → ${nextMenu}`);
        }
      }
      if (typeof req.body?.destinationPath === 'string' && req.body.destinationPath.trim()) {
        const p = safeString(req.body.destinationPath, 120);
        if (isSafeHttpsOrRelativeUrl(p) && p.startsWith(`/q/${route.department}/`)) {
          route.destinationPath = p;
        }
      }

      route.updatedAt = now;
      route.updatedBy = req.staffUser!.name;
      if (changes.length > 0) {
        if (!Array.isArray(route.auditHistory)) route.auditHistory = [];
        route.auditHistory.push({
          action: 'UPDATED',
          actor: `${req.staffUser!.name} (${req.staffUser!.role})`,
          note: changes.join(', '),
          timestamp: now,
        });
        if (route.auditHistory.length > 40) route.auditHistory = route.auditHistory.slice(-40);

        appendAudit(state, {
          entityType: 'QR',
          entityRef: route.code,
          action: 'QR_ROUTE_UPDATED',
          summary: `QR ${route.code}: ${changes.join(', ')}.`,
          actorName: req.staffUser!.name,
          actorEmail: req.staffUser!.email,
          actorRole: req.staffUser!.role,
        });
      }
      saveStore(state);
      const base = resolvePublicBaseUrl(req);
      const validation = validateQRRouteConfig(state, route);
      res.json({
        route: {
          ...route,
          configStatus: validation.status,
          configIssue: validation.issue,
          fullUrl: `${base.baseUrl}${route.destinationPath}`,
        },
      });
    },
  );

  app.get('/api/staff/qr/:id/image', requireAuth, async (req, res) => {
    const state = loadStore();
    const route = state.qrRoutes.find((r) => r.id === req.params.id);
    if (!route) {
      res.status(404).json({ error: 'QR route not found.' });
      return;
    }
    const base = resolvePublicBaseUrl(req);
    const fullUrl = `${base.baseUrl}${route.destinationPath}`;

    try {
      const dataUrl = await QRCode.toDataURL(fullUrl, {
        width: 600,
        margin: 3,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#121211',
          light: '#FFFFFF',
        },
      });
      res.json({
        dataUrl,
        fullUrl,
        code: route.code,
        department: route.department,
        menuDepartment:
          route.customMenuDepartment ??
          (route.department === 'bar' ? 'BAR' : route.department === 'room' ? 'ROOM_SERVICE' : 'RESTAURANT'),
        targetLabel: route.targetLabel,
        isProductionHttps: base.isHttps,
        baseUrlSource: base.source,
      });
    } catch {
      res.status(500).json({ error: 'Failed to generate QR code image.' });
    }
  });

  // AUDIT LOGS & PRICE HISTORY
  app.get('/api/staff/audit', requireAuth, requireRoles('ADMIN', 'MANAGEMENT', 'FRONT_OFFICE'), (_req, res) => {
    const state = loadStore();
    res.json({
      auditLogs: state.auditLogs,
      priceHistory: state.priceHistory,
    });
  });

  // STAFF ACCOUNTS (ADMIN only)
  app.get('/api/staff/users', requireAuth, requireRoles('ADMIN'), (_req, res) => {
    const state = loadStore();
    res.json({
      users: state.staffAccounts.map(sanitizeStaffSummary),
    });
  });

  app.post('/api/staff/users', requireAuth, requireRoles('ADMIN'), (req: AuthedRequest, res) => {
    const state = loadStore();
    const name = safeString(req.body?.name, 80);
    const email = safeString(req.body?.email, 120).toLowerCase();
    const role = safeString(req.body?.role, 30).toUpperCase() as StaffRole;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!name || !email.includes('@')) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }
    if (!['ADMIN', 'MANAGEMENT', 'FRONT_OFFICE', 'RESTAURANT', 'BAR'].includes(role)) {
      res.status(400).json({ error: 'Invalid staff role.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (state.staffAccounts.some((a) => a.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const acc: StoredStaffAccount = {
      id: `stf-${Date.now()}`,
      name,
      email,
      role,
      active: true,
      createdAt: new Date().toISOString(),
      passwordHash: hash,
      passwordSalt: salt,
    };
    state.staffAccounts.push(acc);
    appendAudit(state, {
      entityType: 'AUTH',
      entityRef: acc.id,
      action: 'STAFF_ACCOUNT_CREATED',
      summary: `Created ${role} account for ${name} (${email}).`,
      actorName: req.staffUser!.name,
      actorEmail: req.staffUser!.email,
      actorRole: req.staffUser!.role,
    });
    saveStore(state);
    res.status(201).json({ user: sanitizeStaffSummary(acc) });
  });

  // RESET DEMO DATA (ADMIN only, preserves staff credentials)
  app.post('/api/staff/reset-demo', requireAuth, requireRoles('ADMIN'), (req: AuthedRequest, res) => {
    const current = loadStore();
    const fresh = createInitialSeedState({
      staffAccounts: current.staffAccounts,
      adminClaimed: current.adminClaimed,
    });
    appendAudit(fresh, {
      entityType: 'SYSTEM',
      entityRef: 'TAREX-DEMO',
      action: 'DEMO_RESET',
      summary: 'Demonstration rooms, bookings, orders, payments, menus, and QR routes reset to initial seed state.',
      actorName: req.staffUser!.name,
      actorEmail: req.staffUser!.email,
      actorRole: req.staffUser!.role,
    });
    saveStore(fresh);
    res.json({ ok: true });
  });

  // =========================================================================
  // VITE DEV / PRODUCTION STATIC FALLBACK
  // =========================================================================
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get(/.*/, (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tarex Grand Hotel Ltd — Branama AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
