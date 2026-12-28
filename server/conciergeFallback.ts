import type { ConciergeAction, DepartmentKey, RoomCategoryKey } from '../src/types/hospitality.js';
import {
  addDaysIsoDate,
  computeNights,
  getSellableCategoryCount,
  todayIsoDate,
  type TarexStoreState,
} from './store.js';

export interface GroundedConciergeResponse {
  reply: string;
  actions: ConciergeAction[];
}

function buildWaLink(state: TarexStoreState, text: string): string {
  const digits = (state.config.whatsappE164 || '2349067248734').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function detectCategoryKey(text: string): RoomCategoryKey | null {
  if (/executive\s*deluxe|executive/i.test(text)) return 'EXECUTIVE_DELUXE';
  if (/\bstudio\b/i.test(text)) return 'STUDIO';
  if (/\bdeluxe\b/i.test(text)) return 'DELUXE';
  if (/\bstandard\b/i.test(text)) return 'STANDARD';
  return null;
}

function formatMenuBlock(state: TarexStoreState, dept: DepartmentKey): string {
  const active = state.menuItems.filter((m) => m.department === dept && m.isActive && m.isAvailable);
  if (active.length === 0) return 'No items are currently marked available in this department.';
  return active
    .map((m) => `• ${m.name} — ₦${m.priceNgn.toLocaleString()} (${m.prepTimeMinutes} min)`)
    .join('\n');
}

export function buildGroundedConciergeReply(
  state: TarexStoreState,
  message: string,
  context: string,
  locationLabel?: string,
): GroundedConciergeResponse {
  const q = message.trim();
  const lower = q.toLowerCase();
  const waNum = state.config.whatsappNumber || '09067248734';
  const waGeneral = buildWaLink(state, 'Hello Tarex Grand Hotel, I would like to speak with the front desk for assistance.');
  const waBooking = buildWaLink(state, 'Hello Tarex Grand Hotel, I need assistance with a room booking.');

  // 1. Exact Booking / Order Reference Lookup
  const ordMatch = q.match(/TAREX-ORD-\d+/i);
  if (ordMatch) {
    const ord = state.orders.find((o) => o.ref.toUpperCase() === ordMatch[0].toUpperCase());
    if (!ord) {
      return {
        reply: `I could not find an order matching reference ${ordMatch[0].toUpperCase()}. Please check the code from your receipt or reach our desk on WhatsApp (${waNum}, demo contact).`,
        actions: [
          { label: 'Restaurant Menu', type: 'OPEN_MENU', department: 'RESTAURANT' },
          { label: 'WhatsApp Desk (Demo)', type: 'OPEN_WHATSAPP', url: waGeneral },
        ],
      };
    }
    return {
      reply: `Order ${ord.ref} (${ord.department} · ${ord.locationLabel}) is currently ${ord.orderStatus.replace(/_/g, ' ')}. Payment status: ${ord.paymentStatus.replace(/_/g, ' ')}. Total: ₦${ord.totalAmount.toLocaleString()}.`,
      actions: [
        { label: `Open ${ord.department === 'BAR' ? 'Bar' : ord.department === 'ROOM_SERVICE' ? 'Room Service' : 'Restaurant'}`, type: 'OPEN_MENU', department: ord.department },
        { label: 'WhatsApp Assistance (Demo)', type: 'OPEN_WHATSAPP', url: waGeneral },
      ],
    };
  }

  const bkMatch = q.match(/TAREX-BK-\d+/i);
  if (bkMatch) {
    const bk = state.bookings.find((b) => b.ref.toUpperCase() === bkMatch[0].toUpperCase());
    if (!bk) {
      return {
        reply: `I could not find a reservation matching reference ${bkMatch[0].toUpperCase()}. Please verify the reference or contact Front Office on WhatsApp (${waNum}, demo contact).`,
        actions: [
          { label: 'Open Rooms & Booking', type: 'OPEN_BOOKING' },
          { label: 'WhatsApp Booking Help', type: 'OPEN_WHATSAPP', url: waBooking },
        ],
      };
    }
    const catName = state.categories.find((c) => c.key === bk.categoryKey)?.name ?? bk.categoryKey;
    return {
      reply: `Reservation ${bk.ref} (${catName}${bk.assignedRoomNumber ? ` · Room ${bk.assignedRoomNumber}` : ''}) for ${bk.checkInDate} to ${bk.checkOutDate} is currently ${bk.bookingStatus.replace(/_/g, ' ')}. Payment status: ${bk.paymentStatus.replace(/_/g, ' ')}. Total: ₦${bk.totalAmount.toLocaleString()}.`,
      actions: [
        { label: 'Track Reservation', type: 'OPEN_TRACKER' },
        { label: 'WhatsApp Booking Help', type: 'OPEN_WHATSAPP', url: waBooking },
      ],
    };
  }

  // Parse optional ISO dates in query
  const isoDates = q.match(/\d{4}-\d{2}-\d{2}/g) || [];
  const checkInDate: string = isoDates[0] ?? todayIsoDate();
  const checkOutDate: string = isoDates[1] ?? addDaysIsoDate(checkInDate, 1);
  const validRange = computeNights(checkInDate, checkOutDate) >= 1;
  const dateLabel = validRange && isoDates.length >= 2 ? `${checkInDate} to ${checkOutDate}` : 'tonight';

  // 2. Contact / WhatsApp / Location
  if (/(whatsapp|contact|phone|call|reach|address|where.*located|location|email)/i.test(lower)) {
    return {
      reply: `${state.config.hotelName} is located in ${state.config.cityState}.\n• Demo WhatsApp Contact: ${waNum} (demonstration contact — click-to-chat opens WhatsApp directly; messages are not sent automatically)\n• Note: Official hotel contact details will replace this demo number before live operations.`,
      actions: [
        { label: `WhatsApp ${waNum} (Demo)`, type: 'OPEN_WHATSAPP', url: waGeneral },
        { label: 'Book a Room', type: 'OPEN_BOOKING' },
      ],
    };
  }

  // 3. Payment Verification Instructions
  if (/(payment|verify|verification|transfer|bank|pay|refund|receipt|pos|cash)/i.test(lower)) {
    return {
      reply: `How payment verification works at ${state.config.hotelName}:\n• Place your booking or QR order to receive a reference number.\n• Pay at the Front Desk (POS/Cash) or submit a bank transfer reference (plus optional receipt image) in the tracker.\n• Payments are never auto-confirmed by the app. Authorised staff verify each reference before check-in or settlement.\n• Policy reminder: Please pay before check-in, present a valid ID card, and note there is no refund after check-in.`,
      actions: [
        { label: 'Open Booking & Tracker', type: 'OPEN_BOOKING' },
        { label: 'WhatsApp Desk (Demo)', type: 'OPEN_WHATSAPP', url: waBooking },
      ],
    };
  }

  // 4. QR Scanning & Usage Instructions
  if (/(qr|scan|table code|how.*use.*menu|how.*scan)/i.test(lower)) {
    return {
      reply: `How to use Tarex QR menus:\n• Point your iPhone or Android camera at the QR card on your restaurant table, bar table, or inside your room.\n• Tap the link to open the matching department menu directly — your table or room is automatically identified.\n• Add items to your order, submit, and track kitchen or bar progress live.\n• If a QR code is deactivated, please reach reception on WhatsApp (${waNum}, demo contact).`,
      actions: [
        { label: 'Restaurant Menu', type: 'OPEN_MENU', department: 'RESTAURANT' },
        { label: 'Bar Menu', type: 'OPEN_MENU', department: 'BAR' },
        { label: 'Room Service', type: 'OPEN_MENU', department: 'ROOM_SERVICE' },
      ],
    };
  }

  // 5. Check-in / Check-out / House Policies
  if (/(check[- ]?in|check[- ]?out|policy|policies|id card|valid id|late check|rule)/i.test(lower)) {
    return {
      reply: `Official ${state.config.hotelName} house policies:\n${state.config.policies.map((p) => `• ${p}`).join('\n')}`,
      actions: [
        { label: 'Check Room Availability', type: 'OPEN_BOOKING' },
        { label: 'WhatsApp Desk (Demo)', type: 'OPEN_WHATSAPP', url: waBooking },
      ],
    };
  }

  // 6. Room Service
  if (/(room\s*service|in[- ]?room|breakfast|deliver.*room|in room \d+|am in room)/i.test(lower)) {
    const locNote = locationLabel ? ` (${locationLabel})` : '';
    return {
      reply: `To order room service${locNote}, scan the QR card inside your room (which identifies your room automatically) or open Room Service directly and choose your room number before submitting.\nCurrent sample Room Service items:\n${formatMenuBlock(state, 'ROOM_SERVICE')}`,
      actions: [
        { label: 'Open Room Service Menu', type: 'OPEN_MENU', department: 'ROOM_SERVICE' },
        { label: 'WhatsApp Room Service (Demo)', type: 'OPEN_WHATSAPP', url: buildWaLink(state, `Hello Tarex Grand Hotel, I need assistance with room service${locNote}.`) },
      ],
    };
  }

  // 7. Bar & Drinks
  if (/(bar|drink|cocktail|chapman|beer|lager|wine|water|mocktail|alcohol|beverage|juice)/i.test(lower)) {
    return {
      reply: `Here is our current Bar menu (sample demo pricing):\n${formatMenuBlock(state, 'BAR')}\nScan your bar table QR code or open the Bar menu below to order.`,
      actions: [
        { label: 'Open Bar Menu', type: 'OPEN_MENU', department: 'BAR' },
        { label: 'WhatsApp Bar Help (Demo)', type: 'OPEN_WHATSAPP', url: buildWaLink(state, 'Hello Tarex Grand Hotel, I need assistance with a bar order.') },
      ],
    };
  }

  // 8. Restaurant & Food
  if (/(food|restaurant|eat|menu|jollof|banga|starch|catfish|pepper\s*soup|rice|gizzard|dodo|grill|dinner|lunch|meal)/i.test(lower)) {
    return {
      reply: `Here is our current Restaurant menu (sample demo pricing):\n${formatMenuBlock(state, 'RESTAURANT')}\nScan your table QR or open the Restaurant menu below to place your order.`,
      actions: [
        { label: 'Open Restaurant Menu', type: 'OPEN_MENU', department: 'RESTAURANT' },
        { label: 'WhatsApp Restaurant Help (Demo)', type: 'OPEN_WHATSAPP', url: buildWaLink(state, 'Hello Tarex Grand Hotel, I need assistance with a restaurant order.') },
      ],
    };
  }

  // 9. How to book
  if (/(how.*book|reserve a room|make a booking|booking instruction)/i.test(lower)) {
    return {
      reply: `How to book a room at ${state.config.hotelName}:\n1. Open Rooms & Booking and pick your check-in date, check-out date, and guest count.\n2. Select an available category (and optional room number) to create a reservation reference with a temporary 30-minute hold.\n3. Pay at the Front Desk or submit a transfer reference (with optional receipt upload) so authorised staff can verify and confirm your stay.`,
      actions: [
        { label: 'Book a Room', type: 'OPEN_BOOKING' },
        { label: 'WhatsApp Booking Help (Demo)', type: 'OPEN_WHATSAPP', url: waBooking },
      ],
    };
  }

  // 10. Room Categories, Prices & Live Availability
  const specificCat = detectCategoryKey(lower);
  if (specificCat || /(room|categor|rate|price|cost|how much|available|availability|stay|suite|night|tonight|book)/i.test(lower)) {
    if (specificCat) {
      const cat = state.categories.find((c) => c.key === specificCat);
      if (cat) {
        const { availableCount } = getSellableCategoryCount(state, checkInDate, checkOutDate, 1, cat.key);
        const dateHint =
          isoDates.length < 2
            ? '\nShare specific dates (for example, 2026-12-30 to 2026-12-31) or open the booking page to check your exact stay.'
            : '';
        return {
          reply: `${cat.name}: ₦${cat.nightlyRate.toLocaleString()} per night (up to ${cat.maxGuests} guests, ${cat.bedType}). Live sellable rooms for ${dateLabel}: ${availableCount}.${dateHint}`,
          actions: [
            { label: `Book ${cat.name}`, type: 'OPEN_BOOKING', categoryKey: cat.key },
            { label: 'WhatsApp Booking Help (Demo)', type: 'OPEN_WHATSAPP', url: waBooking },
          ],
        };
      }
    }

    const lines = state.categories.map((cat) => {
      const { availableCount } = getSellableCategoryCount(state, checkInDate, checkOutDate, 1, cat.key);
      return `• ${cat.name}: ₦${cat.nightlyRate.toLocaleString()}/night (max ${cat.maxGuests} guests) — ${availableCount} sellable for ${dateLabel}`;
    });

    return {
      reply: `${state.config.hotelName} offers ${state.config.totalRooms} rooms across 4 categories:\n${lines.join('\n')}\nCheck-in is ${state.config.checkInTime} and check-out is ${state.config.checkOutTime}. To check exact future dates, open Rooms & Booking below or specify YYYY-MM-DD dates.`,
      actions: [
        { label: 'Check Dates & Book', type: 'OPEN_BOOKING' },
        { label: 'WhatsApp Booking Help (Demo)', type: 'OPEN_WHATSAPP', url: waBooking },
      ],
    };
  }

  // Fallback for general/unrecognized queries
  return {
    reply: `I am the ${state.config.hotelName} Guest Concierge (${context}${locationLabel ? ` · ${locationLabel}` : ''}). I can help with live room categories, nightly rates, availability, restaurant dishes, bar drinks, room service, QR menu steps, check-in policies, payment verification, or order/booking reference lookups. For personal assistance, contact our demo WhatsApp desk on ${waNum}.`,
    actions: [
      { label: 'Rooms & Booking', type: 'OPEN_BOOKING' },
      { label: 'Restaurant Menu', type: 'OPEN_MENU', department: 'RESTAURANT' },
      { label: 'WhatsApp Desk (Demo)', type: 'OPEN_WHATSAPP', url: waGeneral },
    ],
  };
}
