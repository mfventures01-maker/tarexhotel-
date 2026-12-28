import { useCallback, useEffect, useState } from 'react';
import {
  BedDouble,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  PlayCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Shield,
  Utensils,
  X,
} from 'lucide-react';
import { api, setAuthToken } from '../../services/api';
import type {
  AuditLogEntry,
  BookingRecord,
  DashboardSummary,
  DepartmentKey,
  MenuItem,
  OrderRecord,
  PaymentRecord,
  PriceHistoryEntry,
  QRRouteRecord,
  RoomCategory,
  RoomCategoryKey,
  RoomRecord,
  RoomStatus,
  StaffAccountSummary,
  StaffRole,
} from '../../types/hospitality';
import {
  bookingStatusLabel,
  bookingStatusTextColor,
  categoryLabel,
  departmentLabel,
  formatDateTime,
  formatNgn,
  nextOrderAction,
  paymentMethodLabel,
  paymentStatusTextColor,
  roomStatusSurface,
  roomStatusTextColor,
  statusLabel,
} from '../../utils/format';
import { TGHMonogram } from '../BrandMark';
import { MenuManagementTab } from './MenuManagementTab';
import { QRManagementTab } from './QRManagementTab';

type StaffTab =
  | 'overview'
  | 'rooms'
  | 'bookings'
  | 'orders'
  | 'payments'
  | 'menu'
  | 'qr'
  | 'audit'
  | 'demos';

const DEMO_SCENARIOS = [
  { id: 'A', title: 'QR Restaurant Ordering', desc: 'Open Restaurant Table 01 (/q/restaurant/TAREX-RST-001), add dishes, submit order, and watch it arrive in the Restaurant queue.', actionLabel: 'Open Table 01', path: '/q/restaurant/TAREX-RST-001' },
  { id: 'B', title: 'QR Bar Experience', desc: 'Open Bar Table 01 (/q/bar/TAREX-BAR-001), order chilled drinks, submit payment reference, and process in Bar Orders.', actionLabel: 'Open Bar 01', path: '/q/bar/TAREX-BAR-001' },
  { id: 'C', title: 'QR Room Service', desc: 'Open Room 01 (/q/room/TAREX-ROOM-001), place an in-room dining order, and dispatch it through OUT_FOR_DELIVERY.', actionLabel: 'Open Room 01', path: '/q/room/TAREX-ROOM-001' },
  { id: 'D', title: 'Hotel Room Booking', desc: 'Select dates, check live overlapping availability, calculate total, create reservation reference, and review under Bookings.', actionLabel: 'Open Booking', path: '/stay' },
  { id: 'E', title: 'Payment Verification', desc: 'Review pending transfer TAREX-PAY-1003 (₦120,000), compare amount due vs submitted, and Verify or Reject with a reason.', tab: 'payments' as StaffTab },
  { id: 'F', title: 'Room Ops & Housekeeping', desc: 'Check out an occupied room to see it become EMPTY + DIRTY (not sellable), then clear housekeeping to return it to AVAILABLE.', tab: 'rooms' as StaffTab },
  { id: 'G', title: 'Live Price Control', desc: 'Change a room category nightly rate or a menu item price and confirm the updated NGN price shows immediately on guest pages.', tab: 'menu' as StaffTab },
  { id: 'H', title: 'QR Route Deactivation', desc: 'Deactivate one QR route below, click Preview to confirm guest activity is blocked, then reactivate it.', tab: 'qr' as StaffTab },
];

export function StaffDashboard({
  user,
  onSignedOut,
  onNavigateGuest,
}: {
  user: StaffAccountSummary;
  onSignedOut: () => void;
  onNavigateGuest: (path: string) => void;
}) {
  const [tab, setTab] = useState<StaffTab>(
    user.role === 'RESTAURANT' || user.role === 'BAR' ? 'orders' : 'overview',
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [categories, setCategories] = useState<RoomCategory[]>([]);
  const [rooms, setRooms] = useState<Array<RoomRecord & { effectiveRate: number }>>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [qrRoutes, setQrRoutes] = useState<QRRouteRecord[]>([]);
  const [qrMeta, setQrMeta] = useState<{
    publicBaseUrl: string;
    baseUrlSource: string;
    isProductionHttps: boolean;
    rooms: Array<{ id: string; roomNumber: string; categoryKey: RoomCategoryKey }>;
  }>({ publicBaseUrl: '', baseUrlSource: '', isProductionHttps: false, rooms: [] });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffAccountSummary[]>([]);
  const [receiptPreview, setReceiptPreview] = useState<{
    ref: string;
    blobUrl: string;
    mimeType: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Room editor modal
  const [selectedRoom, setSelectedRoom] = useState<(RoomRecord & { effectiveRate: number }) | null>(null);
  const [roomNumberDraft, setRoomNumberDraft] = useState('');
  const [roomOverrideDraft, setRoomOverrideDraft] = useState('');
  const [roomDescDraft, setRoomDescDraft] = useState('');
  const [roomAmenitiesDraft, setRoomAmenitiesDraft] = useState('');
  const [roomImageUrlDraft, setRoomImageUrlDraft] = useState('');
  const [blockReasonDraft, setBlockReasonDraft] = useState('');

  // Category rate & showcase editor drafts
  const [catRateDrafts, setCatRateDrafts] = useState<Record<string, string>>({});
  const [editingCategory, setEditingCategory] = useState<RoomCategory | null>(null);
  const [catDescDraft, setCatDescDraft] = useState('');
  const [catAmenitiesDraft, setCatAmenitiesDraft] = useState('');
  const [catImageUrlDraft, setCatImageUrlDraft] = useState('');

  // Change password state
  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // Orders filter
  const [orderDeptFilter, setOrderDeptFilter] = useState<'ALL' | DepartmentKey>(
    user.role === 'BAR' ? 'BAR' : user.role === 'RESTAURANT' ? 'RESTAURANT' : 'ALL',
  );

  // Payment filter & reject reason
  const [paymentFilter, setPaymentFilter] = useState<
    'ALL' | 'NEEDS_REVIEW' | 'INTENDED' | 'VERIFIED' | 'REJECTED'
  >('ALL');
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Create staff account
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('FRONT_OFFICE');
  const [newStaffPassword, setNewStaffPassword] = useState('');

  const canManageRates = user.role === 'ADMIN' || user.role === 'MANAGEMENT';
  const canFrontOffice = user.role === 'ADMIN' || user.role === 'MANAGEMENT' || user.role === 'FRONT_OFFICE';
  const canAudit = canFrontOffice;
  const isAdmin = user.role === 'ADMIN';

  const notify = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const loadAll = useCallback(async () => {
    try {
      const ov = await api.getStaffOverview();
      setSummary(ov.summary);

      const tasks: Promise<unknown>[] = [
        api.getStaffRooms().then((r) => {
          setCategories(r.categories);
          setRooms(r.rooms);
        }),
        api.getStaffOrders().then((r) => setOrders(r.orders)),
        api.getStaffPayments().then((r) => setPayments(r.payments)),
        api.getStaffMenu().then((r) => {
          setMenuItems(r.items);
          setPriceHistory(r.priceHistory);
        }),
        api.getStaffQR().then((r) => {
          setQrRoutes(r.routes);
          setQrMeta({
            publicBaseUrl: r.publicBaseUrl,
            baseUrlSource: r.baseUrlSource,
            isProductionHttps: r.isProductionHttps,
            rooms: r.rooms || [],
          });
        }),
      ];

      if (canFrontOffice) {
        tasks.push(api.getStaffBookings().then((r) => setBookings(r.bookings)));
        tasks.push(
          api.getAudit().then((r) => {
            setAuditLogs(r.auditLogs);
            setPriceHistory(r.priceHistory);
          }),
        );
      }
      if (isAdmin) {
        tasks.push(api.getStaffUsers().then((r) => setStaffUsers(r.users)));
      }
      await Promise.all(tasks);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        setAuthToken(null);
        onSignedOut();
        return;
      }
      notify('err', err instanceof Error ? err.message : 'Unable to refresh dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [canFrontOffice, isAdmin, onSignedOut]);

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(() => {
      void loadAll();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    onSignedOut();
  }

  async function handleSaveCategoryRate(key: RoomCategoryKey) {
    const val = Number(catRateDrafts[key]);
    if (!Number.isFinite(val) || val < 1000) {
      notify('err', 'Enter a valid rate in NGN.');
      return;
    }
    try {
      await api.updateCategoryRate(key, val);
      setCatRateDrafts((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      notify('ok', `${categoryLabel(key)} rate updated to ${formatNgn(val)} (live on guest booking page).`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to update rate.');
    }
  }

  async function handleRoomStatusChange(roomId: string, status: RoomStatus, reason?: string) {
    try {
      await api.updateRoom(roomId, { status, unavailableReason: reason });
      notify('ok', `Room status updated to ${status}.`);
      setSelectedRoom(null);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not update room status.');
    }
  }

  async function handleReleaseHousekeeping(roomId: string) {
    try {
      await api.releaseHousekeeping(roomId);
      notify('ok', 'Housekeeping cleared. Room is now AVAILABLE for booking.');
      setSelectedRoom(null);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not clear housekeeping.');
    }
  }

  async function handleSaveRoomMeta() {
    if (!selectedRoom) return;
    try {
      const amenities = roomAmenitiesDraft
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      await api.updateRoom(selectedRoom.id, {
        roomNumber: roomNumberDraft.trim() || undefined,
        nightlyRateOverride: roomOverrideDraft === '' ? null : Number(roomOverrideDraft),
        description: roomDescDraft.trim() || undefined,
        amenities: amenities.length > 0 ? amenities : undefined,
        imageUrl: roomImageUrlDraft.trim(),
      });
      notify('ok', 'Room details & showcase media saved.');
      setSelectedRoom(null);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not save room details.');
    }
  }

  async function handleSaveCategoryShowcase(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCategory) return;
    try {
      const amenities = catAmenitiesDraft
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      await api.updateCategoryRate(editingCategory.key, {
        description: catDescDraft.trim(),
        amenities,
        imageUrl: catImageUrlDraft.trim(),
      });
      notify('ok', `${editingCategory.name} showcase photo & details updated live.`);
      setEditingCategory(null);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to save category showcase.');
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPw.length < 8) {
      notify('err', 'New password must be at least 8 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      notify('err', 'New passwords do not match.');
      return;
    }
    setPwBusy(true);
    try {
      await api.changePassword({ currentPassword: currPw, newPassword: newPw });
      setCurrPw('');
      setNewPw('');
      setConfirmPw('');
      notify('ok', 'Password updated successfully.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleAssignRoom(bookingRef: string, roomId: string) {
    if (!roomId) return;
    try {
      await api.assignBookingRoom(bookingRef, roomId);
      notify('ok', `Room assigned to ${bookingRef}.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to assign room.');
    }
  }

  async function handleBookingTransition(ref: string, action: 'CONFIRM' | 'CHECK_IN' | 'CHECK_OUT' | 'CANCEL') {
    try {
      await api.transitionBooking(ref, action);
      notify('ok', `Booking ${ref} updated (${statusLabel(action)}).`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Booking action blocked.');
    }
  }

  async function handleOrderAdvance(order: OrderRecord, status: OrderRecord['orderStatus']) {
    try {
      await api.updateOrderStatus(order.ref, status);
      notify('ok', `${order.ref} moved to ${statusLabel(status)}.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not update order.');
    }
  }

  async function handleVerifyPayment(ref: string) {
    try {
      await api.decidePayment(ref, 'VERIFY');
      notify('ok', `Payment ${ref} verified and recorded in audit log.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Verification failed.');
    }
  }

  async function handleRejectPayment(ref: string) {
    if (!rejectReason.trim()) {
      notify('err', 'Please enter a rejection reason.');
      return;
    }
    try {
      await api.decidePayment(ref, 'REJECT', rejectReason.trim());
      notify('ok', `Payment ${ref} rejected with reason logged.`);
      setRejectTarget(null);
      setRejectReason('');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Rejection failed.');
    }
  }

  async function handleRefundPayment(ref: string) {
    try {
      await api.decidePayment(ref, 'REFUND', 'Refund recorded by staff');
      notify('ok', `Payment ${ref} marked as refunded and logged.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Refund failed.');
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createStaffUser({
        name: newStaffName.trim(),
        email: newStaffEmail.trim(),
        role: newStaffRole,
        password: newStaffPassword,
      });
      setNewStaffName('');
      setNewStaffEmail('');
      setNewStaffPassword('');
      notify('ok', 'Staff account created.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not create staff user.');
    }
  }

  async function handleResetDemo() {
    try {
      await api.resetDemoData();
      notify('ok', 'Demo records reset to clean Tarex Grand Hotel starting state.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to reset demo data.');
    }
  }

  const allNavItems: Array<{ id: StaffTab; label: string; icon: typeof LayoutDashboard; show: boolean }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard, show: true },
    { id: 'rooms', label: 'Rooms (16)', icon: BedDouble, show: canFrontOffice },
    { id: 'bookings', label: 'Bookings', icon: ClipboardList, show: canFrontOffice },
    { id: 'orders', label: 'Orders', icon: Utensils, show: true },
    { id: 'payments', label: 'Payments', icon: CreditCard, show: true },
    { id: 'menu', label: 'Menu & Prices', icon: Utensils, show: true },
    { id: 'qr', label: 'QR Routes (15)', icon: QrCode, show: true },
    { id: 'demos', label: 'Demo Guide', icon: PlayCircle, show: true },
    { id: 'audit', label: 'Audit & Staff', icon: Shield, show: canAudit },
  ];
  const navItems = allNavItems.filter((n) => n.show);

  const filteredOrders = orders.filter((o) => orderDeptFilter === 'ALL' || o.department === orderDeptFilter);
  const filteredPayments = payments.filter((p) => {
    if (paymentFilter === 'ALL') return true;
    if (paymentFilter === 'NEEDS_REVIEW') return p.status === 'PAYMENT_SUBMITTED';
    if (paymentFilter === 'INTENDED') return p.status === 'PAYMENT_INTENDED';
    if (paymentFilter === 'VERIFIED') return p.status === 'VERIFIED';
    if (paymentFilter === 'REJECTED') return p.status === 'REJECTED';
    return true;
  });

  return (
    <div className="min-h-screen bg-[#F7F6F3] text-[#141413] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 surface-obsidian-marble text-[#FAFAF8] min-h-screen justify-between">
        <div>
          <div className="p-6 border-b border-white/10 flex items-center gap-3">
            <TGHMonogram size={34} variant="gold" />
            <div className="min-w-0">
              <p className="font-display text-xl font-semibold leading-none truncate">Tarex Grand</p>
              <p className="text-[11px] text-[#E5A93C] mt-1 truncate">{user.role} Desk · Demo</p>
            </div>
          </div>
          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full h-10 px-3 flex items-center gap-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#E5A93C] text-[#121211]'
                      : 'text-[#D6D2C9] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-2 text-xs">
          <div className="px-2 pb-1">
            <p className="font-medium text-white truncate">{user.name}</p>
            <p className="text-[#A8A39A] truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateGuest('/')}
            className="w-full h-9 px-3 border border-white/20 text-[#FAFAF8] hover:border-[#E5A93C] text-xs font-medium"
          >
            View Guest Experience
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full h-9 px-3 text-[#D6D2C9] hover:text-white flex items-center justify-center gap-2 text-xs"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-14 bg-white border-b border-[#E3DFD6] px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle staff menu"
              className="lg:hidden p-2 -ml-2"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}
            </button>
            <span className="text-xs text-[#6B665D] truncate">
              Operations / <span className="text-[#141413] font-medium capitalize">{tab}</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-[11px] text-[#8E5B0E] font-medium">
              Demo Backend · Simulated Store
            </span>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="h-9 px-3 border border-[#D8D3C9] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[#141413]"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="lg:hidden surface-obsidian-marble text-white p-4 space-y-2 border-b border-white/10">
            <div className="grid grid-cols-2 gap-1.5">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`h-10 px-3 text-xs font-medium text-left ${
                    tab === item.id ? 'bg-[#E5A93C] text-[#121211]' : 'bg-white/5 text-[#E5E2DC]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => onNavigateGuest('/')}
                className="flex-1 h-9 border border-white/25 text-xs"
              >
                Guest View
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex-1 h-9 bg-white/10 text-xs"
              >
                Sign Out
              </button>
            </div>
          </div>
        )}

        {/* Toast feedback */}
        {toast && (
          <div
            className={`mx-4 lg:mx-8 mt-4 px-4 py-3 text-xs font-medium border flex items-center justify-between ${
              toast.kind === 'ok'
                ? 'bg-[#F3F8F5] border-[#CBE0D3] text-[#15613B]'
                : 'bg-[#FCF2F2] border-[#E9CACA] text-[#A41E1E]'
            }`}
          >
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <main className="p-4 sm:p-6 lg:p-8 flex-1 max-w-[1360px] w-full">
          {loading ? (
            <p className="text-sm text-[#6B665D]">Loading Tarex Grand Hotel operations…</p>
          ) : tab === 'overview' && summary ? (
            <div className="space-y-8">
              <div className="border-b border-[#E3DFD6] pb-4">
                <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#141413]">
                  Tarex Grand Hotel Overview
                </h1>
                <p className="text-sm text-[#5A564E] mt-1">
                  Patani, Delta State · {summary.backendLabel} · Auto-refreshes every 10s
                </p>
              </div>

              {/* Room Inventory Strip */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Total Rooms', value: summary.totalRooms, tone: 'text-[#141413]' },
                  { label: 'Available', value: summary.roomCounts.AVAILABLE, tone: 'text-[#15613B]' },
                  { label: 'Reserved', value: summary.roomCounts.RESERVED, tone: 'text-[#9A5B0A]' },
                  { label: 'Occupied', value: summary.roomCounts.OCCUPIED, tone: 'text-[#141413]' },
                  { label: 'Empty', value: summary.roomCounts.EMPTY, tone: 'text-[#475569]' },
                  { label: 'Unavailable', value: summary.roomCounts.UNAVAILABLE, tone: 'text-[#A41E1E]' },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-white border border-[#E3DFD6] p-4">
                    <p className="text-xs text-[#6B665D]">{kpi.label}</p>
                    <p className={`font-mono text-2xl font-medium tabular-nums mt-1 ${kpi.tone}`}>
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Operations Queue Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => canFrontOffice && setTab('bookings')}
                  className="bg-white border border-[#E3DFD6] hover:border-[#B87B1E] p-5 text-left"
                >
                  <p className="text-xs text-[#6B665D]">Today’s Arrivals / Departures</p>
                  <p className="font-mono text-2xl font-medium tabular-nums mt-1 text-[#141413]">
                    {summary.todaysArrivals} / {summary.todaysDepartures}
                  </p>
                  <p className="text-xs text-[#8E5B0E] mt-2">{summary.pendingBookings} pending bookings</p>
                </button>

                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="bg-white border border-[#E3DFD6] hover:border-[#B87B1E] p-5 text-left"
                >
                  <p className="text-xs text-[#6B665D]">Payments Awaiting Verification</p>
                  <p className="font-mono text-2xl font-medium tabular-nums mt-1 text-[#9A5B0A]">
                    {summary.paymentsAwaitingVerification}
                  </p>
                  <p className="text-xs text-[#6B665D] mt-2">
                    Verified demo total: {formatNgn(summary.verifiedRevenueNgn)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setTab('orders')}
                  className="bg-white border border-[#E3DFD6] hover:border-[#B87B1E] p-5 text-left"
                >
                  <p className="text-xs text-[#6B665D]">Open Orders (Rst / Bar / Room)</p>
                  <p className="font-mono text-2xl font-medium tabular-nums mt-1 text-[#141413]">
                    {summary.openOrders.RESTAURANT} / {summary.openOrders.BAR} / {summary.openOrders.ROOM_SERVICE}
                  </p>
                  <p className="text-xs text-[#6B665D] mt-2">Live departmental queues</p>
                </button>

                <button
                  type="button"
                  onClick={() => canFrontOffice && setTab('rooms')}
                  className="bg-white border border-[#E3DFD6] hover:border-[#B87B1E] p-5 text-left"
                >
                  <p className="text-xs text-[#6B665D]">Housekeeping Pending</p>
                  <p className="font-mono text-2xl font-medium tabular-nums mt-1 text-[#475569]">
                    {summary.housekeepingPending}
                  </p>
                  <p className="text-xs text-[#6B665D] mt-2">EMPTY rooms awaiting clearance</p>
                </button>
              </div>

              {/* Honest Architecture Notice */}
              <div className="bg-white border border-[#E3DFD6] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#141413]">
                    Demonstration Environment Clarity
                  </p>
                  <p className="text-xs text-[#5A564E] max-w-3xl leading-relaxed">
                    All 16 rooms, bookings, orders, payment verifications, QR codes, and audit logs persist in the server-side Express JSON demonstration store (no Google Sheets / HOEOS production adapter is connected in this workspace). Branama AI Concierge connects live via server-side Gemini when configured.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('demos')}
                  className="h-10 px-4 bg-[#141413] text-white text-xs font-semibold whitespace-nowrap shrink-0 hover:bg-[#B87B1E]"
                >
                  Open Demo Guide (A–H)
                </button>
              </div>
            </div>
          ) : tab === 'rooms' ? (
            <div className="space-y-8">
              <div className="border-b border-[#E3DFD6] pb-4">
                <h1 className="font-display text-3xl font-semibold text-[#141413]">
                  16-Room Inventory & Rate Control
                </h1>
                <p className="text-sm text-[#5A564E] mt-1">
                  Demo-generated room numbers (101–404) are editable by Management/Admin. EMPTY means physically vacant — rooms cannot return to AVAILABLE until housekeeping is cleared.
                </p>
              </div>

              {/* Category Nightly Rates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {categories.map((cat) => (
                  <div key={cat.key} className="bg-white border border-[#E3DFD6] p-4 space-y-3">
                    <div>
                      <p className="text-xs text-[#6B665D]">{cat.name}</p>
                      <p className="font-mono text-xl font-medium tabular-nums text-[#141413] mt-0.5">
                        {formatNgn(cat.nightlyRate)}
                      </p>
                    </div>
                    {canManageRates && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1000}
                            value={catRateDrafts[cat.key] ?? ''}
                            placeholder={String(cat.nightlyRate)}
                            onChange={(e) =>
                              setCatRateDrafts((prev) => ({ ...prev, [cat.key]: e.target.value }))
                            }
                            aria-label={`New nightly rate for ${cat.name}`}
                            className="flex-1 min-w-0 h-9 px-2 border border-[#D8D3C9] text-xs font-mono tabular-nums"
                          />
                          <button
                            type="button"
                            disabled={!catRateDrafts[cat.key]}
                            onClick={() => void handleSaveCategoryRate(cat.key)}
                            className="h-9 px-3 bg-[#141413] text-white text-xs font-medium disabled:opacity-40 hover:bg-[#B87B1E]"
                          >
                            Save
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategory(cat);
                            setCatDescDraft(cat.description || '');
                            setCatAmenitiesDraft((cat.amenities || []).join(', '));
                            setCatImageUrlDraft(cat.imageUrl || '');
                          }}
                          className="w-full h-8 border border-[#D8D3C9] text-[11px] font-medium hover:border-[#141413]"
                        >
                          Edit Photo & Details
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* 16 Rooms Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {rooms.map((room) => {
                  const isDark = room.status === 'OCCUPIED';
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => {
                        setSelectedRoom(room);
                        setRoomNumberDraft(room.roomNumber);
                        setRoomOverrideDraft(room.nightlyRateOverride ? String(room.nightlyRateOverride) : '');
                        setRoomDescDraft(room.description || '');
                        setRoomAmenitiesDraft((room.amenities || []).join(', '));
                        setRoomImageUrlDraft(room.imageUrl || '');
                        setBlockReasonDraft(room.unavailableReason || '');
                      }}
                      className={`p-4 border text-left transition-colors flex flex-col justify-between min-h-[144px] ${roomStatusSurface(
                        room.status,
                      )} hover:border-[#B87B1E]`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className={`font-mono text-xl font-medium tabular-nums ${isDark ? 'text-white' : 'text-[#141413]'}`}>
                            {room.roomNumber}
                          </span>
                          <p className={`text-[11px] ${isDark ? 'text-[#D6D2C9]' : 'text-[#6B665D]'}`}>
                            {categoryLabel(room.categoryKey)} · F{room.floor}
                            {room.isDemoNumber ? ' · Demo#' : ''}
                          </p>
                        </div>
                        <span className={`text-[11px] font-semibold ${isDark ? 'text-[#E5A93C]' : roomStatusTextColor(room.status)}`}>
                          {room.status}
                        </span>
                      </div>

                      <div className="mt-4 pt-3 border-t border-current/10 space-y-1 text-[11px]">
                        <p className={isDark ? 'text-[#D6D2C9]' : 'text-[#4A463F]'}>
                          Housekeeping: <span className="font-medium">{room.housekeepingStatus}</span>
                        </p>
                        <p className={`font-mono tabular-nums ${isDark ? 'text-white' : 'text-[#141413]'}`}>
                          {formatNgn(room.effectiveRate)} / night
                        </p>
                        {room.activeBookingRef && (
                          <p className={`font-mono ${isDark ? 'text-[#E5A93C]' : 'text-[#8E5B0E]'}`}>
                            {room.activeBookingRef}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Room Inspector Modal */}
              {selectedRoom && (
                <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
                  <div className="bg-white border border-[#141413] w-full max-w-lg p-6 space-y-5">
                    <div className="flex items-start justify-between border-b border-[#E3DFD6] pb-3">
                      <div>
                        <p className="text-xs text-[#8E5B0E] font-medium">
                          {categoryLabel(selectedRoom.categoryKey)} · Floor {selectedRoom.floor}
                        </p>
                        <h3 className="font-display text-2xl font-semibold text-[#141413]">
                          Room {selectedRoom.roomNumber}
                        </h3>
                      </div>
                      <button type="button" onClick={() => setSelectedRoom(null)} aria-label="Close room editor">
                        <X className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-[#FAFAF8] border border-[#E3DFD6] p-3">
                        <p className="text-[#6B665D]">Operational Status</p>
                        <p className={`font-semibold mt-0.5 ${roomStatusTextColor(selectedRoom.status)}`}>
                          {selectedRoom.status}
                        </p>
                      </div>
                      <div className="bg-[#FAFAF8] border border-[#E3DFD6] p-3">
                        <p className="text-[#6B665D]">Housekeeping</p>
                        <p className="font-semibold mt-0.5 text-[#141413]">
                          {selectedRoom.housekeepingStatus}
                        </p>
                      </div>
                    </div>

                    {selectedRoom.notes && (
                      <p className="text-xs text-[#5A564E]">{selectedRoom.notes}</p>
                    )}

                    {/* Housekeeping Clearance Action */}
                    {(selectedRoom.status === 'EMPTY' || selectedRoom.housekeepingStatus === 'DIRTY' || selectedRoom.housekeepingStatus === 'MAINTENANCE') && (
                      <button
                        type="button"
                        onClick={() => void handleReleaseHousekeeping(selectedRoom.id)}
                        className="w-full h-11 bg-[#15613B] text-white text-xs font-semibold hover:bg-[#104d2f]"
                      >
                        Clear Housekeeping & Return to AVAILABLE
                      </button>
                    )}

                    {/* Status Transitions */}
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-[#4A463F]">Set Operational Status</p>
                      <div className="flex flex-wrap gap-2">
                        {(['AVAILABLE', 'RESERVED', 'OCCUPIED', 'EMPTY'] as RoomStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => void handleRoomStatusChange(selectedRoom.id, st)}
                            className={`h-9 px-3 border text-xs font-medium ${
                              selectedRoom.status === st
                                ? 'bg-[#141413] text-white border-[#141413]'
                                : 'border-[#D8D3C9] hover:border-[#141413]'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Block Room */}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={blockReasonDraft}
                        onChange={(e) => setBlockReasonDraft(e.target.value)}
                        placeholder="Maintenance / management block reason"
                        className="flex-1 h-9 px-3 border border-[#D8D3C9] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void handleRoomStatusChange(selectedRoom.id, 'UNAVAILABLE', blockReasonDraft)
                        }
                        className="h-9 px-3 bg-[#A41E1E] text-white text-xs font-medium whitespace-nowrap"
                      >
                        Block Room
                      </button>
                    </div>

                    {canManageRates && (
                      <div className="border-t border-[#E3DFD6] pt-4 space-y-3">
                        <p className="text-xs font-medium text-[#4A463F]">Edit Room Details, Photo & Rate Override</p>
                        <div className="grid grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={roomNumberDraft}
                            onChange={(e) => setRoomNumberDraft(e.target.value)}
                            placeholder="Room number"
                            className="h-9 px-3 border border-[#D8D3C9] text-xs font-mono"
                          />
                          <input
                            type="number"
                            value={roomOverrideDraft}
                            onChange={(e) => setRoomOverrideDraft(e.target.value)}
                            placeholder="Rate override (blank = category)"
                            className="h-9 px-3 border border-[#D8D3C9] text-xs font-mono"
                          />
                        </div>
                        <input
                          type="text"
                          value={roomImageUrlDraft}
                          onChange={(e) => setRoomImageUrlDraft(e.target.value)}
                          placeholder="Room photo URL (optional override)"
                          className="w-full h-9 px-3 border border-[#D8D3C9] text-xs"
                        />
                        <input
                          type="text"
                          value={roomDescDraft}
                          onChange={(e) => setRoomDescDraft(e.target.value)}
                          placeholder="Short description override (optional)"
                          className="w-full h-9 px-3 border border-[#D8D3C9] text-xs"
                        />
                        <input
                          type="text"
                          value={roomAmenitiesDraft}
                          onChange={(e) => setRoomAmenitiesDraft(e.target.value)}
                          placeholder="Amenities, comma-separated (optional)"
                          className="w-full h-9 px-3 border border-[#D8D3C9] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRoomMeta()}
                          className="h-9 px-4 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E]"
                        >
                          Save Room Details
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Category Showcase Editor Modal */}
              {editingCategory && canManageRates && (
                <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleSaveCategoryShowcase}
                    className="bg-white border border-[#141413] w-full max-w-lg p-6 space-y-4 max-h-[92vh] overflow-y-auto"
                  >
                    <div className="flex items-start justify-between border-b border-[#E3DFD6] pb-3">
                      <div>
                        <p className="text-xs text-[#8E5B0E] font-medium">Category Showcase</p>
                        <h3 className="font-display text-2xl font-semibold text-[#141413]">
                          {editingCategory.name}
                        </h3>
                      </div>
                      <button type="button" onClick={() => setEditingCategory(null)} aria-label="Close category editor">
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                    <label className="block space-y-1 text-xs">
                      <span className="text-[#5A564E] font-medium">Photo URL (https:// or /src/assets/images/…)</span>
                      <input
                        type="text"
                        value={catImageUrlDraft}
                        onChange={(e) => setCatImageUrlDraft(e.target.value)}
                        placeholder="Leave blank for CSS marble fallback"
                        className="w-full h-10 px-3 border border-[#D8D3C9]"
                      />
                    </label>
                    {catImageUrlDraft.trim() && (
                      <div className="border border-[#E3DFD6] overflow-hidden bg-[#1A1917] max-h-40">
                        <img
                          src={catImageUrlDraft.trim()}
                          alt={editingCategory.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-36 object-cover"
                        />
                      </div>
                    )}
                    <label className="block space-y-1 text-xs">
                      <span className="text-[#5A564E] font-medium">Category Description</span>
                      <textarea
                        rows={3}
                        value={catDescDraft}
                        onChange={(e) => setCatDescDraft(e.target.value)}
                        className="w-full p-3 border border-[#D8D3C9]"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="text-[#5A564E] font-medium">Amenities (comma-separated)</span>
                      <input
                        type="text"
                        value={catAmenitiesDraft}
                        onChange={(e) => setCatAmenitiesDraft(e.target.value)}
                        className="w-full h-10 px-3 border border-[#D8D3C9]"
                      />
                    </label>
                    <div className="flex gap-2 pt-2">
                      <button type="submit" className="h-10 px-5 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E]">
                        Save Showcase
                      </button>
                      <button type="button" onClick={() => setEditingCategory(null)} className="h-10 px-4 border border-[#D8D3C9] text-xs font-medium">
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          ) : tab === 'bookings' ? (
            <div className="space-y-6">
              <div className="border-b border-[#E3DFD6] pb-4">
                <h1 className="font-display text-3xl font-semibold text-[#141413]">
                  Front Office Reservations
                </h1>
                <p className="text-sm text-[#5A564E] mt-1">
                  Booking status and room status are tracked separately. Check-in requires verified payment. Check-out moves the room to EMPTY + DIRTY housekeeping status.
                </p>
              </div>

              <div className="bg-white border border-[#E3DFD6] overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E3DFD6] bg-[#FAFAF8] text-[#6B665D]">
                      <th className="py-3 px-4 font-medium">Reference</th>
                      <th className="py-3 px-4 font-medium">Guest</th>
                      <th className="py-3 px-4 font-medium">Dates / Nights</th>
                      <th className="py-3 px-4 font-medium">Category & Room</th>
                      <th className="py-3 px-4 font-medium text-right">Total</th>
                      <th className="py-3 px-4 font-medium">Payment</th>
                      <th className="py-3 px-4 font-medium">Booking Status</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE9E2]">
                    {bookings.map((b) => {
                      const assignable = rooms.filter(
                        (r) => r.categoryKey === b.categoryKey && r.status !== 'UNAVAILABLE',
                      );
                      return (
                        <tr key={b.ref} className="hover:bg-[#FAFAF8]">
                          <td className="py-3 px-4 font-mono font-medium text-[#141413] whitespace-nowrap">
                            {b.ref}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-[#141413] whitespace-nowrap">{b.guestName}</p>
                            <p className="text-[11px] text-[#6B665D] font-mono">{b.guestPhone}</p>
                          </td>
                          <td className="py-3 px-4 font-mono text-[#4A463F] whitespace-nowrap">
                            {b.checkInDate} → {b.checkOutDate} ({b.nights}n)
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="text-[#141413]">{categoryLabel(b.categoryKey)}</p>
                            {b.assignedRoomNumber ? (
                              <p className="font-mono text-[11px] text-[#8E5B0E]">Room {b.assignedRoomNumber}</p>
                            ) : (
                              <select
                                defaultValue=""
                                onChange={(e) => void handleAssignRoom(b.ref, e.target.value)}
                                aria-label={`Assign room for ${b.ref}`}
                                className="mt-1 h-7 px-1.5 border border-[#D8D3C9] bg-white text-[11px]"
                              >
                                <option value="">Assign room…</option>
                                {assignable.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.roomNumber} ({r.status})
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#141413] whitespace-nowrap">
                            {formatNgn(b.totalAmount)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className={`font-medium ${paymentStatusTextColor(b.paymentStatus)}`}>
                              {statusLabel(b.paymentStatus)}
                            </p>
                            <p className="text-[11px] text-[#6B665D]">
                              {paymentMethodLabel(b.paymentMethodIntended, 'HOTEL')}
                            </p>
                          </td>
                          <td className={`py-3 px-4 font-medium whitespace-nowrap ${bookingStatusTextColor(b.bookingStatus)}`}>
                            {bookingStatusLabel(b.bookingStatus)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex gap-1.5">
                              {b.bookingStatus === 'PAYMENT_VERIFIED' && b.assignedRoomId && (
                                <button
                                  type="button"
                                  onClick={() => void handleBookingTransition(b.ref, 'CONFIRM')}
                                  className="h-7 px-2.5 bg-[#141413] text-white text-[11px] font-medium"
                                >
                                  Confirm
                                </button>
                              )}
                              {['CONFIRMED', 'PAYMENT_VERIFIED'].includes(b.bookingStatus) && b.assignedRoomId && (
                                <button
                                  type="button"
                                  onClick={() => void handleBookingTransition(b.ref, 'CHECK_IN')}
                                  className="h-7 px-2.5 bg-[#15613B] text-white text-[11px] font-medium"
                                >
                                  Check In
                                </button>
                              )}
                              {b.bookingStatus === 'CHECKED_IN' && (
                                <button
                                  type="button"
                                  onClick={() => void handleBookingTransition(b.ref, 'CHECK_OUT')}
                                  className="h-7 px-2.5 bg-[#B87B1E] text-white text-[11px] font-medium"
                                >
                                  Check Out
                                </button>
                              )}
                              {!['CHECKED_OUT', 'CANCELLED', 'CHECKED_IN'].includes(b.bookingStatus) && (
                                <button
                                  type="button"
                                  onClick={() => void handleBookingTransition(b.ref, 'CANCEL')}
                                  className="h-7 px-2 border border-[#E9CACA] text-[#A41E1E] text-[11px]"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : tab === 'orders' ? (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E3DFD6] pb-4">
                <div>
                  <h1 className="font-display text-3xl font-semibold text-[#141413]">
                    Department Order Queues
                  </h1>
                  <p className="text-sm text-[#5A564E] mt-1">
                    Each order preserves its exact department and QR table/room destination through its fulfilment workflow.
                  </p>
                </div>

                {user.role !== 'BAR' && (
                  <div className="flex items-center gap-1 p-1 bg-[#F2EFE9]">
                    {(['ALL', 'RESTAURANT', 'BAR', 'ROOM_SERVICE'] as const)
                      .filter((d) => !(user.role === 'RESTAURANT' && d === 'BAR'))
                      .map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setOrderDeptFilter(d)}
                          className={`h-8 px-3 text-xs font-medium whitespace-nowrap ${
                            orderDeptFilter === d ? 'bg-white text-[#141413]' : 'text-[#5A564E]'
                          }`}
                        >
                          {d === 'ALL' ? 'All' : departmentLabel(d)}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              {filteredOrders.length === 0 ? (
                <p className="text-sm text-[#6B665D] bg-white border border-[#E3DFD6] p-8">
                  No orders in this queue yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredOrders.map((order) => {
                    const next = nextOrderAction(order.department, order.orderStatus);
                    return (
                      <article key={order.ref} className="bg-white border border-[#E3DFD6] p-5 flex flex-col gap-4">
                        <div className="flex items-start justify-between gap-2 border-b border-[#ECE9E2] pb-3">
                          <div>
                            <p className="text-[11px] font-medium text-[#8E5B0E]">
                              {departmentLabel(order.department)} · {order.locationLabel}
                            </p>
                            <h3 className="font-mono text-base font-medium text-[#141413] mt-0.5">
                              {order.ref}
                            </h3>
                            <p className="text-[11px] text-[#6B665D] mt-0.5">
                              {order.guestName || 'Guest'}
                              {order.guestPhone ? ` · ${order.guestPhone}` : ''} ·{' '}
                              {formatDateTime(order.createdAt)}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-[#141413]">
                            {statusLabel(order.orderStatus)}
                          </span>
                        </div>

                        <ul className="space-y-1.5 text-xs flex-1">
                          {order.items.map((l) => (
                            <li key={l.menuItemId} className="flex justify-between gap-2">
                              <span className="text-[#4A463F]">
                                {l.quantity} × {l.name}
                              </span>
                              <span className="font-mono tabular-nums text-[#141413]">
                                {formatNgn(l.lineTotalNgn)}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {order.notes && (
                          <p className="text-[11px] text-[#6B665D] bg-[#FAFAF8] p-2 border border-[#ECE9E2]">
                            Note: {order.notes}
                          </p>
                        )}

                        <div className="border-t border-[#ECE9E2] pt-3 flex items-start justify-between gap-2 text-xs">
                          <div className="space-y-0.5">
                            <p className={`font-medium ${paymentStatusTextColor(order.paymentStatus)}`}>
                              Payment: {statusLabel(order.paymentStatus)}
                            </p>
                            <p className="text-[11px] text-[#6B665D]">
                              {paymentMethodLabel(order.paymentMethodIntended, order.department)}
                            </p>
                          </div>
                          <span className="font-mono text-sm font-medium tabular-nums text-[#141413]">
                            {formatNgn(order.totalAmount)}
                          </span>
                        </div>

                        <div className="flex gap-2">
                          {next && (
                            <button
                              type="button"
                              onClick={() => void handleOrderAdvance(order, next.status)}
                              className="flex-1 h-9 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E]"
                            >
                              {next.label}
                            </button>
                          )}
                          {!['COMPLETED', 'CANCELLED', 'DELIVERED'].includes(order.orderStatus) && (
                            <button
                              type="button"
                              onClick={() => void handleOrderAdvance(order, 'CANCELLED')}
                              className="h-9 px-3 border border-[#E9CACA] text-[#A41E1E] text-xs"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : tab === 'payments' ? (
            <div className="space-y-6">
              <div className="border-b border-[#E3DFD6] pb-4">
                <h1 className="font-display text-3xl font-semibold text-[#141413]">
                  Payment Verification Ledger
                </h1>
                <p className="text-sm text-[#5A564E] mt-1">
                  Customer-submitted transfer references are never automatically trusted. Authorised staff must compare amount due vs submitted and verify or reject explicitly.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F2EFE9] w-fit">
                {(
                  [
                    { key: 'ALL', label: `All (${payments.length})` },
                    {
                      key: 'NEEDS_REVIEW',
                      label: `Needs Review (${payments.filter((p) => p.status === 'PAYMENT_SUBMITTED').length})`,
                    },
                    {
                      key: 'INTENDED',
                      label: `Intended (${payments.filter((p) => p.status === 'PAYMENT_INTENDED').length})`,
                    },
                    {
                      key: 'VERIFIED',
                      label: `Verified (${payments.filter((p) => p.status === 'VERIFIED').length})`,
                    },
                    {
                      key: 'REJECTED',
                      label: `Rejected (${payments.filter((p) => p.status === 'REJECTED').length})`,
                    },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setPaymentFilter(pill.key)}
                    className={`h-8 px-3 text-xs font-medium whitespace-nowrap ${
                      paymentFilter === pill.key ? 'bg-white text-[#141413]' : 'text-[#5A564E]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="space-y-4">
                {filteredPayments.length === 0 ? (
                  <p className="text-sm text-[#6B665D] bg-white border border-[#E3DFD6] p-8">
                    No payments match this filter.
                  </p>
                ) : (
                  filteredPayments.map((p) => {
                    const deptScope =
                      p.department === 'HOTEL' ||
                      p.department === 'RESTAURANT' ||
                      p.department === 'BAR' ||
                      p.department === 'ROOM_SERVICE'
                        ? p.department
                        : null;
                    const canConfirmInPerson =
                      p.status === 'PAYMENT_INTENDED' &&
                      (p.paymentMethod === 'POS_FRONT_DESK' ||
                        p.paymentMethod === 'CASH_FRONT_DESK' ||
                        p.paymentMethod === 'CASH_DEPARTMENT' ||
                        p.paymentMethod === 'WHATSAPP_ASSISTANCE');
                    const canDecideReject =
                      p.status === 'PAYMENT_SUBMITTED' || p.status === 'PAYMENT_INTENDED';

                    return (
                      <article key={p.ref} className="bg-white border border-[#E3DFD6] p-5 space-y-4">
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                          <div>
                            <p className="text-xs text-[#6B665D]">
                              {p.department} · {p.targetType}{' '}
                              <span className="font-mono text-[#141413]">{p.targetRef}</span> ·{' '}
                              {paymentMethodLabel(p.paymentMethod, deptScope)}
                            </p>
                            <h3 className="font-mono text-lg font-medium text-[#141413] mt-0.5">
                              {p.ref}
                            </h3>
                            <p className="text-xs text-[#4A463F] mt-1">
                              Payer: <span className="font-medium">{p.payerName}</span> · Ref:{' '}
                              <span className="font-mono">{p.customerReference}</span>
                              {p.evidenceFilename && !p.evidenceStored
                                ? ` · Note filename: ${p.evidenceFilename} (not uploaded)`
                                : ''}
                            </p>
                            {p.evidenceStored && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await api.fetchReceiptBlob(p.ref);
                                    setReceiptPreview({
                                      ref: p.ref,
                                      blobUrl: res.blobUrl,
                                      mimeType: res.mimeType,
                                    });
                                  } catch (err) {
                                    notify(
                                      'err',
                                      err instanceof Error ? err.message : 'Unable to open receipt.',
                                    );
                                  }
                                }}
                                className="mt-2 h-8 px-3 border border-[#CBE0D3] bg-[#F3F8F5] text-[#15613B] text-xs font-semibold hover:bg-[#e5f2ea]"
                              >
                                Inspect Stored Receipt
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-6 text-xs">
                            <div>
                              <p className="text-[#6B665D]">Amount Due</p>
                              <p className="font-mono text-base font-medium tabular-nums text-[#141413]">
                                {formatNgn(p.amountDue)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[#6B665D]">Submitted</p>
                              <p className="font-mono text-base font-medium tabular-nums text-[#141413]">
                                {formatNgn(p.amountSubmitted)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[#6B665D]">Status</p>
                              <p className={`font-semibold mt-1 ${paymentStatusTextColor(p.status)}`}>
                                {statusLabel(p.status)}
                              </p>
                            </div>
                          </div>
                        </div>

                        {(p.status === 'PAYMENT_SUBMITTED' || canConfirmInPerson || canDecideReject) && (
                          <div className="flex flex-wrap items-center gap-2 border-t border-[#ECE9E2] pt-3">
                            {(p.status === 'PAYMENT_SUBMITTED' || canConfirmInPerson) && (
                              <button
                                type="button"
                                onClick={() => void handleVerifyPayment(p.ref)}
                                className="h-9 px-4 bg-[#15613B] text-white text-xs font-semibold hover:bg-[#104d2f]"
                              >
                                {canConfirmInPerson ? 'Confirm Received' : 'Verify Payment'}
                              </button>
                            )}
                            {canDecideReject &&
                              (rejectTarget === p.ref ? (
                                <div className="flex flex-wrap items-center gap-2 flex-1">
                                  <input
                                    type="text"
                                    value={rejectReason}
                                    onChange={(e) => setRejectReason(e.target.value)}
                                    placeholder="Reason for rejection (required)"
                                    className="flex-1 min-w-[200px] h-9 px-3 border border-[#D8D3C9] text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleRejectPayment(p.ref)}
                                    className="h-9 px-3 bg-[#A41E1E] text-white text-xs font-medium"
                                  >
                                    Confirm Reject
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRejectTarget(null)}
                                    className="h-9 px-2 text-xs text-[#5A564E]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setRejectTarget(p.ref)}
                                  className="h-9 px-4 border border-[#E9CACA] text-[#A41E1E] text-xs font-medium hover:bg-[#FCF2F2]"
                                >
                                  Reject
                                </button>
                              ))}
                          </div>
                        )}

                        {p.status === 'VERIFIED' && canFrontOffice && (
                          <div className="flex flex-wrap items-center gap-2 border-t border-[#ECE9E2] pt-3">
                            <button
                              type="button"
                              onClick={() => void handleRefundPayment(p.ref)}
                              className="h-9 px-4 border border-[#D8D3C9] text-[#475569] text-xs font-medium hover:border-[#141413] hover:text-[#141413]"
                            >
                              Refund
                            </button>
                          </div>
                        )}

                        {/* Audit History */}
                        <div className="border-t border-[#ECE9E2] pt-3 space-y-1 text-[11px] text-[#5A564E]">
                          {p.history.map((h, i) => (
                            <p key={`${p.ref}-h-${i}`}>
                              <span className="font-mono text-[#757066]">
                                {formatDateTime(h.timestamp)}
                              </span>{' '}
                              · <span className="font-medium text-[#141413]">{h.action}</span> by{' '}
                              {h.actor} — {h.note}
                            </p>
                          ))}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          ) : tab === 'menu' ? (
            <MenuManagementTab
              items={menuItems}
              priceHistory={priceHistory}
              role={user.role}
              onChanged={() => void loadAll()}
              onPreviewMenu={(dept) => {
                const map: Record<DepartmentKey, string> = {
                  RESTAURANT: '/restaurant',
                  BAR: '/bar',
                  ROOM_SERVICE: '/room-service',
                };
                onNavigateGuest(map[dept]);
              }}
            />
          ) : tab === 'qr' ? (
            <QRManagementTab
              routes={qrRoutes}
              rooms={qrMeta.rooms}
              publicBaseUrl={qrMeta.publicBaseUrl}
              baseUrlSource={qrMeta.baseUrlSource}
              isProductionHttps={qrMeta.isProductionHttps}
              role={user.role}
              onChanged={() => void loadAll()}
              onPreviewRoute={onNavigateGuest}
            />
          ) : tab === 'demos' ? (
            <div className="space-y-6">
              <div className="border-b border-[#E3DFD6] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-3xl font-semibold text-[#141413]">
                    Repeatable Sales Demo Scenarios (A–H)
                  </h1>
                  <p className="text-sm text-[#5A564E] mt-1">
                    Walk prospective clients through every Tarex Grand Hotel hospitality workflow directly from here.
                  </p>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleResetDemo()}
                    className="h-10 px-4 border border-[#D8D3C9] text-xs font-semibold hover:border-[#A41E1E] hover:text-[#A41E1E] inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset Demo Data
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {DEMO_SCENARIOS.map((s) => (
                  <div key={s.id} className="bg-white border border-[#E3DFD6] p-5 flex flex-col justify-between gap-4">
                    <div>
                      <p className="font-mono text-xs text-[#8E5B0E]">Demo {s.id}</p>
                      <h3 className="font-display text-2xl font-semibold text-[#141413] mt-0.5">
                        {s.title}
                      </h3>
                      <p className="text-xs text-[#5A564E] leading-relaxed mt-2">{s.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (s.path) onNavigateGuest(s.path);
                        else if (s.tab) setTab(s.tab);
                      }}
                      className="self-start h-9 px-4 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E]"
                    >
                      {s.actionLabel || `Open ${s.tab}`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              <div className="border-b border-[#E3DFD6] pb-4">
                <h1 className="font-display text-3xl font-semibold text-[#141413]">
                  Audit Trail & Staff Access
                </h1>
                <p className="text-sm text-[#5A564E] mt-1">
                  Every booking change, room-status update, payment verification, rate/menu price update, and QR route toggle is logged server-side.
                </p>
              </div>

              <form onSubmit={handleChangePassword} className="bg-white border border-[#E3DFD6] p-5 space-y-3 max-w-2xl">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#141413]">
                    Change My Password
                  </h2>
                  <p className="text-xs text-[#6B665D] mt-0.5">
                    Update your staff account password ({user.email}). If an account is managed by the server <span className="font-mono">TAREX_ADMIN_PASSWORD</span> secret, update it in Settings &gt; Secrets.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="password"
                    required
                    value={currPw}
                    onChange={(e) => setCurrPw(e.target.value)}
                    placeholder="Current password"
                    className="h-10 px-3 border border-[#D8D3C9] text-xs"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="New password (min 8)"
                    className="h-10 px-3 border border-[#D8D3C9] text-xs"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                    placeholder="Confirm new password"
                    className="h-10 px-3 border border-[#D8D3C9] text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="h-10 px-5 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] disabled:opacity-50"
                >
                  {pwBusy ? 'Updating…' : 'Update Password'}
                </button>
              </form>

              {isAdmin && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form onSubmit={handleCreateStaff} className="lg:col-span-5 bg-white border border-[#E3DFD6] p-5 space-y-3">
                    <h2 className="font-display text-xl font-semibold text-[#141413]">
                      Add Staff Account (RBAC)
                    </h2>
                    <input
                      type="text"
                      value={newStaffName}
                      onChange={(e) => setNewStaffName(e.target.value)}
                      required
                      placeholder="Full name"
                      className="w-full h-10 px-3 border border-[#D8D3C9] text-xs"
                    />
                    <input
                      type="email"
                      value={newStaffEmail}
                      onChange={(e) => setNewStaffEmail(e.target.value)}
                      required
                      placeholder="Email address"
                      className="w-full h-10 px-3 border border-[#D8D3C9] text-xs"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <select
                        value={newStaffRole}
                        onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                        className="h-10 px-2 border border-[#D8D3C9] text-xs"
                      >
                        <option value="FRONT_OFFICE">Front Office</option>
                        <option value="RESTAURANT">Restaurant Staff</option>
                        <option value="BAR">Bar Staff</option>
                        <option value="MANAGEMENT">Management</option>
                        <option value="ADMIN">Administrator</option>
                      </select>
                      <input
                        type="password"
                        value={newStaffPassword}
                        onChange={(e) => setNewStaffPassword(e.target.value)}
                        required
                        minLength={8}
                        placeholder="Password (min 8)"
                        className="h-10 px-3 border border-[#D8D3C9] text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      className="h-10 px-4 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E]"
                    >
                      Create Staff Account
                    </button>
                  </form>

                  <div className="lg:col-span-7 bg-white border border-[#E3DFD6] overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#E3DFD6] bg-[#FAFAF8] text-[#6B665D]">
                          <th className="py-3 px-4 font-medium">Name</th>
                          <th className="py-3 px-4 font-medium">Email</th>
                          <th className="py-3 px-4 font-medium">Role</th>
                          <th className="py-3 px-4 font-medium">Created</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE9E2]">
                        {staffUsers.map((u) => (
                          <tr key={u.id}>
                            <td className="py-3 px-4 font-medium text-[#141413]">{u.name}</td>
                            <td className="py-3 px-4 text-[#5A564E]">{u.email}</td>
                            <td className="py-3 px-4 font-mono text-[#8E5B0E]">{u.role}</td>
                            <td className="py-3 px-4 font-mono text-[#6B665D]">{formatDateTime(u.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E3DFD6] overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E3DFD6] bg-[#FAFAF8] text-[#6B665D]">
                      <th className="py-3 px-4 font-medium">Timestamp</th>
                      <th className="py-3 px-4 font-medium">Type</th>
                      <th className="py-3 px-4 font-medium">Ref</th>
                      <th className="py-3 px-4 font-medium">Summary</th>
                      <th className="py-3 px-4 font-medium">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE9E2]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 px-4 font-mono text-[#6B665D] whitespace-nowrap">
                          {formatDateTime(log.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#141413] whitespace-nowrap">
                          {log.entityType}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#8E5B0E] whitespace-nowrap">
                          {log.entityRef}
                        </td>
                        <td className="py-2.5 px-4 text-[#3A3731]">{log.summary}</td>
                        <td className="py-2.5 px-4 text-[#5A564E] whitespace-nowrap">
                          {log.actorName} · {log.actorRole}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Protected Receipt Inspection Modal */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white border border-[#141413] max-w-2xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E3DFD6] pb-3">
              <div>
                <p className="font-mono text-xs text-[#8E5B0E]">{receiptPreview.ref}</p>
                <h3 className="font-display text-2xl font-semibold text-[#141413]">
                  Uploaded Payment Evidence
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(receiptPreview.blobUrl);
                  setReceiptPreview(null);
                }}
                aria-label="Close receipt preview"
                className="h-9 px-3 border border-[#D8D3C9] text-xs font-semibold hover:border-[#141413]"
              >
                Close
              </button>
            </div>
            {receiptPreview.mimeType === 'application/pdf' ? (
              <iframe
                src={receiptPreview.blobUrl}
                title={`Receipt for ${receiptPreview.ref}`}
                className="w-full h-[60vh] border border-[#E3DFD6]"
              />
            ) : (
              <img
                src={receiptPreview.blobUrl}
                alt={`Payment receipt for ${receiptPreview.ref}`}
                className="max-h-[65vh] mx-auto border border-[#E3DFD6] object-contain"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
