import type {
  AuditLogEntry,
  AuthSession,
  BookingRecord,
  ConciergeReply,
  DashboardSummary,
  DepartmentKey,
  EligibleRoomOption,
  HotelConfig,
  HousekeepingStatus,
  MenuItem,
  OrderRecord,
  OrderStatus,
  PaymentMethod,
  PaymentRecord,
  PriceHistoryEntry,
  PublicQRResolution,
  QRDepartmentKey,
  QRRouteRecord,
  RoomCategory,
  RoomCategoryKey,
  RoomRecord,
  RoomStatus,
  StaffAccountSummary,
  StaffRole,
} from '../types/hospitality';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('Unexpected server response.');
    }
  }
  if (!res.ok) {
    const err = new Error(typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
    (err as Error & { status?: number; payload?: unknown }).status = res.status;
    (err as Error & { status?: number; payload?: unknown }).payload = data;
    throw err;
  }
  return data as T;
}

export interface PublicCategoryInfo extends RoomCategory {
  totalInCategory: number;
  availableToday: number;
}

export interface AvailabilityCategory extends RoomCategory {
  nights: number;
  availableCount: number;
  estimatedTotal: number;
  eligibleRooms: EligibleRoomOption[];
}

export interface PublicMenuItem {
  id: string;
  department: DepartmentKey;
  category: string;
  name: string;
  description: string;
  priceNgn: number;
  imageUrl?: string;
  isAvailable: boolean;
  prepTimeMinutes: number;
  fulfilmentInfo: string;
  isDemoData: true;
  updatedAt: string;
}

export const api = {
  // Auth
  authStatus: () =>
    request<{
      needsAdminClaim: boolean;
      envAdminActive: boolean;
      defaultAdminEmail: string;
      demoMode: boolean;
    }>('/api/auth/status'),

  claimAdmin: (payload: { name: string; email: string; password: string }) =>
    request<AuthSession>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () =>
    request<{ user: StaffAccountSummary }>('/api/auth/me'),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Public Guest APIs
  getPublicConfig: () =>
    request<{
      config: HotelConfig;
      categories: PublicCategoryInfo[];
      qrDirectory: Array<{
        code: string;
        department: QRDepartmentKey;
        targetLabel: string;
        destinationPath: string;
      }>;
    }>('/api/public/config'),

  getPublicRoomsDirectory: () =>
    request<{
      rooms: Array<{ id: string; roomNumber: string; floor: number; categoryKey: RoomCategoryKey }>;
    }>('/api/public/rooms-directory'),

  checkAvailability: (checkInDate: string, checkOutDate: string, guests: number) =>
    request<{
      checkInDate: string;
      checkOutDate: string;
      guests: number;
      nights: number;
      categories: AvailabilityCategory[];
    }>(
      `/api/public/availability?checkInDate=${encodeURIComponent(checkInDate)}&checkOutDate=${encodeURIComponent(checkOutDate)}&guests=${encodeURIComponent(String(guests))}`,
    ),

  createBooking: (payload: {
    categoryKey: RoomCategoryKey;
    preferredRoomId?: string;
    checkInDate: string;
    checkOutDate: string;
    guests: number;
    guestName: string;
    guestPhone: string;
    guestEmail: string;
    specialRequests?: string;
    paymentMethodIntended?: PaymentMethod;
    idempotencyKey?: string;
  }) =>
    request<{
      booking: {
        ref: string;
        categoryKey: RoomCategoryKey;
        categoryName: string;
        checkInDate: string;
        checkOutDate: string;
        nights: number;
        guests: number;
        nightlyRateApplied: number;
        subtotalAmount?: number;
        chargesAmount?: number;
        totalAmount: number;
        bookingStatus: BookingRecord['bookingStatus'];
        paymentMethodIntended?: PaymentMethod | null;
        paymentStatus: BookingRecord['paymentStatus'];
        paymentRef?: string | null;
        assignedRoomNumber: string | null;
        holdExpiresAt?: string | null;
        createdAt: string;
      };
      bankDetails: HotelConfig['bankDetails'];
    }>('/api/public/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupBooking: (ref: string) =>
    request<{
      booking: {
        ref: string;
        categoryKey: RoomCategoryKey;
        categoryName: string;
        checkInDate: string;
        checkOutDate: string;
        nights: number;
        guests: number;
        nightlyRateApplied: number;
        subtotalAmount?: number;
        chargesAmount?: number;
        totalAmount: number;
        bookingStatus: BookingRecord['bookingStatus'];
        paymentMethodIntended?: PaymentMethod | null;
        paymentStatus: BookingRecord['paymentStatus'];
        assignedRoomNumber: string | null;
        paymentRef?: string | null;
        rejectionReason?: string | null;
        holdExpiresAt?: string | null;
        createdAt: string;
        updatedAt: string;
      };
    }>(`/api/public/bookings/${encodeURIComponent(ref)}`),

  getPublicMenu: (department: DepartmentKey) =>
    request<{ department: DepartmentKey; items: PublicMenuItem[] }>(
      `/api/public/menu/${encodeURIComponent(department)}`,
    ),

  resolveQR: (department: QRDepartmentKey, code: string) =>
    request<{ resolution: PublicQRResolution }>(
      `/api/public/qr/${encodeURIComponent(department)}/${encodeURIComponent(code)}`,
    ),

  createOrder: (payload: {
    department: DepartmentKey;
    qrCode?: string | null;
    locationLabel?: string;
    guestName: string;
    guestPhone?: string;
    notes?: string;
    paymentMethodIntended?: PaymentMethod;
    idempotencyKey?: string;
    items: Array<{ menuItemId: string; quantity: number }>;
  }) =>
    request<{ order: OrderRecord; bankDetails: HotelConfig['bankDetails'] }>('/api/public/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupOrder: (ref: string) =>
    request<{
      order: {
        ref: string;
        department: DepartmentKey;
        locationLabel: string;
        items: OrderRecord['items'];
        subtotalAmount?: number;
        chargesAmount?: number;
        totalAmount: number;
        notes?: string;
        orderStatus: OrderStatus;
        paymentMethodIntended?: PaymentMethod | null;
        paymentStatus: PaymentRecord['status'];
        paymentRef?: string | null;
        rejectionReason?: string | null;
        createdAt: string;
        updatedAt: string;
      };
    }>(`/api/public/orders/${encodeURIComponent(ref)}`),

  logWhatsAppHandoff: (payload: { targetType: 'BOOKING' | 'ORDER'; targetRef: string }) =>
    request<{ ok: boolean; ref: string; logged: boolean }>('/api/public/whatsapp-handoff', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadPaymentReceipt: (payload: {
    targetType: 'BOOKING' | 'ORDER';
    targetRef: string;
    filename: string;
    dataUrl: string;
  }) =>
    request<{
      receipt: {
        storedFilename: string;
        originalName: string;
        mimeType: string;
        sizeBytes: number;
      };
    }>('/api/public/payments/receipt', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitPayment: (payload: {
    targetType: 'BOOKING' | 'ORDER';
    targetRef: string;
    paymentMethod: PaymentMethod;
    customerReference: string;
    amountSubmitted: number;
    payerName: string;
    evidenceNote?: string;
    evidenceFilename?: string;
    evidenceStoredFilename?: string;
    idempotencyKey?: string;
  }) =>
    request<{
      payment: {
        ref: string;
        status: PaymentRecord['status'];
        amountDue: number;
        amountSubmitted: number;
        evidenceStored?: boolean;
      };
    }>('/api/public/payments/submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  askConcierge: (payload: { message: string; context: string; locationLabel?: string }) =>
    request<ConciergeReply>('/api/public/concierge', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Staff Protected APIs
  getStaffOverview: () =>
    request<{ summary: DashboardSummary; viewerRole: StaffRole }>('/api/staff/overview'),

  getStaffRooms: () =>
    request<{
      categories: RoomCategory[];
      rooms: Array<RoomRecord & { effectiveRate: number }>;
    }>('/api/staff/rooms'),

  updateCategoryRate: (
    key: RoomCategoryKey,
    payload: number | { nightlyRate?: number; description?: string; amenities?: string[]; imageUrl?: string },
  ) =>
    request<{ category: RoomCategory }>(`/api/staff/categories/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify(typeof payload === 'number' ? { nightlyRate: payload } : payload),
    }),

  updateRoom: (
    id: string,
    payload: {
      roomNumber?: string;
      nightlyRateOverride?: number | null;
      description?: string;
      amenities?: string[];
      imageUrl?: string;
      status?: RoomStatus;
      housekeepingStatus?: HousekeepingStatus;
      unavailableReason?: string;
      notes?: string;
    },
  ) =>
    request<{ room: RoomRecord & { effectiveRate: number } }>(`/api/staff/rooms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  releaseHousekeeping: (id: string) =>
    request<{ room: RoomRecord & { effectiveRate: number } }>(
      `/api/staff/rooms/${encodeURIComponent(id)}/release-housekeeping`,
      { method: 'POST' },
    ),

  getStaffBookings: () =>
    request<{
      bookings: BookingRecord[];
      categories: RoomCategory[];
      rooms: RoomRecord[];
    }>('/api/staff/bookings'),

  assignBookingRoom: (ref: string, roomId: string) =>
    request<{ booking: BookingRecord; room: RoomRecord }>(
      `/api/staff/bookings/${encodeURIComponent(ref)}/assign-room`,
      { method: 'POST', body: JSON.stringify({ roomId }) },
    ),

  transitionBooking: (ref: string, action: 'CONFIRM' | 'CHECK_IN' | 'CHECK_OUT' | 'CANCEL') =>
    request<{ booking: BookingRecord }>(
      `/api/staff/bookings/${encodeURIComponent(ref)}/transition`,
      { method: 'POST', body: JSON.stringify({ action }) },
    ),

  getStaffOrders: () =>
    request<{ orders: OrderRecord[] }>('/api/staff/orders'),

  updateOrderStatus: (ref: string, status: OrderStatus) =>
    request<{ order: OrderRecord }>(
      `/api/staff/orders/${encodeURIComponent(ref)}/status`,
      { method: 'POST', body: JSON.stringify({ status }) },
    ),

  getStaffPayments: () =>
    request<{ payments: PaymentRecord[] }>('/api/staff/payments'),

  decidePayment: (ref: string, decision: 'VERIFY' | 'REJECT' | 'REFUND', reason?: string) =>
    request<{ payment: PaymentRecord }>(
      `/api/staff/payments/${encodeURIComponent(ref)}/decide`,
      { method: 'POST', body: JSON.stringify({ decision, reason }) },
    ),

  fetchReceiptBlob: async (ref: string): Promise<{ blobUrl: string; mimeType: string }> => {
    const headers: Record<string, string> = {};
    if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
    const res = await fetch(`/api/staff/payments/${encodeURIComponent(ref)}/receipt`, {
      headers,
      credentials: 'same-origin',
    });
    if (!res.ok) {
      throw new Error('Unable to load receipt evidence.');
    }
    const blob = await res.blob();
    return { blobUrl: URL.createObjectURL(blob), mimeType: blob.type };
  },

  getStaffMenu: () =>
    request<{ items: MenuItem[]; priceHistory: PriceHistoryEntry[] }>('/api/staff/menu'),

  createMenuItem: (payload: {
    department: DepartmentKey;
    category: string;
    name: string;
    description: string;
    priceNgn: number;
    imageUrl?: string;
    prepTimeMinutes: number;
    fulfilmentInfo: string;
  }) =>
    request<{ item: MenuItem }>('/api/staff/menu', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMenuItem: (
    id: string,
    payload: Partial<{
      name: string;
      description: string;
      category: string;
      priceNgn: number;
      imageUrl: string;
      isAvailable: boolean;
      isActive: boolean;
      prepTimeMinutes: number;
      fulfilmentInfo: string;
    }>,
  ) =>
    request<{ item: MenuItem; priceHistory: PriceHistoryEntry[] }>(
      `/api/staff/menu/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),

  getStaffQR: () =>
    request<{
      routes: QRRouteRecord[];
      publicBaseUrl: string;
      baseUrlSource: string;
      isProductionHttps: boolean;
      rooms: Array<{ id: string; roomNumber: string; categoryKey: RoomCategoryKey }>;
    }>('/api/staff/qr'),

  getBulkQRImages: (department: 'all' | QRDepartmentKey = 'all') =>
    request<{
      cards: Array<{
        id: string;
        code: string;
        department: QRDepartmentKey;
        menuDepartment: DepartmentKey;
        targetLabel: string;
        fullUrl: string;
        dataUrl: string;
        isActive: boolean;
        configStatus: 'ACTIVE' | 'DEACTIVATED' | 'INVALID_CONFIG';
      }>;
      publicBaseUrl: string;
      isProductionHttps: boolean;
    }>(`/api/staff/qr/bulk-images?department=${encodeURIComponent(department)}`),

  updateQR: (
    id: string,
    payload: Partial<{
      isActive: boolean;
      targetLabel: string;
      roomId: string;
      customMenuDepartment: DepartmentKey;
      destinationPath: string;
    }>,
  ) =>
    request<{ route: QRRouteRecord }>(`/api/staff/qr/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getQRImage: (id: string) =>
    request<{
      dataUrl: string;
      fullUrl: string;
      code: string;
      department: QRDepartmentKey;
      menuDepartment: DepartmentKey;
      targetLabel: string;
      isProductionHttps: boolean;
      baseUrlSource: string;
    }>(`/api/staff/qr/${encodeURIComponent(id)}/image`),

  getAudit: () =>
    request<{ auditLogs: AuditLogEntry[]; priceHistory: PriceHistoryEntry[] }>('/api/staff/audit'),

  getStaffUsers: () =>
    request<{ users: StaffAccountSummary[] }>('/api/staff/users'),

  createStaffUser: (payload: { name: string; email: string; role: StaffRole; password: string }) =>
    request<{ user: StaffAccountSummary }>('/api/staff/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resetDemoData: () =>
    request<{ ok: boolean }>('/api/staff/reset-demo', { method: 'POST' }),
};
