'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface PrivacyContextValue {
  isPrivate: boolean;
  togglePrivacy: () => void;
  setPrivacy: (hidden: boolean) => void;
}

const PrivacyContext = createContext<PrivacyContextValue>({
  isPrivate: true,
  togglePrivacy: () => {},
  setPrivacy: () => {},
});

/**
 * Always starts with financial amounts hidden (blurred) on every fresh open or reload.
 * Unblurring only lasts for the current in-memory browsing session.
 */
export function PrivacyProvider({ children }: { children: React.ReactNode }) {
  const [isPrivate, setIsPrivate] = useState(true);

  useEffect(() => {
    document.documentElement.dataset.privacy = isPrivate ? 'hidden' : 'visible';
  }, [isPrivate]);

  const setPrivacy = useCallback((hidden: boolean) => {
    setIsPrivate(hidden);
    document.documentElement.dataset.privacy = hidden ? 'hidden' : 'visible';
  }, []);

  const togglePrivacy = useCallback(() => {
    setIsPrivate((prev) => {
      const next = !prev;
      document.documentElement.dataset.privacy = next ? 'hidden' : 'visible';
      return next;
    });
  }, []);

  return (
    <PrivacyContext.Provider value={{ isPrivate, togglePrivacy, setPrivacy }}>
      {children}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy() {
  return useContext(PrivacyContext);
}
