import { MessageCircle } from 'lucide-react';
import type { DepartmentKey, HotelConfig } from '../types/hospitality';
import { buildWhatsAppUrl, type WhatsAppContextKey } from '../utils/whatsapp';

export function WhatsAppContactButton({
  config,
  context,
  locationLabel,
  reference,
  label,
  variant = 'outline',
  className = '',
}: {
  config: Pick<HotelConfig, 'whatsappNumber' | 'whatsappE164' | 'whatsappIsDemo'>;
  context: WhatsAppContextKey | DepartmentKey;
  locationLabel?: string | null;
  reference?: string | null;
  label?: string;
  variant?: 'outline' | 'dark' | 'green';
  className?: string;
}) {
  const href = buildWhatsAppUrl(config, context, { locationLabel, ref: reference });
  const text = label || `WhatsApp (${config.whatsappNumber} · Demo)`;

  const styles =
    variant === 'green'
      ? 'bg-[#15613B] text-white hover:bg-[#104d2f] border border-[#15613B]'
      : variant === 'dark'
        ? 'bg-[#1A1917] text-[#FAFAF8] border border-white/20 hover:border-[#25D366] hover:text-[#25D366]'
        : 'bg-white text-[#15613B] border border-[#CBE0D3] hover:bg-[#F3F8F5] hover:border-[#15613B]';

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open WhatsApp chat with Tarex Grand Hotel demo number ${config.whatsappNumber}`}
      className={`h-10 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${styles} ${className}`}
    >
      <MessageCircle className="w-4 h-4 shrink-0" />
      <span>{text}</span>
    </a>
  );
}
