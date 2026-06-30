"use client";

import { createContext, useContext } from "react";

export interface AtlasActiveContextValue {
  activeId: string;
  setActiveId: (id: string) => void;
}

export const AtlasActiveContext = createContext<AtlasActiveContextValue>({
  activeId: "",
  setActiveId: () => {},
});

export function useAtlasActive(): AtlasActiveContextValue {
  return useContext(AtlasActiveContext);
}
