import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  clientPopulations,
  financialRelationshipLabel,
  formatMoney,
  InsuranceNetworkPreference,
  locationPreferences,
  partnerTypes,
  ReferralMatch,
  stateOptions,
  therapyOptions,
} from '../../data';
import { isPopulationNeed, knownMonthlyCostForPartner, monthlyCostForPartner } from '../../lib/matching';
import { bedForFromPopulation, type BedFor } from '../../lib/beds';
import { parseWholeDollars } from '../../lib/business';
import { planNetworkStatusForPartner, planStatusLine } from '../../lib/insurance';
import { familyCostCardLine } from '../../lib/family-cost';
import { ShieldChip } from '../../lib/CredentialsCard';
import { latestRequestForMatch, requestProgress } from '../../lib/placement-requests';
import { matchCriteriaLine, matchStatusLine } from '../../lib/case-hub';
import { AssessedLevelNote } from '../../lib/LevelOfCareCard';
import SampleBadge from '../../lib/SampleBadge';
import { partnerIsSample } from '../../lib/sample-data';
import { partnerTypeLabel } from '../helpers/partners';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { EmptyState } from '../components/EmptyState';
import { FormField } from '../components/FormField';
import { DropdownField } from '../components/DropdownField';
import { Pill } from '../components/Pill';
import { MultiSelectDropdown } from '../components/MultiSelectDropdown';
import { renderHeader } from './chrome';
import type { AppModel } from '../useAppModel';

// The Match screen: who fits this client. It is not a tab. It opens from a
// case file ("Find programs": that case's saved match, or a new one started
// from the case) or from Quick match on Home (no case). The header says which
// case it is for and its Back goes to that case file (src/lib/case-hub.ts).
export function MatchScreen({ app }: { app: AppModel }) {
  const {
    partnerById, matchCase, matchOrigin, NAV_ITEMS, matchFormEdited, matchChangedElsewhere, closeMatchScreen, clearQuickMatch, undoMatchEdits,
    setSelectedPartner, setShowMatchExplanation, selectedMatchId, matchClientLabel, setMatchClientLabel, matchType, setMatchType,
    matchInsurance, setMatchInsurance, matchNetworkPreferences, matchState, setMatchState, matchBudget, setMatchBudget, matchTherapies,
    matchPopulation, setMatchPopulation, matchLocationPreference, setMatchLocationPreference, matchMustHave, bedFilterOn, setBedFilterOn, bedFor,
    setBedFor, matchFromAnswers, setMatchFromAnswers, matchClientLabelRef, insuranceDropdownOptions, matchCaseId, matchCaseVobs, placement,
    placementAvailable, matchAssessment, integrityByPartner, bedLineForPartner, matches, activeReferralMatches,
    updateMatchTherapies, toggleMustHave, toggleMatchNetworkPreference, removeReferralMatch, saveCurrentReferralMatch,
    openMatchedReferral, openPlacementSheet, openPlacementCompare, familyCostFor, openPacketComposer, openPacketForAssigned, quickRequestVob,
    partners, sampleIdx, matchFormIsSample,
  } = app;
  const activeMatch = activeReferralMatches.find((item) => item.id === selectedMatchId);
  // No case behind the form: a Quick match. Nothing is saved, sent or asked
  // from it until it has a case.
  const quickMatch = !matchCaseId;
  const originLabel = NAV_ITEMS.find((item) => item.key === matchOrigin)?.label || 'Home';
  const assignedPartner = activeMatch?.assignedPartnerId ? partnerById.get(activeMatch.assignedPartnerId) : undefined;
  // Placement Request: the newest request for this match and how many answered.
  const asked = activeMatch && placementAvailable ? latestRequestForMatch(placement.state.requests, activeMatch.id) : null;
  const askedProgress = asked ? requestProgress(asked, new Date()) : null;
  // Sample workspace: one of the practice's own matches never lists a sample
  // program, so with only sample programs on file the list is empty. Say why.
  const onlySamplePrograms = !matchFormIsSample && partners.length > 0 && partners.every((partner) => partnerIsSample(partner, sampleIdx));
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
      {renderHeader(app, undefined, matchCase
        ? { text: 'Back to case', label: `Back to the case file for ${matchCase.title}`, onPress: closeMatchScreen }
        : { text: `Back to ${originLabel}`, label: `Back to ${originLabel}`, onPress: closeMatchScreen })}
      <View style={styles.screenIntro}>
        <Text accessibilityRole="header" style={styles.screenTitle}>{matchCase ? `Programs for ${matchCase.title}` : quickMatch ? 'Quick match' : 'Programs for this case'}</Text>
        {/* A sample case's match (or a saved sample match): marked, and it ranks sample programs only. */}
        <SampleBadge sample={matchFormIsSample} style={styles.sampleBadgeBelow} />
        <Text style={styles.screenSubtitle}>Clinical and financial fit come first. Relationship history is used only when fit is equal.</Text>
      </View>

      {/* What is saved for this case: status, program answers, the packet. */}
      {activeMatch ? (
        <View style={styles.matchCaseCard}>
          <View style={styles.savedMatchTop}>
            <View style={[styles.savedMatchIcon, activeMatch.status === 'Referred' && styles.savedMatchIconComplete]}><AppIcon name={activeMatch.status === 'Referred' ? 'checkmark' : 'person-outline'} size={16} color={activeMatch.status === 'Referred' ? COLORS.white : COLORS.forest} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.matchCaseCardTitle}>{activeMatch.status === 'Referred' ? matchStatusLine(activeMatch, assignedPartner?.organization) : 'Matching in progress'}</Text>
              <Text style={styles.matchCaseCardMeta}>Saved match: {matchCriteriaLine(activeMatch)}</Text>
            </View>
          </View>
          {quickMatch ? <Text style={styles.matchCaseCardNote}>This match has no case yet. Tap Save to a case to pick it.</Text> : null}
          <View style={styles.matchCaseCardActions}>
            {asked && askedProgress ? (
              <TouchableOpacity accessibilityLabel={`Program answers for ${activeMatch.clientLabel}: ${askedProgress.label}`} accessibilityRole="button" style={styles.savedMatchAnswersButton} onPress={() => openPlacementCompare(asked.request.id)}>
                <AppIcon name="chatbubbles-outline" size={13} color={COLORS.forest} />
                <Text style={styles.savedMatchPacketButtonText}>Program answers {askedProgress.answered}/{askedProgress.total}</Text>
              </TouchableOpacity>
            ) : null}
            {activeMatch.status === 'Referred' && assignedPartner ? (
              <TouchableOpacity accessibilityLabel={`Send packet for ${activeMatch.clientLabel}`} accessibilityRole="button" style={styles.savedMatchAnswersButton} onPress={() => openPacketForAssigned(activeMatch)}>
                <AppIcon name="paper-plane-outline" size={13} color={COLORS.forest} />
                <Text style={styles.savedMatchPacketButtonText}>Send packet</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity accessibilityLabel={`Remove the saved match for ${activeMatch.clientLabel}`} accessibilityRole="button" style={styles.savedMatchRemoveButton} onPress={() => removeReferralMatch(activeMatch)}>
              <AppIcon name="close-circle-outline" size={14} color={COLORS.coral} />
              <Text style={styles.savedMatchRemoveButtonText}>Remove</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : quickMatch ? (
        <View style={styles.matchCaseCard}>
          <Text style={styles.matchCaseCardTitle}>Not for a case yet</Text>
          <Text style={styles.matchCaseCardNote}>Look up programs freely. To save this match, send a packet, assign, or ask programs, you pick the case first: each of those goes on a family’s file.</Text>
          <View style={styles.matchCaseCardActions}>
            <TouchableOpacity accessibilityLabel="Start over: clear this quick match" accessibilityRole="button" style={styles.savedMatchAnswersButton} onPress={clearQuickMatch}>
              <AppIcon name="refresh-outline" size={13} color={COLORS.forest} />
              <Text style={styles.savedMatchPacketButtonText}>Start over</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <Text style={[styles.noSavedMatches, styles.matchCaseCardSpacing]}>Not saved yet. Check the fields below, then tap Save match: it is saved to this case.</Text>
      )}

      {/* "See matches from these answers": what the family's assessment filled in, and what to check (src/lib/assessment-match.ts). */}
      {matchFromAnswers && matchCaseId === matchFromAnswers.caseId ? (
        <View style={styles.infoCard} accessibilityLiveRegion="polite">
          <View style={styles.caseSectionHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.infoTitle}>Filled in from the family’s assessment</Text>
              <Text style={styles.caseSectionHint}>Check each field below, then save the match.</Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Hide this note" onPress={() => setMatchFromAnswers(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <AppIcon name="close" size={18} color={COLORS.gray} />
            </TouchableOpacity>
          </View>
          {matchFromAnswers.used.map((line) => <Text key={`u-${line}`} style={styles.caseSectionHint}>✓ {line}</Text>)}
          {matchFromAnswers.toCheck.map((line) => <Text key={`c-${line}`} style={styles.caseSectionHint}>To check: {line}</Text>)}
          {matches.length ? (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Draft the explanation for the family" onPress={() => setShowMatchExplanation(true)} style={styles.askProgramsButton}>
              <AppIcon name="chatbubbles-outline" size={18} color={COLORS.forest} />
              <View style={{ flex: 1 }}>
                <Text style={styles.askProgramsTitle}>Draft for the family</Text>
                <Text style={styles.askProgramsBody}>Why the top programs fit, in this order, ready to send.</Text>
              </View>
              <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
            </TouchableOpacity>
          ) : <Text style={styles.caseSectionHint}>No program fits these answers yet. Loosen a field or add partners.</Text>}
        </View>
      ) : null}

      <View style={styles.filterCard}>
        <View style={styles.matchEditorHeader}>
          <View>
            <Text style={styles.matchEditorTitle}>{activeMatch ? 'Edit referral match' : 'New referral match'}</Text>
            <Text style={styles.matchEditorStatus}>{activeMatch?.status === 'Referred' ? 'Referred · update or reuse these criteria' : 'Matching criteria'}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={quickMatch ? 'Save to a case: pick the case this match is for' : 'Save match'} style={styles.saveMatchButton} onPress={() => { void saveCurrentReferralMatch(); }}>
            <AppIcon name="bookmark" size={15} color={COLORS.forest} />
            <Text style={styles.saveMatchButtonText}>{quickMatch ? 'Save to a case' : 'Save match'}</Text>
          </TouchableOpacity>
        </View>
        {/* Typed since it was loaded or saved: leaving by a tab keeps the changes; they are saved only by Save match (or a packet, a referral, a request).
            Also changed elsewhere meanwhile (a teammate, another device): the screen says so, and a save asks which one to keep. */}
        {matchFormEdited ? (
          <View style={styles.matchEditedRow} accessibilityLiveRegion="polite">
            <Text style={styles.matchEditedText}>Changes not saved yet.</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Undo changes: put the saved match back" onPress={undoMatchEdits} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={styles.matchEditedUndo}>{matchChangedElsewhere ? 'Use the newer one' : 'Undo changes'}</Text>
            </TouchableOpacity>
            {matchChangedElsewhere ? <Text style={styles.matchEditedNote}>This match was changed elsewhere since you opened it. Saving asks which one to keep.</Text> : null}
          </View>
        ) : null}
        <FormField inputRef={matchClientLabelRef} label="CLIENT / FAMILY LABEL *" value={matchClientLabel} onChangeText={setMatchClientLabel} placeholder="Use initials or a private label" />
        <Text style={styles.privacyHint}><AppIcon name="lock-closed" size={13} color={COLORS.gray} /> Keep this de-identified; avoid protected health information.</Text>

        <DropdownField
          label="LEVEL OF CARE / PROVIDER"
          value={matchType}
          icon="business-outline"
          onChange={setMatchType}
          options={[{ label: 'Any level of care', value: 'Any type' }, ...partnerTypes.map((type) => ({ label: type, value: type }))]}
        />
        {/* Level-of-care assessment of the match's case: still editable; a gentle note if moved away. */}
        <AssessedLevelNote assessment={matchAssessment} matchLevel={matchType as ReferralMatch['levelOfCare']} />

        <DropdownField
          label="GEOGRAPHY"
          value={matchState}
          icon="location-outline"
          onChange={(state) => { setMatchState(state); setMatchInsurance('Cash pay'); }}
          options={[{ label: 'Any Location', value: 'ANY' }, ...stateOptions.map((state) => ({ label: state.name, value: state.code }))]}
        />

        <Text style={styles.fieldLabel}>INSURANCE NETWORK</Text>
        <View style={styles.networkPreferenceRow}>
          {(['In-network', 'Out-of-network'] as InsuranceNetworkPreference[]).map((preference) => {
            const selected = matchNetworkPreferences.includes(preference);
            return (
              <TouchableOpacity
                key={preference}
                accessibilityLabel={`${preference}: ${selected ? 'selected' : 'not selected'}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                activeOpacity={0.78}
                onPress={() => toggleMatchNetworkPreference(preference)}
                style={[styles.networkPreferenceOption, selected && styles.networkPreferenceOptionSelected]}
              >
                <AppIcon name={selected ? 'checkbox' : 'square-outline'} size={21} color={selected ? COLORS.forest : COLORS.gray} />
                <Text style={[styles.networkPreferenceText, selected && styles.networkPreferenceTextSelected]}>{preference}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={styles.networkPreferenceHint}>{matchInsurance === 'Cash pay'
          ? 'This preference applies after you select an insurance provider.'
          : matchNetworkPreferences.length === 2
            ? 'Showing both contracted and out-of-network options. Verify benefits before placement.'
            : `Showing ${matchNetworkPreferences[0].toLowerCase()} options for ${matchInsurance}. Verify benefits before placement.`}</Text>

        <DropdownField
          label="PAYMENT / INSURANCE"
          value={matchInsurance}
          icon="card-outline"
          onChange={setMatchInsurance}
          options={insuranceDropdownOptions}
        />
        <Text style={styles.insuranceHint}>{matchState === 'ANY' ? 'Showing cash pay and major national providers.' : `Medicaid and regional ${stateOptions.find((state) => state.code === matchState)?.name} plans are listed first. Verify benefits and network status.`}</Text>
        {matchInsurance === 'Cash pay' ? (
          <View style={styles.budgetRow}>
            <View style={styles.budgetIcon}><AppIcon name="wallet-outline" size={18} color={COLORS.forest} /></View>
            <View style={{ flex: 1 }}><Text style={styles.inputCaption}>Maximum cash budget, per month</Text><TextInput value={matchBudget} onChangeText={setMatchBudget} keyboardType="number-pad" placeholder="Optional" style={styles.inlineInput} /></View>
            <Text style={styles.budgetValue}>{!matchBudget.trim() ? 'Any budget' : parseWholeDollars(matchBudget) === undefined ? 'Check the amount' : formatMoney(parseWholeDollars(matchBudget) || 0)}</Text>
          </View>
        ) : null}

        <Text style={styles.fieldLabel}>CLIENT</Text>
        <View style={styles.wrapPills}>
          {clientPopulations.map((population) => <Pill key={population} label={population === 'Any' ? 'Any adult or teen' : population} active={matchPopulation === population} onPress={() => setMatchPopulation(population)} />)}
        </View>
        <Text style={styles.matchFieldHint}>A requirement, not a preference: a client marked Women never sees a men-only program, and an adolescent never sees an adult-only one.</Text>

        <Text style={styles.fieldLabel}>HAS A BED FOR</Text>
        <View style={styles.wrapPills}>
          <Pill
            label={bedFilterOn ? 'Required' : 'Not required'}
            active={bedFilterOn}
            icon={bedFilterOn ? 'checkmark-circle' : undefined}
            onPress={() => {
              if (!bedFilterOn) setBedFor(bedForFromPopulation(matchPopulation));
              setBedFilterOn(!bedFilterOn);
            }}
          />
          {bedFilterOn ? (['men', 'women', 'any'] as BedFor[]).map((option) => (
            <Pill key={option} label={option === 'men' ? 'Men' : option === 'women' ? 'Women' : 'Anyone'} active={bedFor === option} onPress={() => setBedFor(option)} />
          )) : null}
        </View>
        <Text style={styles.matchFieldHint}>{bedFilterOn
          ? 'A program whose directory listing confirmed no bed today is hidden. A program that has not said stays, and sorts below confirmed openings among equal fit.'
          : 'Turn on to hide programs that confirmed they are full today. The client above pre-selects men or women; counts come live from the directory.'}</Text>

        <Text style={styles.fieldLabel}>LOCATION PREFERENCE</Text>
        <View style={styles.wrapPills}>
          {locationPreferences.map((preference) => <Pill key={preference} label={preference} active={matchLocationPreference === preference} onPress={() => setMatchLocationPreference(preference)} />)}
        </View>
        <Text style={styles.matchFieldHint}>{matchState === 'ANY' ? 'Choose a state above to score close-to-family or away-from-home.' : 'Away from home searches every state and ranks programs outside this one first; the other choices keep the search to this state plus nationwide programs.'}</Text>

        <MultiSelectDropdown
          label="THERAPEUTIC NEEDS"
          values={matchTherapies}
          options={therapyOptions}
          onChange={updateMatchTherapies}
          icon="medkit-outline"
        />
        {matchTherapies.length ? (
          <View style={styles.mustHaveBlock}>
            <Text style={styles.inputCaption}>Tap a need to make it a must-have. Must-haves hide programs that lack them; the rest shape the score.</Text>
            <View style={[styles.wrapPills, { marginTop: 8 }]}>
              {matchTherapies.map((need) => {
                const required = isPopulationNeed(need) || matchMustHave.includes(need);
                return (
                  <Pill
                    key={need}
                    label={required ? `${need} · must have` : need}
                    active={required}
                    disabled={isPopulationNeed(need)}
                    icon={required ? 'lock-closed' : undefined}
                    onPress={() => toggleMustHave(need)}
                  />
                );
              })}
            </View>
          </View>
        ) : null}
      </View>

      <View style={styles.resultsHeading}>
        <View>
          <Text style={styles.sectionTitle}>Recommended matches</Text>
          <Text style={styles.resultsCount}>{matches.length} eligible {matches.length === 1 ? 'option' : 'options'}</Text>
        </View>
        <View style={styles.rankBadge}><AppIcon name="shield-checkmark" size={14} color={COLORS.forest} /><Text style={styles.rankBadgeText}>Fit ranked</Text></View>
      </View>

      {/* Placement Request: ask several of these programs at once. Hidden on a server without the feature. */}
      {placementAvailable && matches.length ? (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ask programs about beds, fit and cost" onPress={() => { void openPlacementSheet(); }} style={styles.askProgramsButton}>
          <AppIcon name="paper-plane-outline" size={18} color={COLORS.forest} />
          <View style={{ flex: 1 }}>
            <Text style={styles.askProgramsTitle}>Ask programs</Text>
            <Text style={styles.askProgramsBody}>One de-identified request to up to 8 of these programs. Compare their answers side by side.</Text>
          </View>
          <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
        </TouchableOpacity>
      ) : null}

      {/* Why these programs: the ranking in plain words for the family. Explains the order, never changes it. */}
      {matches.length ? (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Explain these programs to the family" onPress={() => setShowMatchExplanation(true)} style={styles.askProgramsButton}>
          <AppIcon name="chatbubbles-outline" size={18} color={COLORS.forest} />
          <View style={{ flex: 1 }}>
            <Text style={styles.askProgramsTitle}>Explain to the family</Text>
            <Text style={styles.askProgramsBody}>Why these programs, in plain words and in this order, ready to send by text or email.</Text>
          </View>
          <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
        </TouchableOpacity>
      ) : null}

      {matches.length ? matches.slice(0, 8).map((match, index) => (
        <View key={match.partner.id} style={[styles.matchCard, index === 0 && styles.bestMatchCard]}>
          <TouchableOpacity onPress={() => setSelectedPartner(match.partner)} activeOpacity={0.85} style={styles.matchCardContent}>
            <View style={styles.matchRank}><Text style={[styles.matchRankText, index === 0 && { color: COLORS.white }]}>{index + 1}</Text></View>
            <View style={styles.matchMain}>
              <View style={styles.matchTopLine}>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={2} style={styles.matchOrg}>{match.partner.organization}</Text>
                  <SampleBadge sample={partnerIsSample(match.partner, sampleIdx)} style={styles.sampleBadgeBelow} />
                  <Text numberOfLines={1} style={styles.matchLocation}>{partnerTypeLabel(match.partner)} · {match.partner.city}, {match.partner.state}</Text>
                </View>
                <View style={styles.scoreBlock}><Text style={styles.scoreNumber}>{Math.round(match.total)}</Text><Text style={styles.scoreLabel}>FIT / 100</Text></View>
              </View>
              <View style={styles.matchReason}>
                <AppIcon name="checkmark-circle" size={17} color={COLORS.forest} />
                <Text style={styles.matchReasonText}>{[
                  match.requiredNeeds.length ? `Required: ${match.requiredNeeds.join(', ')}` : '',
                  match.matchedNeeds.length ? `Offers ${match.matchedNeeds.join(', ')}` : '',
                  match.missingNeeds.length ? `Not listed: ${match.missingNeeds.join(', ')}` : '',
                ].filter(Boolean).join(' · ') || 'Meets every requirement'}</Text>
              </View>
              <View style={styles.matchDetails}>
                <Text numberOfLines={1} style={[styles.matchDetailText, styles.matchInsuranceText]}>{matchInsurance === 'Cash pay'
                  ? match.partner.insurance.slice(0, 2).join(' · ') || 'Cash pay'
                  : `${match.networkStatus} · ${matchInsurance}`}</Text>
                <Text numberOfLines={1} style={styles.matchPriceText}>{knownMonthlyCostForPartner(match.partner) == null ? 'Cost not on file' : `${formatMoney(monthlyCostForPartner(match.partner))}/month`}</Text>
              </View>
              {bedLineForPartner(match.partner) ? (
                <Text numberOfLines={1} style={bedLineForPartner(match.partner).endsWith('Unconfirmed') ? styles.bedLineUnconfirmed : styles.bedLineOpen}>{bedLineForPartner(match.partner)}</Text>
              ) : null}
              {matchInsurance !== 'Cash pay' ? (() => {
                // Honest label: the directory's network status is what the
                // program reports ("per program"); a VOB answer on the linked
                // case is what the carrier said, for that family only.
                const line = planStatusLine(planNetworkStatusForPartner(match.partner, matchInsurance), matchCaseVobs, match.partner.id);
                return <Text numberOfLines={1} style={line.confirmed ? styles.bedLineOpen : styles.bedLineUnconfirmed}>{line.text}</Text>;
              })() : null}
              {(() => {
                // What the family would pay, from the linked case's benefits.
                // Shown only; the score and the order above never read it.
                const cost = familyCostFor(matchCaseId, matchInsurance, match.partner, match.networkStatus);
                return cost ? <Text numberOfLines={2} style={cost.known ? styles.familyCostLine : styles.bedLineUnconfirmed}>{familyCostCardLine(cost)}{cost.known && cost.balanceBilling ? ' · balance billing possible' : ''}</Text> : null;
              })()}
              {/* Credentials on file (Program Integrity Watch). Shown only; the score and the order never read it. */}
              {integrityByPartner.has(match.partner.id) ? <View style={styles.credentialChipRow}><ShieldChip integrity={integrityByPartner.get(match.partner.id)} /></View> : null}
              {match.verifyBenefits || match.disclosure || matchInsurance !== 'Cash pay' ? (
                <View style={styles.matchFlags}>
                  {match.verifyBenefits ? <View style={styles.verifyBadge}><AppIcon name="alert-circle-outline" size={12} color={COLORS.inkSoft} /><Text style={styles.verifyBadgeText}>Verify benefits</Text></View> : null}
                  {matchInsurance !== 'Cash pay' ? (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Request a verification of benefits from ${match.partner.organization}`} onPress={() => quickRequestVob(match.partner, matchCaseId || undefined)} style={styles.verifyBadge}>
                      <AppIcon name="shield-checkmark-outline" size={12} color={COLORS.forest} /><Text style={[styles.verifyBadgeText, { color: COLORS.forest }]}>Request VOB</Text>
                    </TouchableOpacity>
                  ) : null}
                  {match.disclosure ? <View style={styles.disclosureBadge}><AppIcon name="information-circle-outline" size={12} color={COLORS.coral} /><Text style={styles.disclosureBadgeText}>Disclosed relationship · {financialRelationshipLabel(match.partner.financialRelationship)}</Text></View> : null}
                </View>
              ) : null}
            </View>
          </TouchableOpacity>
          <View style={styles.matchActionRow}>
            <TouchableOpacity style={styles.packetButton} onPress={() => openPacketComposer(match.partner, match)}>
              <AppIcon name="document-text" size={16} color={COLORS.forest} />
              <Text style={styles.packetButtonText}>Send packet</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Assign and refer ${matchClientLabel.trim() || 'this client'} to ${match.partner.organization}`}
              style={[styles.assignReferralButton, styles.matchActionFlex]}
              onPress={() => openMatchedReferral(match.partner.id)}
            >
              <AppIcon name="paper-plane" size={16} color={COLORS.white} />
              <Text style={styles.assignReferralButtonText} numberOfLines={1}>Assign & refer {matchClientLabel.trim() || 'this client'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )) : onlySamplePrograms
        ? <EmptyState icon="search-outline" title="No programs of your own yet" body="Sample programs are not shown for a real family. Add a program in Directory to see matches here. To see matching work, open a sample case and tap Find programs." />
        : <EmptyState icon="search-outline" title="No eligible matches yet" body="Broaden one of the filters or add another partner to the directory." />}
    </ScrollView>
  );
}
