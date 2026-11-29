import { useState } from 'react';
import { Alert, Share } from 'react-native';
import { Partner } from '../../data';
import { monthlyCostForPartner, networkCapabilitiesForPartner, typesForPartner } from '../../lib/matching';
import { describeError } from '../../lib/errors';
import { fetchOrgDirectoryProfile, submitPartnerToDirectory, upsertOrgDirectoryProfile, type OrgDirectoryProfile } from '../../lib/directory';
import { PRIVATE_PAY_ONLY } from '../../lib/directory-submission';
import { parseWholeDollars, WHOLE_DOLLARS_HINT } from '../../lib/business';
import { createPartner, isServerUnreachable, updatePartner } from '../../lib/store';
import { countUse } from '../../lib/usage';
import { blockedForSample } from '../../lib/SampleGuardNotice';
import type { OrgProfileForm, PartnerForm } from '../types';
import { makeEmptyOrgProfileForm, makeEmptyPartnerForm, orgProfileFormFromListing } from '../helpers/forms';
import { localDateStamp } from '../helpers/dates';
import { makeId } from '../helpers/async';
import { partnerShareMessage } from '../helpers/partners';
import type { SessionStateModel, SnapshotSyncModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel } from './cases';
import type { WorkspaceStateModel } from './workspace';
import type { SampleStateModel } from './samples';
import type { PacketActionsModel } from './packets';
import type { OutreachActionsModel } from './outreach';

// The directory screen: search, the partner form, the practice's own
// listing, and the import sheets.
export function useDirectoryState() {
  const [showOrgProfile, setShowOrgProfile] = useState(false);
  const [orgProfileForm, setOrgProfileForm] = useState<OrgProfileForm>(makeEmptyOrgProfileForm);
  const [orgProfileExisting, setOrgProfileExisting] = useState<OrgDirectoryProfile | null>(null);
  const [orgProfileSaving, setOrgProfileSaving] = useState(false);
  const [partnerForm, setPartnerForm] = useState<PartnerForm>(makeEmptyPartnerForm);
  const [showGlobalDirectory, setShowGlobalDirectory] = useState(false);
  // Import partners from the iPhone's contacts or (web) a .csv / .vcf file.
  const [showPartnerImport, setShowPartnerImport] = useState(false);
  const [directorySubmitBusy, setDirectorySubmitBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [directoryType, setDirectoryType] = useState('All');

  return {
    showOrgProfile, setShowOrgProfile, orgProfileForm, setOrgProfileForm, orgProfileExisting, setOrgProfileExisting, orgProfileSaving,
    setOrgProfileSaving, partnerForm, setPartnerForm, showGlobalDirectory, setShowGlobalDirectory, showPartnerImport, setShowPartnerImport,
    directorySubmitBusy, setDirectorySubmitBusy, search, setSearch, directoryType, setDirectoryType,
  };
}

export type DirectoryStateModel = ReturnType<typeof useDirectoryState>;

// Adding, editing and sharing a partner, submitting one to the directory,
// and the practice's own listing.
export function usePartnerActions(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  directoryState: DirectoryStateModel,
  workspaceState: WorkspaceStateModel,
  sampleState: SampleStateModel,
  snapshotSync: SnapshotSyncModel,
  packetActions: PacketActionsModel,
  outreachActions: OutreachActionsModel,
) {
  const { queuedWrites, authGenerationRef, activeUserId, activeUserIdRef, afterSheetCloses } = sessionState;
  const {
    partners, setPartners, referrals, referralMatches, touches, selectedPartner, setSelectedPartner, setShowAddPartner, editingPartnerId,
    setEditingPartnerId, followUps, scorecards, latestSnapshotRef,
  } = networkState;
  const { latestCasesRef } = caseState;
  const {
    setShowOrgProfile, orgProfileForm, setOrgProfileForm, orgProfileExisting, setOrgProfileExisting, orgProfileSaving, setOrgProfileSaving,
    partnerForm, setPartnerForm, directorySubmitBusy, setDirectorySubmitBusy,
  } = directoryState;
  const { setShowWorkspace, workspaceVisitRef } = workspaceState;
  const { sampleIdx } = sampleState;
  const { syncDerived, settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { beginShareSheet } = packetActions;
  const { scheduleFirstPartnerFollowUp } = outreachActions;
  function openNewPartner() {
    setEditingPartnerId(null);
    setPartnerForm(makeEmptyPartnerForm());
    setShowAddPartner(true);
  }

  function openEditPartner(partner: Partner) {
    setEditingPartnerId(partner.id);
    setPartnerForm({
      name: partner.name,
      organization: partner.organization,
      types: typesForPartner(partner),
      city: partner.city === '—' ? '' : partner.city,
      state: partner.state === '—' ? '' : partner.state,
      phone: partner.phone,
      email: partner.email,
      website: partner.website || '',
      monthlyCost: monthlyCostForPartner(partner) ? String(monthlyCostForPartner(partner)) : '',
      insurance: partner.insurance.filter((plan) => plan !== 'Cash pay'),
      insuranceNetworks: Object.fromEntries(
        partner.insurance.filter((plan) => plan !== 'Cash pay').map((plan) => [plan, networkCapabilitiesForPartner(partner, plan)]),
      ),
      privatePayOnly: partner.insurance.length > 0 && partner.insurance.every((plan) => plan === PRIVATE_PAY_ONLY),
      therapies: partner.therapies,
      note: partner.note,
      touchCadence: partner.touchCadenceDays ? String(partner.touchCadenceDays) : '',
      financialRelationship: partner.financialRelationship || 'none',
      financialRelationshipNote: partner.financialRelationshipNote || '',
    });
    if (selectedPartner) {
      setSelectedPartner(null);
      afterSheetCloses(() => setShowAddPartner(true));
    } else {
      setShowAddPartner(true);
    }
  }

  function closePartnerForm() {
    setShowAddPartner(false);
    setEditingPartnerId(null);
    setPartnerForm(makeEmptyPartnerForm());
  }

  async function sharePartner(partner: Partner) {
    // From a Directory card no sheet is under the share sheet, so only this
    // keeps a notification tap or timed sheet from presenting over it.
    const endOverlay = beginShareSheet();
    if (!endOverlay) return;
    try {
      await Share.share({
        title: `${partner.organization} referral contact`,
        message: partnerShareMessage(partner),
      });
      endOverlay();
    } catch {
      endOverlay();
      Alert.alert('Unable to share', 'The share sheet could not be opened. Please try again.');
    }
  }

  function savePartner() {
    if (!partnerForm.name.trim() || !partnerForm.organization.trim()) {
      Alert.alert('A little more detail', 'Add a contact name and organization first.');
      return;
    }
    if (!partnerForm.types.length) {
      Alert.alert('Choose a partner type', 'Select at least one level of care or provider type.');
      return;
    }
    const unclassifiedInsurance = partnerForm.insurance.find((plan) => !partnerForm.insuranceNetworks[plan]?.length);
    if (unclassifiedInsurance) {
      Alert.alert('Choose IN or OON', `Mark ${unclassifiedInsurance} as in-network, out-of-network, or both.`);
      return;
    }
    const monthlyCost = parseWholeDollars(partnerForm.monthlyCost);
    if (monthlyCost === undefined) {
      Alert.alert('Check the monthly cost', WHOLE_DOLLARS_HINT);
      return;
    }
    if (!mutationSlotAvailable('The partner')) return;
    const existing = partners.find((partner) => partner.id === editingPartnerId);
    const cadence = partnerForm.touchCadence ? Number(partnerForm.touchCadence) : undefined;
    const partner: Partner = {
      id: existing?.id || makeId('p'),
      name: partnerForm.name.trim(),
      organization: partnerForm.organization.trim(),
      type: partnerForm.types[0],
      types: partnerForm.types,
      city: partnerForm.city.trim() || '—',
      state: partnerForm.state.trim().toUpperCase() || '—',
      regions: existing?.regions || ['Nationwide'],
      phone: partnerForm.phone.trim(),
      email: partnerForm.email.trim(),
      website: partnerForm.website.trim(),
      monthlyCost: monthlyCost ?? 0,
      cashMin: monthlyCost ?? 0,
      cashMax: monthlyCost ?? 0,
      insurance: partnerForm.insurance.length ? partnerForm.insurance : partnerForm.privatePayOnly ? [PRIVATE_PAY_ONLY] : [],
      insuranceNetworks: partnerForm.insuranceNetworks,
      therapies: partnerForm.therapies,
      populations: existing?.populations || ['Adults'],
      levels: partnerForm.types,
      note: partnerForm.note.trim(),
      inbound: existing?.inbound || 0,
      outbound: existing?.outbound || 0,
      lastContact: existing?.lastContact || localDateStamp(),
      favorite: existing?.favorite,
      touchCadenceDays: cadence && cadence > 0 ? cadence : undefined,
      financialRelationship: partnerForm.financialRelationship,
      financialRelationshipNote: partnerForm.financialRelationship === 'none' ? '' : partnerForm.financialRelationshipNote.trim(),
      createdAt: existing?.createdAt || new Date().toISOString(),
      // Directory linkage is server-owned; an edit never changes it.
      globalPartnerId: existing?.globalPartnerId,
      globalListingStatus: existing?.globalListingStatus,
      directoryRejectedAt: existing?.directoryRejectedAt,
      directoryReviewNote: existing?.directoryReviewNote,
      // Sample workspace: an edited sample program is still a sample one on
      // screen (the badge, the guards, matching). Server-owned like the
      // directory link above, and never sent: store.ts writes named columns.
      ...(existing?.isSample ? { isSample: true as const } : {}),
    };
    const nextPartners = existing
      ? partners.map((item) => item.id === partner.id ? partner : item)
      : [partner, ...partners];
    setPartners(nextPartners);
    setPartnerForm(makeEmptyPartnerForm());
    setShowAddPartner(false);
    setEditingPartnerId(null);
    // Opens with the partner as it stands then: a save refused meanwhile
    // has already put the earlier version back.
    afterSheetCloses(() => setSelectedPartner((current) => current ?? latestSnapshotRef.current?.partners.find((item) => item.id === partner.id) ?? partner), {
      stillWanted: () => Boolean(latestSnapshotRef.current?.partners.some((item) => item.id === partner.id)),
    });
    void settleOptimisticWrite(
      () => existing ? updatePartner(partner, activeUserId) : createPartner(partner, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      // A refusal reverts the profile only while it shows this partner. It
      // never opens one: the form may still be closing, or another sheet up.
      () => { setPartners(partners); setSelectedPartner((current) => (current?.id === partner.id ? existing || null : current)); },
      'The partner',
    ).then((saved) => {
      // Follow-up timeline: a new partner's first follow-up is due a day out.
      if (saved && !existing) {
        countUse('partner_added');
        scheduleFirstPartnerFollowUp(partner.id);
      }
    });
  }

  // Send one of the practice's own partners — a program, an interventionist,
  // or a therapist — to ReferralFit for review. The server is the authority
  // on completeness (suggest_global_listing); the button only shows when the
  // mirrored rule says the partner is ready.
  async function submitPartnerForDirectory(partner: Partner) {
    // A sample program never goes to the shared Directory.
    if (blockedForSample('directory', { partner }, sampleIdx)) return;
    if (directorySubmitBusy) return;
    // A save still in flight may be the very partner being submitted, and the
    // server reviews its own copy — so queued edits have to land first.
    if (!mutationSlotAvailable('The directory submission')) return;
    if (queuedWrites > 0) {
      Alert.alert('Still syncing', 'Your latest changes have not finished syncing yet. Submit this partner once they are saved.');
      return;
    }
    const userId = activeUserId;
    // The workspace can change under the same account while this is in
    // flight; the generation tells the two apart.
    const generation = authGenerationRef.current;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    setDirectorySubmitBusy(true);
    try {
      const result = await submitPartnerToDirectory(partner.id);
      if (!stillCurrent()) return;
      if (!result.linked) {
        Alert.alert('Already in your list', 'Another entry in your list is already linked to this directory listing, so this one stays in your list only.');
        return;
      }
      countUse('directory_submitted');
      // Only the link fields change, applied to the list as it stands now:
      // anything saved or refreshed during the request is kept.
      const link: Pick<Partner, 'globalPartnerId' | 'globalListingStatus' | 'directoryRejectedAt' | 'directoryReviewNote'> = {
        globalPartnerId: result.listingId,
        globalListingStatus: result.status,
        directoryRejectedAt: undefined,
        directoryReviewNote: undefined,
      };
      const base = latestSnapshotRef.current ?? { partners, referrals, referralMatches, touches, followUps, scorecards };
      const nextPartners = base.partners.map((item) => item.id === partner.id ? { ...item, ...link } : item);
      setPartners(nextPartners);
      setSelectedPartner((current) => current?.id === partner.id ? { ...current, ...link } : current);
      await syncDerived({ ...base, partners: nextPartners }, latestCasesRef.current).catch(() => undefined);
      if (!stillCurrent()) return;
      if (result.status === 'pending') {
        Alert.alert('Sent for review', 'ReferralFit will review this listing before it appears in the shared directory. It stays in your list either way, and your relationship notes are not shared.');
      } else {
        Alert.alert('Already in the directory', 'This one was already listed, so your entry is now linked to that listing.');
      }
    } catch (error) {
      if (stillCurrent()) {
        Alert.alert('Not submitted yet', isServerUnreachable(error)
          ? 'You appear to be offline. It is saved to your list; submit it once you are connected.'
          : describeError(error));
      }
    } finally {
      setDirectorySubmitBusy(false);
    }
  }

  // ─── Workspace directory profile ──────────────────────────────────────────

  async function openOrgProfileForm() {
    const userId = activeUserIdRef.current;
    // Same account in another workspace is a different listing.
    const generation = authGenerationRef.current;
    const workspaceVisit = workspaceVisitRef.current;
    const stillInWorkspace = () => activeUserIdRef.current === userId
      && authGenerationRef.current === generation && workspaceVisitRef.current === workspaceVisit;
    let existing: OrgDirectoryProfile | null = null;
    try {
      existing = (await fetchOrgDirectoryProfile()).profile;
    } catch (error) {
      if (stillInWorkspace()) Alert.alert('Could not load your profile', describeError(error));
      return;
    }
    if (!stillInWorkspace()) return;
    setOrgProfileExisting(existing);
    setOrgProfileForm(existing ? orgProfileFormFromListing(existing) : makeEmptyOrgProfileForm());
    setShowWorkspace(false);
    afterSheetCloses(() => setShowOrgProfile(true));
  }

  function closeOrgProfileForm() {
    setShowOrgProfile(false);
    afterSheetCloses(() => setShowWorkspace(true));
  }

  async function saveOrgProfile() {
    if (orgProfileSaving) return;
    if (parseWholeDollars(orgProfileForm.monthlyCost) === undefined) {
      Alert.alert('Check the cost', WHOLE_DOLLARS_HINT);
      return;
    }
    if (!orgProfileForm.name.trim() || !orgProfileForm.organization.trim()) {
      Alert.alert('A little more detail', 'Add a contact name and your practice or program name first.');
      return;
    }
    if (!orgProfileForm.types.length) {
      Alert.alert('Choose a listing type', 'Select at least one level of care or provider type.');
      return;
    }
    const unclassifiedInsurance = orgProfileForm.insurance.find((plan) => !orgProfileForm.insuranceNetworks[plan]?.length);
    if (unclassifiedInsurance) {
      Alert.alert('Choose IN or OON', `Mark ${unclassifiedInsurance} as in-network, out-of-network, or both.`);
      return;
    }
    const userId = activeUserIdRef.current;
    setOrgProfileSaving(true);
    try {
      const result = await upsertOrgDirectoryProfile({
        name: orgProfileForm.name,
        organization: orgProfileForm.organization,
        types: orgProfileForm.types,
        city: orgProfileForm.city,
        state: orgProfileForm.state,
        regions: orgProfileExisting?.regions ?? [],
        phone: orgProfileForm.phone,
        email: orgProfileForm.email,
        website: orgProfileForm.website,
        monthlyCost: parseWholeDollars(orgProfileForm.monthlyCost) || 0,
        insurance: orgProfileForm.insurance,
        insuranceNetworks: orgProfileForm.insuranceNetworks,
        therapies: orgProfileForm.therapies,
        populations: orgProfileExisting?.populations?.length ? orgProfileExisting.populations : ['Adults'],
        levels: orgProfileForm.types,
        description: orgProfileForm.description,
      });
      if (activeUserIdRef.current !== userId) return;
      countUse('directory_submitted');
      closeOrgProfileForm();
      // The alert waits for the form to finish closing, so iOS can show it.
      const say = (title: string, body: string) => afterSheetCloses(() => Alert.alert(title, body), { ifScreenBusy: 'ignore' });
      if (result.status === 'claim_requested') {
        say('We found an existing listing', result.message || 'A directory listing already matches your phone number or website. ReferralFit will review your request to manage it; nothing changes until then.');
      } else if (result.status === 'merged') {
        say('Profile merged', result.message || 'ReferralFit merged this profile into another directory listing. Contact ReferralFit to manage the combined listing.');
      } else if (result.status === 'conflict' || result.status === 'resubmitted_for_review') {
        say('Saved for review', result.message || 'Your profile is saved and waits for ReferralFit to review it before it appears in the directory.');
      } else if (result.status === 'updated_pending_review') {
        say('Saved — part of it is in review', result.message || 'Your other changes are live. The new name, phone number, or website matches another directory listing, so ReferralFit will review it first.');
      } else if (result.status === 'claimed') {
        say('Profile published', 'An existing listing for your practice is now yours. It is live, verified, and updated with what you entered.');
      } else {
        say('Profile published', result.status === 'created'
          ? 'Your verified profile is live in the Directory. Other practices can now find you and add you to their network.'
          : 'Your changes are live and your listing stays verified.');
      }
    } catch (error) {
      if (activeUserIdRef.current === userId) Alert.alert('Could not publish your profile', describeError(error));
    } finally {
      if (activeUserIdRef.current === userId) setOrgProfileSaving(false);
    }
  }

  return {
    openNewPartner, openEditPartner, closePartnerForm, sharePartner, savePartner, submitPartnerForDirectory, openOrgProfileForm, closeOrgProfileForm,
    saveOrgProfile,
  };
}

export type PartnerActionsModel = ReturnType<typeof usePartnerActions>;
