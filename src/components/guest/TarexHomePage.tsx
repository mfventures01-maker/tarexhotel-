import { useRef, useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MapPin,
  QrCode,
  ShieldCheck,
  Smartphone,
  Utensils,
} from 'lucide-react';
import type { PublicCategoryInfo } from '../../services/api';
import type { HotelConfig, QRDepartmentKey, RoomCategoryKey } from '../../types/hospitality';
import { addDaysInputDate, formatNgn, todayInputDate } from '../../utils/format';
import {
  RoomCategoryPlate,
  TAREX_ROOM_SHOWCASE_IMAGES,
  TAREX_SIGNAGE_PHOTO,
  TAREX_TARIFF_PHOTO,
  TGHMonogram,
} from '../BrandMark';
import { PWAInstallButton } from '../pwa/PWAInstallControls';
import { WhatsAppContactButton } from '../WhatsAppButton';

export interface QuickBookingQuery {
  checkInDate: string;
  checkOutDate: string;
  guests: number;
  categoryKey: RoomCategoryKey | null;
}

const PATANI_EXPERIENCES = [
  {
    id: 'forcados',
    tag: 'Waterways & Gateway',
    title: 'Forcados River Corridor',
    desc: 'Positioned in Patani along the East–West Road—linking Warri, Ughelli, Bomadi, and Yenagoa with calm, river-breeze hospitality.',
    image: TAREX_ROOM_SHOWCASE_IMAGES.EXECUTIVE_DELUXE,
    actionLabel: 'Check Rooms',
    path: '/stay',
  },
  {
    id: 'dining',
    tag: 'Delta Kitchen',
    title: 'Banga, Starch & Grills',
    desc: 'Savour smoky Jollof, spiced goat meat pepper soup, charcoal-grilled catfish, and rich Delta-style classics prepared fresh.',
    image: '/src/assets/images/tarex_restaurant_jollof_1798467668608.jpg',
    actionLabel: 'Explore Menu',
    path: '/restaurant',
  },
  {
    id: 'bar',
    tag: 'Chilled Lounge',
    title: 'Amber Gold Bar & Sips',
    desc: 'Unwind after the journey with signature Chapman, Patani Sunset mocktails, frosted lagers, and cellar wines ordered via QR.',
    image: '/src/assets/images/tarex_bar_chapman_1798467667703.jpg',
    actionLabel: 'View Bar Menu',
    path: '/bar',
  },
  {
    id: 'suites',
    tag: 'Quiet Retreat',
    title: 'Suites Built for Rest',
    desc: 'Four distinct room tiers crafted for visiting engineers, business travellers, homecoming families, and weekend escapes.',
    image: TAREX_ROOM_SHOWCASE_IMAGES.STUDIO,
    actionLabel: 'View Suites',
    path: '/stay',
  },
  {
    id: 'room-service',
    tag: 'In-Room Dining',
    title: 'Direct QR Room Service',
    desc: 'Skip the phone queue. Scan the code inside your room for breakfast trays, club sandwiches, yam & egg sauce, or drinks.',
    image: TAREX_ROOM_SHOWCASE_IMAGES.DELUXE,
    actionLabel: 'Order In-Room',
    path: '/room-service',
  },
];

const REASONS = [
  {
    num: '01 / 08',
    title: 'Authentic Delta & Nigerian Dining',
    desc: 'Enjoy comforting Jollof plates, Banga soup & starch, pepper soup, and grilled catfish straight from our kitchen to your table.',
    image: '/src/assets/images/tarex_restaurant_jollof_1798467668608.jpg',
    actionLabel: 'View Restaurant',
    path: '/restaurant',
  },
  {
    num: '02 / 08',
    title: 'Signature Bar & Evening Lounge',
    desc: 'Where business catch-ups unwind and weekend gatherings glow—from house-mixed Chapman to ice-cold lagers and wines.',
    image: '/src/assets/images/tarex_bar_chapman_1798467667703.jpg',
    actionLabel: 'View Bar',
    path: '/bar',
  },
  {
    num: '03 / 08',
    title: 'Sixteen Calm, Airy Rooms',
    desc: 'Choose Standard, Deluxe, Executive Deluxe, or Studio accommodation—with live availability and transparent NGN tariffs.',
    image: TAREX_ROOM_SHOWCASE_IMAGES.STANDARD,
    actionLabel: 'Browse Rooms',
    path: '/stay',
  },
  {
    num: '04 / 08',
    title: 'Instant QR Table & Room Ordering',
    desc: 'Every table and room has its own unique QR code—scan, browse the menu, place your order, and track preparation live.',
    image: TAREX_ROOM_SHOWCASE_IMAGES.DELUXE,
    actionLabel: 'Try QR Demo',
    path: '#qr-simulator',
  },
  {
    num: '05 / 08',
    title: 'Gateway to Patani & the Niger Delta',
    desc: 'An effortless stopover for travellers connecting Delta and Bayelsa—minutes from Patani town and the Forcados River crossing.',
    image: TAREX_ROOM_SHOWCASE_IMAGES.EXECUTIVE_DELUXE,
    actionLabel: 'Plan Your Stay',
    path: '/stay',
  },
  {
    num: '06 / 08',
    title: 'Executive Studio Comfort',
    desc: 'Open-plan living, generous seating, and priority service tailored for longer assignments, corporate guests, and celebrations.',
    image: TAREX_ROOM_SHOWCASE_IMAGES.STUDIO,
    actionLabel: 'Book Studio',
    path: '/stay',
  },
  {
    num: '07 / 08',
    title: 'Verified Front-Desk Payments',
    desc: 'No guesswork. Every transfer reference, POS slip, or cash settlement is deliberately checked by authorised hotel staff.',
    image: TAREX_TARIFF_PHOTO,
    actionLabel: 'See Policies',
    path: '#house-policies',
  },
  {
    num: '08 / 08',
    title: 'Installable Mobile Experience',
    desc: 'Add Tarex Grand Hotel straight to your iPhone or Android home screen—no app store download, lightning fast on mobile networks.',
    image: TAREX_SIGNAGE_PHOTO,
    actionLabel: 'Install App',
    path: '#direct-perks',
  },
];

const PATANI_FAQS = [
  {
    q: 'Where is Tarex Grand Hotel Ltd located in Delta State?',
    a: 'We are located in Patani, Delta State, Nigeria—conveniently positioned along the East–West Road corridor serving guests travelling between Warri, Ughelli, Bomadi, Kaiama, Yenagoa, and Port Harcourt.',
  },
  {
    q: 'What room categories and nightly rates are available?',
    a: 'Tarex Grand Hotel features 16 rooms across four categories: Standard Room, Deluxe Room, Executive Deluxe, and Studio Room. Live nightly rates pull directly from management control and are displayed in Nigerian Naira (₦) across the homepage and booking page.',
  },
  {
    q: 'What are check-in, check-out, and ID requirements?',
    a: 'Check-in time is 2:00 PM and check-out time is 12:00 Noon. Late check-out attracts an extra charge. Guests must present a valid ID card at arrival and complete payment prior to check-in. Please note there is no refund after check-in.',
  },
  {
    q: 'How do I order food, drinks, or room service during my stay?',
    a: 'Simply scan the QR code at your restaurant table, bar table, or inside your guest room—or tap Restaurant, Bar, or Room Service right from this app. Your order routes straight to the right department and updates live every few seconds.',
  },
  {
    q: 'Are bank transfers confirmed automatically?',
    a: 'No. For guest and hotel security, submitting a transfer or POS reference marks your payment as pending review. An authorised Front Office or cashier staff member verifies the payment before check-in or settlement.',
  },
  {
    q: 'Does the Tarex Grand Hotel app work on iPhone and Android?',
    a: 'Yes. Tap "Install App" (or Share → Add to Home Screen in Safari on iPhone, or Chrome menu → Install app on Android) for a full-screen mobile app experience. Live room availability and order submission always require an active internet connection.',
  },
];

function formatShortDate(iso: string): string {
  try {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  } catch {
    return iso;
  }
}

export function TarexHomePage({
  config,
  categories,
  qrDirectory,
  onNavigate,
  onQuickBook,
}: {
  config: HotelConfig;
  categories: PublicCategoryInfo[];
  qrDirectory: Array<{ code: string; department: QRDepartmentKey; targetLabel: string; destinationPath: string }>;
  onNavigate: (path: string) => void;
  onQuickBook: (query: QuickBookingQuery) => void;
}) {
  const [checkInDate, setCheckInDate] = useState(() => todayInputDate());
  const [checkOutDate, setCheckOutDate] = useState(() => addDaysInputDate(todayInputDate(), 1));
  const [guests, setGuests] = useState(2);
  const [selectedTier, setSelectedTier] = useState<'' | RoomCategoryKey>('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const expScrollRef = useRef<HTMLDivElement | null>(null);
  const reasonsScrollRef = useRef<HTMLDivElement | null>(null);

  function scrollRail(ref: React.RefObject<HTMLDivElement | null>, dir: -1 | 1) {
    if (!ref.current) return;
    ref.current.scrollBy({ left: dir * Math.max(280, ref.current.clientWidth * 0.72), behavior: 'smooth' });
  }

  function handleScrollOrNavigate(target: string) {
    if (target.startsWith('#')) {
      const el = document.querySelector(target);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    onNavigate(target);
  }

  function handleBookingSubmit(e: React.FormEvent) {
    e.preventDefault();
    onQuickBook({
      checkInDate,
      checkOutDate,
      guests,
      categoryKey: selectedTier || null,
    });
  }

  return (
    <div className="bg-[#FAFAF8] text-[#141413]">
      {/* 1. FULL-BLEED CINEMATIC HOSPITALITY HERO + FLOATING BOOKING BAR */}
      <section className="relative bg-[#121211]">
        <div className="relative min-h-[78vh] lg:min-h-[84vh] w-full flex flex-col justify-center items-center overflow-hidden">
          <img
            src={TAREX_ROOM_SHOWCASE_IMAGES.STUDIO}
            alt="Luxury Studio Suite interior at Tarex Grand Hotel Ltd, Patani, Delta State"
            className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01]"
          />
          {/* Rich obsidian editorial vignette for crisp legibility */}
          <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/45 to-black/75" />

          <div className="relative z-10 max-w-4xl mx-auto px-5 sm:px-8 pt-24 pb-28 sm:pb-32 text-center space-y-5">
            <p className="inline-flex items-center gap-2 text-[11px] sm:text-xs tracking-[0.22em] uppercase text-[#E5A93C] font-medium">
              <MapPin className="w-3.5 h-3.5" />
              Patani · Delta State · Nigeria
            </p>
            <h1 className="font-display text-5xl sm:text-6xl lg:text-[76px] font-medium leading-[1.02] tracking-tight text-white">
              A Luxurious &amp; Elegant Choice
            </h1>
            <p className="text-sm sm:text-base text-[#E7E3DA] max-w-xl mx-auto leading-relaxed font-normal">
              Sixteen serene rooms, authentic Delta dining, evening bar lounge, and effortless QR room service along the Forcados River corridor.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('/restaurant')}
                className="h-11 px-6 bg-white/10 backdrop-blur-sm border border-white/35 text-white text-xs font-semibold hover:border-[#E5A93C] hover:text-[#E5A93C] transition-colors whitespace-nowrap"
              >
                Explore Dining &amp; Bar
              </button>
              <PWAInstallButton variant="hero" />
            </div>
          </div>
        </div>

        {/* Integrated White Floating Horizontal Booking Bar (overlapping hero base) */}
        <div className="relative z-20 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 -mt-14 sm:-mt-12">
          <form
            onSubmit={handleBookingSubmit}
            className="bg-white border border-[#E3DFD6] shadow-[0_18px_50px_-20px_rgba(18,18,17,0.35)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 items-stretch divide-y sm:divide-y-0 sm:divide-x divide-[#ECE9E2]"
          >
            {/* Destination */}
            <div className="lg:col-span-2 p-4 sm:p-5 flex flex-col justify-center">
              <span className="text-[10px] tracking-[0.14em] uppercase font-semibold text-[#6B665D]">
                Destination
              </span>
              <p className="text-sm font-semibold text-[#141413] mt-1 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#B87B1E] shrink-0" />
                Patani, Delta
              </p>
            </div>

            {/* Dates */}
            <div className="lg:col-span-4 p-4 sm:p-5 flex flex-col justify-center">
              <span className="text-[10px] tracking-[0.14em] uppercase font-semibold text-[#6B665D] inline-flex items-center gap-1">
                <Calendar className="w-3 h-3 text-[#B87B1E]" />
                When are you staying?
              </span>
              <div className="mt-1 grid grid-cols-2 gap-2 items-center">
                <input
                  type="date"
                  value={checkInDate}
                  aria-label="Check-in date"
                  onChange={(e) => {
                    const nextIn = e.target.value;
                    setCheckInDate(nextIn);
                    if (nextIn >= checkOutDate) {
                      setCheckOutDate(addDaysInputDate(nextIn, 1));
                    }
                  }}
                  className="text-xs font-mono text-[#141413] bg-transparent border-b border-[#D8D3C9] pb-1 focus:border-[#B87B1E] outline-none w-full"
                />
                <input
                  type="date"
                  value={checkOutDate}
                  min={addDaysInputDate(checkInDate, 1)}
                  aria-label="Check-out date"
                  onChange={(e) => setCheckOutDate(e.target.value)}
                  className="text-xs font-mono text-[#141413] bg-transparent border-b border-[#D8D3C9] pb-1 focus:border-[#B87B1E] outline-none w-full"
                />
              </div>
              <span className="text-[10px] text-[#757066] mt-1">
                {formatShortDate(checkInDate)} — {formatShortDate(checkOutDate)}
              </span>
            </div>

            {/* Room Tier */}
            <div className="lg:col-span-2 p-4 sm:p-5 flex flex-col justify-center">
              <label
                htmlFor="hero-room-tier"
                className="text-[10px] tracking-[0.14em] uppercase font-semibold text-[#6B665D] inline-flex items-center gap-1"
              >
                <BedDouble className="w-3 h-3 text-[#B87B1E]" />
                Room Tier
              </label>
              <select
                id="hero-room-tier"
                value={selectedTier}
                onChange={(e) => setSelectedTier(e.target.value as '' | RoomCategoryKey)}
                className="mt-1 text-sm font-medium text-[#141413] bg-transparent outline-none cursor-pointer"
              >
                <option value="">All Rooms</option>
                {categories.map((cat) => (
                  <option key={cat.key} value={cat.key}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Guests */}
            <div className="lg:col-span-2 p-4 sm:p-5 flex flex-col justify-center">
              <label
                htmlFor="hero-guests"
                className="text-[10px] tracking-[0.14em] uppercase font-semibold text-[#6B665D]"
              >
                Guests
              </label>
              <select
                id="hero-guests"
                value={guests}
                onChange={(e) => setGuests(Number(e.target.value))}
                className="mt-1 text-sm font-medium text-[#141413] bg-transparent outline-none cursor-pointer"
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'Guest' : 'Guests'}
                  </option>
                ))}
              </select>
            </div>

            {/* CTA */}
            <button
              type="submit"
              className="lg:col-span-2 min-h-[60px] bg-[#121211] text-white text-[11px] tracking-[0.14em] uppercase font-semibold hover:bg-[#B87B1E] transition-colors px-4 py-4 whitespace-nowrap"
            >
              Book Your Room
            </button>
          </form>
        </div>
      </section>

      {/* 2. EXPLORE PATANI & DELTA STATE HIGHLIGHTS (Horizontal Showcase Rail) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-20 pb-14 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#8E5B0E] font-semibold">
              Heart of Patani · Delta State
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-semibold text-[#141413] leading-[1.05]">
              Pick Your Moment
            </h2>
            <p className="text-sm text-[#5A564E] max-w-lg">
              One river-town gateway. Four connected hospitality experiences. Authentic Niger Delta warmth.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => scrollRail(expScrollRef, -1)}
              aria-label="Scroll Patani experiences left"
              className="w-11 h-11 border border-[#D8D3C9] bg-white flex items-center justify-center hover:border-[#141413] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollRail(expScrollRef, 1)}
              aria-label="Scroll Patani experiences right"
              className="w-11 h-11 border border-[#D8D3C9] bg-white flex items-center justify-center hover:border-[#141413] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          ref={expScrollRef}
          className="flex gap-5 overflow-x-auto snap-x snap-mandatory pb-4 -mx-4 px-4 sm:mx-0 sm:px-0"
        >
          {PATANI_EXPERIENCES.map((item) => (
            <article
              key={item.id}
              className="group relative snap-start shrink-0 w-[82vw] sm:w-[340px] lg:w-[360px] h-[420px] overflow-hidden bg-[#1A1917] flex flex-col justify-end"
            >
              <img
                src={item.image}
                alt={item.title}
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
              <div className="relative z-10 p-6 text-white space-y-2.5">
                <p className="text-[10px] tracking-[0.18em] uppercase text-[#E5A93C] font-semibold">
                  {item.tag}
                </p>
                <h3 className="font-display text-3xl font-semibold leading-tight">{item.title}</h3>
                <p className="text-xs text-[#DFDBD2] leading-relaxed">{item.desc}</p>
                <button
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  className="pt-2 inline-flex items-center gap-1.5 text-[11px] tracking-[0.14em] uppercase font-semibold text-white hover:text-[#E5A93C] transition-colors"
                >
                  {item.actionLabel} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 3. LIVE ROOM CATEGORIES & TARIFF (Connected directly to backend rates) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-14 border-t border-[#E3DFD6] space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#8E5B0E] font-semibold">
              Front Office Tariff · Live Rates
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-semibold text-[#141413] mt-1">
              Sixteen Rooms, Four Categories
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/stay')}
            className="text-xs tracking-[0.12em] uppercase font-semibold text-[#141413] border-b border-[#141413] pb-1 hover:text-[#8E5B0E] hover:border-[#8E5B0E] self-start sm:self-auto whitespace-nowrap"
          >
            Check Date Availability
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {categories.map((cat) => (
            <article
              key={cat.key}
              className="group bg-white border border-[#E3DFD6] flex flex-col justify-between hover:border-[#B87B1E] transition-colors overflow-hidden"
            >
              <div>
                <RoomCategoryPlate
                  categoryKey={cat.key}
                  label={cat.name}
                  rateText={formatNgn(cat.nightlyRate)}
                  imageUrl={cat.imageUrl}
                  aspectClass="aspect-[4/3]"
                />
                <div className="p-5 pb-0 space-y-2">
                  <p className="text-xs text-[#6B665D]">
                    {cat.totalInCategory} rooms · {cat.availableToday} open tonight · Max {cat.maxGuests} guests
                  </p>
                  <p className="text-xs text-[#5A564E] leading-relaxed line-clamp-2">
                    {cat.description}
                  </p>
                </div>
              </div>
              <div className="p-5 pt-4">
                <button
                  type="button"
                  onClick={() =>
                    onQuickBook({
                      checkInDate,
                      checkOutDate,
                      guests,
                      categoryKey: cat.key,
                    })
                  }
                  className="h-11 w-full bg-[#121211] text-white text-[11px] tracking-[0.1em] uppercase font-semibold hover:bg-[#B87B1E] transition-colors"
                >
                  Book {cat.name}
                </button>
              </div>
            </article>
          ))}
        </div>
        <p className="text-[11px] text-[#6B665D]">
          Room category images are showcase photography for demo display and update live when edited by Management in the Staff Desk.
        </p>
      </section>

      {/* 4. REASONS TO STAY WITH US (Numbered 01/08 Editorial Carousel) */}
      <section className="surface-marble border-y border-[#E3DFD6] py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-[11px] tracking-[0.2em] uppercase text-[#8E5B0E] font-semibold">
                Why Guests Choose Tarex
              </p>
              <h2 className="font-display text-4xl sm:text-5xl font-semibold text-[#141413]">
                Reasons to Never Leave Us
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => scrollRail(reasonsScrollRef, -1)}
                aria-label="Previous reason"
                className="w-11 h-11 border border-[#D8D3C9] bg-white flex items-center justify-center hover:border-[#141413]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollRail(reasonsScrollRef, 1)}
                aria-label="Next reason"
                className="w-11 h-11 border border-[#D8D3C9] bg-white flex items-center justify-center hover:border-[#141413]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={reasonsScrollRef}
            className="flex gap-5 overflow-x-auto snap-x snap-mandatory pb-3 -mx-4 px-4 sm:mx-0 sm:px-0"
          >
            {REASONS.map((r) => (
              <article
                key={r.num}
                className="snap-start shrink-0 w-[82vw] sm:w-[320px] bg-white border border-[#E3DFD6] flex flex-col justify-between overflow-hidden"
              >
                <div>
                  <div className="relative aspect-[16/10] bg-[#1A1917] overflow-hidden">
                    <img
                      src={r.image}
                      alt={r.title}
                      loading="lazy"
                      className="w-full h-full object-cover object-center"
                    />
                    <span className="absolute top-3 left-3 bg-[#121211]/85 text-[#E5A93C] font-mono text-[10px] px-2.5 py-1 tracking-wider">
                      {r.num}
                    </span>
                  </div>
                  <div className="p-5 space-y-2">
                    <h3 className="font-display text-2xl font-semibold text-[#141413] leading-snug">
                      {r.title}
                    </h3>
                    <p className="text-xs text-[#5A564E] leading-relaxed">{r.desc}</p>
                  </div>
                </div>
                <div className="px-5 pb-5">
                  <button
                    type="button"
                    onClick={() => handleScrollOrNavigate(r.path)}
                    className="inline-flex items-center gap-1.5 text-[11px] tracking-[0.12em] uppercase font-semibold text-[#8E5B0E] hover:text-[#141413]"
                  >
                    {r.actionLabel} <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 5. THE TAREX DIRECT ADVANTAGE (Obsidian Luxury Perks Band) */}
      <section id="direct-perks" className="surface-obsidian-marble text-[#FAFAF8] py-16 lg:py-20 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 space-y-12">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-white/10 pb-8">
            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-2.5">
                <TGHMonogram size={32} variant="gold" />
                <span className="text-[11px] tracking-[0.22em] uppercase text-[#E5A93C] font-semibold">
                  The Tarex Direct Experience
                </span>
              </div>
              <h2 className="font-display text-4xl sm:text-5xl font-semibold text-white leading-[1.06]">
                Book Direct. Order Smarter. Feel at Home.
              </h2>
              <p className="text-sm text-[#D6D2C9] leading-relaxed">
                Every stay in Patani connects directly to our Front Office, Kitchen, Bar, and In-Room Dining—without middleman fees or waiting at the counter.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('/stay')}
                className="h-12 px-6 bg-[#E5A93C] text-[#121211] text-[11px] tracking-[0.12em] uppercase font-semibold hover:bg-[#f0bc5c] transition-colors"
              >
                Book Direct Now
              </button>
              <PWAInstallButton variant="hero" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="border border-white/15 bg-white/[0.03] p-6 space-y-3">
              <ShieldCheck className="w-6 h-6 text-[#E5A93C]" />
              <h3 className="font-display text-2xl font-semibold text-white">Verified Check-In</h3>
              <p className="text-xs text-[#CFCAC0] leading-relaxed">
                Pick your preferred available room number online, receive a reservation reference, and complete staff-verified payment smoothly.
              </p>
            </div>
            <div className="border border-white/15 bg-white/[0.03] p-6 space-y-3">
              <Utensils className="w-6 h-6 text-[#E5A93C]" />
              <h3 className="font-display text-2xl font-semibold text-white">Seamless QR Dining</h3>
              <p className="text-xs text-[#CFCAC0] leading-relaxed">
                Order from the Restaurant, Bar, or Room Service right from your seat—with live status updates from preparation to delivery.
              </p>
            </div>
            <div className="border border-white/15 bg-white/[0.03] p-6 space-y-3">
              <Smartphone className="w-6 h-6 text-[#E5A93C]" />
              <h3 className="font-display text-2xl font-semibold text-white">One Installable App</h3>
              <p className="text-xs text-[#CFCAC0] leading-relaxed">
                Save Tarex Grand Hotel straight to your iPhone or Android home screen for quick repeat bookings on your visits to Patani.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. WHO WE ARE — ABOUT TAREX GRAND HOTEL PATANI */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-6 space-y-5">
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#8E5B0E] font-semibold">
              About Us · Patani, Delta State
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-semibold text-[#141413] leading-[1.06]">
              Less waiting at the desk, more calm Delta hospitality.
            </h2>
            <p className="text-sm text-[#4A463F] leading-relaxed">
              Rooted in <strong>Patani</strong> along Delta State’s vital East–West Road gateway, <strong>Tarex Grand Hotel Ltd</strong> brings refined comfort, honest pricing, and effortless digital hospitality together for business travellers, engineers, visiting families, and homecoming weekends across the Niger Delta.
            </p>
            <p className="text-sm text-[#4A463F] leading-relaxed">
              Whether you are stopping over from Warri, Ughelli, Bomadi, or Bayelsa—or dining in for Banga soup and an evening Chapman—our four connected departments are ready to welcome you.
            </p>
            <div className="pt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/concierge')}
                className="h-11 px-6 bg-[#121211] text-white text-[11px] tracking-[0.12em] uppercase font-semibold hover:bg-[#B87B1E] transition-colors"
              >
                Ask Concierge
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/stay')}
                className="h-11 px-6 border border-[#D8D3C9] text-[#141413] text-[11px] tracking-[0.12em] uppercase font-semibold hover:border-[#141413] transition-colors"
              >
                Explore 16 Rooms
              </button>
              <WhatsAppContactButton
                config={config}
                context="GENERAL"
                label={`WhatsApp (${config.whatsappNumber} · Demo)`}
                className="h-11"
              />
            </div>
          </div>

          <div className="lg:col-span-6 grid grid-cols-12 gap-4 items-end">
            <div className="col-span-7 overflow-hidden border border-[#E3DFD6] bg-white">
              <img
                src={TAREX_ROOM_SHOWCASE_IMAGES.DELUXE}
                alt="Deluxe room comfort at Tarex Grand Hotel Ltd"
                loading="lazy"
                className="w-full aspect-[3/4] object-cover object-center"
              />
            </div>
            <div className="col-span-5 space-y-4">
              <div className="overflow-hidden border border-[#E3DFD6] bg-[#121211]">
                <img
                  src={TAREX_SIGNAGE_PHOTO}
                  alt="Tarex Grand Hotel Ltd illuminated TGH reception crest"
                  loading="lazy"
                  className="w-full aspect-[4/5] object-cover object-center"
                />
              </div>
              <p className="text-[11px] text-[#6B665D] leading-snug">
                Authentic Tarex Grand Hotel reception crest · Patani, Delta State.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. HOUSE POLICIES & OFFICIAL TARIFF SHEET */}
      <section id="house-policies" className="surface-marble border-y border-[#E3DFD6] py-16 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-4">
            <div className="border border-[#D8D3C9] bg-white p-2.5 max-w-sm">
              <img
                src={TAREX_TARIFF_PHOTO}
                alt="Official Tarex Grand Hotel Ltd Front Office Tariff sheet"
                loading="lazy"
                className="w-full h-auto object-cover"
              />
            </div>
          </div>
          <div className="lg:col-span-8 space-y-5">
            <div>
              <p className="text-[11px] tracking-[0.2em] uppercase text-[#8E5B0E] font-semibold">
                Official House Policies
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#141413] mt-1">
                Clear Terms Before You Arrive
              </h2>
            </div>
            <ul className="divide-y divide-[#DDD8CE] border-y border-[#DDD8CE] text-sm text-[#3A3731]">
              {config.policies.map((policy) => (
                <li key={policy} className="py-3">
                  {policy}
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('/restaurant')}
                className="bg-white border border-[#D8D3C9] hover:border-[#B87B1E] p-4 text-left transition-colors"
              >
                <p className="font-display text-xl font-semibold text-[#141413]">Restaurant</p>
                <p className="text-xs text-[#6B665D] mt-1">Delta classics &amp; table QR</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/bar')}
                className="bg-white border border-[#D8D3C9] hover:border-[#B87B1E] p-4 text-left transition-colors"
              >
                <p className="font-display text-xl font-semibold text-[#141413]">Bar</p>
                <p className="text-xs text-[#6B665D] mt-1">Chilled drinks &amp; cocktails</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/room-service')}
                className="bg-white border border-[#D8D3C9] hover:border-[#B87B1E] p-4 text-left transition-colors"
              >
                <p className="font-display text-xl font-semibold text-[#141413]">Room Service</p>
                <p className="text-xs text-[#6B665D] mt-1">Direct in-room dining</p>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 8. INTERACTIVE QR ROUTE SIMULATOR (15 Live Codes) */}
      <section id="qr-simulator" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 space-y-6 scroll-mt-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#E3DFD6] pb-4">
          <div>
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#8E5B0E] font-semibold">
              Interactive QR Routing · {qrDirectory.length} Live Destinations
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#141413] mt-1">
              Simulate Scanning a Table or Room QR
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/staff')}
            className="text-xs font-semibold text-[#141413] underline underline-offset-4 hover:text-[#8E5B0E]"
          >
            Manage &amp; Print QR Codes
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {(['restaurant', 'bar', 'room'] as QRDepartmentKey[]).map((dept) => (
            <div key={dept} className="bg-white border border-[#E3DFD6] p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-[#ECE9E2] pb-2.5">
                <h3 className="font-display text-xl font-semibold capitalize text-[#141413]">
                  {dept === 'room' ? 'Hotel Rooms' : dept}
                </h3>
                <QrCode className="w-4 h-4 text-[#B87B1E]" />
              </div>
              <div className="space-y-1.5">
                {qrDirectory
                  .filter((r) => r.department === dept)
                  .map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => onNavigate(r.destinationPath)}
                      className="w-full h-11 px-3 flex items-center justify-between text-xs border border-[#ECE9E2] hover:border-[#B87B1E] hover:bg-[#FBF6EE] transition-colors"
                    >
                      <span className="font-medium text-[#141413]">{r.targetLabel}</span>
                      <span className="font-mono text-[11px] text-[#6B665D]">{r.code}</span>
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 9. FREQUENTLY ASKED QUESTIONS (Patani & Tarex Accordion) */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-10 py-14 pb-20 space-y-8">
        <div className="text-center space-y-3">
          <p className="text-[11px] tracking-[0.2em] uppercase text-[#8E5B0E] font-semibold">
            Curious About a Few Things?
          </p>
          <h2 className="font-display text-4xl sm:text-5xl font-semibold text-[#141413]">
            Frequently Asked Questions
          </h2>
          <div className="pt-1 flex justify-center">
            <WhatsAppContactButton
              config={config}
              context="GENERAL"
              label={`Chat on WhatsApp (${config.whatsappNumber} · Demo)`}
            />
          </div>
        </div>

        <div className="divide-y divide-[#DDD8CE] border-y border-[#DDD8CE]">
          {PATANI_FAQS.map((faq, idx) => {
            const open = openFaq === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? null : idx)}
                  aria-expanded={open}
                  className="w-full py-5 flex items-center justify-between gap-4 text-left"
                >
                  <span className="font-display text-xl sm:text-2xl font-semibold text-[#141413] leading-snug">
                    {faq.q}
                  </span>
                  <ChevronDown
                    className={`w-5 h-5 text-[#8E5B0E] shrink-0 transition-transform duration-200 ${
                      open ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {open && (
                  <p className="pb-5 text-sm text-[#4A463F] leading-relaxed max-w-3xl">
                    {faq.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
