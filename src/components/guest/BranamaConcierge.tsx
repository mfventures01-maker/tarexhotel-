import { useState } from 'react';
import { ArrowRight, ExternalLink, MessageSquare, Send } from 'lucide-react';
import { api } from '../../services/api';
import type { ConciergeAction, HotelConfig } from '../../types/hospitality';
import { WhatsAppContactButton } from '../WhatsAppButton';

interface MessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: ConciergeAction[];
  fallbackNotice?: string;
  source?: string;
  isError?: boolean;
}

const SUGGESTIONS = [
  'What rooms are available tonight?',
  'How much is a Deluxe room?',
  'Show me the restaurant menu.',
  'What drinks are available at the bar?',
  'I am in Room 101. How do I order food?',
  'How do QR table codes work?',
  'How do I verify my payment?',
  'What is the hotel WhatsApp number?',
];

export function BranamaConcierge({
  config,
  context,
  locationLabel,
  onAction,
}: {
  config: HotelConfig;
  context: string;
  locationLabel?: string | null;
  onAction: (action: ConciergeAction) => void;
}) {
  const [messages, setMessages] = useState<MessageItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Welcome to Tarex Grand Hotel Ltd, Patani. I am the Branama AI Concierge (${context}${locationLabel ? ` · ${locationLabel}` : ''}). Ask about live room availability, configured tariff rates, restaurant dishes, bar drinks, room service, or hotel policies.`,
      actions: [
        { label: 'Check Room Booking', type: 'OPEN_BOOKING' },
        { label: 'Restaurant Menu', type: 'OPEN_MENU', department: 'RESTAURANT' },
        { label: 'Bar Menu', type: 'OPEN_MENU', department: 'BAR' },
      ],
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  async function sendQuestion(question: string) {
    const trimmed = question.trim();
    if (!trimmed || busy) return;
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: trimmed }]);
    setInput('');
    setBusy(true);
    try {
      const reply = await api.askConcierge({
        message: trimmed,
        context,
        locationLabel: locationLabel ?? undefined,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: reply.reply,
          actions: reply.actions,
          fallbackNotice: reply.fallbackNotice,
          source: reply.source,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : 'Branama AI Concierge is temporarily unavailable. You can still use Room Booking or Department Menus directly.',
          isError: true,
          actions: [
            { label: 'Book a Room', type: 'OPEN_BOOKING' },
            { label: 'Restaurant Menu', type: 'OPEN_MENU', department: 'RESTAURANT' },
            { label: 'Bar Menu', type: 'OPEN_MENU', department: 'BAR' },
          ],
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="border-b border-[#E3DFD6] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-wide text-[#8E5B0E] font-medium">
            Branama AI Concierge · Context: {context}
            {locationLabel ? ` · ${locationLabel}` : ''}
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#141413] mt-1">
            Guest Concierge
          </h2>
          <p className="text-sm text-[#5A564E] mt-1.5">
            Answers are grounded directly in live room availability, configured nightly rates, and active department menus.
          </p>
        </div>
        <WhatsAppContactButton
          config={config}
          context="CONCIERGE"
          locationLabel={locationLabel}
          label={`WhatsApp Desk (${config.whatsappNumber} · Demo)`}
        />
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy}
            onClick={() => void sendQuestion(s)}
            className="min-h-[38px] px-3.5 py-2 text-xs text-[#3A3731] bg-white border border-[#E3DFD6] hover:border-[#B87B1E] hover:text-[#141413] transition-colors text-left"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Thread */}
      <div className="bg-white border border-[#E3DFD6] divide-y divide-[#ECE9E2]">
        <div className="p-5 sm:p-6 space-y-5 max-h-[460px] overflow-y-auto">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <span className="text-[11px] text-[#757066] mb-1 inline-flex items-center gap-1.5">
                {m.role === 'assistant' && <MessageSquare className="w-3 h-3 text-[#B87B1E]" />}
                {m.role === 'user' ? 'You' : 'Branama Concierge'}
              </span>
              <div
                className={`max-w-[88%] sm:max-w-[78%] p-4 text-sm leading-relaxed whitespace-pre-line ${
                  m.role === 'user'
                    ? 'bg-[#141413] text-[#FAFAF8]'
                    : m.isError
                      ? 'bg-[#FCF2F2] border border-[#E9CACA] text-[#A41E1E]'
                      : 'bg-[#F7F6F3] border border-[#E3DFD6] text-[#141413]'
                }`}
              >
                {m.text}
              </div>
              {m.fallbackNotice && (
                <p className="text-[11px] text-[#757066] mt-1.5">{m.fallbackNotice}</p>
              )}
              {m.actions && m.actions.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2.5">
                  {m.actions.map((act, idx) =>
                    act.type === 'OPEN_WHATSAPP' && act.url ? (
                      <a
                        key={`${act.label}-${idx}`}
                        href={act.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-3.5 text-xs font-semibold text-[#15613B] border border-[#CBE0D3] bg-[#F3F8F5] hover:bg-[#15613B] hover:text-white hover:border-[#15613B] transition-colors inline-flex items-center gap-1.5"
                      >
                        {act.label}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      <button
                        key={`${act.label}-${idx}`}
                        type="button"
                        onClick={() => onAction(act)}
                        className="h-9 px-3.5 text-xs font-semibold text-[#8E5B0E] border border-[#E3D0AF] bg-[#FBF6EE] hover:bg-[#B87B1E] hover:text-white hover:border-[#B87B1E] transition-colors inline-flex items-center gap-1.5"
                      >
                        {act.label}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    ),
                  )}
                </div>
              )}
            </div>
          ))}
          {busy && (
            <p className="text-xs text-[#757066]">Checking live hotel records…</p>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(input);
          }}
          className="p-4 flex items-stretch gap-2 bg-[#FAFAF8]"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about room rates, availability, food, drinks, or check-in…"
            aria-label="Ask Branama AI Concierge"
            className="flex-1 h-12 px-4 bg-white border border-[#D8D3C9] text-sm text-[#141413] focus:border-[#B87B1E] outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="h-12 px-5 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] disabled:opacity-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" /> Send
          </button>
        </form>
      </div>
    </div>
  );
}
