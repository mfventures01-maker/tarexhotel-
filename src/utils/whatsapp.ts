import type { DepartmentKey, HotelConfig, OrderItemLine, PaymentMethod } from '../types/hospitality';
import { formatNgn, paymentMethodLabel, statusLabel } from './format';

export type WhatsAppContextKey =
  | 'GENERAL'
  | 'BOOKING'
  | 'RESTAURANT'
  | 'BAR'
  | 'ROOM_SERVICE'
  | 'CONCIERGE'
  | 'QR';

export interface OrderWhatsAppPayload {
  ref: string;
  department: DepartmentKey;
  locationLabel: string;
  guestName?: string | null;
  items: OrderItemLine[];
  totalAmount: number;
  paymentMethodIntended?: PaymentMethod | string | null;
  paymentStatus: string;
}

export interface BookingWhatsAppPayload {
  ref: string;
  guestName?: string | null;
  categoryName: string;
  assignedRoomNumber?: string | null;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  guests: number;
  totalAmount: number;
  paymentMethodIntended?: PaymentMethod | string | null;
  bookingStatus: string;
  paymentStatus: string;
}

function formatWaBase(config: Pick<HotelConfig, 'whatsappE164'>, message: string): string {
  const cleanDigits = (config.whatsappE164 || '').replace(/\D/g, '');
  return `https://wa.me/${cleanDigits}?text=${encodeURIComponent(message)}`;
}

function formatItemsList(items: OrderItemLine[]): string {
  return items.map((line) => `${line.quantity}x ${line.name}`).join(', ');
}

export function buildOrderWhatsAppMessage(order: OrderWhatsAppPayload): string {
  const paymentMethodText = paymentMethodLabel(order.paymentMethodIntended, order.department);
  const paymentStatusText = statusLabel(order.paymentStatus);
  const itemsText = formatItemsList(order.items);
  const totalText = formatNgn(order.totalAmount);
  const guestLine = order.guestName && order.guestName.trim() ? `\nGuest: ${order.guestName.trim()}` : '';

  if (order.department === 'BAR') {
    return [
      'Hello Tarex Grand Hotel. I need assistance with my bar order.',
      '',
      `Department: BAR`,
      `Order: ${order.ref}`,
      `Bar Table: ${order.locationLabel}${guestLine}`,
      `Drinks: ${itemsText}`,
      `Total: ${totalText}`,
      `Payment intention: ${paymentMethodText}`,
      `Payment status: ${paymentStatusText}`,
      '',
      'Please assist me.',
    ].join('\n');
  }

  if (order.department === 'ROOM_SERVICE') {
    return [
      'Hello Tarex Grand Hotel. I need assistance with my room-service order.',
      '',
      `Department: ROOM SERVICE`,
      `Order: ${order.ref}`,
      `Room: ${order.locationLabel}${guestLine}`,
      `Items: ${itemsText}`,
      `Total: ${totalText}`,
      `Payment intention: ${paymentMethodText}`,
      `Payment status: ${paymentStatusText}`,
      '',
      'Please assist me.',
    ].join('\n');
  }

  return [
    'Hello Tarex Grand Hotel. I need assistance with my restaurant order.',
    '',
    `Department: RESTAURANT`,
    `Order: ${order.ref}`,
    `Table: ${order.locationLabel}${guestLine}`,
    `Items: ${itemsText}`,
    `Total: ${totalText}`,
    `Payment intention: ${paymentMethodText}`,
    `Payment status: ${paymentStatusText}`,
    '',
    'Please assist me.',
  ].join('\n');
}

export function buildBookingWhatsAppMessage(booking: BookingWhatsAppPayload): string {
  const isConfirmed =
    booking.bookingStatus === 'CONFIRMED' || booking.bookingStatus === 'CHECKED_IN';
  const statusNote = isConfirmed
    ? `Booking status: ${statusLabel(booking.bookingStatus)}`
    : `Booking status: ${statusLabel(booking.bookingStatus)} (not confirmed until staff verify payment)`;

  const lines = [
    'Hello Tarex Grand Hotel. I need assistance with my room reservation.',
    '',
    `Booking: ${booking.ref}`,
  ];
  if (booking.guestName && booking.guestName.trim()) {
    lines.push(`Guest: ${booking.guestName.trim()}`);
  }
  lines.push(`Category: ${booking.categoryName}`);
  if (booking.assignedRoomNumber) {
    lines.push(`Room: Room ${booking.assignedRoomNumber}`);
  }
  lines.push(
    `Check-in: ${booking.checkInDate}`,
    `Check-out: ${booking.checkOutDate}`,
    `Stay: ${booking.nights} ${booking.nights === 1 ? 'night' : 'nights'}, ${booking.guests} ${booking.guests === 1 ? 'guest' : 'guests'}`,
    `Total: ${formatNgn(booking.totalAmount)}`,
    `Payment intention: ${paymentMethodLabel(booking.paymentMethodIntended, 'HOTEL')}`,
    statusNote,
    `Payment status: ${statusLabel(booking.paymentStatus)}`,
    '',
    'Please assist me.',
  );
  return lines.join('\n');
}

export function buildOrderWhatsAppUrl(
  config: Pick<HotelConfig, 'whatsappE164'>,
  order: OrderWhatsAppPayload,
): string {
  return formatWaBase(config, buildOrderWhatsAppMessage(order));
}

export function buildBookingWhatsAppUrl(
  config: Pick<HotelConfig, 'whatsappE164'>,
  booking: BookingWhatsAppPayload,
): string {
  return formatWaBase(config, buildBookingWhatsAppMessage(booking));
}

export function buildWhatsAppMessage(
  context: WhatsAppContextKey | DepartmentKey,
  extra?: { locationLabel?: string | null; ref?: string | null },
): string {
  const refSuffix = extra?.ref ? ` (Reference: ${extra.ref})` : '';
  const locSuffix = extra?.locationLabel ? ` (${extra.locationLabel})` : '';
  switch (context) {
    case 'BOOKING':
      return `Hello Tarex Grand Hotel, I need assistance with a room booking.${refSuffix}`;
    case 'RESTAURANT':
      return `Hello Tarex Grand Hotel, I need assistance with a restaurant order${locSuffix}.${refSuffix}`;
    case 'BAR':
      return `Hello Tarex Grand Hotel, I need assistance with a bar order${locSuffix}.${refSuffix}`;
    case 'ROOM_SERVICE':
      return `Hello Tarex Grand Hotel, I need assistance with room service${locSuffix}.${refSuffix}`;
    case 'QR':
      return `Hello Tarex Grand Hotel, I need assistance with a QR menu destination${locSuffix}.`;
    case 'CONCIERGE':
      return 'Hello Tarex Grand Hotel, I would like to speak with the front desk for assistance.';
    default:
      return 'Hello Tarex Grand Hotel, I would like to make an enquiry.';
  }
}

export function buildWhatsAppUrl(
  config: Pick<HotelConfig, 'whatsappE164'>,
  context: WhatsAppContextKey | DepartmentKey,
  extra?: { locationLabel?: string | null; ref?: string | null },
): string {
  return formatWaBase(config, buildWhatsAppMessage(context, extra));
}
