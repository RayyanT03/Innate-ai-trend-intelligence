"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

interface HubSearchTriggerContextValue {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  toggle: () => void;
}

const HubSearchTriggerContext =
  createContext<HubSearchTriggerContextValue | null>(null);

export function HubSearchTriggerProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((v) => !v), []);
  const value = useMemo(
    () => ({ isOpen, open, close, toggle }),
    [isOpen, open, close, toggle]
  );
  return (
    <HubSearchTriggerContext.Provider value={value}>
      {children}
    </HubSearchTriggerContext.Provider>
  );
}

/**
 * Returns the search-modal trigger context if a HubSearchTriggerProvider is
 * present in the tree, or null when used outside one. Consumers (e.g., HubNav
 * on a page without search) should treat null as "no search affordance."
 */
export function useHubSearchTrigger(): HubSearchTriggerContextValue | null {
  return useContext(HubSearchTriggerContext);
}
