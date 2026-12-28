import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  History,
  Printer,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import type {
  DepartmentKey,
  QRDepartmentKey,
  QRRouteRecord,
  RoomCategoryKey,
  StaffRole,
} from '../../types/hospitality';
import { departmentLabel } from '../../utils/format';
import { TGHMonogram } from '../BrandMark';

interface PrintableCardItem {
  id?: string;
  code: string;
  department: QRDepartmentKey;
  menuDepartment: DepartmentKey;
  targetLabel: string;
  fullUrl: string;
  dataUrl: string;
  isProductionHttps?: boolean;
  baseUrlSource?: string;
}

function deptTheme(dept: QRDepartmentKey): {
  headerBg: string;
  accentText: string;
  border: string;
  badgeText: string;
  caption: string;
} {
  if (dept === 'bar') {
    return {
      headerBg: 'bg-[#121211] text-[#FAFAF8]',
      accentText: 'text-[#E5A93C]',
      border: 'border-[#121211]',
      badgeText: 'Bar & Lounge',
      caption: 'Scan to Explore Our Bar Menu',
    };
  }
  if (dept === 'room') {
    return {
      headerBg: 'bg-[#1C2A39] text-[#FAFAF8]',
      accentText: 'text-[#E5A93C]',
      border: 'border-[#1C2A39]',
      badgeText: 'In-Room Dining',
      caption: 'Scan to Order Room Service',
    };
  }
  return {
    headerBg: 'bg-[#5A3D10] text-[#FAFAF8]',
    accentText: 'text-[#F6DCA0]',
    border: 'border-[#8E5B0E]',
    badgeText: 'Restaurant Dining',
    caption: 'Scan to Explore Our Menu',
  };
}

function BrandedPrintableCard({ card }: { card: PrintableCardItem }) {
  const theme = deptTheme(card.department);
  return (
    <div className={`border-2 ${theme.border} bg-white overflow-hidden break-inside-avoid flex flex-col`}>
      <div className={`${theme.headerBg} px-5 py-4 text-center space-y-1.5`}>
        <div className="flex justify-center">
          <TGHMonogram size={34} variant="gold" />
        </div>
        <p className="font-display text-2xl font-semibold leading-none tracking-tight">
          Tarex Grand Hotel Ltd
        </p>
        <p className={`text-[10px] tracking-[0.2em] uppercase font-semibold ${theme.accentText}`}>
          {theme.badgeText} · Patani, Delta State
        </p>
      </div>

      <div className="p-5 text-center space-y-3 bg-white flex-1 flex flex-col items-center justify-between">
        <div>
          <p className="text-[11px] uppercase tracking-[0.14em] text-[#6B665D] font-medium">
            {card.department === 'room' ? 'Guest Suite' : 'Assigned Table'}
          </p>
          <p className="font-display text-3xl font-semibold text-[#141413] leading-tight mt-0.5">
            {card.targetLabel}
          </p>
        </div>

        <div className="p-2.5 border border-[#E3DFD6] bg-white inline-block">
          <img
            src={card.dataUrl}
            alt={`QR code for ${card.targetLabel}`}
            className="w-48 h-48 mx-auto block"
          />
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#141413]">{theme.caption}</p>
          <p className="font-mono text-xs text-[#8E5B0E] font-medium">{card.code}</p>
          <p className="text-[9px] font-mono text-[#6B665D] break-all max-w-[240px] mx-auto">
            {card.fullUrl}
          </p>
        </div>
      </div>
    </div>
  );
}

export function QRManagementTab({
  routes,
  rooms = [],
  publicBaseUrl = '',
  baseUrlSource = '',
  isProductionHttps = false,
  role,
  onChanged,
  onPreviewRoute,
}: {
  routes: QRRouteRecord[];
  rooms?: Array<{ id: string; roomNumber: string; categoryKey: RoomCategoryKey }>;
  publicBaseUrl?: string;
  baseUrlSource?: string;
  isProductionHttps?: boolean;
  role: StaffRole;
  onChanged: () => void;
  onPreviewRoute: (path: string) => void;
}) {
  const canEdit = role === 'ADMIN' || role === 'MANAGEMENT';
  const [filterDept, setFilterDept] = useState<'ALL' | QRDepartmentKey>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [auditRoute, setAuditRoute] = useState<QRRouteRecord | null>(null);
  const [error, setError] = useState('');
  const [printPreview, setPrintPreview] = useState<PrintableCardItem | null>(null);
  const [bulkCards, setBulkCards] = useState<{ title: string; cards: PrintableCardItem[] } | null>(null);

  const visible = routes.filter((r) => filterDept === 'ALL' || r.department === filterDept);
  const counts = {
    all: routes.length,
    restaurant: routes.filter((r) => r.department === 'restaurant').length,
    bar: routes.filter((r) => r.department === 'bar').length,
    room: routes.filter((r) => r.department === 'room').length,
  };

  async function copyUrl(route: QRRouteRecord) {
    const url = route.fullUrl || `${window.location.origin}${route.destinationPath}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(route.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === route.id ? null : prev)), 2000);
    } catch {
      setError(`Copy manually: ${url}`);
    }
  }

  async function toggleActive(route: QRRouteRecord) {
    setBusyId(route.id);
    setError('');
    try {
      await api.updateQR(route.id, { isActive: !route.isActive });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update QR route.');
    } finally {
      setBusyId(null);
    }
  }

  async function updateDestinationMenu(route: QRRouteRecord, menuDept: DepartmentKey) {
    setBusyId(route.id);
    setError('');
    try {
      await api.updateQR(route.id, { customMenuDepartment: menuDept });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reassign QR destination.');
    } finally {
      setBusyId(null);
    }
  }

  async function reassignRoom(route: QRRouteRecord, roomId: string) {
    setBusyId(route.id);
    setError('');
    try {
      await api.updateQR(route.id, { roomId });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reassign room.');
    } finally {
      setBusyId(null);
    }
  }

  async function openPrintQR(route: QRRouteRecord) {
    setBusyId(route.id);
    setError('');
    try {
      const img = await api.getQRImage(route.id);
      setPrintPreview(img);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate QR code.');
    } finally {
      setBusyId(null);
    }
  }

  async function openBulkPrint(dept: 'all' | QRDepartmentKey) {
    setBulkBusy(true);
    setError('');
    try {
      const res = await api.getBulkQRImages(dept);
      const title =
        dept === 'all'
          ? `All ${res.cards.length} Tarex QR Cards`
          : `${dept === 'room' ? 'Room Service' : dept === 'bar' ? 'Bar & Lounge' : 'Restaurant'} QR Cards (${res.cards.length})`;
      setBulkCards({ title, cards: res.cards });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare bulk QR print sheet.');
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#E3DFD6] pb-4">
        <div>
          <h2 className="font-display text-3xl font-semibold text-[#141413]">
            QR Routing Engine ({routes.length} Unique Routes)
          </h2>
          <p className="text-sm text-[#5A564E] mt-1">
            Each table and room resolves directly to its own backend-validated destination URL. Deactivating a route blocks new orders while keeping historical records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F2EFE9]">
            {(
              [
                { id: 'ALL', label: `All (${counts.all})` },
                { id: 'restaurant', label: `Restaurant (${counts.restaurant})` },
                { id: 'bar', label: `Bar (${counts.bar})` },
                { id: 'room', label: `Room (${counts.room})` },
              ] as const
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setFilterDept(d.id)}
                className={`h-8 px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  filterDept === d.id ? 'bg-white text-[#141413]' : 'text-[#5A564E] hover:text-[#141413]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => void openBulkPrint(filterDept === 'ALL' ? 'all' : filterDept)}
            className="h-10 px-4 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            {bulkBusy
              ? 'Generating…'
              : filterDept === 'ALL'
                ? 'Bulk Print All (15)'
                : `Bulk Print ${filterDept === 'room' ? 'Room' : filterDept === 'bar' ? 'Bar' : 'Restaurant'} (5)`}
          </button>
        </div>
      </div>

      {/* Base URL verification banner */}
      <div
        className={`border px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
          isProductionHttps
            ? 'bg-[#F3F8F5] border-[#CBE0D3] text-[#15613B]'
            : 'bg-[#FBF6EE] border-[#E3D0AF] text-[#8E5B0E]'
        }`}
      >
        <div className="inline-flex items-center gap-2">
          {isProductionHttps ? (
            <ShieldCheck className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>
            Active QR Base URL: <strong className="font-mono break-all">{publicBaseUrl || window.location.origin}</strong>
            {baseUrlSource ? ` (source: ${baseUrlSource})` : ''}
          </span>
        </div>
        <span className="text-[11px] font-medium shrink-0">
          {isProductionHttps
            ? 'HTTPS Ready — Confirm domain before printing'
            : 'Set TAREX_PUBLIC_BASE_URL to your live HTTPS domain before printing cards'}
        </span>
      </div>

      {error && <p className="text-sm text-[#A41E1E]">{error}</p>}

      <div className="bg-white border border-[#E3DFD6] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E3DFD6] bg-[#FAFAF8] text-[#6B665D]">
              <th className="py-3 px-4 font-medium">Identifier</th>
              <th className="py-3 px-4 font-medium">Assigned Location</th>
              <th className="py-3 px-4 font-medium">Destination URL</th>
              <th className="py-3 px-4 font-medium">Target Menu</th>
              <th className="py-3 px-4 font-medium text-right">Scans</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECE9E2]">
            {visible.map((route) => {
              const targetMenu =
                route.customMenuDepartment ??
                (route.department === 'bar'
                  ? 'BAR'
                  : route.department === 'room'
                    ? 'ROOM_SERVICE'
                    : 'RESTAURANT');
              const status = route.configStatus ?? (route.isActive ? 'ACTIVE' : 'DEACTIVATED');
              const statusLabelText =
                status === 'INVALID_CONFIG'
                  ? 'INVALID CONFIGURATION'
                  : status === 'DEACTIVATED'
                    ? 'DEACTIVATED'
                    : 'ACTIVE';
              const statusClass =
                status === 'ACTIVE'
                  ? 'text-[#15613B] bg-[#F3F8F5] border-[#CBE0D3]'
                  : status === 'DEACTIVATED'
                    ? 'text-[#A41E1E] bg-[#FCF2F2] border-[#E9CACA]'
                    : 'text-[#8E5B0E] bg-[#FBF6EE] border-[#E3D0AF]';
              const fullUrl = route.fullUrl || `${window.location.origin}${route.destinationPath}`;

              return (
                <tr key={route.id} className="hover:bg-[#FAFAF8]">
                  <td className="py-3 px-4 font-mono font-medium text-[#141413] whitespace-nowrap">
                    {route.code}
                  </td>
                  <td className="py-3 px-4 text-[#141413] font-medium whitespace-nowrap">
                    {canEdit && route.department === 'room' && rooms.length > 0 ? (
                      <select
                        value={route.roomId || ''}
                        disabled={busyId === route.id}
                        aria-label={`Assign room for ${route.code}`}
                        onChange={(e) => void reassignRoom(route, e.target.value)}
                        className="h-8 px-2 border border-[#D8D3C9] bg-white text-xs font-medium"
                      >
                        {!route.roomId && <option value="">Select room…</option>}
                        {rooms.map((rm) => (
                          <option key={rm.id} value={rm.id}>
                            Room {rm.roomNumber}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span>{route.targetLabel}</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1.5 max-w-[260px]">
                      <span
                        title={fullUrl}
                        className="font-mono text-[#5A564E] truncate block text-[11px]"
                      >
                        {fullUrl}
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyUrl(route)}
                        title="Copy destination URL"
                        aria-label={`Copy URL for ${route.code}`}
                        className="p-1 text-[#6B665D] hover:text-[#141413] shrink-0"
                      >
                        {copiedId === route.id ? (
                          <Check className="w-3.5 h-3.5 text-[#15613B]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {canEdit ? (
                      <select
                        value={targetMenu}
                        disabled={busyId === route.id}
                        onChange={(e) => void updateDestinationMenu(route, e.target.value as DepartmentKey)}
                        aria-label={`Target menu for ${route.code}`}
                        className="h-8 px-2 border border-[#D8D3C9] bg-white text-xs"
                      >
                        <option value="RESTAURANT">Restaurant</option>
                        <option value="BAR">Bar</option>
                        <option value="ROOM_SERVICE">Room Service</option>
                      </select>
                    ) : (
                      <span>{departmentLabel(targetMenu)}</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#4A463F]">
                    {route.scanCount}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className={`inline-block px-2 py-0.5 border text-[10px] font-semibold tracking-wide ${statusClass}`}>
                      {statusLabelText}
                    </span>
                    {route.configIssue && (
                      <p className="text-[10px] text-[#8E5B0E] mt-1 max-w-[180px] whitespace-normal">
                        {route.configIssue}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPreviewRoute(route.destinationPath)}
                        className="h-8 px-2.5 border border-[#D8D3C9] text-[#141413] hover:border-[#141413] inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> Preview
                      </button>
                      <button
                        type="button"
                        disabled={busyId === route.id}
                        onClick={() => void openPrintQR(route)}
                        className="h-8 px-2.5 border border-[#D8D3C9] text-[#141413] hover:border-[#B87B1E] inline-flex items-center gap-1"
                      >
                        <QrCode className="w-3 h-3" /> Card
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuditRoute(route)}
                        title="View audit history"
                        aria-label={`View audit history for ${route.code}`}
                        className="h-8 px-2 border border-[#D8D3C9] text-[#5A564E] hover:text-[#141413] inline-flex items-center"
                      >
                        <History className="w-3 h-3" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={busyId === route.id}
                          onClick={() => void toggleActive(route)}
                          className={`h-8 px-2.5 font-medium ${
                            route.isActive
                              ? 'border border-[#E9CACA] text-[#A41E1E] hover:bg-[#FCF2F2]'
                              : 'bg-[#15613B] text-white hover:bg-[#104d2f]'
                          }`}
                        >
                          {route.isActive ? 'Deactivate' : 'Activate'}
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

      {/* Individual Branded Printable QR Modal */}
      {printPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#141413] max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between no-print">
              <span className="text-xs font-medium text-[#6B665D]">
                Confirm Department &amp; Destination Before Printing
              </span>
              <button
                type="button"
                onClick={() => setPrintPreview(null)}
                aria-label="Close QR preview"
                className="p-1 hover:bg-[#F4F2EE]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-[11px] bg-[#FAFAF8] border border-[#E3DFD6] p-2.5 text-[#4A463F] no-print space-y-0.5">
              <p><strong>Department:</strong> {departmentLabel(printPreview.menuDepartment)}</p>
              <p><strong>Location:</strong> {printPreview.targetLabel}</p>
              <p className="break-all"><strong>Domain Check:</strong> {printPreview.isProductionHttps ? 'HTTPS URL' : 'Warning: non-HTTPS dev/local URL'}</p>
            </div>

            <BrandedPrintableCard card={printPreview} />

            <div className="flex gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 h-10 bg-[#141413] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#B87B1E]"
              >
                <Printer className="w-3.5 h-3.5" /> Print Card
              </button>
              <a
                href={printPreview.dataUrl}
                download={`${printPreview.code}.png`}
                className="flex-1 h-10 border border-[#D8D3C9] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#141413]"
              >
                <Download className="w-3.5 h-3.5" /> PNG
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Printable QR Sheet Modal */}
      {bulkCards && (
        <div className="fixed inset-0 z-50 bg-black/70 overflow-y-auto p-4 sm:p-8">
          <div className="max-w-5xl mx-auto bg-white border border-[#141413] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3DFD6] pb-4 no-print">
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#141413]">
                  {bulkCards.title}
                </h3>
                <p className="text-xs text-[#6B665D]">
                  Ready for high-contrast printing · Confirm active HTTPS domain before laminating for tables/rooms.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-10 px-4 bg-[#141413] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#B87B1E]"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Sheet
                </button>
                <button
                  type="button"
                  onClick={() => setBulkCards(null)}
                  className="h-10 px-3 border border-[#D8D3C9] text-xs font-semibold hover:border-[#141413]"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {bulkCards.cards.map((card) => (
                <BrandedPrintableCard key={card.code} card={card} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Route Audit History Drawer */}
      {auditRoute && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#141413] max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E3DFD6] pb-3">
              <div>
                <p className="font-mono text-xs text-[#8E5B0E]">{auditRoute.code}</p>
                <h3 className="font-display text-2xl font-semibold text-[#141413]">
                  {auditRoute.targetLabel} · History
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAuditRoute(null)}
                aria-label="Close audit history"
                className="p-1 hover:bg-[#F4F2EE]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#ECE9E2] text-xs">
              {(auditRoute.auditHistory || []).slice().reverse().map((ev, i) => (
                <div key={`${ev.timestamp}-${i}`} className="py-2.5 space-y-0.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-[#141413]">{ev.action}</span>
                    <span className="font-mono text-[10px] text-[#757066]">
                      {new Date(ev.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[#4A463F]">{ev.note}</p>
                  <p className="text-[10px] text-[#757066]">By {ev.actor}</p>
                </div>
              ))}
              {(!auditRoute.auditHistory || auditRoute.auditHistory.length === 0) && (
                <p className="py-6 text-center text-[#757066]">No history entries recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
