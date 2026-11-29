import { useRef, useState } from 'react';
import { overlaysOpened } from '../../lib/overlay';
import { useWideWeb } from '../../lib/web-layout';
import { subscribeToNotificationResponses } from '../../lib/notifications';
import type { Tab } from '../types';

// Which tab is up, the wide-web layout, what a notification asked to open,
// and the counters that tell whether a sheet is on screen.
export function useShellState() {
  // A wide browser window: sidebar instead of the bottom tabs (web-layout.ts).
  const wideWeb = useWideWeb();
  const [tab, setTab] = useState<Tab>('home');
  // Whether any sheet is up right now (kept current every render), so a sheet
  // opened on a timer never tries to present over another one.
  const anySheetOpenRef = useRef(false);
  // How many times the screen has gone from no sheet to a sheet. Work that
  // awaited compares it to tell that a sheet came up meanwhile, even one
  // already closed again (it may still be animating away).
  const sheetOpenedCountRef = useRef(0);
  // Sheets plus overlays (a picker, the share sheet) opened so far; both
  // counts only grow, so a change means one came up — maybe already gone.
  const screenOpenings = () => sheetOpenedCountRef.current + overlaysOpened();
  // A share sheet is up or on its way (beginShareSheet). A second tap before
  // it appears would ask iOS to present over it: that share never shows and
  // never settles, and its overlay would hold off every later sheet for good.
  const shareSheetRef = useRef(false);

  // Tapping a notification opens the case, partner, or Workspace it is about
  // — but never by closing what the user has open. If a sheet, a compose or
  // share sheet, or a picker is up, the tap waits (up to 10 minutes) until the
  // user closes it, then opens its target. Nothing is dismissed for them, so
  // no sheet can be left frozen half-closed.
  const [pendingNav, setPendingNav] = useState<{ target: Parameters<Parameters<typeof subscribeToNotificationResponses>[0]>[0]; partnerId?: string; caseId?: string; placementRequestId?: string; at: number } | null>(null);

  return {
    wideWeb, tab, setTab, anySheetOpenRef, sheetOpenedCountRef, screenOpenings, shareSheetRef, pendingNav, setPendingNav,
  };
}

export type ShellStateModel = ReturnType<typeof useShellState>;
