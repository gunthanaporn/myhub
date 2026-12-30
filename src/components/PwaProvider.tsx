'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLanguage } from './LanguageProvider';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PwaContextValue {
  isStandalone: boolean;
  isIOS: boolean;
  canInstall: boolean;
  swReady: boolean;
  swError: string | null;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

const PwaContext = createContext<PwaContextValue>({
  isStandalone: false,
  isIOS: false,
  canInstall: false,
  swReady: false,
  swError: null,
  promptInstall: async () => 'unavailable',
});

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const { tr } = useLanguage();
  const trRef = useRef(tr);
  useEffect(() => {
    trRef.current = tr;
  }, [tr]);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [swReady, setSwReady] = useState(false);
  const [swError, setSwError] = useState<string | null>(null);

  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    const ua = nav.userAgent || '';
    const iosDetected =
      /iPad|iPhone|iPod/.test(ua) ||
      (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    const standaloneDetected =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean(nav.standalone);

    const frameId = window.requestAnimationFrame(() => {
      setIsIOS(iosDetected);
      setIsStandalone(standaloneDetected);
    });

    const displayQuery = window.matchMedia('(display-mode: standalone)');
    const onDisplayChange = (event: MediaQueryListEvent) => {
      setIsStandalone(event.matches || Boolean(nav.standalone));
    };
    displayQuery.addEventListener?.('change', onDisplayChange);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then(() => {
          setSwReady(true);
          setSwError(null);
        })
        .catch((err) => {
          setSwReady(false);
          setSwError(
            err instanceof Error
              ? err.message
              : trRef.current(
                  'ไม่สามารถลงทะเบียน Service Worker ได้',
                  'Unable to register Service Worker',
                  '无法注册 Service Worker'
                )
          );
        });
    }

    return () => {
      window.cancelAnimationFrame(frameId);
      displayQuery.removeEventListener?.('change', onDisplayChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return 'unavailable' as const;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
    }
    return choice.outcome;
  }, [deferredPrompt]);

  return (
    <PwaContext.Provider
      value={{
        isStandalone,
        isIOS,
        canInstall: Boolean(deferredPrompt) && !isStandalone,
        swReady,
        swError,
        promptInstall,
      }}
    >
      {children}
    </PwaContext.Provider>
  );
}

export function usePwa() {
  return useContext(PwaContext);
}
