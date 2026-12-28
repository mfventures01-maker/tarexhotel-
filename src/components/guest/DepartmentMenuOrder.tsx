import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, MessageCircle, Minus, Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import { api, type PublicMenuItem } from '../../services/api';
import type {
  DepartmentKey,
  HotelConfig,
  OrderRecord,
  PaymentMethod,
} from '../../types/hospitality';
import {
  departmentLabel,
  formatNgn,
  orderStatusSteps,
  paymentMethodLabel,
  paymentStatusTextColor,
  statusLabel,
} from '../../utils/format';
import { buildOrderWhatsAppUrl } from '../../utils/whatsapp';
import { MenuWalkwayMedia } from '../BrandMark';
import { WhatsAppContactButton } from '../WhatsAppButton';
import { PaymentIntentionSelector } from './PaymentIntentionSelector';

function createClientIdemKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function defaultMethodForDept(config: HotelConfig, dept: DepartmentKey): PaymentMethod {
  const match = (config.paymentMethods || []).find(
    (m) => m.enabled && m.departments.includes(dept),
  );
  return match ? match.id : 'BANK_TRANSFER';
}

interface TrackedOrderView {
  ref: string;
  department: DepartmentKey;
  locationLabel: string;
  guestName?: string | null;
  items: OrderRecord['items'];
  subtotalAmount?: number;
  chargesAmount?: number;
  totalAmount: number;
  notes?: string;
  orderStatus: OrderRecord['orderStatus'];
  paymentStatus: OrderRecord['paymentStatus'];
  paymentMethodIntended?: PaymentMethod | null;
  paymentRef?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

function WalkwayCard({
  item,
  qty,
  onAdjust,
  index,
}: {
  item: PublicMenuItem;
  qty: number;
  onAdjust: (delta: number) => void;
  index: number;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(index < 2);

  useEffect(() => {
    const node = ref.current;
    if (!node || visible) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <article
      ref={ref}
      className={`walkway-card ${visible ? 'is-visible' : ''} bg-white border border-[#E3DFD6] overflow-hidden scroll-mt-24`}
    >
      <MenuWalkwayMedia
        department={item.department}
        category={item.category}
        name={item.name}
        imageUrl={item.imageUrl}
      />

      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-mono text-[#757066] tracking-wide">
              {String(index + 1).padStart(2, '0')} · {item.prepTimeMinutes} min · Demo Item
            </p>
            <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#141413] leading-tight">
              {item.name}
            </h3>
          </div>
          <p className="font-mono text-xl font-medium text-[#8E5B0E] tabular-nums shrink-0 pt-1">
            {formatNgn(item.priceNgn)}
          </p>
        </div>

        <p className="text-sm text-[#4A463F] leading-relaxed">{item.description}</p>

        <div className="pt-3 border-t border-[#ECE9E2] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#6B665D]">{item.fulfilmentInfo}</span>

          {!item.isAvailable ? (
            <span className="h-11 inline-flex items-center px-4 text-xs font-semibold text-[#A41E1E] border border-[#E9CACA] bg-[#FCF2F2]">
              Currently Unavailable
            </span>
          ) : qty === 0 ? (
            <button
              type="button"
              onClick={() => onAdjust(1)}
              className="h-11 min-w-[140px] px-5 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" /> Add to Order
            </button>
          ) : (
            <div className="inline-flex items-center border border-[#141413] bg-white">
              <button
                type="button"
                onClick={() => onAdjust(-1)}
                aria-label={`Remove one ${item.name}`}
                className="w-11 h-11 flex items-center justify-center hover:bg-[#F4F2EE] active:bg-[#E8E4DC]"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-10 text-center font-mono text-sm font-medium tabular-nums">
                {qty}
              </span>
              <button
                type="button"
                onClick={() => onAdjust(1)}
                aria-label={`Add one more ${item.name}`}
                className="w-11 h-11 flex items-center justify-center hover:bg-[#F4F2EE] active:bg-[#E8E4DC]"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export function DepartmentMenuOrder({
  department,
  config,
  qrCode,
  locationLabel,
  onOrderCreated,
}: {
  department: DepartmentKey;
  config: HotelConfig;
  qrCode?: string | null;
  locationLabel?: string | null;
  onOrderCreated?: (ref: string) => void;
}) {
  const [items, setItems] = useState<PublicMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [cart, setCart] = useState<Record<string, number>>({});
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod>(() =>
    defaultMethodForDept(config, department),
  );
  const [orderIdemKey, setOrderIdemKey] = useState(() => createClientIdemKey('ord'));
  const [payIdemKey, setPayIdemKey] = useState(() => createClientIdemKey('pay'));
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState('');
  const checkoutRef = useRef<HTMLElement | null>(null);

  const [activeOrder, setActiveOrder] = useState<TrackedOrderView | null>(null);
  const [bankDetails, setBankDetails] = useState(config.bankDetails);
  const [payMethod, setPayMethod] = useState<PaymentMethod>(() =>
    defaultMethodForDept(config, department),
  );
  const [showTransferForm, setShowTransferForm] = useState(false);
  const [payRef, setPayRef] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [receiptFilename, setReceiptFilename] = useState('');
  const [receiptStoredFilename, setReceiptStoredFilename] = useState('');
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptNote, setReceiptNote] = useState('');
  const [receiptErr, setReceiptErr] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [payError, setPayError] = useState('');

  const [roomsDirectory, setRoomsDirectory] = useState<
    Array<{ id: string; roomNumber: string; floor: number; categoryKey: string }>
  >([]);
  const [selectedDirectRoom, setSelectedDirectRoom] = useState('');

  const [lookupInput, setLookupInput] = useState('');
  const [lookupError, setLookupError] = useState('');

  async function loadMenu() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getPublicMenu(department);
      setItems(res.items);
      setSelectedCategory('ALL');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load menu.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadMenu();
    // Enforce strict department isolation: never carry cart or draft across departments
    setCart({});
    setOrderError('');
    setSelectedDirectRoom('');
    setOrderIdemKey(createClientIdemKey('ord'));
    setPayIdemKey(createClientIdemKey('pay'));
    const nextDefault = defaultMethodForDept(config, department);
    setSelectedPaymentMethod(nextDefault);
    setPayMethod(nextDefault);
    setShowTransferForm(false);
    if (department === 'ROOM_SERVICE' && !qrCode) {
      api
        .getPublicRoomsDirectory()
        .then((res) => setRoomsDirectory(res.rooms))
        .catch(() => setRoomsDirectory([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [department, qrCode]);

  // Poll live menu updates every 15s (name, description, price, photo, availability)
  useEffect(() => {
    const t = window.setInterval(async () => {
      try {
        const res = await api.getPublicMenu(department);
        setItems(res.items);
      } catch {
        // ignore transient refresh failure
      }
    }, 15000);
    return () => window.clearInterval(t);
  }, [department]);

  // Auto-refresh active order progress every 8s
  useEffect(() => {
    if (!activeOrder) return;
    const t = window.setInterval(async () => {
      try {
        const res = await api.lookupOrder(activeOrder.ref);
        setActiveOrder(res.order);
      } catch {
        // ignore transient refresh failure
      }
    }, 8000);
    return () => window.clearInterval(t);
  }, [activeOrder]);

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(items.map((i) => i.category)))],
    [items],
  );

  const visibleItems = useMemo(
    () =>
      selectedCategory === 'ALL'
        ? items
        : items.filter((i) => i.category === selectedCategory),
    [items, selectedCategory],
  );

  const cartEntries = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([id, qty]) => {
          const item = items.find((i) => i.id === id);
          return item && item.isAvailable ? { item, qty } : null;
        })
        .filter((x): x is { item: PublicMenuItem; qty: number } => Boolean(x)),
    [cart, items],
  );

  const cartTotal = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.item.priceNgn * entry.qty, 0),
    [cartEntries],
  );

  const cartCount = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.qty, 0),
    [cartEntries],
  );

  const enabledPaymentMethods = useMemo(
    () =>
      (config.paymentMethods || []).filter(
        (m) => m.enabled && m.departments.includes(department),
      ),
    [config.paymentMethods, department],
  );

  function adjustQty(id: string, delta: number) {
    setCart((prev) => {
      const next = Math.max(0, (prev[id] || 0) + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  }

  const requiresDirectRoom = department === 'ROOM_SERVICE' && !qrCode;

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (cartEntries.length === 0) return;
    if (requiresDirectRoom && !selectedDirectRoom) {
      setOrderError('Please select your room number before placing a direct room service order.');
      return;
    }
    if (department === 'ROOM_SERVICE' && !guestName.trim()) {
      setOrderError('Please enter your name so room service can confirm delivery.');
      return;
    }
    setSubmitting(true);
    setOrderError('');
    try {
      const res = await api.createOrder({
        department,
        qrCode: qrCode ?? undefined,
        locationLabel: qrCode
          ? locationLabel ?? undefined
          : requiresDirectRoom
            ? `Room ${selectedDirectRoom}`
            : locationLabel ?? undefined,
        guestName: guestName.trim() || 'Guest',
        guestPhone: guestPhone.trim() || undefined,
        notes: notes.trim() || undefined,
        paymentMethodIntended: selectedPaymentMethod,
        idempotencyKey: orderIdemKey,
        items: cartEntries.map(({ item, qty }) => ({ menuItemId: item.id, quantity: qty })),
      });
      const intended = res.order.paymentMethodIntended || selectedPaymentMethod;
      setActiveOrder({
        ...res.order,
        guestName: guestName.trim() || 'Guest',
        paymentMethodIntended: intended,
      });
      setBankDetails(res.bankDetails);
      setPayAmount(String(res.order.totalAmount));
      setPayMethod(intended);
      setShowTransferForm(intended === 'BANK_TRANSFER');
      setCart({});
      setNotes('');
      setPayMessage('');
      setPayError('');
      setOrderIdemKey(createClientIdemKey('ord'));
      setPayIdemKey(createClientIdemKey('pay'));
      onOrderCreated?.(res.order.ref);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOrderReceiptFile(file: File | null) {
    setReceiptErr('');
    setReceiptNote('');
    setReceiptStoredFilename('');
    if (!file || !activeOrder) {
      setReceiptFilename('');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setReceiptErr('Receipt must be 4 MB or smaller.');
      setReceiptFilename('');
      return;
    }
    setReceiptBusy(true);
    setReceiptFilename(file.name);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadPaymentReceipt({
        targetType: 'ORDER',
        targetRef: activeOrder.ref,
        filename: file.name,
        dataUrl,
      });
      setReceiptStoredFilename(res.receipt.storedFilename);
      setReceiptNote(`Uploaded (${Math.max(1, Math.round(res.receipt.sizeBytes / 1024))} KB)`);
    } catch (err) {
      setReceiptErr(err instanceof Error ? err.message : 'Receipt upload failed.');
      setReceiptFilename('');
    } finally {
      setReceiptBusy(false);
    }
  }

  async function handleSubmitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrder) return;
    setPayBusy(true);
    setPayError('');
    setPayMessage('');
    try {
      const res = await api.submitPayment({
        targetType: 'ORDER',
        targetRef: activeOrder.ref,
        paymentMethod: payMethod,
        customerReference: payRef.trim(),
        amountSubmitted: Number(payAmount) || activeOrder.totalAmount,
        payerName: guestName.trim() || activeOrder.guestName || 'Guest',
        evidenceFilename: receiptFilename || undefined,
        evidenceStoredFilename: receiptStoredFilename || undefined,
        idempotencyKey: payIdemKey,
      });
      setActiveOrder((prev) =>
        prev
          ? {
              ...prev,
              paymentStatus: 'PAYMENT_SUBMITTED',
              paymentMethodIntended: payMethod,
              paymentRef: res.payment.ref,
            }
          : null,
      );
      setPayMessage(
        `Payment reference logged (${res.payment.ref})${res.payment.evidenceStored ? ' with receipt file' : ''}. Awaiting staff verification.`,
      );
      setPayRef('');
      setReceiptFilename('');
      setReceiptStoredFilename('');
      setReceiptNote('');
      setPayIdemKey(createClientIdemKey('pay'));
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Failed to submit payment.');
    } finally {
      setPayBusy(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    const ref = lookupInput.trim().toUpperCase();
    if (!ref) return;
    setLookupError('');
    try {
      const res = await api.lookupOrder(ref);
      setActiveOrder(res.order);
      setPayAmount(String(res.order.totalAmount));
      const intended = res.order.paymentMethodIntended || defaultMethodForDept(config, res.order.department);
      setPayMethod(intended);
      setShowTransferForm(
        intended === 'BANK_TRANSFER' || res.order.paymentStatus === 'REJECTED',
      );
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Order not found.');
    }
  }

  const effectiveLocation =
    locationLabel ||
    (requiresDirectRoom
      ? selectedDirectRoom
        ? `Room ${selectedDirectRoom}`
        : 'Select room number'
      : department === 'BAR'
        ? 'Bar Walk-In'
        : department === 'ROOM_SERVICE'
          ? 'Guest Room'
          : 'Restaurant Walk-In');

  return (
    <div className="space-y-8 pb-20 lg:pb-0">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 border-b border-[#E3DFD6] pb-6">
        <div>
          <p className="text-xs tracking-wide text-[#8E5B0E] font-medium">
            {departmentLabel(department)} · {effectiveLocation}
            {qrCode ? ` · QR ${qrCode}` : ''} · Sample Demo Menu
          </p>
          <h2 className="font-display text-3xl sm:text-5xl font-semibold text-[#141413] mt-1">
            {department === 'BAR'
              ? 'Bar & Lounge Walkway'
              : department === 'ROOM_SERVICE'
                ? 'In-Room Dining Walkway'
                : 'Restaurant Menu Walkway'}
          </h2>
          <p className="text-sm text-[#5A564E] mt-2 max-w-xl">
            Scroll naturally through our curated plates and pours. Prices update live from management control — no personal guest data is exposed on QR menus.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
          <form onSubmit={handleLookup} className="flex items-stretch gap-2 flex-1 lg:flex-initial">
            <div className="relative flex-1 lg:w-56">
              <Search className="w-4 h-4 text-[#757066] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Track order ref (TAREX-ORD-…)"
                aria-label="Track order by reference"
                className="w-full h-11 pl-9 pr-3 text-xs font-mono bg-white border border-[#D8D3C9]"
              />
            </div>
            <button
              type="submit"
              className="h-11 px-4 text-xs font-semibold bg-[#141413] text-white hover:bg-[#2E2C28] whitespace-nowrap"
            >
              Track
            </button>
          </form>
          <WhatsAppContactButton
            config={config}
            context={department}
            locationLabel={effectiveLocation}
            reference={activeOrder?.ref}
            label="WhatsApp Help (Demo)"
            className="h-11"
          />
        </div>
      </div>
      {lookupError && <p className="text-sm text-[#A41E1E]">{lookupError}</p>}

      {/* Active Order Live Progress Tracker */}
      {activeOrder && (
        <section className="bg-white border border-[#141413] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#E3DFD6] pb-4">
            <div>
              <p className="text-xs text-[#8E5B0E] font-medium">
                Live Order Tracker · {activeOrder.locationLabel} · Auto-refreshes every 8s
              </p>
              <h3 className="font-mono text-xl font-medium text-[#141413] tabular-nums mt-0.5">
                {activeOrder.ref}
              </h3>
            </div>
            <div className="text-left sm:text-right space-y-0.5">
              <p className="font-mono text-lg font-medium text-[#141413] tabular-nums">
                {formatNgn(activeOrder.totalAmount)}
              </p>
              <p className={`text-xs font-medium ${paymentStatusTextColor(activeOrder.paymentStatus)}`}>
                Payment: {statusLabel(activeOrder.paymentStatus)}
              </p>
              <p className="text-[11px] text-[#6B665D]">
                Intention: {paymentMethodLabel(activeOrder.paymentMethodIntended, activeOrder.department)}
              </p>
            </div>
          </div>

          {activeOrder.orderStatus === 'CANCELLED' ? (
            <p className="text-sm text-[#A41E1E] font-medium">This order has been cancelled.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
              {orderStatusSteps(activeOrder.department).map((step, idx) => {
                const steps = orderStatusSteps(activeOrder.department);
                const activeIdx = steps.indexOf(activeOrder.orderStatus);
                const done = idx <= activeIdx;
                const current = idx === activeIdx;
                return (
                  <div
                    key={step}
                    className={`border p-3 text-xs ${
                      current
                        ? 'border-[#B87B1E] bg-[#FBF6EE] text-[#141413] font-semibold'
                        : done
                          ? 'border-[#CBE0D3] bg-[#F3F8F5] text-[#15613B]'
                          : 'border-[#ECE9E2] bg-[#FAFAF8] text-[#8B857A]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px]">0{idx + 1}</span>
                      {done && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <p className="mt-1.5 leading-tight">{statusLabel(step)}</p>
                  </div>
                );
              })}
            </div>
          )}

          <div className="text-sm space-y-1.5 border-t border-[#ECE9E2] pt-4">
            {activeOrder.items.map((line) => (
              <div key={line.menuItemId} className="flex justify-between">
                <span className="text-[#4A463F]">
                  {line.quantity} × {line.name}
                </span>
                <span className="font-mono tabular-nums text-[#141413]">
                  {formatNgn(line.lineTotalNgn)}
                </span>
              </div>
            ))}
            <div className="pt-2 mt-2 border-t border-[#ECE9E2] space-y-1 text-xs">
              <div className="flex justify-between text-[#6B665D]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatNgn(activeOrder.subtotalAmount ?? activeOrder.totalAmount)}
                </span>
              </div>
              <div className="flex justify-between text-[#6B665D]">
                <span>Charges & Taxes (Included)</span>
                <span className="font-mono tabular-nums">
                  {formatNgn(activeOrder.chargesAmount ?? 0)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-[#141413] pt-1">
                <span>Total Payable</span>
                <span className="font-mono tabular-nums">{formatNgn(activeOrder.totalAmount)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-[#ECE9E2] pt-4">
            <a
              href={buildOrderWhatsAppUrl(config, {
                ref: activeOrder.ref,
                department: activeOrder.department,
                locationLabel: activeOrder.locationLabel,
                guestName: activeOrder.guestName || guestName,
                items: activeOrder.items,
                totalAmount: activeOrder.totalAmount,
                paymentMethodIntended: activeOrder.paymentMethodIntended,
                paymentStatus: activeOrder.paymentStatus,
              })}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                void api
                  .logWhatsAppHandoff({ targetType: 'ORDER', targetRef: activeOrder.ref })
                  .catch(() => {})
              }
              className="h-11 px-5 inline-flex items-center justify-center gap-2 bg-[#15613B] text-white text-xs font-semibold hover:bg-[#104D2E] transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              Continue on WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setActiveOrder(null)}
              className="h-11 px-4 text-xs font-medium text-[#5A564E] underline underline-offset-4 hover:text-[#141413]"
            >
              Place New Order
            </button>
          </div>

          {activeOrder.rejectionReason && (
            <div className="border border-[#E9CACA] bg-[#FCF2F2] p-3 text-xs text-[#A41E1E]">
              Payment rejected: {activeOrder.rejectionReason}. Please submit a new reference or contact staff via WhatsApp.
            </div>
          )}

          {activeOrder.paymentStatus !== 'VERIFIED' &&
            activeOrder.orderStatus !== 'CANCELLED' &&
            (activeOrder.paymentStatus === 'PAYMENT_INTENDED' &&
            activeOrder.paymentMethodIntended &&
            activeOrder.paymentMethodIntended !== 'BANK_TRANSFER' &&
            !showTransferForm ? (
              <div className="border border-[#E3D0AF] bg-[#FBF6EE] p-4 space-y-2.5 text-xs text-[#4A463F]">
                <p className="font-semibold text-[#141413]">
                  Selected payment intention:{' '}
                  {paymentMethodLabel(activeOrder.paymentMethodIntended, activeOrder.department)}
                </p>
                <p className="leading-relaxed">
                  {activeOrder.paymentMethodIntended === 'WHATSAPP_ASSISTANCE'
                    ? 'Use Continue on WhatsApp above so our team can assist with payment. Your order payment remains unverified until staff confirm receipt.'
                    : 'Please settle this order with authorised hotel staff at the indicated counter. Payment remains unverified until staff confirm receipt.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPayMethod('BANK_TRANSFER');
                    setShowTransferForm(true);
                  }}
                  className="text-xs font-semibold text-[#8E5B0E] underline underline-offset-4"
                >
                  Prefer to submit a bank transfer reference instead?
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitPayment} className="border-t border-[#ECE9E2] pt-4 space-y-3">
                <p className="text-xs text-[#5A564E]">
                  Submit your demo payment reference for staff verification ({bankDetails.bankName} · {bankDetails.accountNumber}). Payment is never confirmed automatically.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="h-11 px-3 border border-[#D8D3C9] bg-white text-xs"
                  >
                    {(enabledPaymentMethods.length > 0
                      ? enabledPaymentMethods
                      : [
                          { id: 'BANK_TRANSFER' as PaymentMethod, label: 'Bank Transfer' },
                          { id: 'POS_FRONT_DESK' as PaymentMethod, label: 'POS at Front Desk' },
                          { id: 'CASH_FRONT_DESK' as PaymentMethod, label: 'Cash at Front Desk' },
                        ]
                    ).map((m) => (
                      <option key={m.id} value={m.id}>
                        {paymentMethodLabel(m.id, activeOrder.department)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    required
                    placeholder="Transfer reference (e.g. DEMO-BAR-12)"
                    className="h-11 px-3 border border-[#D8D3C9] bg-white text-xs font-mono"
                  />
                  <input
                    type="number"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                    min={1}
                    className="h-11 px-3 border border-[#D8D3C9] bg-white text-xs font-mono tabular-nums"
                  />
                </div>
                <label className="block text-[11px] font-medium text-[#4A463F]">
                  Optional Receipt Upload (PNG, JPG, WEBP, PDF · Max 4 MB)
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    disabled={receiptBusy}
                    onChange={(e) => void handleOrderReceiptFile(e.target.files?.[0] || null)}
                    className="mt-1 block w-full text-xs text-[#5A564E] file:mr-3 file:h-8 file:px-3 file:border file:border-[#D8D3C9] file:bg-[#F7F6F3] file:text-xs file:font-medium file:text-[#141413]"
                  />
                  {receiptBusy && <span className="block text-[11px] text-[#8E5B0E] mt-1">Uploading receipt…</span>}
                  {receiptNote && <span className="block text-[11px] text-[#15613B] mt-1">{receiptNote}</span>}
                  {receiptErr && <span className="block text-[11px] text-[#A41E1E] mt-1">{receiptErr}</span>}
                </label>
                {payError && <p className="text-xs text-[#A41E1E]">{payError}</p>}
                {payMessage && <p className="text-xs text-[#15613B] font-medium">{payMessage}</p>}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={payBusy || receiptBusy}
                    className="h-11 px-5 bg-[#B87B1E] text-white text-xs font-semibold hover:bg-[#9E6816] disabled:opacity-60"
                  >
                    {payBusy ? 'Submitting…' : 'Submit Payment Reference'}
                  </button>
                </div>
              </form>
            ))}
        </section>
      )}

      {/* Horizontal Touch-Friendly Category Bar */}
      <div className="flex overflow-x-auto gap-2 pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 border-b border-[#E3DFD6]">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`min-h-[42px] px-4 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === cat
                ? 'bg-[#141413] text-white'
                : 'bg-white border border-[#E3DFD6] text-[#4A463F] hover:border-[#141413]'
            }`}
          >
            {cat === 'ALL' ? 'All Selections' : cat}
          </button>
        ))}
      </div>

      {/* Main Split: Vertical Scrolling Walkway + Sticky Cart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-6">
          {loading ? (
            <div className="space-y-6">
              {[1, 2].map((n) => (
                <div key={n} className="aspect-[4/3] bg-[#ECE9E2]/70 animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <p className="text-sm text-[#A41E1E]">{error}</p>
          ) : visibleItems.length === 0 ? (
            <p className="text-sm text-[#6B665D] py-10">No active menu items in this category.</p>
          ) : (
            visibleItems.map((item, idx) => (
              <WalkwayCard
                key={item.id}
                item={item}
                index={idx}
                qty={cart[item.id] || 0}
                onAdjust={(delta) => adjustQty(item.id, delta)}
              />
            ))
          )}
        </div>

        {/* Sticky Order Summary Panel */}
        <aside
          ref={checkoutRef}
          className="lg:col-span-4 lg:sticky lg:top-20 bg-white border border-[#E3DFD6] p-5 sm:p-6 space-y-5 scroll-mt-20"
        >
          <div className="flex items-center justify-between border-b border-[#E3DFD6] pb-3">
            <h3 className="font-display text-2xl font-semibold text-[#141413] inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#B87B1E]" /> Order Summary
            </h3>
            <span className="font-mono text-xs text-[#6B665D] tabular-nums">{cartCount} items</span>
          </div>

          <p className="text-xs text-[#757066]">
            Routing to <span className="text-[#141413] font-medium">{departmentLabel(department)}</span> · {effectiveLocation}
          </p>

          {cartEntries.length === 0 ? (
            <p className="text-sm text-[#757066] py-6">
              Tap <strong>Add to Order</strong> on any dish or drink in the walkway to build your order.
            </p>
          ) : (
            <form onSubmit={handleSubmitOrder} className="space-y-4">
              <div className="divide-y divide-[#ECE9E2] max-h-64 overflow-y-auto pr-1">
                {cartEntries.map(({ item, qty }) => (
                  <div key={item.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-[#141413] truncate">{item.name}</p>
                      <p className="text-[#757066] font-mono tabular-nums">
                        {qty} × {formatNgn(item.priceNgn)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-medium text-[#141413] tabular-nums">
                        {formatNgn(item.priceNgn * qty)}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(item.id, -qty)}
                        aria-label={`Remove ${item.name}`}
                        className="p-2 text-[#8B857A] hover:text-[#A41E1E]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="border-t border-[#E3DFD6] pt-3 space-y-1.5 text-xs">
                <div className="flex justify-between text-[#5A564E]">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatNgn(cartTotal)}</span>
                </div>
                <div className="flex justify-between text-[#5A564E]">
                  <span>Charges & Taxes (Included)</span>
                  <span className="font-mono tabular-nums">{formatNgn(0)}</span>
                </div>
                <div className="flex items-baseline justify-between pt-2 border-t border-[#ECE9E2]">
                  <span className="font-semibold text-[#141413]">Total Payable</span>
                  <span className="font-mono text-xl font-medium text-[#141413] tabular-nums">
                    {formatNgn(cartTotal)}
                  </span>
                </div>
              </div>

              {requiresDirectRoom && (
                <label className="block text-xs font-medium text-[#4A463F]">
                  Room Number (Required for Direct Room Service)
                  <select
                    value={selectedDirectRoom}
                    onChange={(e) => setSelectedDirectRoom(e.target.value)}
                    required
                    className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-xs font-mono"
                  >
                    <option value="">Select your room…</option>
                    {roomsDirectory.map((rm) => (
                      <option key={rm.id} value={rm.roomNumber}>
                        Room {rm.roomNumber} (Floor {rm.floor})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                required={department === 'ROOM_SERVICE'}
                placeholder={
                  department === 'ROOM_SERVICE'
                    ? 'Your name (required for room service)'
                    : 'Your name (optional)'
                }
                className="w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-xs"
              />
              <input
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="Phone number (optional for follow-up)"
                className="w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-xs font-mono"
              />
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Order notes (spice level, ice, allergies)"
                className="w-full p-3 border border-[#D8D3C9] bg-[#FAFAF8] text-xs resize-none"
              />

              <PaymentIntentionSelector
                config={config}
                scope={department}
                selected={selectedPaymentMethod}
                onSelect={setSelectedPaymentMethod}
                totalAmount={cartTotal}
              />

              {orderError && <p className="text-xs text-[#A41E1E]">{orderError}</p>}

              <button
                type="submit"
                disabled={submitting || (requiresDirectRoom && !selectedDirectRoom)}
                className="w-full h-12 bg-[#B87B1E] text-white text-xs font-semibold hover:bg-[#9E6816] disabled:opacity-50 transition-colors"
              >
                {submitting ? 'Sending Order…' : `Submit Order · ${formatNgn(cartTotal)}`}
              </button>
            </form>
          )}
        </aside>
      </div>

      {/* Compact Mobile Floating Cart Jump Bar (shows only when cart has items) */}
      {cartCount > 0 && (
        <div className="lg:hidden fixed bottom-[62px] left-3 right-3 z-30">
          <button
            type="button"
            onClick={() => checkoutRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="w-full h-12 px-5 bg-[#121211] text-[#FAFAF8] border border-[#E5A93C]/60 flex items-center justify-between text-xs font-semibold shadow-lg"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#E5A93C]" />
              {cartCount} {cartCount === 1 ? 'item' : 'items'} in order
            </span>
            <span className="font-mono text-[#E5A93C] tabular-nums">
              Review · {formatNgn(cartTotal)}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
