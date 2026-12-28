import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { TGHMonogram } from '../BrandMark';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function PWAInstallButton({
  variant = 'surface',
}: {
  variant?: 'hero' | 'surface';
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const btnClass =
    variant === 'hero'
      ? 'h-12 px-5 border border-[#E5A93C]/50 text-[#E5A93C] text-xs font-semibold hover:bg-[#E5A93C] hover:text-[#121211] transition-colors inline-flex items-center gap-2 whitespace-nowrap'
      : 'h-10 px-4 border border-[#D8D3C9] bg-white text-[#141413] text-xs font-semibold hover:border-[#B87B1E] transition-colors inline-flex items-center gap-2 whitespace-nowrap';

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void install();
          } else {
            setShowGuide(true);
          }
        }}
        className={btnClass}
      >
        {isInstallable ? <Download className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
        <span>
          {isInstallable ? 'Install App' : isIOS ? 'Add to iPhone' : 'Install App'}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div className="bg-white text-[#141413] w-full sm:max-w-md border-t sm:border border-[#E3DFD6] p-6 pb-8 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#ECE9E2] pb-4">
              <div className="flex items-center gap-3">
                <TGHMonogram size={36} variant="dark" />
                <div>
                  <h3 id="pwa-install-title" className="font-display text-2xl font-semibold leading-none">
                    Install Tarex Grand Hotel
                  </h3>
                  <p className="text-xs text-[#6B665D] mt-1">Standalone app · iOS & Android</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-[#F4F2EE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-sm text-[#3A3731]">
              <div className={`p-4 border ${isIOS ? 'border-[#B87B1E] bg-[#FBF6EE]' : 'border-[#E3DFD6] bg-[#FAFAF8]'}`}>
                <p className="font-semibold text-[#141413] flex items-center gap-2">
                  <Share className="w-4 h-4 text-[#B87B1E]" /> Apple iPhone / iPad (Safari)
                </p>
                <ol className="mt-2 space-y-1 text-xs leading-relaxed list-decimal list-inside">
                  <li>Open this page in <strong>Safari</strong>.</li>
                  <li>Tap the <strong>Share</strong> icon in the toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                  <li>Tap <strong>Add</strong> to launch full-screen with the Tarex icon.</li>
                </ol>
              </div>

              <div className={`p-4 border ${!isIOS ? 'border-[#B87B1E] bg-[#FBF6EE]' : 'border-[#E3DFD6] bg-[#FAFAF8]'}`}>
                <p className="font-semibold text-[#141413] flex items-center gap-2">
                  <Download className="w-4 h-4 text-[#B87B1E]" /> Android (Chrome)
                </p>
                <ol className="mt-2 space-y-1 text-xs leading-relaxed list-decimal list-inside">
                  <li>Open this page in <strong>Google Chrome</strong>.</li>
                  <li>Tap the browser menu (<strong>⋮</strong>) at the top right.</li>
                  <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                </ol>
              </div>

              <p className="text-[11px] text-[#6B665D]">
                The app shell and cached photography load rapidly on mobile networks. Live room availability, pricing, bookings, orders, and payment verification always require an active internet connection.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-12 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineNotice() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="bg-[#141413] text-[#E5A93C] px-4 py-2.5 text-xs flex items-center justify-center gap-2 border-b border-[#E5A93C]/30"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>
        You are offline — showing cached app shell only. Reconnect for live room availability, prices, bookings, and order submission.
      </span>
    </div>
  );
}
