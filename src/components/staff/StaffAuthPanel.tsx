import { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { api, setAuthToken } from '../../services/api';
import type { StaffAccountSummary } from '../../types/hospitality';
import { TGHMonogram } from '../BrandMark';

export function StaffAuthPanel({
  onAuthenticated,
  onBackToGuest,
}: {
  onAuthenticated: (user: StaffAccountSummary) => void;
  onBackToGuest: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [needsAdminClaim, setNeedsAdminClaim] = useState(false);
  const [defaultEmail, setDefaultEmail] = useState('admin@tarexhotel.com');
  const [envAdminActive, setEnvAdminActive] = useState(false);

  const [name, setName] = useState('Tarex Manager');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api
      .authStatus()
      .then((res) => {
        if (!active) return;
        setNeedsAdminClaim(res.needsAdminClaim);
        setDefaultEmail(res.defaultAdminEmail);
        setEnvAdminActive(res.envAdminActive);
        setEmail(res.defaultAdminEmail);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to check sign-in status.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = needsAdminClaim
        ? await api.claimAdmin({ name: name.trim(), email: email.trim(), password })
        : await api.login({ email: email.trim(), password });
      setAuthToken(session.token);
      onAuthenticated(session.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen surface-obsidian-marble text-[#FAFAF8] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white text-[#141413] border border-[#E3DFD6] p-7 sm:p-9 space-y-6">
        <div className="flex items-center justify-between border-b border-[#E3DFD6] pb-5">
          <div className="flex items-center gap-3">
            <TGHMonogram size={38} variant="dark" />
            <div>
              <p className="font-display text-2xl font-semibold leading-none">Staff Desk</p>
              <p className="text-xs text-[#6B665D] mt-1">Tarex Grand Hotel Ltd · Demo</p>
            </div>
          </div>
          {needsAdminClaim ? (
            <ShieldCheck className="w-5 h-5 text-[#B87B1E]" />
          ) : (
            <Lock className="w-5 h-5 text-[#5A564E]" />
          )}
        </div>

        {loading ? (
          <p className="text-sm text-[#6B665D] py-6">Checking staff access configuration…</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {needsAdminClaim ? (
              <div className="bg-[#FBF6EE] border border-[#E7D3B2] p-3.5 text-xs text-[#6E4911] leading-relaxed">
                <strong>First-run Admin Setup:</strong> No administrator password is set yet. Choose your admin credentials below to lock and initialise this demo workspace. Additional Front Office, Restaurant, and Bar staff accounts can be added inside the dashboard.
              </div>
            ) : (
              <p className="text-xs text-[#5A564E] leading-relaxed">
                Sign in with your authorised staff credentials to access front office, kitchen, bar, payment verification, pricing, and QR routing controls.
                {envAdminActive && ' Server-managed administrator password is active.'}
              </p>
            )}

            {needsAdminClaim && (
              <label className="block text-xs font-medium text-[#4A463F]">
                Administrator Name
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm"
                />
              </label>
            )}

            <label className="block text-xs font-medium text-[#4A463F]">
              Staff Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={defaultEmail}
                required
                className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm"
              />
            </label>

            <label className="block text-xs font-medium text-[#4A463F]">
              {needsAdminClaim ? 'Choose Password (min 8 chars)' : 'Password'}
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={needsAdminClaim ? 8 : 1}
                required
                className="mt-1.5 w-full h-11 px-3 border border-[#D8D3C9] bg-[#FAFAF8] text-sm"
              />
            </label>

            {error && <p className="text-xs text-[#A41E1E]">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] transition-colors"
            >
              {busy
                ? 'Verifying…'
                : needsAdminClaim
                  ? 'Claim Admin Access & Enter'
                  : 'Sign In to Staff Desk'}
            </button>

            <button
              type="button"
              onClick={onBackToGuest}
              className="w-full h-10 text-xs font-medium text-[#5A564E] hover:text-[#141413]"
            >
              Return to Guest View
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
