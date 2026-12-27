'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface PrivacyContextValue {
  isPrivate: boolean;
  togglePrivacy: () => void;
  setPrivacy: (hidden: boolean) => void;
}

const PrivacyContext = createContext<PrivacyContextValue>({
  isPrivate: false,
  togglePrivacy: () => {},
  setPrivacy: () => {},
});

const STORAGE_KEY = 'myhub-privacy';

export function PrivacyProvider({ children }: { children: React.ReactNode }) {
  const [isPrivate, setIsPrivate] = useState(false);

  useEffect(() => {
    const initialHidden = document.documentElement.dataset.privacy === 'hidden';
    const id = window.requestAnimationFrame(() => setIsPrivate(initialHidden));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const applyPrivacy = useCallback((hidden: boolean) => {
    document.documentElement.dataset.privacy = hidden ? 'hidden' : 'visible';
    try {
      localStorage.setItem(STORAGE_KEY, hidden ? 'hidden' : 'visible');
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, []);

  const setPrivacy = useCallback(
    (hidden: boolean) => {
      setIsPrivate(hidden);
      applyPrivacy(hidden);
    },
    [applyPrivacy]
  );

  const togglePrivacy = useCallback(() => {
    setIsPrivate((prev) => {
      const next = !prev;
      applyPrivacy(next);
      return next;
    });
  }, [applyPrivacy]);

  return (
    <PrivacyContext.Provider value={{ isPrivate, togglePrivacy, setPrivacy }}>
      {children}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy() {
  return useContext(PrivacyContext);
}
