import { createContext, useContext } from 'react';

/** Opened screens stay mounted behind the one in front. True only for the one the farmer sees. */
export const PanelActiveContext = createContext(true);

export const usePanelActive = (): boolean => useContext(PanelActiveContext);
