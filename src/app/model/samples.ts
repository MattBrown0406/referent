import { useMemo, useRef } from 'react';
import {
  caseIsSample,
  contactIsSample,
  followUpIsSample,
  matchIsSample,
  partnerIsSample,
  referralIsSample,
  sampleIndex,
  touchIsSample,
  withoutSamples,
} from '../../lib/sample-data';
import { countUse } from '../../lib/usage';
import type { ShellStateModel } from './shell';
import type { SessionStateModel, SnapshotSyncModel, ServerRefreshModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';
import type { MatchFormStateModel } from './match';

// Sample workspace (docs/SAMPLE_WORKSPACE.md): which rows on screen are the
// fictional ones a new practice starts with. One index for every screen: the
// "Sample" badge, the guards that stop anything being sent for a sample row,
// and the Home banner all read it. Worked out from the lists as loaded, so
// an account switch (which empties the lists) empties it too.
export function useSampleState(networkState: NetworkStateModel, caseState: CaseStateModel) {
  const { partners, referrals, referralMatches, followUps } = networkState;
  const { cases } = caseState;
  const sampleIdx = useMemo(
    () => sampleIndex({ partners, cases, referrals, referralMatches, followUps }),
    [partners, cases, referrals, referralMatches, followUps],
  );
  // The Home banner ("Remove sample data") shows while anything is sample.
  const showSampleBanner = sampleIdx.cases.size + sampleIdx.partners.size + sampleIdx.followUps.size
    + sampleIdx.referrals.size + sampleIdx.matches.size > 0;

  // Handoffs: a handoff link goes to a real program for a real family, so a
  // sample referral is never offered there (the server refuses it too). The
  // same array comes back while there is no sample referral.
  const handoffReferrals = useMemo(() => {
    const real = referrals.filter((item) => !referralIsSample(item, sampleIdx));
    return real.length === referrals.length ? referrals : real;
  }, [referrals, sampleIdx]);

  // Totals on screen (revenue, open balance, the referral ledger, how many
  // partners) count the practice's own rows only. The sample rows stay in
  // the lists with their badge; they are just never added up. The same
  // arrays come back while nothing is sample.
  const realRows = useMemo(() => withoutSamples({ partners, cases }), [partners, cases]);
  const realPartners = realRows.partners ?? partners;
  const realCases = realRows.cases ?? cases;

  return { sampleIdx, showSampleBanner, handoffReferrals, realPartners, realCases };
}

export type SampleStateModel = ReturnType<typeof useSampleState>;

// What happens on screen once the server has removed the sample rows.
export function useSampleActions(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  matchFormState: MatchFormStateModel,
  sampleState: SampleStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  serverRefresh: ServerRefreshModel,
) {
  const { setTab } = shellState;
  const { activeUserIdRef, localChangeSerialRef } = sessionState;
  const {
    setPartners, setReferrals, setReferralMatches, setTouches, setFollowUps, setScorecards, selectedPartner, setSelectedPartner,
  } = networkState;
  const { setCases, setAllCaseContacts, activeCaseId, pendingCaseMatchId, pendingCaseFieldsRef, deferredCaseFieldsRef } = caseState;
  const { selectedMatchId } = matchFormState;
  const { sampleIdx } = sampleState;
  const { applyMatchToForm } = snapshotSync;
  const { closeCase } = caseFile;
  const { refreshAfterServerChange } = serverRefresh;
  // The removal waits on the server, so the handler below runs from the
  // render that started it: what is on screen by then is read from here.
  const latest = {
    sampleIdx, tab: shellState.tab, matchOrigin: shellState.matchOrigin, activeCaseId, selectedPartner, selectedMatchId, pendingCaseMatchId, closeCase,
  };
  const latestRef = useRef(latest);
  latestRef.current = latest;

  // "Remove sample data" on Home, after the server has confirmed
  // (SampleBanner): the samples leave the screen at once, with anything open
  // on one of them, and the lists are read again from the server.
  // `initiatingUserId` is the account that pressed Remove; if another one is
  // signed in by now, nothing here is its to change.
  function afterSamplesRemoved(initiatingUserId: string) {
    if (!initiatingUserId || activeUserIdRef.current !== initiatingUserId) return;
    countUse('sample_removed');
    const now = latestRef.current;
    const idx = now.sampleIdx;
    const drop = <Item,>(sample: (item: Item) => boolean) => (current: Item[]): Item[] => {
      const kept = current.filter((item) => !sample(item));
      return kept.length === current.length ? current : kept;
    };
    // A refresh that read the server before the removal must not paint the
    // samples back (session.ts skips a read older than the last local change).
    localChangeSerialRef.current += 1;
    setPartners(drop((item) => partnerIsSample(item, idx)));
    setCases(drop((item) => caseIsSample(item, idx)));
    setReferrals(drop((item) => referralIsSample(item, idx)));
    setReferralMatches(drop((item) => matchIsSample(item, idx)));
    setFollowUps(drop((item) => followUpIsSample(item, idx)));
    setTouches(drop((item) => touchIsSample(item, idx)));
    // Case contacts are held for every case: the removed cases' go too.
    setAllCaseContacts(drop((item) => contactIsSample(item, idx)));
    setScorecards((current) => {
      const kept = Object.entries(current).filter(([partnerId]) => !idx.partners.has(partnerId.toLowerCase()));
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept);
    });
    // Anything open on a sample row closes with it.
    if (now.activeCaseId && idx.cases.has(now.activeCaseId.toLowerCase())) {
      // Nothing typed into the removed case is saved to it.
      if (pendingCaseFieldsRef.current?.caseId === now.activeCaseId) pendingCaseFieldsRef.current = null;
    }
    // Nor to any other removed sample case still waiting its turn.
    for (const caseId of [...deferredCaseFieldsRef.current.keys()]) {
      if (idx.cases.has(caseId.toLowerCase())) deferredCaseFieldsRef.current.delete(caseId);
    }
    if (now.activeCaseId && idx.cases.has(now.activeCaseId.toLowerCase())) {
      now.closeCase();
    }
    if (now.selectedPartner && partnerIsSample(now.selectedPartner, idx)) setSelectedPartner(null);
    const formOnSample = Boolean(now.selectedMatchId && idx.matches.has(now.selectedMatchId.toLowerCase()))
      || Boolean(now.pendingCaseMatchId && idx.cases.has(now.pendingCaseMatchId.toLowerCase()));
    if (formOnSample) {
      // The match form clears (this is not a new match started: no count),
      // and the Match screen goes back to the tab it was opened over.
      applyMatchToForm(null);
      const { matchOrigin } = now;
      if (now.tab === 'match') setTab(matchOrigin);
    }
    // The server's copy, after any refresh already running has finished.
    refreshAfterServerChange();
  }

  return { afterSamplesRemoved };
}

export type SampleActionsModel = ReturnType<typeof useSampleActions>;
