export type RoomCategoryKey = 'STANDARD' | 'DELUXE' | 'EXECUTIVE_DELUXE' | 'STUDIO';

export type RoomStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'OCCUPIED'
  | 'EMPTY'
  | 'UNAVAILABLE';

export type HousekeepingStatus = 'CLEANED' | 'INSPECTED' | 'DIRTY' | 'IN_PROGRESS' | 'MAINTENANCE';

export type BookingStatus =
  | 'PENDING'
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_SUBMITTED'
  | 'PAYMENT_VERIFIED'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'CHECKED_OUT'
  | 'CANCELLED'
  | 'EXPIRED';

export type PaymentStatus =
  | 'UNPAID'
  | 'PAYMENT_INTENDED'
  | 'PAYMENT_SUBMITTED'
  | 'VERIFIED'
  | 'REJECTED'
  | 'REFUNDED';

export type PaymentTargetType = 'BOOKING' | 'ORDER';

export type PaymentMethod =
  | 'BANK_TRANSFER'
  | 'POS_FRONT_DESK'
  | 'CASH_FRONT_DESK'
  | 'CASH_DEPARTMENT'
  | 'WHATSAPP_ASSISTANCE'
  | 'CARD_TRANSFER';

export type PaymentDepartmentScope = 'HOTEL' | DepartmentKey;

export interface PaymentMethodConfig {
  id: PaymentMethod;
  label: string;
  description: string;
  instructions: string;
  departments: PaymentDepartmentScope[];
  requiresReferenceSubmission: boolean;
  enabled: boolean;
}

export type DepartmentKey = 'RESTAURANT' | 'BAR' | 'ROOM_SERVICE';

export type QRDepartmentKey = 'restaurant' | 'bar' | 'room';

export type OrderStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'CANCELLED';

export type StaffRole =
  | 'ADMIN'
  | 'MANAGEMENT'
  | 'FRONT_OFFICE'
  | 'RESTAURANT'
  | 'BAR';

export interface HotelConfig {
  hotelName: string;
  tagline: string;
  location: string;
  cityState: string;
  checkInTime: string;
  checkOutTime: string;
  policies: string[];
  totalRooms: number;
  currency: 'NGN';
  demoMode: true;
  backendLabel: string;
  bankDetails: {
    bankName: string;
    accountName: string;
    accountNumber: string;
    note: string;
  };
  contactPhone: string;
  contactEmail: string;
  whatsappNumber: string;
  whatsappE164: string;
  whatsappIsDemo: boolean;
  paymentMethods: PaymentMethodConfig[];
}

export interface RoomCategory {
  key: RoomCategoryKey;
  name: string;
  description: string;
  nightlyRate: number;
  maxGuests: number;
  amenities: string[];
  bedType: string;
  sizeNote: string;
  imageUrl?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface RoomRecord {
  id: string;
  roomNumber: string;
  isDemoNumber: boolean;
  categoryKey: RoomCategoryKey;
  floor: number;
  maxGuests: number;
  description?: string;
  amenities?: string[];
  imageUrl?: string;
  nightlyRateOverride?: number | null;
  status: RoomStatus;
  reservationStatus: 'NONE' | 'HOLD' | 'ASSIGNED';
  occupancyStatus: 'VACANT' | 'OCCUPIED';
  housekeepingStatus: HousekeepingStatus;
  unavailableReason?: string;
  activeBookingRef?: string | null;
  notes?: string;
  updatedAt: string;
}

export interface EligibleRoomOption {
  id: string;
  roomNumber: string;
  categoryKey: RoomCategoryKey;
  floor: number;
  maxGuests: number;
  effectiveRate: number;
  description?: string;
  amenities?: string[];
  imageUrl?: string;
}

export interface BookingRecord {
  ref: string;
  categoryKey: RoomCategoryKey;
  assignedRoomId: string | null;
  assignedRoomNumber: string | null;
  checkInDate: string; // YYYY-MM-DD
  checkOutDate: string; // YYYY-MM-DD
  nights: number;
  guests: number;
  nightlyRateApplied: number;
  subtotalAmount?: number;
  chargesAmount?: number;
  totalAmount: number;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  specialRequests?: string;
  bookingStatus: BookingStatus;
  paymentMethodIntended?: PaymentMethod | null;
  paymentStatus: PaymentStatus;
  paymentRef?: string | null;
  holdExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
}

export interface MenuItem {
  id: string;
  department: DepartmentKey;
  category: string;
  name: string;
  description: string;
  priceNgn: number;
  imageUrl?: string;
  isAvailable: boolean;
  isActive: boolean;
  prepTimeMinutes: number;
  fulfilmentInfo: string;
  isDemoData: true;
  updatedAt: string;
  updatedBy: string;
}

export interface PriceHistoryEntry {
  id: string;
  targetType: 'MENU_ITEM' | 'ROOM_CATEGORY' | 'ROOM_OVERRIDE';
  targetId: string;
  targetName: string;
  oldPrice: number;
  newPrice: number;
  staffEmail: string;
  staffName: string;
  staffRole: StaffRole;
  createdAt: string;
}

export interface OrderItemLine {
  menuItemId: string;
  name: string;
  unitPriceNgn: number;
  quantity: number;
  lineTotalNgn: number;
}

export interface OrderRecord {
  ref: string;
  department: DepartmentKey;
  qrCode: string | null;
  locationLabel: string; // e.g., "Restaurant Table 01" or "Room 05"
  guestName: string;
  guestPhone?: string;
  notes?: string;
  items: OrderItemLine[];
  subtotalAmount?: number;
  chargesAmount?: number;
  totalAmount: number;
  orderStatus: OrderStatus;
  paymentMethodIntended?: PaymentMethod | null;
  paymentStatus: PaymentStatus;
  paymentRef?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  ref: string;
  targetType: PaymentTargetType;
  targetRef: string;
  department: 'HOTEL' | DepartmentKey;
  amountDue: number;
  amountSubmitted: number;
  paymentMethod: PaymentMethod;
  customerReference: string;
  evidenceNote?: string;
  evidenceFilename?: string;
  evidenceStored?: boolean;
  evidenceMimeType?: string;
  evidenceSizeBytes?: number;
  payerName: string;
  status: PaymentStatus;
  submittedAt: string;
  verifiedAt?: string | null;
  verifiedByName?: string | null;
  verifiedByEmail?: string | null;
  verifiedByRole?: StaffRole | null;
  rejectionReason?: string | null;
  history: {
    action: string;
    status: PaymentStatus;
    actor: string;
    note: string;
    timestamp: string;
  }[];
}

export interface QRAuditEntry {
  action: string;
  actor: string;
  note: string;
  timestamp: string;
}

export type QRConfigStatus = 'ACTIVE' | 'DEACTIVATED' | 'INVALID_CONFIG';

export interface QRRouteRecord {
  id: string;
  code: string; // e.g. TAREX-RST-001
  department: QRDepartmentKey;
  targetLabel: string; // e.g. Restaurant Table 01 or Room 101
  roomId?: string | null;
  destinationPath: string; // e.g. /q/restaurant/TAREX-RST-001
  customMenuDepartment?: DepartmentKey;
  isActive: boolean;
  scanCount: number;
  createdAt?: string;
  updatedAt: string;
  updatedBy: string;
  auditHistory?: QRAuditEntry[];
  configStatus?: QRConfigStatus;
  configIssue?: string | null;
  fullUrl?: string;
}

export interface AuditLogEntry {
  id: string;
  entityType: 'BOOKING' | 'ROOM' | 'PAYMENT' | 'MENU' | 'RATE' | 'QR' | 'ORDER' | 'AUTH' | 'SYSTEM';
  entityRef: string;
  action: string;
  summary: string;
  actorName: string;
  actorEmail: string;
  actorRole: StaffRole | 'GUEST' | 'SYSTEM';
  timestamp: string;
}

export interface StaffAccountSummary {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  active: boolean;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: StaffAccountSummary;
}

export interface DashboardSummary {
  totalRooms: number;
  roomCounts: Record<RoomStatus, number>;
  housekeepingPending: number;
  todaysArrivals: number;
  todaysDepartures: number;
  pendingBookings: number;
  paymentsAwaitingVerification: number;
  openOrders: {
    RESTAURANT: number;
    BAR: number;
    ROOM_SERVICE: number;
  };
  verifiedRevenueNgn: number;
  demoMode: true;
  backendLabel: string;
}

export interface ConciergeAction {
  label: string;
  type: 'OPEN_BOOKING' | 'OPEN_MENU' | 'OPEN_QR' | 'OPEN_TRACKER' | 'OPEN_RECEPTION' | 'OPEN_WHATSAPP';
  department?: DepartmentKey;
  categoryKey?: RoomCategoryKey;
  qrPath?: string;
  url?: string;
}

export interface ConciergeReply {
  reply: string;
  actions: ConciergeAction[];
  source: 'GEMINI' | 'LOCAL_GROUNDED' | 'UNAVAILABLE';
  contextUsed: string;
  fallbackNotice?: string;
}

export interface PublicQRResolution {
  code: string;
  department: QRDepartmentKey;
  menuDepartment: DepartmentKey;
  targetLabel: string;
  roomId?: string | null;
  isActive: boolean;
  destinationPath: string;
  hotelName: string;
  tagline: string;
  whatsappNumber?: string;
  whatsappE164?: string;
}
