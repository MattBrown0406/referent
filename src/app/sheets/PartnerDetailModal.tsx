import { ActivityIndicator, Alert, Linking, Modal, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { financialRelationshipLabel, formatMoney, shortDate } from '../../data';
import {
  hasFinancialRelationship,
  knownMonthlyCostForPartner,
  monthlyCostForPartner,
  networkCapabilitiesForPartner,
  typesForPartner,
} from '../../lib/matching';
import { bedsCadenceLine, bedsLine } from '../../lib/beds';
import { describeDue, outreachTimeline, partnerTarget } from '../../lib/outreach';
import { memberDisplayName } from '../../lib/org';
import { directoryCostLabel, directoryMissingFields, directoryMissingFieldsMessage, PRIVATE_PAY_ONLY } from '../../lib/directory-submission';
import { billsOutOfNetwork, formatDays, formatRate } from '../../lib/outcomes';
import CredentialsCard, { credentialProgramForPartner } from '../../lib/CredentialsCard';
import ProgramInviteCard from '../../lib/ProgramInviteCard';
import SampleBadge from '../../lib/SampleBadge';
import SampleGuardNotice from '../../lib/SampleGuardNotice';
import { partnerIsSample, sampleSendBlock } from '../../lib/sample-data';
import { countUse } from '../../lib/usage';
import { partnerAgenda, purposeDate, purposeLabel } from '../../lib/partner-purpose';
import { localDayOf } from '../helpers/dates';
import { partnerTypeLabel } from '../helpers/partners';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { Initials } from '../components/Initials';
import { OutreachSheetView } from './OutreachSheetView';
import { LogTouchModal } from './LogTouchModal';
import type { AppModel } from '../useAppModel';

export function PartnerDetailModal({ app }: { app: AppModel }) {
  const {
    touches, selectedPartner, setSelectedPartner, followUps, scorecards, activeCaseId, outreach, members, todayStamp, directorySubmitBusy,
    listingBeds, activeUserId, lastReferralByPartner, credentialIndex, openReferral, quickRequestVob, openOutreachForPartner, openEditPartner,
    sharePartner, submitPartnerForDirectory, openTouchLogger, toggleFavorite, sampleIdx,
  } = app;
  if (!selectedPartner) return null;
  // Sample workspace: a fictional program. It is marked, is never invited to
  // claim a listing, and never goes to the shared Directory.
  const agenda = partnerAgenda(followUps, selectedPartner.id);
  const samplePartner = partnerIsSample(selectedPartner, sampleIdx);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSelectedPartner(null)}>
      <SafeAreaView style={styles.modalPage}>
        <View style={styles.modalHandle} />
        <View style={styles.modalHeader}>
          <TouchableOpacity accessibilityLabel="Close partner profile" onPress={() => setSelectedPartner(null)} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
          <Text style={styles.modalHeaderTitle}>Partner profile</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={selectedPartner.favorite ? 'Remove partner from favorites' : 'Add partner to favorites'} accessibilityState={{ selected: selectedPartner.favorite }} onPress={() => toggleFavorite(selectedPartner.id)} style={styles.closeButton}><AppIcon name={selectedPartner.favorite ? 'heart' : 'heart-outline'} size={21} color={selectedPartner.favorite ? COLORS.coral : COLORS.ink} /></TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <View style={styles.profileHero}>
            <Initials name={selectedPartner.organization} size={68} />
            <Text style={styles.profileOrg}>{selectedPartner.organization}</Text>
            <Text style={styles.profileName}>{selectedPartner.name}</Text>
            <SampleBadge sample={samplePartner} style={styles.sampleBadgeCentered} />
            <View style={styles.profileMeta}><View style={[styles.typeBadge, styles.partnerTypeBadge]}><Text numberOfLines={2} style={styles.typeBadgeText}>{partnerTypeLabel(selectedPartner)}</Text></View><Text style={styles.metaText}>{selectedPartner.city}, {selectedPartner.state}</Text></View>
          </View>

          <View style={styles.profileActions}>
            <TouchableOpacity style={styles.profileAction} onPress={() => { if (!selectedPartner.phone) Alert.alert('No phone on file', 'Add a phone number in Edit.'); else openOutreachForPartner(selectedPartner, 'partner', undefined, 'call'); }}><AppIcon name="call" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Call</Text></TouchableOpacity>
            <TouchableOpacity style={styles.profileAction} onPress={() => { if (selectedPartner.email) Linking.openURL(`mailto:${selectedPartner.email}`).catch(() => Alert.alert('Unable to email', 'Set up a mail account on this device to send email.')); else Alert.alert('No email on file', 'Add an email address in Edit.'); }}><AppIcon name="mail" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Email</Text></TouchableOpacity>
            <TouchableOpacity style={styles.profileAction} onPress={() => openReferral('Outbound', selectedPartner.id)}><AppIcon name="paper-plane" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Refer</Text></TouchableOpacity>
            <TouchableOpacity accessibilityLabel={`Draft a follow-up to ${selectedPartner.organization || selectedPartner.name}`} style={styles.profileAction} onPress={() => openOutreachForPartner(selectedPartner, 'partner')}><AppIcon name="sparkles" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Follow up</Text></TouchableOpacity>
            <TouchableOpacity style={styles.profileAction} onPress={() => openTouchLogger(selectedPartner)}><AppIcon name="chatbox-ellipses" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Log touch</Text></TouchableOpacity>
            <TouchableOpacity style={styles.profileAction} onPress={() => sharePartner(selectedPartner)}><AppIcon name="share-social" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Share</Text></TouchableOpacity>
            <TouchableOpacity style={styles.profileAction} onPress={() => openEditPartner(selectedPartner)}><AppIcon name="create" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Edit</Text></TouchableOpacity>
          </View>

          <View style={styles.profileBalanceCard}>
            <View><Text style={styles.fieldLabel}>REFERRAL ACTIVITY</Text><Text style={styles.profileBalanceTitle}>{lastReferralByPartner[selectedPartner.id] ? `Last referral ${shortDate(lastReferralByPartner[selectedPartner.id])}` : 'No referrals yet'}</Text></View>
            <View style={styles.profileCounts}><Text style={styles.profileCount}><Text style={{ color: COLORS.forest }}>{selectedPartner.inbound}</Text> received</Text><Text style={styles.profileCount}><Text style={{ color: COLORS.blue }}>{selectedPartner.outbound}</Text> sent</Text></View>
          </View>
          {agenda.length ? <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Next conversations</Text>
            {agenda.map(row => <View style={styles.infoLine} key={row.id}><View style={{ flex: 1 }}>
              <Text style={styles.infoLabel}>{purposeLabel(row)} · {describeDue(purposeDate(row), undefined, new Date())}</Text>
              <Text style={styles.infoValue}>{row.title}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Complete: ' + row.title} onPress={() => app.completePartnerPurpose(row)}>
                <Text style={styles.saveText}>{row.kind === 'partner_promise' ? 'Mark promise kept' : 'Mark discussed'}</Text>
              </TouchableOpacity>
            </View></View>)}
          </View> : null}
          {hasFinancialRelationship(selectedPartner) ? (
            <View style={[styles.infoCard, { marginBottom: 12 }]}>
              <Text style={styles.infoTitle}>Disclosed relationship</Text>
              <View style={[styles.infoLine, { borderBottomWidth: 0 }]}>
                <AppIcon name="information-circle-outline" size={18} color={COLORS.coral} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.infoValue}>{financialRelationshipLabel(selectedPartner.financialRelationship)}{selectedPartner.financialRelationshipNote ? ` · ${selectedPartner.financialRelationshipNote}` : ''}</Text>
                  <Text style={styles.infoLabel}>Shown to families in every packet. Never part of the ranking.</Text>
                </View>
              </View>
            </View>
          ) : null}

          {(() => {
            // Live from the linked directory listing; programs only.
            const status = selectedPartner.globalPartnerId ? listingBeds[selectedPartner.globalPartnerId] : undefined;
            if (!status?.program) return null;
            const line = bedsLine(status);
            const cadence = bedsCadenceLine(status);
            const contact = [status.admissionsContactName, status.admissionsContactPhone].filter(Boolean).join(' · ');
            return (
              <View style={[styles.infoCard, { marginBottom: 12 }]}>
                <Text style={styles.infoTitle}>Beds today</Text>
                <View style={[styles.infoLine, { borderBottomWidth: 0 }]}>
                  <AppIcon name="information-circle-outline" size={18} color={COLORS.gray} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoValue}>{line ? line.replace('Beds today: ', '') : 'Not confirmed yet'}</Text>
                    {cadence ? <Text style={styles.infoLabel}>{cadence}</Text> : null}
                    {contact ? <Text style={styles.infoLabel}>Admissions: {contact}</Text> : null}
                    <Text style={styles.infoLabel}>Confirmed by the program in its directory listing. A count older than seven days reads as Unconfirmed.</Text>
                  </View>
                </View>
              </View>
            );
          })()}
          {/* Their directory listing: invite the program to claim it and keep it current
              (docs/PROGRAM_INVITES.md). After "Beds today", above "Shared directory" (the
              card points there for a partner not listed yet). Never for a sample program. */}
          {samplePartner ? null : (
            <ProgramInviteCard
              key={`invite-${selectedPartner.id}`}
              partner={selectedPartner}
              onInvited={() => countUse('program_invited')}
            />
          )}
          <CredentialsCard
            key={selectedPartner.id}
            program={credentialProgramForPartner(selectedPartner)}
            state={credentialIndex.state}
            today={todayStamp}
            whoLabel={(userId) => (!userId ? '' : userId === activeUserId.toLowerCase() ? 'you' : memberDisplayName(members, userId))}
            onChanged={credentialIndex.reload}
            canEditListing={credentialIndex.isPlatformAdmin}
          />
          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Staying in touch</Text>
            <View style={styles.infoLine}><AppIcon name="calendar-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Cadence</Text><Text style={styles.infoValue}>{selectedPartner.touchCadenceDays ? `Every ${selectedPartner.touchCadenceDays} days` : 'No cadence set'}</Text></View></View>
            <View style={styles.infoLine}><AppIcon name="time-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Last contact</Text><Text style={styles.infoValue}>{selectedPartner.lastContact ? shortDate(selectedPartner.lastContact) : 'Not recorded'}</Text></View></View>
            {(() => {
              const nextStep = outreachTimeline(partnerTarget(selectedPartner), followUps, [], [])
                .find((entry): entry is Extract<typeof entry, { kind: 'next' }> => entry.kind === 'next');
              return (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={nextStep ? `Next follow-up ${describeDue(nextStep.followUp.dueOn, nextStep.followUp.dueTime, new Date())}. Draft it now.` : 'No follow-up scheduled. Draft one now.'}
                  onPress={() => openOutreachForPartner(selectedPartner, 'partner')}
                  style={[styles.infoLine, { borderBottomWidth: 0 }]}
                >
                  <AppIcon name="sparkles-outline" size={18} color={COLORS.gray} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoLabel}>Next follow-up</Text>
                    <Text style={styles.infoValue}>{nextStep ? describeDue(nextStep.followUp.dueOn, nextStep.followUp.dueTime, new Date()) : 'None scheduled'}</Text>
                  </View>
                  <AppIcon name="chevron-forward" size={15} color={COLORS.gray} />
                </TouchableOpacity>
              );
            })()}
          </View>
          {(() => {
            // Track record from the partner_scorecard view — hidden until
            // the partner has actually received at least one referral.
            const scorecard = scorecards[selectedPartner.id];
            if (!scorecard || scorecard.referralsSent === 0) return null;
            // Outcomes loop: what the check-ins have recorded for this
            // program. Plain counts and rates for this workspace only —
            // never a ranking, never per person.
            const outOfNetwork = billsOutOfNetwork(selectedPartner);
            const details = [
              scorecard.decidedPlacements ? `${formatRate(scorecard.completionRate ?? null)} completed the program (${scorecard.completed ?? 0} of ${scorecard.decidedPlacements} decided)` : null,
              scorecard.medianDaysToAdmit != null ? `Typically ${formatDays(scorecard.medianDaysToAdmit)} from referral to admission` : null,
              scorecard.stillEnrolled ? `${scorecard.stillEnrolled} still enrolled` : null,
              outOfNetwork ? 'Bills some carriers out-of-network (from the directory listing)' : null,
            ].filter((line): line is string => Boolean(line));
            return (
              <View style={[styles.infoCard, { marginTop: 12 }]}>
                <Text style={styles.infoTitle}>Track record</Text>
                <View style={[styles.infoLine, { borderBottomWidth: 0 }]}>
                  <AppIcon name="ribbon-outline" size={18} color={COLORS.gray} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoValue}>
                      {scorecard.referralsSent} sent · {scorecard.admits} admitted{scorecard.avgFamilyExperience != null ? ` · ${scorecard.avgFamilyExperience}★ family experience` : ''}
                    </Text>
                    {details.map((line) => <Text key={line} style={styles.todayRowMeta}>{line}</Text>)}
                  </View>
                </View>
              </View>
            );
          })()}
          {(() => {
            const partnerTouches = touches.filter((touch) => touch.partnerId === selectedPartner.id).slice(0, 5);
            return partnerTouches.length ? (
              <View style={styles.touchLogList}>
                {partnerTouches.map((touch) => (
                  <View key={touch.id} style={styles.touchLogRow}>
                    <View style={styles.touchLogIcon}><AppIcon name={touch.kind === 'call' ? 'call' : touch.kind === 'text' ? 'chatbubble' : touch.kind === 'email' ? 'mail' : touch.kind === 'meeting' ? 'people' : 'ellipsis-horizontal'} size={14} color={COLORS.forest} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.touchLogTitle}>{touch.kind.charAt(0).toUpperCase() + touch.kind.slice(1)}</Text>
                      {touch.note ? <Text numberOfLines={1} style={styles.touchLogNote}>{touch.note}</Text> : null}
                    </View>
                    <Text style={styles.touchLogDate}>{shortDate(localDayOf(touch.occurredAt))}</Text>
                  </View>
                ))}
              </View>
            ) : null;
          })()}

          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Placement details</Text>
            <View style={styles.infoLine}><AppIcon name="wallet-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>{directoryCostLabel(typesForPartner(selectedPartner))}</Text><Text style={styles.infoValue}>{knownMonthlyCostForPartner(selectedPartner) == null ? 'Not on file' : formatMoney(monthlyCostForPartner(selectedPartner))}</Text></View></View>
            <View style={styles.infoLine}><AppIcon name="shield-checkmark-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Insurance (per program)</Text><Text style={styles.infoValue}>{selectedPartner.insurance.filter((plan) => plan !== PRIVATE_PAY_ONLY).map((plan) => `${plan} (${networkCapabilitiesForPartner(selectedPartner, plan).map((status) => status === 'In-network' ? 'IN' : 'OON').join(' + ')})`).join(' · ') || (selectedPartner.insurance.includes(PRIVATE_PAY_ONLY) ? 'Private pay only' : 'Not recorded')}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel={`Request a verification of benefits from ${selectedPartner.organization}`} onPress={() => quickRequestVob(selectedPartner, activeCaseId || undefined)} style={[styles.caseSectionAction, { alignSelf: 'flex-start', marginTop: 6 }]}><AppIcon name="shield-checkmark-outline" size={14} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Request VOB</Text></TouchableOpacity></View></View>
            <View style={styles.infoLine}><AppIcon name="location-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Service area</Text><Text style={styles.infoValue}>{selectedPartner.regions.join(' · ')}</Text></View></View>
          </View>

          <Text style={styles.infoTitleStandalone}>Therapeutic specialties</Text>
          <View style={styles.tagRow}>{selectedPartner.therapies.map((therapy) => <View key={therapy} style={styles.specialtyTag}><Text style={styles.specialtyText}>{therapy}</Text></View>)}</View>

          <Text style={styles.infoTitleStandalone}>Relationship notes</Text>
          <View style={styles.noteCard}><Text style={styles.noteText}>{selectedPartner.note || 'No notes yet.'}</Text></View>

          <Text style={styles.infoTitleStandalone}>Shared directory</Text>
          {(() => {
            // A sample program is never submitted: the reason, in place of the button.
            if (samplePartner) return <SampleGuardNotice message={sampleSendBlock('directory', { partner: selectedPartner }, sampleIdx)} style={styles.sampleNotice} />;
            // Linked to a listing: imported, already approved, or waiting for review.
            if (selectedPartner.globalPartnerId) {
              const status = selectedPartner.globalListingStatus;
              return (
                <View style={styles.noteCard}>
                  <View style={styles.directoryStatusRow}>
                    <View style={styles.typeBadge}><Text style={styles.typeBadgeText}>{status === 'pending' ? 'Pending review' : status === 'archived' ? 'Not currently listed' : 'In the shared directory'}</Text></View>
                  </View>
                  <Text style={styles.noteText}>
                    {status === 'pending'
                      ? 'ReferralFit is reviewing this listing. It will appear in the shared directory once it is approved, and it stays in your list either way.'
                      : status === 'archived'
                        ? 'This directory listing is not active right now. It stays in your list.'
                        : 'Other practices can find this listing in the Directory.'}
                  </Text>
                </View>
              );
            }
            // The server checks the row's own types, so an untyped partner is not ready.
            const missing = directoryMissingFields({
              organization: selectedPartner.organization,
              name: selectedPartner.name,
              types: selectedPartner.types || [],
              city: selectedPartner.city,
              state: selectedPartner.state,
              phone: selectedPartner.phone,
              email: selectedPartner.email,
              website: selectedPartner.website,
              monthlyCost: monthlyCostForPartner(selectedPartner),
              insurance: selectedPartner.insurance,
              insuranceNetworks: selectedPartner.insuranceNetworks,
            });
            const declined = Boolean(selectedPartner.directoryRejectedAt);
            return (
              <View style={styles.noteCard}>
                {declined ? (
                  <>
                    <View style={styles.directoryStatusRow}>
                      <View style={[styles.typeBadge, styles.directoryDeclinedBadge]}><Text style={[styles.typeBadgeText, styles.directoryDeclinedText]}>Not added to the directory</Text></View>
                    </View>
                    {selectedPartner.directoryReviewNote ? (
                      <Text style={styles.noteText}>Note from ReferralFit: {selectedPartner.directoryReviewNote}</Text>
                    ) : null}
                    <Text style={[styles.noteText, styles.directoryHint]}>It is still saved to your list. You can update it and submit it again. Your relationship notes stay private.</Text>
                  </>
                ) : null}
                {missing.length === 0 ? (
                  <>
                    {!declined ? <Text style={styles.noteText}>Saved to your list. ReferralFit reviews each submission before it appears in the shared directory. Your relationship notes stay private.</Text> : null}
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={declined ? 'Submit to directory again' : 'Submit to directory'}
                      accessibilityState={{ disabled: directorySubmitBusy, busy: directorySubmitBusy }}
                      disabled={directorySubmitBusy}
                      style={[styles.primaryButton, directorySubmitBusy && styles.directoryButtonBusy]}
                      onPress={() => { void submitPartnerForDirectory(selectedPartner); }}
                    >
                      {directorySubmitBusy ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.primaryButtonText}>{declined ? 'Submit again' : 'Submit to directory'}</Text>}
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    {!declined ? (
                      <View style={styles.directoryStatusRow}>
                        <View style={styles.typeBadge}><Text style={styles.typeBadgeText}>Saved to your list only</Text></View>
                      </View>
                    ) : null}
                    <Text style={[styles.noteText, declined && styles.directoryHint]}>
                      {directoryMissingFieldsMessage(missing)}
                    </Text>
                  </>
                )}
              </View>
            );
          })()}

          <View style={styles.contactCard}>
            <View style={styles.contactLine}><AppIcon name="call-outline" size={17} color={COLORS.gray} /><Text style={styles.contactText}>{selectedPartner.phone || 'No phone recorded'}</Text></View>
            <View style={styles.contactLine}><AppIcon name="mail-outline" size={17} color={COLORS.gray} /><Text style={styles.contactText}>{selectedPartner.email || 'No email recorded'}</Text></View>
            <View style={styles.contactLine}><AppIcon name="globe-outline" size={17} color={COLORS.gray} /><Text style={styles.contactText}>{selectedPartner.website || 'No website recorded'}</Text></View>
          </View>
        </ScrollView>
        {outreach?.origin === 'partner' ? OutreachSheetView({ app }) : null}
        {/* Log touch opens over the profile (nested) so iOS can present it. */}
        <LogTouchModal app={app} />
      </SafeAreaView>
    </Modal>
  );
}
