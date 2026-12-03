import { StatusBar } from 'expo-status-bar';
import { Alert, SafeAreaView, View } from 'react-native';
import { describeError } from './src/lib/errors';
import LoginScreen from './src/lib/LoginScreen';
import BusinessDashboard from './src/lib/BusinessDashboard';
import NewLeadSheet from './src/lib/NewLeadSheet';
import DayReviewSheet from './src/lib/DayReviewSheet';
import MatchExplanationSheet from './src/lib/MatchExplanationSheet';
import WorkspaceScreen from './src/lib/WorkspaceScreen';
import ResetPasswordScreen from './src/lib/ResetPasswordScreen';
import GlobalDirectoryScreen from './src/lib/GlobalDirectoryScreen';
import PlacementRequestSheet from './src/lib/PlacementRequestSheet';
import PlacementCompare from './src/lib/PlacementCompare';
import HandoffsSheet from './src/lib/HandoffsSheet';
import PartnerImportSheet from './src/lib/PartnerImportSheet';
import { refreshSnapshot } from './src/lib/store';
import { countUse } from './src/lib/usage';
import { cancelReferralFitNotifications } from './src/lib/notifications';
import { styles } from './src/app/styles';
import { useAppModel } from './src/app/useAppModel';
import { SideNav, BottomNav } from './src/app/screens/Navigation';
import { HomeScreen } from './src/app/screens/HomeScreen';
import { MatchScreen } from './src/app/screens/MatchScreen';
import { CasesScreen } from './src/app/screens/CasesScreen';
import { DirectoryScreen } from './src/app/screens/DirectoryScreen';
import { ReferralsScreen } from './src/app/screens/ReferralsScreen';
import { PartnerDetailModal } from './src/app/sheets/PartnerDetailModal';
import { AddPartnerModal } from './src/app/sheets/AddPartnerModal';
import { OrgProfileModal } from './src/app/sheets/OrgProfileModal';
import { AddReferralModal } from './src/app/sheets/AddReferralModal';
import { LogTouchModal } from './src/app/sheets/LogTouchModal';
import { WelcomeModal } from './src/app/sheets/WelcomeModal';
import { NotifPrePromptModal } from './src/app/sheets/NotifPrePromptModal';
import { PacketComposeModal } from './src/app/sheets/PacketComposeModal';
import { OutcomeCaptureModal } from './src/app/sheets/OutcomeCaptureModal';
import { CaseDetailModal } from './src/app/sheets/CaseDetailModal';
import { NewCaseModal } from './src/app/sheets/NewCaseModal';
import { DoneSheet } from './src/app/sheets/DoneSheet';
import { OutreachSheetView } from './src/app/sheets/OutreachSheetView';
import { NextStepSheet } from './src/app/sheets/NextStepSheet';
import { SnoozeSheet } from './src/app/sheets/SnoozeSheet';
import { QuickAddSheet } from './src/app/sheets/QuickAddSheet';
import { ContactPickSheet } from './src/app/sheets/ContactPickSheet';
import { TodayQuickNoteSheet } from './src/app/sheets/TodayQuickNoteSheet';
import { RejectedWritesSheet } from './src/app/sheets/RejectedWritesSheet';
import { AttachCaseSheet } from './src/app/sheets/AttachCaseSheet';

export default function App() {
  const app = useAppModel();
  const {
    wideWeb, tab, partners, setPartners, referrals, loaded, session, passwordRecovery, setPasswordRecovery, selectedPartner, followUps, cases,
    allCaseContacts, outreach, showHandoffs, setShowHandoffs, mutationActiveRef, showBusinessDashboard, setShowBusinessDashboard, showWorkspace,
    setShowWorkspace, showNewLead, leadSheetRetry, leadSettings, entitlements, showGlobalDirectory, setShowGlobalDirectory, showPartnerImport,
    setShowPartnerImport, showDayReview, setShowDayReview, dayReviewRecorder, setDayReviewRecorder, showMatchExplanation, setShowMatchExplanation,
    setWorkspaceEpoch, businessData, businessLoading, businessError, placementSheet, setPlacementSheet, placementCompareId, setPlacementCompareId,
    activeUserId, activeUserIdRef, refreshFieldyWaiting, lowerRecordingsWaiting, localChangeSerialRef, refreshBusiness, applySnapshot,
    resetAccountState, refreshAfterServerChange, refreshFromServer, pendingShares, setPendingShares, pendingShare, lastShareRef, draftMatchProfile,
    placement, integrityByPartner, matches, partnerById, handoffCaseNames, placementLabelFor, placementCostLine, placementMatchSaved,
    choosePlacementProgram, afterSheetCloses, openCase, senderName, scheduleFirstPartnerFollowUp, reloadLeadSettings, saveNewLead, closeNewLeadSheet,
    confirmSignOut, openOrgProfileForm, closePlacementCompare, handoffReferrals,
  } = app;

  if (!loaded) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
      </SafeAreaView>
    );
  }

  if (!session) {
    return (
      <>
        <StatusBar style="dark" />
        <LoginScreen onSignedIn={() => {}} />
      </>
    );
  }

  if (passwordRecovery) {
    return (
      <>
        <StatusBar style="dark" />
        <ResetPasswordScreen email={session.user?.email ?? null} onDone={() => setPasswordRecovery(false)} />
      </>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={wideWeb ? styles.desktopShell : styles.appShell}>
        {wideWeb ? SideNav({ app }) : null}
        <View style={wideWeb ? styles.desktopMain : styles.screen}>
          {/* Four tabs (Home, Cases, Directory, Referrals). Match is a screen with no tab: it opens from a case file or from Quick match on Home.
              The key gives each screen its own scroll view. Home, Cases, Match and Referrals each return a ScrollView in this slot; without
              a key the one native view is reused and its scroll position carries from screen to screen (Match opening scrolled down). What a
              screen shows lives in the model, so remounting loses nothing typed: only the scroll position, an open dropdown, and the sample
              banner's "removing" spinner start again. */}
          <View key={tab} style={wideWeb ? styles.desktopScreen : styles.screen}>{tab === 'home' ? HomeScreen({ app }) : tab === 'match' ? MatchScreen({ app }) : tab === 'cases' ? CasesScreen({ app }) : tab === 'directory' ? DirectoryScreen({ app }) : ReferralsScreen({ app })}</View>
        </View>
        {wideWeb ? null : BottomNav({ app })}
      </View>
      {PartnerDetailModal({ app })}
      {AddPartnerModal({ app })}
      {OrgProfileModal({ app })}
      {AddReferralModal({ app })}
      {selectedPartner ? null : <LogTouchModal app={app} />}
      {WelcomeModal({ app })}
      {NotifPrePromptModal({ app })}
      {PacketComposeModal({ app })}
      {OutcomeCaptureModal({ app })}
      {CaseDetailModal({ app })}
      {NewCaseModal({ app })}
      <NewLeadSheet
        visible={showNewLead}
        targetMinutes={leadSettings.leadResponseTargetMinutes}
        initialDraft={leadSheetRetry?.draft ?? null}
        notice={leadSheetRetry?.message}
        retry={Boolean(leadSheetRetry?.retryable)}
        onClose={closeNewLeadSheet}
        onSave={saveNewLead}
      />
      <BusinessDashboard
        visible={showBusinessDashboard}
        cases={cases}
        referrals={referrals}
        data={businessData}
        loading={businessLoading}
        error={businessError}
        benchmarksEntitled={entitlements.entitlements.benchmarks}
        leadResponseTargetMinutes={leadSettings.leadResponseTargetMinutes}
        onClose={() => setShowBusinessDashboard(false)}
        onRefresh={() => { void refreshBusiness(); }}
        onOpenCase={(caseId) => {
          setShowBusinessDashboard(false);
          afterSheetCloses(() => openCase(caseId));
        }}
      />
      <MatchExplanationSheet
        visible={showMatchExplanation}
        userId={activeUserId}
        profile={draftMatchProfile}
        ranked={matches}
        onClose={() => setShowMatchExplanation(false)}
      />
      <DayReviewSheet
        visible={showDayReview}
        userId={activeUserId}
        cases={cases}
        contacts={allCaseContacts}
        partners={partners}
        followUps={followUps}
        referrals={referrals}
        directoryEntitled={entitlements.entitlements.directory}
        leadResponseMinutes={leadSettings.leadResponseTargetMinutes}
        licenseConcernFor={(partnerId) => integrityByPartner.get(partnerId)?.licenseConcern ?? null}
        onClose={() => { setShowDayReview(false); setDayReviewRecorder(null); }}
        onSaved={() => refreshAfterServerChange()}
        startWithRecorder={dayReviewRecorder}
        incomingShare={pendingShare && pendingShare.userId !== null && pendingShare.userId !== activeUserId ? null : pendingShare}
        onIncomingShareTaken={(id) => {
          setPendingShares((current) => current.filter((share) => share.id !== id));
          // Taken: the same text shared again on purpose opens again; only
          // iOS's own double delivery, seconds apart, is still dropped.
          const taken = pendingShares.find((share) => share.id === id);
          if (taken && lastShareRef.current && lastShareRef.current.key === taken.key) lastShareRef.current = { ...lastShareRef.current, at: Math.min(lastShareRef.current.at, Date.now() - 55_000) };
        }}
        onRecordersChanged={(reviewed) => {
          if (reviewed) lowerRecordingsWaiting(reviewed.recorder, reviewed.count);
          void refreshFieldyWaiting(true);
        }}
      />
      <PartnerImportSheet
        visible={showPartnerImport}
        userId={activeUserId}
        partners={partners}
        directoryEntitled={entitlements.entitlements.directory}
        onClose={() => setShowPartnerImport(false)}
        onImported={(result) => {
          // Once per import, not per partner.
          if (result.added || result.linked) countUse('partners_imported');
          // The new partners come in with the next read of the network.
          if (result.added || result.linked) refreshAfterServerChange();
        }}
      />
      <GlobalDirectoryScreen
        visible={showGlobalDirectory}
        entitled={entitlements.entitlements.directory}
        entitlementKnown={Boolean(entitlements.loadedAt)}
        userId={activeUserId}
        importedGlobalIds={new Set(partners.map((partner) => partner.globalPartnerId).filter((id): id is string => Boolean(id)))}
        onClose={() => setShowGlobalDirectory(false)}
        onImported={(importedPartner, _globalId, initiatingUserId) => {
          if (activeUserIdRef.current !== initiatingUserId) return;
          // A directory listing was added to the network.
          countUse('partner_added');
          const serialBeforeRead = localChangeSerialRef.current;
          void refreshSnapshot(initiatingUserId)
            .then((snapshot) => {
              if (!snapshot || activeUserIdRef.current !== initiatingUserId) return;
              // A change saved while this read was in flight wins; the next
              // refresh brings the imported program in instead.
              if (localChangeSerialRef.current === serialBeforeRead && !mutationActiveRef.current) applySnapshot(snapshot, false);
              else setPartners((current) => current.some((item) => item.id === importedPartner.id) ? current : [importedPartner, ...current]);
              // Follow-up timeline: an imported program gets its first step too
              // (it waits until the program is on screen).
              if (snapshot.partners.some((item) => item.id === importedPartner.id)) scheduleFirstPartnerFollowUp(importedPartner.id);
            })
            .catch((error) => {
              if (activeUserIdRef.current === initiatingUserId) {
                Alert.alert('Program added; refresh needed', describeError(error));
              }
            });
        }}
      />
      <WorkspaceScreen
        visible={showWorkspace}
        userId={activeUserId}
        entitlements={entitlements}
        onClose={() => setShowWorkspace(false)}
        onSignOut={confirmSignOut}
        onWorkspaceChanged={() => {
          setShowWorkspace(false);
          setWorkspaceEpoch((epoch) => epoch + 1);
        }}
        onEditDirectoryProfile={() => { void openOrgProfileForm(); }}
        onLeadSettingsChanged={() => { void reloadLeadSettings(); }}
        onAccountDeleted={() => {
          setShowWorkspace(false);
          cancelReferralFitNotifications().catch(() => undefined);
          resetAccountState();
        }}
      />
      <PlacementRequestSheet
        request={placementSheet}
        senderName={senderName}
        onClose={() => setPlacementSheet(null)}
        onSent={placement.replace}
        onOpenAnswers={(requestId) => {
          setPlacementSheet(null);
          afterSheetCloses(() => setPlacementCompareId(requestId));
        }}
      />
      <HandoffsSheet
        visible={showHandoffs}
        referrals={handoffReferrals}
        partnersById={partnerById}
        caseNamesFor={handoffCaseNames}
        onClose={() => setShowHandoffs(false)}
        onChanged={() => { void refreshFromServer('pull').catch(() => undefined); }}
      />
      <PlacementCompare
        requestId={placementCompareId}
        placement={placement}
        partnersById={partnerById}
        senderName={senderName}
        labelFor={placementLabelFor}
        integrityFor={(partnerId) => integrityByPartner.get(partnerId)}
        familyCostLineFor={placementCostLine}
        canChoose={placementMatchSaved}
        onClose={closePlacementCompare}
        onSwitch={setPlacementCompareId}
        onChoose={choosePlacementProgram}
      />
      {DoneSheet({ app })}
      {outreach?.origin === 'root' ? OutreachSheetView({ app }) : null}
      {NextStepSheet({ app })}
      {SnoozeSheet({ app })}
      {QuickAddSheet({ app })}
      {ContactPickSheet({ app })}
      {TodayQuickNoteSheet({ app })}
      {RejectedWritesSheet({ app })}
      {AttachCaseSheet({ app })}
    </SafeAreaView>
  );
}
