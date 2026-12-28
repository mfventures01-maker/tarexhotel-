/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { BedDouble, Home, MessageSquare, Utensils } from 'lucide-react';
import {
  TGHMonogram,
} from './components/BrandMark';
import { BranamaConcierge } from './components/guest/BranamaConcierge';
import { DepartmentMenuOrder } from './components/guest/DepartmentMenuOrder';
import { HotelBookingFlow } from './components/guest/HotelBookingFlow';
import { TarexHomePage, type QuickBookingQuery } from './components/guest/TarexHomePage';
import { OfflineNotice, PWAInstallButton } from './components/pwa/PWAInstallControls';
import { StaffAuthPanel } from './components/staff/StaffAuthPanel';
import { StaffDashboard } from './components/staff/StaffDashboard';
import { WhatsAppContactButton } from './components/WhatsAppButton';
import { api, getAuthToken, type PublicCategoryInfo } from './services/api';
import type {
  ConciergeAction,
  DepartmentKey,
  HotelConfig,
  PublicQRResolution,
  QRDepartmentKey,
  RoomCategoryKey,
  StaffAccountSummary,
} from './types/hospitality';

interface ParsedRoute {
  view: 'home' | 'stay' | 'restaurant' | 'bar' | 'room-service' | 'concierge' | 'staff' | 'qr';
  qrDept?: QRDepartmentKey;
  qrCode?: string;
}

function parseRoute(pathname: string): ParsedRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const qrMatch = clean.match(/^\/q\/(restaurant|bar|room)\/([A-Za-z0-9-]+)$/i);
  if (qrMatch) {
    return {
      view: 'qr',
      qrDept: qrMatch[1].toLowerCase() as QRDepartmentKey,
      qrCode: qrMatch[2].toUpperCase(),
    };
  }
  if (clean === '/stay') return { view: 'stay' };
  if (clean === '/restaurant') return { view: 'restaurant' };
  if (clean === '/bar') return { view: 'bar' };
  if (clean === '/room-service') return { view: 'room-service' };
  if (clean === '/concierge') return { view: 'concierge' };
  if (clean === '/staff') return { view: 'staff' };
  return { view: 'home' };
}

export default function App() {
  const [route, setRoute] = useState<ParsedRoute>(() => parseRoute(window.location.pathname));
  const [config, setConfig] = useState<HotelConfig | null>(null);
  const [categories, setCategories] = useState<PublicCategoryInfo[]>([]);
  const [qrDirectory, setQrDirectory] = useState<
    Array<{ code: string; department: QRDepartmentKey; targetLabel: string; destinationPath: string }>
  >([]);
  const [loadError, setLoadError] = useState('');

  const [preselectedCategory, setPreselectedCategory] = useState<RoomCategoryKey | null>(null);
  const [quickBookQuery, setQuickBookQuery] = useState<QuickBookingQuery | null>(null);

  // QR Resolution State
  const [qrResolution, setQrResolution] = useState<PublicQRResolution | null>(null);
  const [qrBlockedError, setQrBlockedError] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  // Staff Session (in-memory Bearer token only)
  const [staffUser, setStaffUser] = useState<StaffAccountSummary | null>(null);

  const navigate = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(parseRoute(path));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const fetchPublicConfig = useCallback(async () => {
    try {
      const res = await api.getPublicConfig();
      setConfig(res.config);
      setCategories(res.categories);
      setQrDirectory(res.qrDirectory);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load hotel configuration.');
    }
  }, []);

  useEffect(() => {
    void fetchPublicConfig();
  }, [fetchPublicConfig]);

  // Verify existing in-memory session when entering staff desk
  useEffect(() => {
    if (route.view !== 'staff' || !getAuthToken() || staffUser) return;
    api
      .me()
      .then((res) => setStaffUser(res.user))
      .catch(() => setStaffUser(null));
  }, [route.view, staffUser]);

  // Resolve QR destination from server
  useEffect(() => {
    if (route.view !== 'qr' || !route.qrDept || !route.qrCode) {
      setQrResolution(null);
      setQrBlockedError(null);
      return;
    }
    setQrLoading(true);
    setQrResolution(null);
    setQrBlockedError(null);
    api
      .resolveQR(route.qrDept, route.qrCode)
      .then((res) => setQrResolution(res.resolution))
      .catch((err) => {
        setQrBlockedError(
          err instanceof Error
            ? err.message
            : 'This QR code is not active or could not be found.',
        );
      })
      .finally(() => setQrLoading(false));
  }, [route.view, route.qrDept, route.qrCode]);

  const handleConciergeAction = useCallback(
    (action: ConciergeAction) => {
      if (action.type === 'OPEN_BOOKING') {
        setPreselectedCategory(action.categoryKey ?? null);
        navigate('/stay');
      } else if (action.type === 'OPEN_MENU') {
        if (action.department === 'BAR') navigate('/bar');
        else if (action.department === 'ROOM_SERVICE') navigate('/room-service');
        else navigate('/restaurant');
      } else if (action.type === 'OPEN_RECEPTION') {
        navigate('/stay');
      } else if (action.type === 'OPEN_TRACKER') {
        navigate('/stay');
      } else if (action.type === 'OPEN_WHATSAPP') {
        // Rendered directly as a safe external <a> link in BranamaConcierge (no window.open)
        return;
      } else if (action.qrPath) {
        navigate(action.qrPath);
      }
    },
    [navigate],
  );

  // Staff View
  if (route.view === 'staff') {
    if (!staffUser) {
      return (
        <StaffAuthPanel
          onAuthenticated={(u) => setStaffUser(u)}
          onBackToGuest={() => {
            void fetchPublicConfig();
            navigate('/');
          }}
        />
      );
    }
    return (
      <StaffDashboard
        user={staffUser}
        onSignedOut={() => setStaffUser(null)}
        onNavigateGuest={(path) => {
          void fetchPublicConfig();
          navigate(path);
        }}
      />
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAFAF8] text-center">
        <div className="max-w-md space-y-4">
          <TGHMonogram size={44} variant="dark" />
          <h1 className="font-display text-3xl font-semibold text-[#141413]">
            Tarex Grand Hotel Ltd
          </h1>
          <p className="text-sm text-[#A41E1E]">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchPublicConfig()}
            className="h-11 px-6 bg-[#141413] text-white text-xs font-semibold"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAF8]">
        <div className="flex flex-col items-center gap-3">
          <TGHMonogram size={44} variant="dark" />
          <p className="text-xs text-[#6B665D]">Loading Tarex Grand Hotel…</p>
        </div>
      </div>
    );
  }

  const activeDepartment: DepartmentKey | null =
    route.view === 'restaurant'
      ? 'RESTAURANT'
      : route.view === 'bar'
        ? 'BAR'
        : route.view === 'room-service'
          ? 'ROOM_SERVICE'
          : route.view === 'qr' && qrResolution
            ? qrResolution.menuDepartment
            : null;

  const isHome = route.view === 'home';

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF8] text-[#141413] pb-14 md:pb-0 overflow-x-hidden">
      <OfflineNotice />

      {/* Top Bar — Deep obsidian luxury header (translucent over hero on homepage) */}
      <header
        className={`${
          isHome
            ? 'fixed top-0 left-0 right-0 bg-[#121211]/80 backdrop-blur-md border-b border-white/10 text-white'
            : 'sticky top-0 bg-[#121211] border-b border-white/10 text-white'
        } z-40 h-16 px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-4 sm:gap-8`}
      >
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left"
        >
          <TGHMonogram size={30} variant="gold" />
          <span className="flex flex-col leading-none">
            <span className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-white">
              Tarex Grand Hotel
            </span>
            <span className="hidden sm:block text-[9px] tracking-[0.22em] uppercase text-[#E5A93C] mt-0.5">
              Patani · Delta State
            </span>
          </span>
        </button>

        <nav className="hidden md:flex items-center gap-7 text-xs tracking-[0.06em] font-medium text-[#E5E2DC]">
          <button
            type="button"
            onClick={() => navigate('/stay')}
            className={`hover:text-[#E5A93C] transition-colors whitespace-nowrap shrink-0 ${
              route.view === 'stay' ? 'text-[#E5A93C] underline underline-offset-8' : ''
            }`}
          >
            Rooms &amp; Stay
          </button>
          <button
            type="button"
            onClick={() => navigate('/restaurant')}
            className={`hover:text-[#E5A93C] transition-colors whitespace-nowrap shrink-0 ${
              route.view === 'restaurant' ? 'text-[#E5A93C] underline underline-offset-8' : ''
            }`}
          >
            Restaurant
          </button>
          <button
            type="button"
            onClick={() => navigate('/bar')}
            className={`hover:text-[#E5A93C] transition-colors whitespace-nowrap shrink-0 ${
              route.view === 'bar' ? 'text-[#E5A93C] underline underline-offset-8' : ''
            }`}
          >
            Bar
          </button>
          <button
            type="button"
            onClick={() => navigate('/concierge')}
            className={`hover:text-[#E5A93C] transition-colors whitespace-nowrap shrink-0 ${
              route.view === 'concierge' ? 'text-[#E5A93C] underline underline-offset-8' : ''
            }`}
          >
            Concierge
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/staff')}
            className="hidden sm:inline-flex items-center text-[11px] font-medium text-[#D6D2C9] hover:text-white whitespace-nowrap"
          >
            Staff Login
          </button>
          <button
            type="button"
            onClick={() => navigate('/stay')}
            className="h-10 px-4 sm:px-5 bg-[#E5A93C] text-[#121211] text-[11px] tracking-[0.08em] uppercase font-semibold hover:bg-[#f0bc5c] transition-colors whitespace-nowrap shrink-0"
          >
            Book Your Stay
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {route.view === 'home' && (
          <TarexHomePage
            config={config}
            categories={categories}
            qrDirectory={qrDirectory}
            onNavigate={navigate}
            onQuickBook={(query) => {
              setQuickBookQuery(query);
              setPreselectedCategory(query.categoryKey);
              navigate('/stay');
            }}
          />
        )}

        {route.view === 'stay' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14">
            <HotelBookingFlow
              config={config}
              preselectedCategory={preselectedCategory}
              initialCheckInDate={quickBookQuery?.checkInDate}
              initialCheckOutDate={quickBookQuery?.checkOutDate}
              initialGuests={quickBookQuery?.guests}
            />
          </div>
        )}

        {route.view === 'qr' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14">
            {qrLoading ? (
              <p className="text-sm text-[#6B665D] py-12">Resolving QR destination…</p>
            ) : qrBlockedError ? (
              <div className="max-w-lg mx-auto bg-white border border-[#E9CACA] p-8 text-center space-y-4">
                <TGHMonogram size={40} variant="dark" />
                <h1 className="font-display text-3xl font-semibold text-[#A41E1E]">
                  QR Route Unavailable
                </h1>
                <p className="text-sm text-[#4A463F]">{qrBlockedError}</p>
                <p className="text-xs text-[#6B665D]">
                  Code: <span className="font-mono">{route.qrCode}</span> · Please contact reception or ask a staff member for assistance.
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <WhatsAppContactButton
                    config={config}
                    context="QR"
                    locationLabel={route.qrCode}
                    label="WhatsApp Reception (Demo)"
                    variant="green"
                  />
                  <button
                    type="button"
                    onClick={() => navigate('/')}
                    className="h-10 px-5 bg-[#141413] text-white text-xs font-semibold"
                  >
                    Return Home
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/staff')}
                    className="h-10 px-5 border border-[#D8D3C9] text-xs font-semibold"
                  >
                    Manage QR Routes
                  </button>
                </div>
              </div>
            ) : qrResolution ? (
              <DepartmentMenuOrder
                department={qrResolution.menuDepartment}
                config={config}
                qrCode={qrResolution.code}
                locationLabel={qrResolution.targetLabel}
              />
            ) : null}
          </div>
        )}

        {(route.view === 'restaurant' || route.view === 'bar' || route.view === 'room-service') &&
          activeDepartment && (
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14">
              <div className="mb-6 flex items-center gap-2 border-b border-[#E3DFD6] pb-3">
                {(
                  [
                    { label: 'Restaurant', path: '/restaurant', view: 'restaurant' },
                    { label: 'Bar', path: '/bar', view: 'bar' },
                    { label: 'Room Service', path: '/room-service', view: 'room-service' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.view}
                    type="button"
                    onClick={() => navigate(t.path)}
                    className={`h-9 px-4 text-xs font-semibold whitespace-nowrap ${
                      route.view === t.view
                        ? 'bg-[#141413] text-white'
                        : 'text-[#5A564E] hover:text-[#141413]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <DepartmentMenuOrder department={activeDepartment} config={config} />
            </div>
          )}

        {route.view === 'concierge' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14">
            <BranamaConcierge
              config={config}
              context={
                route.qrCode
                  ? `QR ${route.qrDept?.toUpperCase()}`
                  : 'Hotel Lobby & General Guest'
              }
              locationLabel={qrResolution?.targetLabel}
              onAction={handleConciergeAction}
            />
          </div>
        )}
      </main>

      {/* Rich Obsidian Editorial Footer */}
      <footer className="surface-obsidian-marble text-[#D6D2C9] px-4 sm:px-6 lg:px-10 pt-14 pb-10">
        <div className="max-w-7xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 pb-10 border-b border-white/10">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <TGHMonogram size={32} variant="gold" />
              <div>
                <p className="font-display text-2xl font-semibold text-white leading-none">
                  Tarex Grand Hotel
                </p>
                <p className="text-[10px] tracking-[0.2em] uppercase text-[#E5A93C] mt-1">
                  Patani · Delta State
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[#B8B2A6]">
              A luxurious and elegant choice along the East–West Road gateway in Patani, Delta State, Nigeria.
            </p>
            <div className="pt-1">
              <PWAInstallButton variant="hero" />
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="text-[10px] tracking-[0.18em] uppercase text-[#E5A93C] font-semibold">
              Stay &amp; Dining
            </p>
            <ul className="space-y-2">
              <li><button type="button" onClick={() => navigate('/stay')} className="hover:text-white">Rooms &amp; Reservations</button></li>
              <li><button type="button" onClick={() => navigate('/restaurant')} className="hover:text-white">Restaurant Walkway</button></li>
              <li><button type="button" onClick={() => navigate('/bar')} className="hover:text-white">Bar &amp; Lounge</button></li>
              <li><button type="button" onClick={() => navigate('/room-service')} className="hover:text-white">In-Room Dining</button></li>
            </ul>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="text-[10px] tracking-[0.18em] uppercase text-[#E5A93C] font-semibold">
              House Essentials
            </p>
            <ul className="space-y-2 text-[#B8B2A6]">
              <li>Check-in: {config.checkInTime}</li>
              <li>Check-out: {config.checkOutTime}</li>
              <li>16 Rooms · 4 Categories</li>
              <li>Valid ID required on arrival</li>
            </ul>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="text-[10px] tracking-[0.18em] uppercase text-[#E5A93C] font-semibold">
              Guest &amp; Staff Desk
            </p>
            <ul className="space-y-2">
              <li><button type="button" onClick={() => navigate('/concierge')} className="hover:text-white">Guest Concierge</button></li>
              <li><button type="button" onClick={() => navigate('/staff')} className="hover:text-white">Staff Operations Login</button></li>
              <li className="pt-1.5">
                <WhatsAppContactButton
                  config={config}
                  context="GENERAL"
                  variant="dark"
                  label={`WhatsApp: ${config.whatsappNumber} (Demo)`}
                />
              </li>
              <li className="text-[#8E887C] pt-1">Demo Backend · Local JSON Store</li>
            </ul>
          </div>
        </div>
        <div className="max-w-7xl mx-auto pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#8E887C]">
          <span>© 2026 Tarex Grand Hotel Ltd · Patani, Delta State, Nigeria</span>
          <span>Powered by Branama AI Hospitality Demo</span>
        </div>
      </footer>

      {/* Mobile Thumb-Zone Bottom Nav (56px compact, strictly under 15% cap with top bar) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-[#E3DFD6] grid grid-cols-4 items-center pb-safe"
      >
        {(
          [
            { id: 'home', label: 'Home', path: '/', icon: Home },
            { id: 'stay', label: 'Book', path: '/stay', icon: BedDouble },
            { id: 'restaurant', label: 'Order', path: '/restaurant', icon: Utensils },
            { id: 'concierge', label: 'Concierge', path: '/concierge', icon: MessageSquare },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active =
            route.view === item.id ||
            (item.id === 'restaurant' &&
              (route.view === 'bar' || route.view === 'room-service' || route.view === 'qr'));
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.path)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-[#8E5B0E]' : 'text-[#5A564E]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
