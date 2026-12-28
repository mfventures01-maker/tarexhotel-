import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, MessageCircle, Search, Users } from 'lucide-react';
import { api, type AvailabilityCategory } from '../../services/api';
import type { HotelConfig, PaymentMethod, RoomCategoryKey } from '../../types/hospitality';
import {
  addDaysInputDate,
  bookingStatusLabel,
  bookingStatusTextColor,
  formatNgn,
  paymentMethodLabel,
  paymentStatusTextColor,
  todayInputDate,
} from '../../utils/format';
import { buildBookingWhatsAppUrl } from '../../utils/whatsapp';
import { RoomCategoryPlate } from '../BrandMark';
import { WhatsAppContactButton } from '../WhatsAppButton';
import { PaymentIntentionSelector } from './PaymentIntentionSelector';

function createClientIdemKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function defaultHotelPaymentMethod(config: HotelConfig): PaymentMethod {
  const match = (config.paymentMethods || []).find(
    (m) => m.enabled && m.departments.includes('HOTEL'),
  );
  return match ? match.id : 'BANK_TRANSFER';
}

interface CreatedBookingState {
  ref: string;
  guestName?: string | null;
  categoryName: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  guests: number;
  nightlyRateApplied: number;
  subtotalAmount?: number;
  chargesAmount?: number;
  totalAmount: number;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethodIntended?: PaymentMethod | null;
  paymentRef?: string | null;
  assignedRoomNumber: string | null;
  holdExpiresAt?: string | null;
  rejectionReason?: string | null;
}

export function HotelBookingFlow({
  config,
  preselectedCategory,
  initialCheckInDate,
  initialCheckOutDate,
  initialGuests,
  onBookingCreated,
}: {
  config: HotelConfig;
  preselectedCategory?: RoomCategoryKey | null;
  initialCheckInDate?: string;
  initialCheckOutDate?: string;
  initialGuests?: number;
  onBookingCreated?: (ref: string) => void;
}) {
  const [checkInDate, setCheckInDate] = useState(() => initialCheckInDate || todayInputDate());
  const [checkOutDate, setCheckOutDate] = useState(
    () => initialCheckOutDate || addDaysInputDate(initialCheckInDate || todayInputDate(), 2),
  );
  const [guests, setGuests] = useState(initialGuests || 2);
  const [categories, setCategories] = useState<AvailabilityCategory[]>([]);
  const [nights, setNights] = useState(2);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [availError, setAvailError] = useState('');

  const [selectedCategoryKey, setSelectedCategoryKey] = useState<RoomCategoryKey | null>(
    preselectedCategory ?? null,
  );
  const [preferredRoomId, setPreferredRoomId] = useState<string>('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [intendedMethod, setIntendedMethod] = useState<PaymentMethod>(() =>
    defaultHotelPaymentMethod(config),
  );
  const [bookingIdemKey, setBookingIdemKey] = useState(() => createClientIdemKey('bk'));
  const [payIdemKey, setPayIdemKey] = useState(() => createClientIdemKey('pay'));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const [activeBooking, setActiveBooking] = useState<CreatedBookingState | null>(null);
  const [bankDetails, setBankDetails] = useState(config.bankDetails);

  // Payment submission state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() =>
    defaultHotelPaymentMethod(config),
  );
  const [showTransferForm, setShowTransferForm] = useState(false);
  const [customerRef, setCustomerRef] = useState('');
  const [amountSubmitted, setAmountSubmitted] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [evidenceFilename, setEvidenceFilename] = useState('');
  const [evidenceStoredFilename, setEvidenceStoredFilename] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [payError, setPayError] = useState('');

  // Lookup existing reservation
  const [lookupInput, setLookupInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');

  async function runAvailability(inDate: string, outDate: string, g: number) {
    setLoadingAvail(true);
    setAvailError('');
    try {
      const res = await api.checkAvailability(inDate, outDate, g);
      setCategories(res.categories);
      setNights(res.nights);
      setPreferredRoomId('');
      if (preselectedCategory) {
        const match = res.categories.find((c) => c.key === preselectedCategory && c.availableCount > 0);
        if (match) setSelectedCategoryKey(match.key);
      }
    } catch (err) {
      setAvailError(err instanceof Error ? err.message : 'Unable to check room availability.');
      setCategories([]);
    } finally {
      setLoadingAvail(false);
    }
  }

  useEffect(() => {
    void runAvailability(checkInDate, checkOutDate, guests);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (preselectedCategory) {
      setSelectedCategoryKey(preselectedCategory);
      setPreferredRoomId('');
    }
  }, [preselectedCategory]);

  // Auto-refresh active reservation status every 8s
  useEffect(() => {
    if (!activeBooking) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await api.lookupBooking(activeBooking.ref);
        setActiveBooking({
          ...res.booking,
          rejectionReason: res.booking.rejectionReason,
        });
      } catch {
        // silent retry
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [activeBooking]);

  const selectedCategory = categories.find((c) => c.key === selectedCategoryKey) || null;
  const chosenRoom = selectedCategory?.eligibleRooms.find((r) => r.id === preferredRoomId) || null;
  const effectiveNightlyRate = chosenRoom ? chosenRoom.effectiveRate : selectedCategory?.nightlyRate ?? 0;
  const estimatedTotal = effectiveNightlyRate * nights;

  const hotelPaymentMethods = (config.paymentMethods || []).filter(
    (m) => m.enabled && m.departments.includes('HOTEL'),
  );

  async function handleCreateBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCategory) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await api.createBooking({
        categoryKey: selectedCategory.key,
        preferredRoomId: preferredRoomId || undefined,
        checkInDate,
        checkOutDate,
        guests,
        guestName: guestName.trim(),
        guestPhone: guestPhone.trim(),
        guestEmail: guestEmail.trim(),
        specialRequests: specialRequests.trim() || undefined,
        paymentMethodIntended: intendedMethod,
        idempotencyKey: bookingIdemKey,
      });
      const chosenIntended = res.booking.paymentMethodIntended || intendedMethod;
      setActiveBooking({
        ...res.booking,
        guestName: guestName.trim(),
        paymentMethodIntended: chosenIntended,
      });
      setBankDetails(res.bankDetails);
      setAmountSubmitted(String(res.booking.totalAmount));
      setPaymentMethod(chosenIntended);
      setShowTransferForm(chosenIntended === 'BANK_TRANSFER');
      setPayMessage('');
      setPayError('');
      setBookingIdemKey(createClientIdemKey('bk'));
      setPayIdemKey(createClientIdemKey('pay'));
      onBookingCreated?.(res.booking.ref);
      await runAvailability(checkInDate, checkOutDate, guests);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not create reservation.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReceiptFileSelect(file: File | null) {
    setUploadError('');
    setUploadMessage('');
    setEvidenceStoredFilename('');
    if (!file) {
      setEvidenceFilename('');
      return;
    }
    if (!activeBooking) return;
    if (file.size > 4 * 1024 * 1024) {
      setUploadError('File exceeds the 4 MB upload limit.');
      setEvidenceFilename('');
      return;
    }
    setUploadBusy(true);
    setEvidenceFilename(file.name);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadPaymentReceipt({
        targetType: 'BOOKING',
        targetRef: activeBooking.ref,
        filename: file.name,
        dataUrl,
      });
      setEvidenceStoredFilename(res.receipt.storedFilename);
      setUploadMessage(
        `Receipt uploaded securely (${res.receipt.originalName}, ${Math.max(1, Math.round(res.receipt.sizeBytes / 1024))} KB).`,
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload receipt file.');
      setEvidenceFilename('');
    } finally {
      setUploadBusy(false);
    }
  }

  async function handleSubmitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBooking) return;
    setPayBusy(true);
    setPayError('');
    setPayMessage('');
    try {
      const res = await api.submitPayment({
        targetType: 'BOOKING',
        targetRef: activeBooking.ref,
        paymentMethod,
        customerReference: customerRef.trim(),
        amountSubmitted: Number(amountSubmitted) || activeBooking.totalAmount,
        payerName: guestName.trim() || activeBooking.guestName || 'Guest',
        evidenceNote: evidenceNote.trim() || undefined,
        evidenceFilename: evidenceFilename || undefined,
        evidenceStoredFilename: evidenceStoredFilename || undefined,
        idempotencyKey: payIdemKey,
      });
      setActiveBooking((prev) =>
        prev
          ? {
              ...prev,
              bookingStatus: 'PAYMENT_SUBMITTED',
              paymentStatus: 'PAYMENT_SUBMITTED',
              paymentMethodIntended: paymentMethod,
              paymentRef: res.payment.ref,
            }
          : null,
      );
      setPayMessage(
        `Payment reference logged (${res.payment.ref})${res.payment.evidenceStored ? ' with stored receipt file' : ''}. Front Office staff must verify this before check-in.`,
      );
      setCustomerRef('');
      setEvidenceNote('');
      setEvidenceFilename('');
      setEvidenceStoredFilename('');
      setUploadMessage('');
      setPayIdemKey(createClientIdemKey('pay'));
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Unable to submit payment reference.');
    } finally {
      setPayBusy(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    const ref = lookupInput.trim().toUpperCase();
    if (!ref) return;
    setLookupBusy(true);
    setLookupError('');
    try {
      const res = await api.lookupBooking(ref);
      setActiveBooking({
        ...res.booking,
        rejectionReason: res.booking.rejectionReason,
      });
      setAmountSubmitted(String(res.booking.totalAmount));
      const chosenIntended = res.booking.paymentMethodIntended || defaultHotelPaymentMethod(config);
      setPaymentMethod(chosenIntended);
      setShowTransferForm(
        chosenIntended === 'BANK_TRANSFER' || res.booking.paymentStatus === 'REJECTED',
      );
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Reservation not found.');
    } finally {
      setLookupBusy(false);
    }
  }

  return (
    <div className="space-y-10">
      {/* Header + Reference Lookup */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#E3DFD6] pb-6">
        <div>
          <p className="text-xs tracking-wide text-[#8E5B0E] font-medium">
            Accommodation · {config.totalRooms} Rooms · Check-in {config.checkInTime} / Check-out {config.checkOutTime}
          </p>
          <h2 className="font-display text-3xl sm:text-5xl font-semibold text-[#141413] mt-1">
            Rooms & Reservations
          </h2>
          <p className="text-sm text-[#5A564E] mt-2 max-w-xl">
            Category showcase photography represents each tier (not a specific room number). Live checks prevent overlapping reservations and exclude blocked or uncleaned rooms.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
          <form onSubmit={handleLookup} className="flex items-stretch gap-2 flex-1 lg:flex-initial">
            <div className="relative flex-1 lg:w-60">
              <Search className="w-4 h-4 text-[#757066] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Track ref (e.g. TAREX-BK-1002)"
                aria-label="Track reservation by reference"
                className="w-full h-11 pl-9 pr-3 text-sm bg-white border border-[#D8D3C9] text-[#141413] placeholder:text-[#8B857A] focus:border-[#B87B1E] outline-none font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={lookupBusy}
              className="h-11 px-4 text-xs font-semibold bg-[#141413] text-white hover:bg-[#2E2C28] transition-colors whitespace-nowrap shrink-0"
            >
              {lookupBusy ? 'Checking…' : 'Track Stay'}
            </button>
          </form>
          <WhatsAppContactButton
            config={config}
            context="BOOKING"
            reference={activeBooking?.ref}
            label="Booking WhatsApp (Demo)"
            className="h-11"
          />
        </div>
      </div>
      {lookupError && <p className="text-sm text-[#A41E1E]">{lookupError}</p>}

      {/* Active Reservation Confirmation & Payment Verification Panel */}
      {activeBooking && (
        <section className="border border-[#141413] bg-white p-5 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#E3DFD6] pb-5">
            <div>
              <div className="flex items-center gap-2 text-xs text-[#8E5B0E] font-medium">
                <CheckCircle2 className="w-4 h-4" />
                <span>Reservation Record · Auto-refreshes every 8s</span>
              </div>
              <h3 className="font-mono text-2xl font-medium text-[#141413] mt-1 tabular-nums">
                {activeBooking.ref}
              </h3>
              <p className="text-sm text-[#5A564E] mt-1">
                {activeBooking.categoryName} · {activeBooking.checkInDate} to {activeBooking.checkOutDate} ({activeBooking.nights}{' '}
                {activeBooking.nights === 1 ? 'night' : 'nights'}, {activeBooking.guests}{' '}
                {activeBooking.guests === 1 ? 'guest' : 'guests'})
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveBooking(null)}
              className="text-xs font-medium text-[#5A564E] underline underline-offset-4 hover:text-[#141413] self-start"
            >
              Book another room
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-sm">
            <div>
              <p className="text-xs text-[#757066]">Total Due</p>
              <p className="font-mono text-lg font-medium text-[#141413] tabular-nums mt-0.5">
                {formatNgn(activeBooking.totalAmount)}
              </p>
              <p className="text-[11px] text-[#757066]">
                Incl. {formatNgn(activeBooking.chargesAmount ?? 0)} charges
              </p>
            </div>
            <div>
              <p className="text-xs text-[#757066]">Booking Status</p>
              <p className={`font-medium mt-1 ${bookingStatusTextColor(activeBooking.bookingStatus as never)}`}>
                {bookingStatusLabel(activeBooking.bookingStatus as never)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#757066]">Payment Status</p>
              <p className={`font-medium mt-1 ${paymentStatusTextColor(activeBooking.paymentStatus as never)}`}>
                {bookingStatusLabel(activeBooking.paymentStatus as never)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#757066]">Payment Intention</p>
              <p className="font-medium text-[#141413] mt-1 text-xs">
                {paymentMethodLabel(activeBooking.paymentMethodIntended, 'HOTEL')}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#757066]">Selected / Assigned Room</p>
              <p className="font-mono font-medium text-[#141413] mt-1 tabular-nums">
                {activeBooking.assignedRoomNumber ? `Room ${activeBooking.assignedRoomNumber}` : 'Pending assignment'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href={buildBookingWhatsAppUrl(config, {
                ref: activeBooking.ref,
                guestName: activeBooking.guestName || guestName,
                categoryName: activeBooking.categoryName,
                assignedRoomNumber: activeBooking.assignedRoomNumber,
                checkInDate: activeBooking.checkInDate,
                checkOutDate: activeBooking.checkOutDate,
                nights: activeBooking.nights,
                guests: activeBooking.guests,
                totalAmount: activeBooking.totalAmount,
                paymentMethodIntended: activeBooking.paymentMethodIntended,
                bookingStatus: activeBooking.bookingStatus,
                paymentStatus: activeBooking.paymentStatus,
              })}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                void api
                  .logWhatsAppHandoff({ targetType: 'BOOKING', targetRef: activeBooking.ref })
                  .catch(() => {})
              }
              className="h-11 px-5 inline-flex items-center justify-center gap-2 bg-[#15613B] text-white text-xs font-semibold hover:bg-[#104D2E] transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              Continue on WhatsApp
            </a>
            {activeBooking.bookingStatus !== 'CONFIRMED' &&
              activeBooking.bookingStatus !== 'CHECKED_IN' && (
                <p className="text-xs text-[#6B665D]">
                  This reservation is <strong>not confirmed</strong> until staff verify payment.
                </p>
              )}
          </div>

          {activeBooking.holdExpiresAt &&
            (activeBooking.bookingStatus === 'AWAITING_PAYMENT' ||
              activeBooking.bookingStatus === 'PAYMENT_SUBMITTED') && (
              <div className="border border-[#E3D0AF] bg-[#FBF6EE] p-3.5 text-xs text-[#6B4810] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>
                  {activeBooking.bookingStatus === 'PAYMENT_SUBMITTED'
                    ? 'Payment review hold active until '
                    : 'Temporary unpaid room hold expires at '}
                  <strong className="font-mono">
                    {new Date(activeBooking.holdExpiresAt).toLocaleString('en-NG', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </strong>
                  . Unpaid holds release automatically once expired.
                </span>
              </div>
            )}

          {activeBooking.rejectionReason && (
            <div className="border border-[#E9CACA] bg-[#FCF2F2] p-4 text-sm text-[#A41E1E]">
              Previous payment rejected: {activeBooking.rejectionReason}. You may submit a corrected payment reference below.
            </div>
          )}

          {activeBooking.paymentStatus !== 'VERIFIED' &&
            (activeBooking.paymentStatus === 'PAYMENT_INTENDED' &&
            activeBooking.paymentMethodIntended &&
            activeBooking.paymentMethodIntended !== 'BANK_TRANSFER' &&
            !showTransferForm ? (
              <div className="border border-[#E3D0AF] bg-[#FBF6EE] p-5 space-y-2.5 text-xs text-[#4A463F]">
                <p className="font-semibold text-[#141413]">
                  Selected payment intention:{' '}
                  {paymentMethodLabel(activeBooking.paymentMethodIntended, 'HOTEL')}
                </p>
                <p className="leading-relaxed">
                  {activeBooking.paymentMethodIntended === 'WHATSAPP_ASSISTANCE'
                    ? 'Tap Continue on WhatsApp above so Front Office can guide you through completing payment. Your reservation remains awaiting payment until staff verify receipt.'
                    : 'Please present your reservation reference at Tarex Grand Hotel Front Desk to complete payment by POS or cash. Your reservation remains awaiting payment until staff confirm receipt.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('BANK_TRANSFER');
                    setShowTransferForm(true);
                  }}
                  className="text-xs font-semibold text-[#8E5B0E] underline underline-offset-4"
                >
                  Prefer to submit a bank transfer reference instead?
                </button>
              </div>
            ) : (
              <div className="border-t border-[#E3DFD6] pt-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className="lg:col-span-5 space-y-3 text-sm">
                  <h4 className="font-display text-xl font-semibold text-[#141413]">
                    Submit Payment Reference
                  </h4>
                  <p className="text-[#5A564E] leading-relaxed">
                    Submitting a transfer reference or receipt note does <strong>not</strong> confirm your booking automatically. An authorised Front Office staff member must review and verify the payment.
                  </p>
                  <div className="bg-[#F7F6F3] border border-[#E3DFD6] p-4 space-y-1.5 text-xs">
                    <p className="font-semibold text-[#141413]">{bankDetails.bankName}</p>
                    <p className="text-[#5A564E]">{bankDetails.accountName}</p>
                    <p className="font-mono text-[#141413] tabular-nums">{bankDetails.accountNumber}</p>
                    <p className="text-[#8E5B0E] pt-1">{bankDetails.note}</p>
                  </div>
                </div>

                <form onSubmit={handleSubmitPayment} className="lg:col-span-7 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block text-xs font-medium text-[#4A463F]">
                      Payment Method
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                        className="mt-1.5 w-full h-11 px-3 bg-white border border-[#D8D3C9] text-sm text-[#141413]"
                      >
                        {(hotelPaymentMethods.length > 0
                          ? hotelPaymentMethods
                          : [
                              { id: 'BANK_TRANSFER' as PaymentMethod },
                              { id: 'POS_FRONT_DESK' as PaymentMethod },
                              { id: 'CASH_FRONT_DESK' as PaymentMethod },
                            ]
                        ).map((m) => (
                          <option key={m.id} value={m.id}>
                            {paymentMethodLabel(m.id, 'HOTEL')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-medium text-[#4A463F]">
                      Amount Submitted (NGN)
                      <input
                        type="number"
                        min={1}
                        value={amountSubmitted}
                        onChange={(e) => setAmountSubmitted(e.target.value)}
                        required
                        className="mt-1.5 w-full h-11 px-3 bg-white border border-[#D8D3C9] text-sm font-mono tabular-nums"
                      />
                    </label>
                  </div>

                  <label className="block text-xs font-medium text-[#4A463F]">
                    Transfer / POS Reference (Demo)
                    <input
                      type="text"
                      value={customerRef}
                      onChange={(e) => setCustomerRef(e.target.value)}
                      placeholder="e.g. DEMO-TRF-94820"
                      required
                      className="mt-1.5 w-full h-11 px-3 bg-white border border-[#D8D3C9] text-sm font-mono"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block text-xs font-medium text-[#4A463F]">
                      Evidence Note (Optional)
                      <input
                        type="text"
                        value={evidenceNote}
                        onChange={(e) => setEvidenceNote(e.target.value)}
                        placeholder="Sender name or timestamp"
                        className="mt-1.5 w-full h-11 px-3 bg-white border border-[#D8D3C9] text-sm"
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#4A463F]">
                      Upload Receipt (PNG, JPG, WEBP, PDF · Max 4 MB)
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        disabled={uploadBusy}
                        onChange={(e) => void handleReceiptFileSelect(e.target.files?.[0] || null)}
                        className="mt-1.5 block w-full text-xs text-[#5A564E] file:mr-3 file:h-9 file:px-3 file:border file:border-[#D8D3C9] file:bg-[#F7F6F3] file:text-xs file:font-medium file:text-[#141413]"
                      />
                      {uploadBusy && <span className="block text-[11px] text-[#8E5B0E] mt-1">Uploading receipt securely…</span>}
                      {uploadMessage && <span className="block text-[11px] text-[#15613B] mt-1">{uploadMessage}</span>}
                      {uploadError && <span className="block text-[11px] text-[#A41E1E] mt-1">{uploadError}</span>}
                    </label>
                  </div>

                  {payError && <p className="text-xs text-[#A41E1E]">{payError}</p>}
                  {payMessage && <p className="text-xs text-[#15613B] font-medium">{payMessage}</p>}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={payBusy || uploadBusy}
                      className="h-11 px-6 bg-[#B87B1E] text-white text-xs font-semibold hover:bg-[#9E6816] disabled:opacity-60 transition-colors"
                    >
                      {payBusy ? 'Submitting…' : 'Submit Payment for Verification'}
                    </button>
                  </div>
                </form>
              </div>
            ))}
        </section>
      )}

      {/* Date & Guest Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runAvailability(checkInDate, checkOutDate, guests);
        }}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-white border border-[#E3DFD6] p-5 items-end"
      >
        <label className="block text-xs font-medium text-[#4A463F]">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" /> Check-in Date
          </span>
          <input
            type="date"
            value={checkInDate}
            onChange={(e) => {
              const nextIn = e.target.value;
              setCheckInDate(nextIn);
              if (nextIn >= checkOutDate) {
                setCheckOutDate(addDaysInputDate(nextIn, 1));
              }
            }}
            required
            className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm font-mono tabular-nums"
          />
        </label>

        <label className="block text-xs font-medium text-[#4A463F]">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" /> Check-out Date
          </span>
          <input
            type="date"
            value={checkOutDate}
            min={addDaysInputDate(checkInDate, 1)}
            onChange={(e) => setCheckOutDate(e.target.value)}
            required
            className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm font-mono tabular-nums"
          />
        </label>

        <label className="block text-xs font-medium text-[#4A463F]">
          <span className="inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" /> Guests
          </span>
          <select
            value={guests}
            onChange={(e) => setGuests(Number(e.target.value))}
            className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'Guest' : 'Guests'}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          disabled={loadingAvail}
          className="h-11 px-6 bg-[#141413] text-white text-xs font-semibold hover:bg-[#2E2C28] transition-colors whitespace-nowrap"
        >
          {loadingAvail ? 'Checking Rooms…' : 'Search Available Rooms'}
        </button>
      </form>

      {availError && <p className="text-sm text-[#A41E1E]">{availError}</p>}

      {/* Photographic Room Category Discovery Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {categories.map((cat) => {
          const isSelected = selectedCategoryKey === cat.key;
          const soldOut = cat.availableCount === 0;
          return (
            <article
              key={cat.key}
              className={`group flex flex-col bg-white border transition-colors overflow-hidden ${
                isSelected ? 'border-[#B87B1E]' : 'border-[#E3DFD6] hover:border-[#BDB6A8]'
              } ${soldOut ? 'opacity-70' : ''}`}
            >
              <RoomCategoryPlate
                categoryKey={cat.key}
                label={cat.name}
                rateText={formatNgn(cat.nightlyRate)}
                imageUrl={cat.imageUrl}
                aspectClass="aspect-[4/3]"
              />
              <div className="p-5 sm:p-6 flex-1 flex flex-col">
                <div className="text-xs text-[#6B665D] flex flex-wrap items-center justify-between gap-2">
                  <span>{cat.bedType} · Max {cat.maxGuests} guests</span>
                  <span className={soldOut ? 'text-[#A41E1E] font-semibold' : 'text-[#15613B] font-semibold'}>
                    {soldOut ? 'Unavailable for dates' : `${cat.availableCount} sellable rooms`}
                  </span>
                </div>
                <p className="text-sm text-[#4A463F] leading-relaxed mt-3">{cat.description}</p>
                <p className="text-[11px] text-[#757066] mt-3 leading-relaxed">
                  {cat.amenities.join(' · ')}
                </p>

                <div className="mt-5 pt-4 border-t border-[#ECE9E2] flex items-end justify-between gap-4">
                  <div>
                    <p className="text-[11px] text-[#757066]">
                      {nights} {nights === 1 ? 'night' : 'nights'} estimate
                    </p>
                    <p className="font-mono text-xl font-medium text-[#141413] tabular-nums">
                      {formatNgn(cat.estimatedTotal)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={soldOut}
                    onClick={() => {
                      setSelectedCategoryKey(cat.key);
                      setPreferredRoomId('');
                    }}
                    className={`h-11 px-5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      soldOut
                        ? 'bg-[#ECE9E2] text-[#8B857A] cursor-not-allowed'
                        : isSelected
                          ? 'bg-[#B87B1E] text-white'
                          : 'bg-[#141413] text-white hover:bg-[#2E2C28]'
                    }`}
                  >
                    {soldOut ? 'Unavailable' : isSelected ? 'Selected' : 'Select Category'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Individual Room Selection & Guest Reservation Form */}
      {selectedCategory && !activeBooking && (
        <form
          onSubmit={handleCreateBooking}
          className="bg-white border border-[#141413] p-5 sm:p-8 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E3DFD6] pb-4">
            <div>
              <p className="text-xs text-[#8E5B0E] font-medium">Complete Reservation Request</p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#141413] mt-0.5">
                {selectedCategory.name}
                {chosenRoom ? ` · Room ${chosenRoom.roomNumber}` : ''}
              </h3>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs text-[#757066]">
                {formatNgn(effectiveNightlyRate)} × {nights} {nights === 1 ? 'night' : 'nights'}
              </p>
              <p className="font-mono text-2xl font-medium text-[#141413] tabular-nums">
                {formatNgn(estimatedTotal)}
              </p>
            </div>
          </div>

          {/* Individual Sellable Room Picker */}
          {selectedCategory.eligibleRooms.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-[#4A463F]">
                Choose an Eligible Sellable Room (Optional — or let Front Office assign)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPreferredRoomId('')}
                  className={`min-h-[48px] p-3 border text-left text-xs transition-colors ${
                    preferredRoomId === ''
                      ? 'border-[#B87B1E] bg-[#FBF6EE] text-[#141413]'
                      : 'border-[#E3DFD6] bg-[#FAFAF8] text-[#5A564E] hover:border-[#141413]'
                  }`}
                >
                  <p className="font-semibold">Front Office Assign</p>
                  <p className="text-[11px] text-[#757066]">Any sellable room</p>
                </button>
                {selectedCategory.eligibleRooms.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setPreferredRoomId(r.id)}
                    className={`min-h-[48px] p-3 border text-left text-xs transition-colors ${
                      preferredRoomId === r.id
                        ? 'border-[#B87B1E] bg-[#FBF6EE] text-[#141413]'
                        : 'border-[#E3DFD6] bg-[#FAFAF8] text-[#5A564E] hover:border-[#141413]'
                    }`}
                  >
                    <p className="font-mono font-semibold text-[#141413]">Room {r.roomNumber}</p>
                    <p className="text-[11px] text-[#757066]">
                      Floor {r.floor} · {formatNgn(r.effectiveRate)}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block text-xs font-medium text-[#4A463F]">
              Full Name
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                required
                placeholder="Your full name"
                className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm"
              />
            </label>
            <label className="block text-xs font-medium text-[#4A463F]">
              Phone Number
              <input
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                required
                placeholder="e.g. 0803 000 0000"
                className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm font-mono"
              />
            </label>
            <label className="block text-xs font-medium text-[#4A463F]">
              Email Address
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                required
                placeholder="guest@example.com"
                className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-[#4A463F]">
            Special Requests (Optional)
            <input
              type="text"
              value={specialRequests}
              onChange={(e) => setSpecialRequests(e.target.value)}
              placeholder="Arrival time, extra towels, quiet floor preference"
              className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm"
            />
          </label>

          <div className="border border-[#E3DFD6] bg-[#FAFAF8] p-4 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#5A564E]">
              <span>
                Subtotal ({formatNgn(effectiveNightlyRate)} × {nights} {nights === 1 ? 'night' : 'nights'})
              </span>
              <span className="font-mono tabular-nums">{formatNgn(estimatedTotal)}</span>
            </div>
            <div className="flex justify-between text-[#5A564E]">
              <span>Charges & Taxes (Included)</span>
              <span className="font-mono tabular-nums">{formatNgn(0)}</span>
            </div>
            <div className="flex justify-between font-semibold text-[#141413] pt-2 border-t border-[#E3DFD6]">
              <span>Total Payable</span>
              <span className="font-mono text-base tabular-nums">{formatNgn(estimatedTotal)}</span>
            </div>
          </div>

          <PaymentIntentionSelector
            config={config}
            scope="HOTEL"
            selected={intendedMethod}
            onSelect={setIntendedMethod}
            totalAmount={estimatedTotal}
          />

          <p className="text-xs text-[#6B665D]">
            Tariff policy: Please pay at Front Desk or submit transfer reference for staff verification before check-in. Valid ID card required at arrival. No refund after check-in.
          </p>

          {submitError && <p className="text-sm text-[#A41E1E]">{submitError}</p>}

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              disabled={submitting}
              className="h-12 px-8 bg-[#B87B1E] text-white text-xs font-semibold hover:bg-[#9E6816] transition-colors"
            >
              {submitting ? 'Creating Reservation…' : 'Create Reservation Reference'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryKey(null);
                setPreferredRoomId('');
              }}
              className="h-12 px-4 text-xs font-medium text-[#5A564E] hover:text-[#141413]"
            >
              Change Category
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
