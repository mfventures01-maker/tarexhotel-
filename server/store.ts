import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AuditLogEntry,
  BookingRecord,
  DepartmentKey,
  HotelConfig,
  HousekeepingStatus,
  MenuItem,
  OrderRecord,
  OrderStatus,
  PaymentMethodConfig,
  PaymentRecord,
  PriceHistoryEntry,
  QRDepartmentKey,
  QRRouteRecord,
  RoomCategory,
  RoomCategoryKey,
  RoomRecord,
  RoomStatus,
  StaffAccountSummary,
  StaffRole,
} from '../src/types/hospitality.js';

export interface StoredStaffAccount extends StaffAccountSummary {
  passwordHash: string;
  passwordSalt: string;
}

export interface StoredIdempotencyEntry {
  status: number;
  body: unknown;
  createdAt: string;
}

export interface StoredSessionEntry {
  tokenHash: string;
  user: StaffAccountSummary;
  expiresAt: number;
  createdAt: number;
}

export interface TarexStoreState {
  version: number;
  config: HotelConfig;
  categories: RoomCategory[];
  rooms: RoomRecord[];
  bookings: BookingRecord[];
  menuItems: MenuItem[];
  orders: OrderRecord[];
  payments: PaymentRecord[];
  qrRoutes: QRRouteRecord[];
  priceHistory: PriceHistoryEntry[];
  auditLogs: AuditLogEntry[];
  staffAccounts: StoredStaffAccount[];
  adminClaimed: boolean;
  counters: {
    booking: number;
    order: number;
    payment: number;
  };
  idempotencyRecords?: Record<string, StoredIdempotencyEntry>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');
const RECEIPTS_DIR = path.resolve(DATA_DIR, 'receipts');
const STORE_PATH = path.resolve(DATA_DIR, 'tarex-store.json');
const SESSIONS_PATH = path.resolve(DATA_DIR, 'tarex-sessions.json');

export const HOLD_DURATION_MS = 30 * 60 * 1000; // 30 minutes for unpaid reservation hold
export const PAYMENT_REVIEW_HOLD_MS = 24 * 60 * 60 * 1000; // 24 hours once payment ref submitted

export const MENU_PHOTO_SEED_MAP: Record<string, string> = {
  'rst-01': '/src/assets/images/tarex_restaurant_jollof_1798467668608.jpg',
  'rst-02': '/src/assets/images/menu_banga_starch_1798475864782.jpg',
  'rst-04': '/src/assets/images/menu_grilled_catfish_1798475864843.jpg',
  'rst-05': '/src/assets/images/menu_goat_peppersoup_1798475867019.jpg',
  'bar-01': '/src/assets/images/tarex_bar_chapman_1798467667703.jpg',
  'bar-02': '/src/assets/images/menu_patani_sunset_1798475866894.jpg',
  'bar-05': '/src/assets/images/menu_red_wine_1798475867832.jpg',
  'rms-01': '/src/assets/images/menu_breakfast_tray_1798475871904.jpg',
  'rms-05': '/src/assets/images/tarex_restaurant_jollof_1798467668608.jpg',
};

// Map the 5 Room Service QR routes strictly to valid existing room records (Room 105 does not exist in 16-room seed).
export const ROOM_QR_MAPPINGS: Array<{ code: string; id: string; roomId: string; targetLabel: string }> = [
  { id: 'qr-room-001', code: 'TAREX-ROOM-001', roomId: 'room-01', targetLabel: 'Room 101' },
  { id: 'qr-room-002', code: 'TAREX-ROOM-002', roomId: 'room-02', targetLabel: 'Room 102' },
  { id: 'qr-room-003', code: 'TAREX-ROOM-003', roomId: 'room-03', targetLabel: 'Room 103' },
  { id: 'qr-room-004', code: 'TAREX-ROOM-004', roomId: 'room-04', targetLabel: 'Room 104' },
  { id: 'qr-room-005', code: 'TAREX-ROOM-005', roomId: 'room-05', targetLabel: 'Room 201' },
];

export function normalizeWhatsAppConfig(): { whatsappNumber: string; whatsappE164: string; whatsappIsDemo: boolean } {
  const raw = (process.env.TAREX_WHATSAPP_NUMBER || '09067248734').trim();
  const digits = raw.replace(/\D/g, '');
  let e164 = digits;
  if (digits.startsWith('0') && digits.length === 11) {
    e164 = `234${digits.slice(1)}`;
  } else if (digits.length === 10 && /^[789]/.test(digits)) {
    e164 = `234${digits}`;
  }
  const display = digits.startsWith('234') && digits.length === 13 ? `0${digits.slice(3)}` : raw || '09067248734';
  return {
    whatsappNumber: display,
    whatsappE164: e164 || '2349067248734',
    whatsappIsDemo: true,
  };
}

export const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig[] = [
  {
    id: 'BANK_TRANSFER',
    label: 'Bank Transfer',
    description: 'Transfer to hotel account and submit reference (optional receipt upload).',
    instructions:
      'Transfer the exact amount due to the hotel account shown below and enter your transfer reference. Payment stays unverified until authorised staff confirm receipt.',
    departments: ['HOTEL', 'RESTAURANT', 'BAR', 'ROOM_SERVICE'],
    requiresReferenceSubmission: true,
    enabled: true,
  },
  {
    id: 'POS_FRONT_DESK',
    label: 'POS at Front Desk',
    description: 'Pay by debit/credit card at the reception POS terminal.',
    instructions:
      'Visit the Front Desk reception terminal to complete card payment using your reference number. Staff will verify and update your status.',
    departments: ['HOTEL', 'ROOM_SERVICE', 'RESTAURANT', 'BAR'],
    requiresReferenceSubmission: false,
    enabled: true,
  },
  {
    id: 'CASH_FRONT_DESK',
    label: 'Cash at Front Desk',
    description: 'Settle in Naira cash at reception before check-in or completion.',
    instructions:
      'Please present your reference number and settle the exact amount due at the Front Desk. Only authorised staff can mark payment verified.',
    departments: ['HOTEL', 'ROOM_SERVICE'],
    requiresReferenceSubmission: false,
    enabled: true,
  },
  {
    id: 'CASH_DEPARTMENT',
    label: 'Cash at Restaurant / Bar',
    description: 'Pay Naira cash directly to your attending server or bartender.',
    instructions:
      'Keep your order reference ready and pay cash directly to the attending department staff. Payment remains unverified until staff confirm receipt.',
    departments: ['RESTAURANT', 'BAR'],
    requiresReferenceSubmission: false,
    enabled: true,
  },
  {
    id: 'WHATSAPP_ASSISTANCE',
    label: 'Payment Assistance via WhatsApp',
    description: 'Save your order/booking now and coordinate payment via WhatsApp.',
    instructions:
      'Your transaction is saved first with a reference number. Tap "Continue on WhatsApp" to coordinate payment with our desk. Opening WhatsApp does not confirm payment or booking.',
    departments: ['HOTEL', 'RESTAURANT', 'BAR', 'ROOM_SERVICE'],
    requiresReferenceSubmission: false,
    enabled: true,
  },
];

export function getReceiptsDir(): string {
  if (!fs.existsSync(RECEIPTS_DIR)) {
    fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
  }
  return RECEIPTS_DIR;
}

export function resolveSafeReceiptPath(filename: string): string {
  const safeName = path.basename(filename);
  const full = path.resolve(RECEIPTS_DIR, safeName);
  ensureSafePath(full, RECEIPTS_DIR);
  return full;
}

function ensureSafePath(target: string, base: string): void {
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Unsafe file path rejected.');
  }
}

let lockChain: Promise<void> = Promise.resolve();
export function withStoreLock<T>(fn: () => Promise<T> | T): Promise<T> {
  const prev = lockChain;
  let release!: () => void;
  lockChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prev
    .then(() => fn())
    .finally(() => release());
}

export function loadPersistedSessions(): StoredSessionEntry[] {
  ensureSafePath(SESSIONS_PATH, DATA_DIR);
  if (!fs.existsSync(SESSIONS_PATH)) return [];
  try {
    const raw = fs.readFileSync(SESSIONS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter((s) => s && typeof s.tokenHash === 'string' && s.user && typeof s.expiresAt === 'number' && s.expiresAt > now);
  } catch {
    return [];
  }
}

export function savePersistedSessions(list: StoredSessionEntry[]): void {
  ensureSafePath(SESSIONS_PATH, DATA_DIR);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(DATA_DIR, `tarex-sessions.${process.pid}.tmp`);
  ensureSafePath(tmpPath, DATA_DIR);
  fs.writeFileSync(tmpPath, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmpPath, SESSIONS_PATH);
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIsoDate(baseDate: string, days: number): string {
  const d = new Date(`${baseDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function computeNights(checkInDate: string, checkOutDate: string): number {
  const start = new Date(`${checkInDate}T00:00:00Z`).getTime();
  const end = new Date(`${checkOutDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

export function datesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function createInitialSeedState(preserveStaff?: {
  staffAccounts: StoredStaffAccount[];
  adminClaimed: boolean;
}): TarexStoreState {
  const now = new Date().toISOString();
  const today = todayIsoDate();
  const tomorrow = addDaysIsoDate(today, 1);
  const dayAfter = addDaysIsoDate(today, 2);
  const threeDays = addDaysIsoDate(today, 3);
  const yesterday = addDaysIsoDate(today, -1);

  const config: HotelConfig = {
    hotelName: 'Tarex Grand Hotel Ltd',
    tagline: 'A Luxurious and Elegant Choice',
    location: 'Patani',
    cityState: 'Patani, Delta State, Nigeria',
    checkInTime: '2:00 PM',
    checkOutTime: '12:00 Noon',
    policies: [
      'Check-in Time: 2:00 PM · Check-Out Time: 12:00 Noon',
      'Late Check-Out attracts extra charge.',
      'Please pay at Front Desk before check-in.',
      'No refund after check-in.',
      'Guest must present valid ID card.',
    ],
    totalRooms: 16,
    currency: 'NGN',
    demoMode: true,
    backendLabel: 'Demo Backend · Express JSON Store (Simulated)',
    bankDetails: {
      bankName: 'Demo Settlement Bank (Sample Only)',
      accountName: 'Tarex Grand Hotel Ltd — Demo Account',
      accountNumber: '0000000000',
      note: 'Demo mode: do not send real money. Enter any sample transfer reference to test staff verification.',
    },
    contactPhone: 'Front Desk · Patani, Delta State',
    contactEmail: 'reception@tarexgrandhotel.demo',
    ...normalizeWhatsAppConfig(),
    paymentMethods: DEFAULT_PAYMENT_METHODS,
  };

  const categories: RoomCategory[] = [
    {
      key: 'STANDARD',
      name: 'Standard Room',
      description: 'Refined marble-accented comfort for solo travelers and short stays in Patani.',
      nightlyRate: 25000,
      maxGuests: 2,
      amenities: ['Queen Bed', 'Air Conditioning', 'En-suite Shower', 'Work Desk', 'Room Service'],
      bedType: 'Queen Bed',
      sizeNote: 'Demo specification · Category showcase photo',
      imageUrl: '/src/assets/images/tarex_standard_room_1798467666107.jpg',
      updatedAt: now,
      updatedBy: 'Tariff Sheet Seed',
    },
    {
      key: 'DELUXE',
      name: 'Deluxe Room',
      description: 'Generous floor space with calm lighting, lounge seating, and elevated finishes.',
      nightlyRate: 35000,
      maxGuests: 2,
      amenities: ['King Bed', 'Air Conditioning', 'Smart TV', 'Mini Fridge', 'Complimentary Water', 'Room Service'],
      bedType: 'King Bed',
      sizeNote: 'Demo specification · Category showcase photo',
      imageUrl: '/src/assets/images/tarex_deluxe_room_1798467667473.jpg',
      updatedAt: now,
      updatedBy: 'Tariff Sheet Seed',
    },
    {
      key: 'EXECUTIVE_DELUXE',
      name: 'Executive Deluxe',
      description: 'Spacious executive accommodation designed for business guests and extended comfort.',
      nightlyRate: 45000,
      maxGuests: 3,
      amenities: ['King Bed', 'Executive Work Area', 'Lounge Chair', 'Smart TV', 'Air Conditioning', 'Priority Room Service'],
      bedType: 'King Bed + Seating',
      sizeNote: 'Demo specification · Category showcase photo',
      imageUrl: '/src/assets/images/tarex_executive_deluxe_1798467667548.jpg',
      updatedAt: now,
      updatedBy: 'Tariff Sheet Seed',
    },
    {
      key: 'STUDIO',
      name: 'Studio Room',
      description: 'Our premier suite with open-plan living zone, signature styling, and full hospitality service.',
      nightlyRate: 60000,
      maxGuests: 4,
      amenities: ['King Bed', 'Private Lounge Zone', 'Dining Nook', 'Smart TV', 'Air Conditioning', 'Priority Service'],
      bedType: 'King Bed + Living Area',
      sizeNote: 'Demo specification · Category showcase photo',
      imageUrl: '/src/assets/images/tarex_studio_suite_1798467668035.jpg',
      updatedAt: now,
      updatedBy: 'Tariff Sheet Seed',
    },
  ];

  // Exactly 16 rooms (4 per category), clearly labeled demo-generated room numbers
  const roomDefs: Array<{
    id: string;
    roomNumber: string;
    categoryKey: RoomCategoryKey;
    floor: number;
    maxGuests: number;
    status: RoomStatus;
    reservationStatus: 'NONE' | 'HOLD' | 'ASSIGNED';
    occupancyStatus: 'VACANT' | 'OCCUPIED';
    housekeepingStatus: HousekeepingStatus;
    unavailableReason?: string;
    activeBookingRef?: string | null;
    notes?: string;
  }> = [
    // Floor 1: Standard (4 rooms)
    { id: 'room-01', roomNumber: '101', categoryKey: 'STANDARD', floor: 1, maxGuests: 2, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED', notes: 'Demo room 01 · QR linked' },
    { id: 'room-02', roomNumber: '102', categoryKey: 'STANDARD', floor: 1, maxGuests: 2, status: 'OCCUPIED', reservationStatus: 'ASSIGNED', occupancyStatus: 'OCCUPIED', housekeepingStatus: 'CLEANED', activeBookingRef: 'TAREX-BK-1001', notes: 'In-house demo guest' },
    { id: 'room-03', roomNumber: '103', categoryKey: 'STANDARD', floor: 1, maxGuests: 2, status: 'EMPTY', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'DIRTY', notes: 'Checked out — awaiting housekeeping clearance before resale' },
    { id: 'room-04', roomNumber: '104', categoryKey: 'STANDARD', floor: 1, maxGuests: 2, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    // Floor 2: Deluxe (4 rooms)
    { id: 'room-05', roomNumber: '201', categoryKey: 'DELUXE', floor: 2, maxGuests: 2, status: 'RESERVED', reservationStatus: 'ASSIGNED', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED', activeBookingRef: 'TAREX-BK-1002', notes: 'Reserved for today arrival' },
    { id: 'room-06', roomNumber: '202', categoryKey: 'DELUXE', floor: 2, maxGuests: 2, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    { id: 'room-07', roomNumber: '203', categoryKey: 'DELUXE', floor: 2, maxGuests: 2, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'CLEANED' },
    { id: 'room-08', roomNumber: '204', categoryKey: 'DELUXE', floor: 2, maxGuests: 2, status: 'UNAVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'MAINTENANCE', unavailableReason: 'Air conditioning servicing (Demo block)' },
    // Floor 3: Executive Deluxe (4 rooms)
    { id: 'room-09', roomNumber: '301', categoryKey: 'EXECUTIVE_DELUXE', floor: 3, maxGuests: 3, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    { id: 'room-10', roomNumber: '302', categoryKey: 'EXECUTIVE_DELUXE', floor: 3, maxGuests: 3, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    { id: 'room-11', roomNumber: '303', categoryKey: 'EXECUTIVE_DELUXE', floor: 3, maxGuests: 3, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    { id: 'room-12', roomNumber: '304', categoryKey: 'EXECUTIVE_DELUXE', floor: 3, maxGuests: 3, status: 'OCCUPIED', reservationStatus: 'ASSIGNED', occupancyStatus: 'OCCUPIED', housekeepingStatus: 'CLEANED', activeBookingRef: 'TAREX-BK-1004', notes: 'Departing today at 12:00 Noon' },
    // Floor 4: Studio (4 rooms)
    { id: 'room-13', roomNumber: '401', categoryKey: 'STUDIO', floor: 4, maxGuests: 4, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    { id: 'room-14', roomNumber: '402', categoryKey: 'STUDIO', floor: 4, maxGuests: 4, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    { id: 'room-15', roomNumber: '403', categoryKey: 'STUDIO', floor: 4, maxGuests: 4, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
    { id: 'room-16', roomNumber: '404', categoryKey: 'STUDIO', floor: 4, maxGuests: 4, status: 'AVAILABLE', reservationStatus: 'NONE', occupancyStatus: 'VACANT', housekeepingStatus: 'INSPECTED' },
  ];

  const rooms: RoomRecord[] = roomDefs.map((r) => ({
    ...r,
    isDemoNumber: true,
    nightlyRateOverride: null,
    activeBookingRef: r.activeBookingRef ?? null,
    updatedAt: now,
  }));

  const bookings: BookingRecord[] = [
    {
      ref: 'TAREX-BK-1001',
      categoryKey: 'STANDARD',
      assignedRoomId: 'room-02',
      assignedRoomNumber: '102',
      checkInDate: yesterday,
      checkOutDate: tomorrow,
      nights: 2,
      guests: 1,
      nightlyRateApplied: 25000,
      totalAmount: 50000,
      guestName: 'Chidi Okonkwo (Demo)',
      guestPhone: '0800 000 0101',
      guestEmail: 'chidi.demo@example.invalid',
      specialRequests: 'Quiet floor preferred',
      bookingStatus: 'CHECKED_IN',
      paymentStatus: 'VERIFIED',
      paymentRef: 'TAREX-PAY-1001',
      createdAt: now,
      updatedAt: now,
      checkedInAt: now,
      checkedOutAt: null,
    },
    {
      ref: 'TAREX-BK-1002',
      categoryKey: 'DELUXE',
      assignedRoomId: 'room-05',
      assignedRoomNumber: '201',
      checkInDate: today,
      checkOutDate: dayAfter,
      nights: 2,
      guests: 2,
      nightlyRateApplied: 35000,
      totalAmount: 70000,
      guestName: 'Amina Bello (Demo)',
      guestPhone: '0800 000 0102',
      guestEmail: 'amina.demo@example.invalid',
      specialRequests: 'Late arrival around 5:00 PM',
      bookingStatus: 'CONFIRMED',
      paymentStatus: 'VERIFIED',
      paymentRef: 'TAREX-PAY-1002',
      createdAt: now,
      updatedAt: now,
      checkedInAt: null,
      checkedOutAt: null,
    },
    {
      ref: 'TAREX-BK-1003',
      categoryKey: 'STUDIO',
      assignedRoomId: null,
      assignedRoomNumber: null,
      checkInDate: tomorrow,
      checkOutDate: threeDays,
      nights: 2,
      guests: 2,
      nightlyRateApplied: 60000,
      totalAmount: 120000,
      guestName: 'Tunde Adeyemi (Demo)',
      guestPhone: '0800 000 0103',
      guestEmail: 'tunde.demo@example.invalid',
      specialRequests: 'Awaiting front desk payment verification',
      bookingStatus: 'PAYMENT_SUBMITTED',
      paymentStatus: 'PAYMENT_SUBMITTED',
      paymentRef: 'TAREX-PAY-1003',
      createdAt: now,
      updatedAt: now,
      checkedInAt: null,
      checkedOutAt: null,
    },
    {
      ref: 'TAREX-BK-1004',
      categoryKey: 'EXECUTIVE_DELUXE',
      assignedRoomId: 'room-12',
      assignedRoomNumber: '304',
      checkInDate: yesterday,
      checkOutDate: today,
      nights: 1,
      guests: 2,
      nightlyRateApplied: 45000,
      totalAmount: 45000,
      guestName: 'Efe Ejiro (Demo)',
      guestPhone: '0800 000 0104',
      guestEmail: 'efe.demo@example.invalid',
      bookingStatus: 'CHECKED_IN',
      paymentStatus: 'VERIFIED',
      paymentRef: 'TAREX-PAY-1004',
      createdAt: now,
      updatedAt: now,
      checkedInAt: now,
      checkedOutAt: null,
    },
  ];

  const menuItems: MenuItem[] = [
    // RESTAURANT (Demo Menu)
    {
      id: 'rst-01',
      department: 'RESTAURANT',
      category: 'Nigerian Classics',
      name: 'Jollof Rice & Grilled Chicken',
      description: 'Smoky party-style jollof rice served with spiced grilled chicken and sweet fried plantain.',
      priceNgn: 6500,
      imageUrl: '/src/assets/images/tarex_restaurant_jollof_1798467668608.jpg',
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 20,
      fulfilmentInfo: 'Prepared fresh to order in main kitchen',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rst-02',
      department: 'RESTAURANT',
      category: 'Nigerian Classics',
      name: 'Banga Soup & Starch',
      description: 'Delta-style rich palm nut soup simmered with fresh catfish and served with warm starch.',
      priceNgn: 8500,
      imageUrl: MENU_PHOTO_SEED_MAP['rst-02'],
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 25,
      fulfilmentInfo: 'Signature Delta dish · Dine-in service',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rst-03',
      department: 'RESTAURANT',
      category: 'Nigerian Classics',
      name: 'Fried Rice & Peppered Beef',
      description: 'Aromatic seasoned fried rice paired with tender pepper-glazed beef strips.',
      priceNgn: 7000,
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 20,
      fulfilmentInfo: 'Prepared fresh to order',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rst-04',
      department: 'RESTAURANT',
      category: 'Grills & Pepper Soup',
      name: 'Grilled Catfish (Point & Kill)',
      description: 'Whole charcoal-grilled catfish finished in spicy herb marinade with yam chips.',
      priceNgn: 14000,
      imageUrl: MENU_PHOTO_SEED_MAP['rst-04'],
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 35,
      fulfilmentInfo: 'Charcoal grill station',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rst-05',
      department: 'RESTAURANT',
      category: 'Grills & Pepper Soup',
      name: 'Assorted Goat Meat Pepper Soup',
      description: 'Fragrant spiced broth with slow-cooked goat meat and fresh scent leaf.',
      priceNgn: 5500,
      imageUrl: MENU_PHOTO_SEED_MAP['rst-05'],
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 20,
      fulfilmentInfo: 'Served piping hot',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rst-06',
      department: 'RESTAURANT',
      category: 'Small Plates & Sides',
      name: 'Dodo & Gizzard Stir-Fry',
      description: 'Caramelized plantain cubes tossed with peppered gizzard, bell peppers, and onions.',
      priceNgn: 6000,
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 15,
      fulfilmentInfo: 'Ideal for sharing at the table',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },

    // BAR (Demo Menu)
    {
      id: 'bar-01',
      department: 'BAR',
      category: 'Signature Cocktails',
      name: 'Amber Gold Chapman',
      description: 'House citrus Chapman infused with cucumber ribbon, grenadine, and chilled bitters.',
      priceNgn: 3500,
      imageUrl: '/src/assets/images/tarex_bar_chapman_1798467667703.jpg',
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 8,
      fulfilmentInfo: 'Served over crystal ice at the bar',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'bar-02',
      department: 'BAR',
      category: 'Signature Cocktails',
      name: 'Patani Sunset Mocktail',
      description: 'Fresh pineapple, orange, lime zest, and ginger fizz finished with mint.',
      priceNgn: 3000,
      imageUrl: MENU_PHOTO_SEED_MAP['bar-02'],
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 7,
      fulfilmentInfo: 'Non-alcoholic house blend',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'bar-03',
      department: 'BAR',
      category: 'Chilled Beverages',
      name: 'Premium Lager Beer',
      description: 'Ice-cold 60cl bottled lager served with frosted glass.',
      priceNgn: 2000,
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 3,
      fulfilmentInfo: 'Chilled bar fridge',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'bar-04',
      department: 'BAR',
      category: 'Chilled Beverages',
      name: 'Still Table Water (75cl)',
      description: 'Pure chilled bottled spring water.',
      priceNgn: 800,
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 2,
      fulfilmentInfo: 'Ready for immediate table service',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'bar-05',
      department: 'BAR',
      category: 'Wines & Spirits',
      name: 'House Red Wine (Glass)',
      description: 'Smooth dry red vintage served at cellar temperature.',
      priceNgn: 4500,
      imageUrl: MENU_PHOTO_SEED_MAP['bar-05'],
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 4,
      fulfilmentInfo: 'Poured at the bar counter',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },

    // ROOM SERVICE (Demo Menu)
    {
      id: 'rms-01',
      department: 'ROOM_SERVICE',
      category: 'All-Day Dining',
      name: 'Continental Breakfast Tray',
      description: 'Toasted bread, eggs to order, sausage, fresh seasonal fruit, and brewed tea or coffee.',
      priceNgn: 6500,
      imageUrl: MENU_PHOTO_SEED_MAP['rms-01'],
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 25,
      fulfilmentInfo: 'Delivered covered to your guest room',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rms-02',
      department: 'ROOM_SERVICE',
      category: 'All-Day Dining',
      name: 'Executive Club Sandwich & Fries',
      description: 'Triple-layer toasted sandwich with grilled chicken, egg, lettuce, and crispy potato fries.',
      priceNgn: 5800,
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 20,
      fulfilmentInfo: 'In-room tray service',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rms-03',
      department: 'ROOM_SERVICE',
      category: 'Night & Express',
      name: 'Yam & Egg Sauce (In-Room)',
      description: 'Soft boiled yam slices paired with savory spiced tomato and scrambled egg sauce.',
      priceNgn: 4500,
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 18,
      fulfilmentInfo: 'Delivered directly to room door',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rms-04',
      department: 'ROOM_SERVICE',
      category: 'Refreshments',
      name: 'Chilled Refreshment Duo',
      description: 'One freshly mixed Chapman and one bottled still water (75cl) delivered chilled.',
      priceNgn: 4200,
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 10,
      fulfilmentInfo: 'Express room tray delivery',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
    {
      id: 'rms-05',
      department: 'ROOM_SERVICE',
      category: 'Comfort Plates',
      name: 'Jollof Rice & Plantain Box',
      description: 'Portioned for in-room comfort with grilled chicken quarter and coleslaw.',
      priceNgn: 7000,
      imageUrl: '/src/assets/images/tarex_restaurant_jollof_1798467668608.jpg',
      isAvailable: true,
      isActive: true,
      prepTimeMinutes: 22,
      fulfilmentInfo: 'Dispatched from main kitchen',
      isDemoData: true,
      updatedAt: now,
      updatedBy: 'Demo Seed',
    },
  ];

  // Exactly 15 distinct QR routes (5 Restaurant, 5 Bar, 5 Room mapped to valid existing room records)
  const qrRoutes: QRRouteRecord[] = [
    ...[1, 2, 3, 4, 5].map((n) => {
      const pad = String(n).padStart(3, '0');
      const short = String(n).padStart(2, '0');
      return {
        id: `qr-rst-${pad}`,
        code: `TAREX-RST-${pad}`,
        department: 'restaurant' as QRDepartmentKey,
        targetLabel: `Restaurant Table ${short}`,
        roomId: null,
        destinationPath: `/q/restaurant/TAREX-RST-${pad}`,
        customMenuDepartment: 'RESTAURANT' as DepartmentKey,
        isActive: true,
        scanCount: n === 1 ? 14 : n === 2 ? 9 : 3,
        createdAt: now,
        updatedAt: now,
        updatedBy: 'Demo Seed',
        auditHistory: [
          { action: 'CREATED', actor: 'System Seed', note: `Assigned to Restaurant Table ${short}`, timestamp: now },
        ],
      };
    }),
    ...[1, 2, 3, 4, 5].map((n) => {
      const pad = String(n).padStart(3, '0');
      const short = String(n).padStart(2, '0');
      return {
        id: `qr-bar-${pad}`,
        code: `TAREX-BAR-${pad}`,
        department: 'bar' as QRDepartmentKey,
        targetLabel: `Bar Table ${short}`,
        roomId: null,
        destinationPath: `/q/bar/TAREX-BAR-${pad}`,
        customMenuDepartment: 'BAR' as DepartmentKey,
        isActive: true,
        scanCount: n === 1 ? 11 : 4,
        createdAt: now,
        updatedAt: now,
        updatedBy: 'Demo Seed',
        auditHistory: [
          { action: 'CREATED', actor: 'System Seed', note: `Assigned to Bar Table ${short}`, timestamp: now },
        ],
      };
    }),
    ...ROOM_QR_MAPPINGS.map((m, idx) => ({
      id: m.id,
      code: m.code,
      department: 'room' as QRDepartmentKey,
      targetLabel: m.targetLabel,
      roomId: m.roomId,
      destinationPath: `/q/room/${m.code}`,
      customMenuDepartment: 'ROOM_SERVICE' as DepartmentKey,
      isActive: true,
      scanCount: idx === 0 ? 8 : idx === 4 ? 6 : 2,
      createdAt: now,
      updatedAt: now,
      updatedBy: 'Demo Seed',
      auditHistory: [
        { action: 'CREATED', actor: 'System Seed', note: `Mapped to existing hotel ${m.targetLabel}`, timestamp: now },
      ],
    })),
  ];

  const orders: OrderRecord[] = [
    {
      ref: 'TAREX-ORD-2001',
      department: 'RESTAURANT',
      qrCode: 'TAREX-RST-002',
      locationLabel: 'Restaurant Table 02',
      guestName: 'Demo Diner',
      notes: 'Extra pepper on the side',
      items: [
        { menuItemId: 'rst-02', name: 'Banga Soup & Starch', unitPriceNgn: 8500, quantity: 1, lineTotalNgn: 8500 },
        { menuItemId: 'rst-06', name: 'Dodo & Gizzard Stir-Fry', unitPriceNgn: 6000, quantity: 1, lineTotalNgn: 6000 },
      ],
      totalAmount: 14500,
      orderStatus: 'PREPARING',
      paymentStatus: 'VERIFIED',
      paymentRef: 'TAREX-PAY-1005',
      createdAt: now,
      updatedAt: now,
    },
    {
      ref: 'TAREX-ORD-2002',
      department: 'BAR',
      qrCode: 'TAREX-BAR-001',
      locationLabel: 'Bar Table 01',
      guestName: 'Lounge Guest (Demo)',
      items: [
        { menuItemId: 'bar-01', name: 'Amber Gold Chapman', unitPriceNgn: 3500, quantity: 2, lineTotalNgn: 7000 },
      ],
      totalAmount: 7000,
      orderStatus: 'NEW',
      paymentStatus: 'PAYMENT_SUBMITTED',
      paymentRef: 'TAREX-PAY-1006',
      createdAt: now,
      updatedAt: now,
    },
    {
      ref: 'TAREX-ORD-2003',
      department: 'ROOM_SERVICE',
      qrCode: 'TAREX-ROOM-005',
      locationLabel: 'Room 201',
      guestName: 'In-House Guest (Demo)',
      notes: 'Please knock gently',
      items: [
        { menuItemId: 'rms-02', name: 'Executive Club Sandwich & Fries', unitPriceNgn: 5800, quantity: 1, lineTotalNgn: 5800 },
        { menuItemId: 'rms-04', name: 'Chilled Refreshment Duo', unitPriceNgn: 4200, quantity: 1, lineTotalNgn: 4200 },
      ],
      totalAmount: 10000,
      orderStatus: 'ACCEPTED',
      paymentStatus: 'UNPAID',
      paymentRef: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const payments: PaymentRecord[] = [
    {
      ref: 'TAREX-PAY-1001',
      targetType: 'BOOKING',
      targetRef: 'TAREX-BK-1001',
      department: 'HOTEL',
      amountDue: 50000,
      amountSubmitted: 50000,
      paymentMethod: 'POS_FRONT_DESK',
      customerReference: 'DEMO-POS-1001',
      payerName: 'Chidi Okonkwo (Demo)',
      status: 'VERIFIED',
      submittedAt: now,
      verifiedAt: now,
      verifiedByName: 'Front Desk Seed',
      verifiedByEmail: 'frontdesk@tarexgrandhotel.demo',
      verifiedByRole: 'FRONT_OFFICE',
      history: [
        { action: 'Submitted at Front Desk', status: 'PAYMENT_SUBMITTED', actor: 'Chidi Okonkwo (Demo)', note: 'POS demo slip logged', timestamp: now },
        { action: 'Verified by staff', status: 'VERIFIED', actor: 'Front Desk Seed', note: 'Amount matched ₦50,000', timestamp: now },
      ],
    },
    {
      ref: 'TAREX-PAY-1002',
      targetType: 'BOOKING',
      targetRef: 'TAREX-BK-1002',
      department: 'HOTEL',
      amountDue: 70000,
      amountSubmitted: 70000,
      paymentMethod: 'BANK_TRANSFER',
      customerReference: 'DEMO-TRF-1002',
      payerName: 'Amina Bello (Demo)',
      status: 'VERIFIED',
      submittedAt: now,
      verifiedAt: now,
      verifiedByName: 'Front Desk Seed',
      verifiedByEmail: 'frontdesk@tarexgrandhotel.demo',
      verifiedByRole: 'FRONT_OFFICE',
      history: [
        { action: 'Transfer reference submitted', status: 'PAYMENT_SUBMITTED', actor: 'Amina Bello (Demo)', note: 'Demo reference logged', timestamp: now },
        { action: 'Verified by staff', status: 'VERIFIED', actor: 'Front Desk Seed', note: 'Confirmed against demo settlement log', timestamp: now },
      ],
    },
    {
      ref: 'TAREX-PAY-1003',
      targetType: 'BOOKING',
      targetRef: 'TAREX-BK-1003',
      department: 'HOTEL',
      amountDue: 120000,
      amountSubmitted: 120000,
      paymentMethod: 'BANK_TRANSFER',
      customerReference: 'DEMO-TRF-88421',
      evidenceNote: 'Demo bank transfer slip reference uploaded by guest',
      evidenceFilename: 'demo-transfer-receipt.txt',
      payerName: 'Tunde Adeyemi (Demo)',
      status: 'PAYMENT_SUBMITTED',
      submittedAt: now,
      history: [
        { action: 'Transfer reference submitted', status: 'PAYMENT_SUBMITTED', actor: 'Tunde Adeyemi (Demo)', note: 'Awaiting authorised front office verification', timestamp: now },
      ],
    },
    {
      ref: 'TAREX-PAY-1004',
      targetType: 'BOOKING',
      targetRef: 'TAREX-BK-1004',
      department: 'HOTEL',
      amountDue: 45000,
      amountSubmitted: 45000,
      paymentMethod: 'CASH_FRONT_DESK',
      customerReference: 'DEMO-CSH-1004',
      payerName: 'Efe Ejiro (Demo)',
      status: 'VERIFIED',
      submittedAt: now,
      verifiedAt: now,
      verifiedByName: 'Front Desk Seed',
      verifiedByEmail: 'frontdesk@tarexgrandhotel.demo',
      verifiedByRole: 'FRONT_OFFICE',
      history: [
        { action: 'Paid at Front Desk', status: 'VERIFIED', actor: 'Front Desk Seed', note: 'Cash received before check-in', timestamp: now },
      ],
    },
    {
      ref: 'TAREX-PAY-1005',
      targetType: 'ORDER',
      targetRef: 'TAREX-ORD-2001',
      department: 'RESTAURANT',
      amountDue: 14500,
      amountSubmitted: 14500,
      paymentMethod: 'POS_FRONT_DESK',
      customerReference: 'DEMO-RST-1005',
      payerName: 'Demo Diner',
      status: 'VERIFIED',
      submittedAt: now,
      verifiedAt: now,
      verifiedByName: 'Restaurant Cashier Seed',
      verifiedByEmail: 'restaurant@tarexgrandhotel.demo',
      verifiedByRole: 'RESTAURANT',
      history: [
        { action: 'POS verified', status: 'VERIFIED', actor: 'Restaurant Cashier Seed', note: 'Matched order total ₦14,500', timestamp: now },
      ],
    },
    {
      ref: 'TAREX-PAY-1006',
      targetType: 'ORDER',
      targetRef: 'TAREX-ORD-2002',
      department: 'BAR',
      amountDue: 7000,
      amountSubmitted: 7000,
      paymentMethod: 'BANK_TRANSFER',
      customerReference: 'DEMO-BAR-5539',
      payerName: 'Lounge Guest (Demo)',
      status: 'PAYMENT_SUBMITTED',
      submittedAt: now,
      history: [
        { action: 'Transfer reference submitted', status: 'PAYMENT_SUBMITTED', actor: 'Lounge Guest (Demo)', note: 'Awaiting bar/front desk verification', timestamp: now },
      ],
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud-seed-1',
      entityType: 'SYSTEM',
      entityRef: 'TAREX-DEMO',
      action: 'DEMO_INITIALIZED',
      summary: 'Initialized Tarex Grand Hotel Ltd demo: 16 rooms, 4 tariff categories, 15 QR routes, and sample operational menus.',
      actorName: 'System',
      actorEmail: 'system@tarexgrandhotel.demo',
      actorRole: 'SYSTEM',
      timestamp: now,
    },
  ];

  return {
    version: 1,
    config,
    categories,
    rooms,
    bookings,
    menuItems,
    orders,
    payments,
    qrRoutes,
    priceHistory: [],
    auditLogs,
    staffAccounts: preserveStaff?.staffAccounts ?? [],
    adminClaimed: preserveStaff?.adminClaimed ?? false,
    counters: {
      booking: 1005,
      order: 2004,
      payment: 1007,
    },
    idempotencyRecords: {},
  };
}

let cachedState: TarexStoreState | null = null;

function backupStoreBeforeMigration(raw: string): void {
  try {
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.resolve(BACKUP_DIR, `tarex-store-pre-migration-${stamp}.json`);
    ensureSafePath(backupPath, BACKUP_DIR);
    fs.writeFileSync(backupPath, raw, 'utf8');
  } catch {
    // Non-fatal in read-only environments
  }
}

export function loadStore(): TarexStoreState {
  if (cachedState) return cachedState;
  ensureSafePath(STORE_PATH, DATA_DIR);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as TarexStoreState;
      if (parsed && parsed.rooms && parsed.rooms.length === 16) {
        let dirty = false;
        const now = new Date().toISOString();

        // Sync WhatsApp config from env/default central configuration
        const wa = normalizeWhatsAppConfig();
        if (
          parsed.config.whatsappNumber !== wa.whatsappNumber ||
          parsed.config.whatsappE164 !== wa.whatsappE164 ||
          parsed.config.whatsappIsDemo !== wa.whatsappIsDemo
        ) {
          parsed.config.whatsappNumber = wa.whatsappNumber;
          parsed.config.whatsappE164 = wa.whatsappE164;
          parsed.config.whatsappIsDemo = wa.whatsappIsDemo;
          dirty = true;
        }
        if (!Array.isArray(parsed.config.paymentMethods) || parsed.config.paymentMethods.length === 0) {
          parsed.config.paymentMethods = DEFAULT_PAYMENT_METHODS;
          dirty = true;
        }

        const catImageMap: Record<string, string> = {
          STANDARD: '/src/assets/images/tarex_standard_room_1798467666107.jpg',
          DELUXE: '/src/assets/images/tarex_deluxe_room_1798467667473.jpg',
          EXECUTIVE_DELUXE: '/src/assets/images/tarex_executive_deluxe_1798467667548.jpg',
          STUDIO: '/src/assets/images/tarex_studio_suite_1798467668035.jpg',
        };
        for (const c of parsed.categories) {
          if (!c.imageUrl && catImageMap[c.key]) {
            c.imageUrl = catImageMap[c.key];
            dirty = true;
          }
        }
        for (const m of parsed.menuItems) {
          if (!m.imageUrl && MENU_PHOTO_SEED_MAP[m.id]) {
            m.imageUrl = MENU_PHOTO_SEED_MAP[m.id];
            dirty = true;
          }
        }

        // Upgrade legacy Room 01..05 QR labels to valid existing room numbers (101..104, 201)
        const roomQrByCode = new Map(ROOM_QR_MAPPINGS.map((m) => [m.code, m]));
        for (const q of parsed.qrRoutes) {
          if (!q.createdAt) {
            q.createdAt = q.updatedAt || now;
            dirty = true;
          }
          if (!Array.isArray(q.auditHistory)) {
            q.auditHistory = [
              { action: 'MIGRATED', actor: 'System Migration', note: `Initialized audit trail for ${q.targetLabel}`, timestamp: q.updatedAt || now },
            ];
            dirty = true;
          }
          const mapping = roomQrByCode.get(q.code.toUpperCase());
          if (mapping && (/^Room 0[1-5]$/.test(q.targetLabel) || !q.roomId)) {
            const oldLabel = q.targetLabel;
            if (/^Room 0[1-5]$/.test(q.targetLabel)) {
              q.targetLabel = mapping.targetLabel;
            }
            if (!q.roomId) {
              q.roomId = mapping.roomId;
            }
            q.updatedAt = now;
            q.auditHistory.push({
              action: 'ROOM_MAPPING_VERIFIED',
              actor: 'System Migration',
              note: oldLabel !== q.targetLabel ? `Remapped legacy "${oldLabel}" → "${q.targetLabel}" (${mapping.roomId})` : `Linked to ${mapping.roomId}`,
              timestamp: now,
            });
            dirty = true;
          }
        }

        // Align sample order TAREX-ORD-2003 if it still had legacy Room 05
        const sampleOrd = parsed.orders.find((o) => o.ref === 'TAREX-ORD-2003' && o.locationLabel === 'Room 05');
        if (sampleOrd) {
          sampleOrd.locationLabel = 'Room 201';
          dirty = true;
        }

        if (!parsed.idempotencyRecords || typeof parsed.idempotencyRecords !== 'object') {
          parsed.idempotencyRecords = {};
          dirty = true;
        }

        if (dirty) {
          backupStoreBeforeMigration(raw);
          parsed.version = Math.max(parsed.version || 1, 3);
          cachedState = parsed;
          saveStore(cachedState);
          return cachedState;
        }
        cachedState = parsed;
        return cachedState;
      }
    } catch {
      // Fallback to fresh seed if corrupted
    }
  }
  cachedState = createInitialSeedState();
  saveStore(cachedState);
  return cachedState;
}

export function saveStore(state: TarexStoreState): void {
  ensureSafePath(STORE_PATH, DATA_DIR);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(DATA_DIR, `tarex-store.${process.pid}.tmp`);
  ensureSafePath(tmpPath, DATA_DIR);
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
  cachedState = state;
}

export function appendAudit(
  state: TarexStoreState,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>,
): void {
  state.auditLogs.unshift({
    ...entry,
    id: `aud-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    timestamp: new Date().toISOString(),
  });
  if (state.auditLogs.length > 300) {
    state.auditLogs = state.auditLogs.slice(0, 300);
  }
}

export function nextRef(
  state: TarexStoreState,
  kind: 'booking' | 'order' | 'payment',
): string {
  const num = state.counters[kind];
  state.counters[kind] += 1;
  if (kind === 'booking') return `TAREX-BK-${num}`;
  if (kind === 'order') return `TAREX-ORD-${num}`;
  return `TAREX-PAY-${num}`;
}

export function getEffectiveRoomRate(state: TarexStoreState, room: RoomRecord): number {
  if (typeof room.nightlyRateOverride === 'number' && room.nightlyRateOverride > 0) {
    return room.nightlyRateOverride;
  }
  const cat = state.categories.find((c) => c.key === room.categoryKey);
  return cat ? cat.nightlyRate : 0;
}

export function pruneExpiredHolds(state: TarexStoreState): boolean {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let changed = false;

  for (const b of state.bookings) {
    if (['PENDING', 'AWAITING_PAYMENT', 'PAYMENT_SUBMITTED'].includes(b.bookingStatus) && b.holdExpiresAt) {
      const expMs = new Date(b.holdExpiresAt).getTime();
      if (!Number.isNaN(expMs) && expMs <= nowMs) {
        b.bookingStatus = 'EXPIRED';
        b.holdExpiresAt = null;
        b.updatedAt = nowIso;
        if (b.assignedRoomId) {
          const room = state.rooms.find((r) => r.id === b.assignedRoomId);
          if (room && room.activeBookingRef === b.ref && room.status === 'RESERVED') {
            room.status = 'AVAILABLE';
            room.reservationStatus = 'NONE';
            room.activeBookingRef = null;
            room.updatedAt = nowIso;
          }
        }
        appendAudit(state, {
          entityType: 'BOOKING',
          entityRef: b.ref,
          action: 'HOLD_EXPIRED',
          summary: `Unpaid reservation hold for ${b.ref} expired and released room inventory.`,
          actorName: 'System',
          actorEmail: 'system@tarexgrandhotel.demo',
          actorRole: 'SYSTEM',
        });
        changed = true;
      }
    }
  }
  return changed;
}

function isBlockingBookingStatus(b: BookingRecord, nowMs = Date.now()): boolean {
  if (['CONFIRMED', 'CHECKED_IN', 'PAYMENT_VERIFIED'].includes(b.bookingStatus)) {
    return true;
  }
  if (['PENDING', 'AWAITING_PAYMENT', 'PAYMENT_SUBMITTED'].includes(b.bookingStatus)) {
    if (!b.holdExpiresAt) return true;
    const expMs = new Date(b.holdExpiresAt).getTime();
    return Number.isNaN(expMs) || expMs > nowMs;
  }
  return false;
}

export function isRoomBlockedByBooking(
  state: TarexStoreState,
  roomId: string,
  checkInDate: string,
  checkOutDate: string,
  excludeBookingRef?: string,
): boolean {
  const nowMs = Date.now();
  return state.bookings.some((b) => {
    if (b.ref === excludeBookingRef) return false;
    if (b.assignedRoomId !== roomId) return false;
    if (!isBlockingBookingStatus(b, nowMs)) return false;
    return datesOverlap(checkInDate, checkOutDate, b.checkInDate, b.checkOutDate);
  });
}

export function getAvailableRoomsForDates(
  state: TarexStoreState,
  checkInDate: string,
  checkOutDate: string,
  guests: number,
  categoryKey?: RoomCategoryKey,
): RoomRecord[] {
  return state.rooms.filter((room) => {
    if (categoryKey && room.categoryKey !== categoryKey) return false;
    if (room.maxGuests < guests) return false;
    if (room.status === 'UNAVAILABLE') return false;
    const isTodayOrEarlier = checkInDate <= todayIsoDate();
    if (isTodayOrEarlier && room.status === 'EMPTY' && (room.housekeepingStatus === 'DIRTY' || room.housekeepingStatus === 'MAINTENANCE')) {
      return false;
    }
    if (isRoomBlockedByBooking(state, room.id, checkInDate, checkOutDate)) {
      return false;
    }
    return true;
  });
}

export function getUnassignedHoldCountForCategory(
  state: TarexStoreState,
  checkInDate: string,
  checkOutDate: string,
  categoryKey: RoomCategoryKey,
): number {
  const nowMs = Date.now();
  return state.bookings.filter((b) => {
    if (b.categoryKey !== categoryKey) return false;
    if (b.assignedRoomId) return false;
    if (!isBlockingBookingStatus(b, nowMs)) return false;
    return datesOverlap(checkInDate, checkOutDate, b.checkInDate, b.checkOutDate);
  }).length;
}

export function getSellableCategoryCount(
  state: TarexStoreState,
  checkInDate: string,
  checkOutDate: string,
  guests: number,
  categoryKey: RoomCategoryKey,
): { eligibleRooms: RoomRecord[]; unassignedHolds: number; availableCount: number } {
  const eligibleRooms = getAvailableRoomsForDates(state, checkInDate, checkOutDate, guests, categoryKey);
  const unassignedHolds = getUnassignedHoldCountForCategory(state, checkInDate, checkOutDate, categoryKey);
  const availableCount = Math.max(0, eligibleRooms.length - unassignedHolds);
  return { eligibleRooms, unassignedHolds, availableCount };
}

export function validateQRRouteConfig(
  state: TarexStoreState,
  route: QRRouteRecord,
): { status: 'ACTIVE' | 'DEACTIVATED' | 'INVALID_CONFIG'; issue: string | null } {
  if (!route.code || !route.destinationPath.startsWith(`/q/${route.department}/`)) {
    return { status: 'INVALID_CONFIG', issue: 'Destination path does not match department or code.' };
  }
  const dupCount = state.qrRoutes.filter((r) => r.code.toUpperCase() === route.code.toUpperCase()).length;
  if (dupCount > 1) {
    return { status: 'INVALID_CONFIG', issue: 'Duplicate QR code identifier detected.' };
  }
  if (route.department === 'room') {
    const matchedRoom = route.roomId
      ? state.rooms.find((r) => r.id === route.roomId)
      : state.rooms.find((r) => route.targetLabel.toLowerCase() === `room ${r.roomNumber}`.toLowerCase());
    if (!matchedRoom) {
      return { status: 'INVALID_CONFIG', issue: `Room "${route.targetLabel}" does not match any active room record.` };
    }
  }
  if (!route.isActive) {
    return { status: 'DEACTIVATED', issue: null };
  }
  return { status: 'ACTIVE', issue: null };
}

export function recordIdempotency(
  state: TarexStoreState,
  key: string,
  status: number,
  body: unknown,
): void {
  if (!state.idempotencyRecords) state.idempotencyRecords = {};
  state.idempotencyRecords[key] = { status, body, createdAt: new Date().toISOString() };
  const keys = Object.keys(state.idempotencyRecords);
  if (keys.length > 500) {
    for (const oldKey of keys.slice(0, keys.length - 500)) {
      delete state.idempotencyRecords[oldKey];
    }
  }
}

export function getAllowedOrderTransitions(
  department: DepartmentKey,
  current: OrderStatus,
): OrderStatus[] {
  if (current === 'COMPLETED' || current === 'CANCELLED') return [];
  if (department === 'BAR') {
    const map: Record<OrderStatus, OrderStatus[]> = {
      NEW: ['ACCEPTED', 'CANCELLED'],
      ACCEPTED: ['PREPARING', 'CANCELLED'],
      PREPARING: ['DELIVERED', 'CANCELLED'],
      READY: ['DELIVERED', 'CANCELLED'],
      OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
      DELIVERED: ['COMPLETED'],
      COMPLETED: [],
      CANCELLED: [],
    };
    return map[current] ?? [];
  }
  if (department === 'ROOM_SERVICE') {
    const map: Record<OrderStatus, OrderStatus[]> = {
      NEW: ['ACCEPTED', 'CANCELLED'],
      ACCEPTED: ['PREPARING', 'CANCELLED'],
      PREPARING: ['OUT_FOR_DELIVERY', 'CANCELLED'],
      READY: ['OUT_FOR_DELIVERY', 'CANCELLED'],
      OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
      DELIVERED: ['COMPLETED'],
      COMPLETED: [],
      CANCELLED: [],
    };
    return map[current] ?? [];
  }
  // RESTAURANT
  const map: Record<OrderStatus, OrderStatus[]> = {
    NEW: ['ACCEPTED', 'CANCELLED'],
    ACCEPTED: ['PREPARING', 'CANCELLED'],
    PREPARING: ['READY', 'CANCELLED'],
    READY: ['DELIVERED', 'CANCELLED'],
    OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
    DELIVERED: ['COMPLETED'],
    COMPLETED: [],
    CANCELLED: [],
  };
  return map[current] ?? [];
}

export function sanitizeStaffSummary(acc: StoredStaffAccount): StaffAccountSummary {
  return {
    id: acc.id,
    name: acc.name,
    email: acc.email,
    role: acc.role,
    active: acc.active,
    createdAt: acc.createdAt,
  };
}

export function getEnvAdminConfig(): { email: string; password: string | null } {
  const email = (process.env.TAREX_ADMIN_EMAIL || 'admin@tarexhotel.com').trim().toLowerCase();
  const password = process.env.TAREX_ADMIN_PASSWORD?.trim() || null;
  return { email, password };
}
