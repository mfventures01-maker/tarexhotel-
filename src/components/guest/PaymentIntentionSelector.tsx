import { Banknote, CreditCard, Landmark, MessageCircle } from 'lucide-react';
import type {
  HotelConfig,
  PaymentDepartmentScope,
  PaymentMethod,
  PaymentMethodConfig,
} from '../../types/hospitality';
import { formatNgn } from '../../utils/format';

function iconForMethod(id: PaymentMethod) {
  if (id === 'BANK_TRANSFER') return Landmark;
  if (id === 'POS_FRONT_DESK') return CreditCard;
  if (id === 'WHATSAPP_ASSISTANCE') return MessageCircle;
  return Banknote;
}

function methodLabelForScope(m: PaymentMethodConfig, scope: PaymentDepartmentScope): string {
  if (m.id === 'CASH_DEPARTMENT') {
    if (scope === 'BAR') return 'Cash at Bar';
    if (scope === 'RESTAURANT') return 'Cash at Restaurant';
  }
  return m.label;
}

export function PaymentIntentionSelector({
  config,
  scope,
  selected,
  onSelect,
  totalAmount,
}: {
  config: HotelConfig;
  scope: PaymentDepartmentScope;
  selected: PaymentMethod;
  onSelect: (method: PaymentMethod) => void;
  totalAmount?: number;
}) {
  const options = (config.paymentMethods || []).filter(
    (m) => m.enabled && m.departments.includes(scope),
  );
  const activeOption = options.find((o) => o.id === selected) || options[0];

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-semibold text-[#141413]">
          How do you intend to pay?
        </p>
        {typeof totalAmount === 'number' && totalAmount > 0 && (
          <span className="font-mono text-xs text-[#8E5B0E] tabular-nums">
            Due: {formatNgn(totalAmount)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Payment intention">
        {options.map((option) => {
          const Icon = iconForMethod(option.id);
          const isSelected = option.id === selected;
          const label = methodLabelForScope(option, scope);
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelect(option.id)}
              className={`w-full min-h-[52px] p-3 border text-left transition-colors flex items-start gap-3 ${
                isSelected
                  ? 'border-[#B87B1E] bg-[#FBF6EE]'
                  : 'border-[#E3DFD6] bg-white hover:border-[#141413]'
              }`}
            >
              <Icon
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  isSelected ? 'text-[#B87B1E]' : 'text-[#6B665D]'
                }`}
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#141413] leading-snug">{label}</p>
                <p className="text-[11px] text-[#6B665D] leading-snug mt-0.5">
                  {option.description}
                </p>
              </div>
              <span
                aria-hidden="true"
                className={`w-4 h-4 rounded-full border shrink-0 mt-0.5 flex items-center justify-center ${
                  isSelected ? 'border-[#B87B1E]' : 'border-[#BDB6A8]'
                }`}
              >
                {isSelected && <span className="w-2 h-2 rounded-full bg-[#B87B1E]" />}
              </span>
            </button>
          );
        })}
      </div>

      {activeOption && (
        <div className="bg-[#F7F6F3] border border-[#E3DFD6] p-3.5 text-[11px] text-[#4A463F] leading-relaxed space-y-1.5">
          <p>{activeOption.instructions}</p>
          {activeOption.id === 'BANK_TRANSFER' && (
            <div className="pt-1 border-t border-[#E3DFD6] text-[#141413]">
              <p className="font-semibold">{config.bankDetails.bankName}</p>
              <p className="text-[#5A564E]">{config.bankDetails.accountName}</p>
              <p className="font-mono tabular-nums">{config.bankDetails.accountNumber}</p>
            </div>
          )}
          <p className="text-[#8E5B0E] font-medium">
            Payment remains unverified until authorised staff inspect and approve it.
          </p>
        </div>
      )}
    </div>
  );
}
