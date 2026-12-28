import type {
  BookingStatus,
  DepartmentKey,
  OrderStatus,
  PaymentStatus,
  RoomCategoryKey,
  RoomStatus,
} from '../types/hospitality';

export function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-NG', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function todayInputDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysInputDate(base: string, days: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function departmentLabel(dept: DepartmentKey): string {
  if (dept === 'BAR') return 'Bar';
  if (dept === 'ROOM_SERVICE') return 'Room Service';
  return 'Restaurant';
}

export function categoryLabel(key: RoomCategoryKey): string {
  switch (key) {
    case 'STANDARD':
      return 'Standard';
    case 'DELUXE':
      return 'Deluxe';
    case 'EXECUTIVE_DELUXE':
      return 'Executive Deluxe';
    case 'STUDIO':
      return 'Studio';
  }
}

export function roomStatusTextColor(status: RoomStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'text-[#15613B]';
    case 'RESERVED':
      return 'text-[#9A5B0A]';
    case 'OCCUPIED':
      return 'text-[#141413]';
    case 'EMPTY':
      return 'text-[#475569]';
    case 'UNAVAILABLE':
      return 'text-[#A41E1E]';
  }
}

export function roomStatusSurface(status: RoomStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'bg-[#F3F8F5] border-[#CBE0D3]';
    case 'RESERVED':
      return 'bg-[#FBF6EE] border-[#E7D3B2]';
    case 'OCCUPIED':
      return 'bg-[#1A1917] text-white border-[#1A1917]';
    case 'EMPTY':
      return 'bg-[#F2F3F5] border-[#D5D8DD]';
    case 'UNAVAILABLE':
      return 'bg-[#FCF2F2] border-[#E9CACA]';
  }
}

export function bookingStatusLabel(status: BookingStatus): string {
  return status.replace(/_/g, ' ');
}

export function bookingStatusTextColor(status: BookingStatus): string {
  switch (status) {
    case 'CONFIRMED':
    case 'CHECKED_IN':
    case 'PAYMENT_VERIFIED':
      return 'text-[#15613B]';
    case 'PAYMENT_SUBMITTED':
    case 'AWAITING_PAYMENT':
    case 'PENDING':
      return 'text-[#9A5B0A]';
    case 'CANCELLED':
    case 'EXPIRED':
      return 'text-[#A41E1E]';
    default:
      return 'text-[#475569]';
  }
}

export function paymentStatusTextColor(status: PaymentStatus): string {
  switch (status) {
    case 'VERIFIED':
      return 'text-[#15613B]';
    case 'PAYMENT_SUBMITTED':
      return 'text-[#9A5B0A]';
    case 'PAYMENT_INTENDED':
      return 'text-[#8E5B0E]';
    case 'REJECTED':
      return 'text-[#A41E1E]';
    case 'REFUNDED':
      return 'text-[#475569]';
    default:
      return 'text-[#6B665D]';
  }
}

export function paymentMethodLabel(
  method?: string | null,
  department?: DepartmentKey | 'HOTEL' | null,
): string {
  if (!method) return 'Not selected';
  switch (method) {
    case 'BANK_TRANSFER':
      return 'Bank Transfer';
    case 'POS_FRONT_DESK':
      return 'POS at Front Desk';
    case 'CASH_FRONT_DESK':
      return 'Cash at Front Desk';
    case 'CASH_DEPARTMENT':
      if (department === 'BAR') return 'Cash at Bar';
      if (department === 'RESTAURANT') return 'Cash at Restaurant';
      return 'Cash at Restaurant / Bar';
    case 'WHATSAPP_ASSISTANCE':
      return 'Payment Assistance via WhatsApp';
    case 'CARD_TRANSFER':
      return 'Card / Transfer';
    default:
      return method.replace(/_/g, ' ');
  }
}

export function orderStatusSteps(department: DepartmentKey): OrderStatus[] {
  if (department === 'BAR') {
    return ['NEW', 'ACCEPTED', 'PREPARING', 'DELIVERED', 'COMPLETED'];
  }
  if (department === 'ROOM_SERVICE') {
    return ['NEW', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'COMPLETED'];
  }
  return ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'COMPLETED'];
}

export function nextOrderAction(
  department: DepartmentKey,
  current: OrderStatus,
): { status: OrderStatus; label: string } | null {
  if (current === 'NEW') return { status: 'ACCEPTED', label: 'Accept Order' };
  if (current === 'ACCEPTED') return { status: 'PREPARING', label: 'Start Preparing' };
  if (current === 'PREPARING') {
    if (department === 'BAR') return { status: 'DELIVERED', label: 'Deliver to Table' };
    if (department === 'ROOM_SERVICE') return { status: 'OUT_FOR_DELIVERY', label: 'Dispatch to Room' };
    return { status: 'READY', label: 'Mark Ready' };
  }
  if (current === 'READY') return { status: 'DELIVERED', label: 'Deliver to Table' };
  if (current === 'OUT_FOR_DELIVERY') return { status: 'DELIVERED', label: 'Mark Delivered' };
  if (current === 'DELIVERED') return { status: 'COMPLETED', label: 'Complete Order' };
  return null;
}

export function statusLabel(value: string): string {
  return value.replace(/_/g, ' ');
}
