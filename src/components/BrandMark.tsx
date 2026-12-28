import { useState } from 'react';
import type { DepartmentKey, RoomCategoryKey } from '../types/hospitality';

export function TGHMonogram({
  size = 40,
  variant = 'gold',
}: {
  size?: number;
  variant?: 'gold' | 'dark' | 'light';
}) {
  const stroke = variant === 'gold' ? '#E5A93C' : variant === 'light' ? '#FAFAF8' : '#141413';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="40" cy="40" r="36" stroke={stroke} strokeWidth="2.8" />
      <path d="M23 26H57" stroke={stroke} strokeWidth="3.2" strokeLinecap="square" />
      <path d="M40 26V58" stroke={stroke} strokeWidth="3.2" strokeLinecap="square" />
      <path
        d="M34 32C28 32 23 36.2 23 42.5C23 48.8 27.6 53 33.8 53C36.6 53 38.8 52 40 50.8"
        stroke={stroke}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path d="M31 43H38" stroke={stroke} strokeWidth="2.8" strokeLinecap="square" />
      <path d="M46 31V53" stroke={stroke} strokeWidth="3" strokeLinecap="square" />
      <path d="M57 31V53" stroke={stroke} strokeWidth="3" strokeLinecap="square" />
      <path d="M46 42H57" stroke={stroke} strokeWidth="2.8" strokeLinecap="square" />
    </svg>
  );
}

/** Photographic room category frame with graceful luxury marble/obsidian fallback. */
export function RoomCategoryPlate({
  categoryKey,
  label,
  rateText,
  imageUrl,
  aspectClass = 'aspect-[4/3]',
}: {
  categoryKey: RoomCategoryKey;
  label: string;
  rateText: string;
  imageUrl?: string;
  aspectClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const index =
    categoryKey === 'STANDARD' ? '01' : categoryKey === 'DELUXE' ? '02' : categoryKey === 'EXECUTIVE_DELUXE' ? '03' : '04';
  const showPhoto = Boolean(imageUrl && !imgFailed);

  if (showPhoto) {
    return (
      <div className={`relative ${aspectClass} w-full overflow-hidden bg-[#1A1917]`}>
        <img
          src={imageUrl}
          alt={`${label} showcase at Tarex Grand Hotel Ltd`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-4 flex items-end justify-between gap-2 text-white">
          <div>
            <p className="font-mono text-[11px] text-[#E5A93C] tracking-wider">Category {index}</p>
            <p className="font-display text-2xl font-semibold leading-tight">{label}</p>
          </div>
          <p className="font-mono text-xs tabular-nums text-white/95 shrink-0">{rateText} / night</p>
        </div>
      </div>
    );
  }

  const isDark = categoryKey === 'EXECUTIVE_DELUXE' || categoryKey === 'STUDIO';
  return (
    <div
      className={`relative ${aspectClass} w-full overflow-hidden flex flex-col justify-between p-5 border-b border-[#E3DFD6] ${
        isDark ? 'surface-obsidian-marble text-[#FAFAF8]' : 'surface-marble text-[#141413]'
      }`}
    >
      <div className="flex items-start justify-between">
        <span className={`font-mono text-xs tracking-wider ${isDark ? 'text-[#E5A93C]' : 'text-[#8E5B0E]'}`}>
          Category {index}
        </span>
        <TGHMonogram size={28} variant={isDark ? 'gold' : 'dark'} />
      </div>
      <div>
        <div className={`h-px w-10 mb-3 ${isDark ? 'bg-[#E5A93C]/70' : 'bg-[#B87B1E]/60'}`} />
        <p className="font-display text-2xl font-semibold tracking-tight leading-none">{label}</p>
        <p className={`mt-2 font-mono text-xs tabular-nums ${isDark ? 'text-[#D6D2C9]' : 'text-[#5A564E]'}`}>
          {rateText} / night
        </p>
      </div>
    </div>
  );
}

/** Editorial large photograph or luxury CSS plate for the vertical menu walkway. */
export function MenuWalkwayMedia({
  department,
  category,
  name,
  imageUrl,
}: {
  department: DepartmentKey;
  category: string;
  name: string;
  imageUrl?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showPhoto = Boolean(imageUrl && !imgFailed);

  if (showPhoto) {
    return (
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#1A1917]">
        <img
          src={imageUrl}
          alt={`${name} — ${category} at Tarex Grand Hotel Ltd`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
        <span className="absolute bottom-3 left-4 text-[11px] font-medium text-[#E5A93C] tracking-wide">
          {category}
        </span>
      </div>
    );
  }

  const isDark = department === 'BAR' || department === 'ROOM_SERVICE';
  return (
    <div
      className={`relative aspect-[16/9] w-full flex flex-col justify-between p-6 ${
        isDark ? 'surface-obsidian-marble text-[#FAFAF8]' : 'surface-marble text-[#141413]'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className={`text-xs font-medium tracking-wide ${isDark ? 'text-[#E5A93C]' : 'text-[#8E5B0E]'}`}>
          {category}
        </span>
        <TGHMonogram size={32} variant={isDark ? 'gold' : 'dark'} />
      </div>
      <div className="space-y-1.5">
        <div className={`h-px w-10 ${isDark ? 'bg-[#E5A93C]/70' : 'bg-[#B87B1E]/60'}`} />
        <p className="font-display text-2xl sm:text-3xl font-semibold leading-tight">{name}</p>
        <p className={`text-[11px] ${isDark ? 'text-[#C8C3B9]' : 'text-[#6B665D]'}`}>
          {department === 'BAR' ? 'Tarex Bar Selection' : department === 'ROOM_SERVICE' ? 'In-Room Dining Service' : 'Tarex Kitchen Plate'} · Demo Item
        </p>
      </div>
    </div>
  );
}

export const TAREX_SIGNAGE_PHOTO =
  '/assets/aistudio/WhatsApp_Image_2026-12-27_at_19.49.52_a74dfa7d.jpeg';

export const TAREX_TARIFF_PHOTO =
  '/assets/aistudio/WhatsApp_Image_2026-12-27_at_19.51.43_79ae089a.jpeg';

export const TAREX_ROOM_SHOWCASE_IMAGES = {
  STANDARD: '/src/assets/images/tarex_standard_room_1798467666107.jpg',
  DELUXE: '/src/assets/images/tarex_deluxe_room_1798467667473.jpg',
  EXECUTIVE_DELUXE: '/src/assets/images/tarex_executive_deluxe_1798467667548.jpg',
  STUDIO: '/src/assets/images/tarex_studio_suite_1798467668035.jpg',
} as const;
