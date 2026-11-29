import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { bedsCadenceLine, bedsLine, listingCarriesBeds, type BedGender, type ListingBeds } from './beds';
import {
  fetchFavoriteIds,
  fetchGlobalDirectoryStates,
  fetchGlobalPartnerStats,
  fetchIsPlatformAdmin,
  fetchOrgDirectoryProfile,
  importGlobalPartner,
  searchGlobalDirectory,
  toggleFavorite,
  type GlobalPartner,
  type GlobalPartnerStats,
} from './directory';
import { isIndividualProfessional } from './directory-submission';
import ListingBedsEditor from './ListingBedsEditor';
import { fetchListingCredentials } from './credentials';
import CredentialsCard, { ShieldChip } from './CredentialsCard';
import { localTodayStamp, programIntegrity, type ProgramCredential } from './integrity';
import type { Partner } from '../data';
import { WEB_PAGE } from './web-layout';
import * as Clipboard from 'expo-clipboard';
import { claimExpiryDate, claimInviteMessage, issueClaimCode, type ClaimCode } from './claim-requests';
import { coachingLine, fetchListingCoaching, type ListingCoaching } from './coaching';
import { countUse } from './usage';

type Props = {
  visible: boolean;
  entitled: boolean;
  entitlementKnown: boolean;
  userId: string;
  // Global listing ids already imported into this workspace's network.
  importedGlobalIds: ReadonlySet<string>;
  onClose: () => void;
  onImported: (partner: Partner, globalId: string, initiatingUserId: string) => void;
};

// The web can share only where the browser has a share sheet (Safari,
// mobile browsers); elsewhere "Copy invite" is the way.
const canShare = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && typeof (navigator as { share?: unknown }).share === 'function');

const COLORS = {
  ink: '#101828',
  gray: '#667085',
  line: '#EAECF0',
  bg: '#F8FAFC',
  card: '#FFFFFF',
  blue: '#175CD3',
  blueSoft: '#EFF4FF',
  green: '#067647',
  greenSoft: '#ECFDF3',
  coral: '#D92D20',
  amber: '#B54708',
};

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 250;

// Listing-type filter pills. Programs are the treatment levels of care;
// individual professionals list themselves through their workspace profile.
type TypeFilter = 'all' | 'programs' | 'interventionists' | 'therapists';
const TYPE_FILTERS: { key: TypeFilter; label: string; types: string[] }[] = [
  { key: 'all', label: 'All', types: [] },
  { key: 'programs', label: 'Programs', types: ['Inpatient', 'IOP / PHP', 'Sober Living', 'Detox'] },
  { key: 'interventionists', label: 'Interventionists', types: ['Interventionist'] },
  { key: 'therapists', label: 'Therapists', types: ['Therapist'] },
];

// "Has a bed for" pills. A hard filter on the server: a confirmed 0 and a
// count older than seven days drop out; a program that has not said stays.
type BedFilter = '' | BedGender;
const BED_FILTERS: { key: BedFilter; label: string }[] = [
  { key: '', label: 'Any bed status' },
  { key: 'men', label: 'Has a bed for men' },
  { key: 'women', label: 'Has a bed for women' },
];

function statsLine(stats: GlobalPartnerStats | undefined): string {
  if (!stats || !stats.disclosed) return '';
  const parts: string[] = [];
  if (stats.importingOrgs !== null) parts.push(`Used by ${stats.importingOrgs} practices`);
  if (stats.referrals12m !== null && stats.referrals12m > 0) parts.push(`${stats.referrals12m} referrals this year`);
  if (stats.admitRate !== null) parts.push(`${Math.round(stats.admitRate * 100)}% admitted`);
  if (stats.familyExperience !== null) parts.push(`${stats.familyExperience.toFixed(1)}/5 family experience`);
  if (stats.completionRate !== null) parts.push(`${Math.round(stats.completionRate * 100)}% completed`);
  if (stats.medianDaysToAdmit !== null) parts.push(`typically ${Math.round(stats.medianDaysToAdmit)} days to admit`);
  return parts.join('  ·  ');
}

// "Aetna (OON) · Cigna (IN + OON) · Blue Cross" — an unmarked carrier is
// in-network only, the default the portal and partner form both use.
function insuranceLine(listing: GlobalPartner): string {
  return listing.insurance
    .filter((carrier) => carrier !== 'Cash pay')
    .map((carrier) => {
      const statuses = listing.insuranceNetworks[carrier] ?? ['In-network'];
      const outOfNetwork = statuses.includes('Out-of-network');
      const inNetwork = statuses.includes('In-network');
      return outOfNetwork ? `${carrier} (${inNetwork ? 'IN + OON' : 'OON'})` : carrier;
    })
    .join(' · ');
}

function listingSubtitle(listing: GlobalPartner): string {
  const parts = [
    [listing.city, listing.state].filter(Boolean).join(', '),
    listing.levels.slice(0, 2).join(' · '),
    // One cost column: a program's monthly cost, a professional's typical fee.
    listing.monthlyCost > 0
      ? `$${listing.monthlyCost.toLocaleString()}${isIndividualProfessional(listing.types) ? ' typical fee' : '/mo'}`
      : '',
  ].filter(Boolean);
  return parts.join('  ·  ');
}

export default function GlobalDirectoryScreen({ visible, entitled, entitlementKnown, userId, importedGlobalIds, onClose, onImported }: Props) {
  const [listings, setListings] = useState<GlobalPartner[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [states, setStates] = useState<string[]>([]);
  const [stats, setStats] = useState<Map<string, GlobalPartnerStats>>(new Map());
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [bedFilter, setBedFilter] = useState<BedFilter>('');
  const [importingId, setImportingId] = useState<string | null>(null);
  // Platform admins may set any program's beds from the card. Display-only:
  // set_listing_beds re-checks on the server.
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [ownListingId, setOwnListingId] = useState<string | null>(null);
  const [editingBedsId, setEditingBedsId] = useState<string | null>(null);
  // Hourly coaching of the interventionists and therapists on screen, by listing.
  const [coaching, setCoaching] = useState<Record<string, ListingCoaching>>({});
  // Claim codes issued in this session, by listing (admins only).
  const [claimCodes, setClaimCodes] = useState<Record<string, ClaimCode>>({});
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [claimCopiedId, setClaimCopiedId] = useState<string | null>(null);
  // Program Integrity Watch: each listing's credentials, for the shield chip
  // (display only; the search order never reads it). null hides the chips:
  // not loaded, offline, or a server without the credentials migration.
  const [credentials, setCredentials] = useState<Record<string, ProgramCredential[]> | null>(null);
  // ReferralFit admins add a listing's credentials from its card.
  const [editingCredentialsId, setEditingCredentialsId] = useState<string | null>(null);
  const typeFilterTypes = TYPE_FILTERS.find((filter) => filter.key === typeFilter)?.types ?? [];
  const operationGenerationRef = useRef(0);
  const searchGenerationRef = useRef(0);

  // States for the filter pills + the user's favorites, once per open.
  const countedOpenRef = useRef(false);
  useEffect(() => {
    if (!visible || !entitled) { if (!visible) countedOpenRef.current = false; return; }
    // Once per open of the directory: not again if the account changes under it.
    if (!countedOpenRef.current) { countedOpenRef.current = true; countUse('directory_viewed'); }
    let active = true;
    fetchGlobalDirectoryStates()
      .then((next) => { if (active) setStates(next); })
      .catch(() => { /* pills are a convenience; search still works without them */ });
    fetchFavoriteIds('global_partner')
      .then((next) => { if (active) setFavoriteIds(next); })
      .catch(() => { /* favorites are non-blocking */ });
    fetchIsPlatformAdmin()
      .then((next) => { if (active) setIsPlatformAdmin(next); })
      .catch(() => { if (active) setIsPlatformAdmin(false); });
    // The practice's own listing, if it has one: it is marked, and never
    // offered as something to add to its own network.
    setOwnListingId(null);
    fetchOrgDirectoryProfile()
      .then((next) => { if (active) setOwnListingId(next.profile?.id ?? null); })
      .catch(() => { /* not known: the listing shows as any other */ });
    return () => { active = false; };
  }, [visible, entitled, userId]);

  // Server-side search, debounced. Each keystroke supersedes the previous
  // request; stale responses are dropped by generation.
  useEffect(() => {
    if (!visible || !entitled) return;
    const generation = ++searchGenerationRef.current;
    setLoadError('');
    const timer = setTimeout(() => {
      searchGlobalDirectory({ query: search, state: stateFilter, types: typeFilterTypes, bedFor: bedFilter || undefined, limit: PAGE_SIZE, offset: 0 })
        .then((page) => {
          if (generation !== searchGenerationRef.current) return;
          setListings(page);
          setHasMore(page.length === PAGE_SIZE);
          fetchListingCredentials(page.map((listing) => listing.id))
            .then((next) => { if (generation === searchGenerationRef.current) setCredentials(next.available ? next.byListing : null); })
            .catch(() => { if (generation === searchGenerationRef.current) setCredentials(null); });
          return fetchGlobalPartnerStats(page.map((listing) => listing.id))
            .then((next) => { if (generation === searchGenerationRef.current) setStats(next); })
            .catch(() => { /* stats are decoration */ });
        })
        .catch((error) => {
          if (generation !== searchGenerationRef.current) return;
          setLoadError((error as Error).message);
        });
    }, listings === null ? 0 : SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, entitled, userId, search, stateFilter, typeFilter, bedFilter, retryNonce]);

  useEffect(() => {
    operationGenerationRef.current += 1;
    setImportingId(null);
  }, [visible, entitled, userId]);

  const filtered = useMemo(() => listings || [], [listings]);
  const today = localTodayStamp();

  // Hourly coaching for the interventionists and therapists on screen, read
  // once per listing as pages arrive. Decoration only: a failure shows none.
  const coachingAskedRef = useRef(new Set<string>());

  // A different account: nothing admin-only (the role, codes issued) carries over.
  useEffect(() => {
    setIsPlatformAdmin(false);
    setClaimCodes({});
    setCoaching({});
    coachingAskedRef.current = new Set();
  }, [userId]);
  useEffect(() => {
    if (!listings) return;
    const ids = listings
      .filter((listing) => isIndividualProfessional(listing.types) && !coachingAskedRef.current.has(listing.id))
      .map((listing) => listing.id);
    if (!ids.length) return;
    ids.forEach((id) => coachingAskedRef.current.add(id));
    fetchListingCoaching(ids)
      .then((next) => setCoaching((current) => ({ ...current, ...next })))
      .catch(() => { ids.forEach((id) => coachingAskedRef.current.delete(id)); });
  }, [listings]);

  function loadMore() {
    if (loadingMore || !hasMore || listings === null) return;
    const generation = searchGenerationRef.current;
    setLoadingMore(true);
    searchGlobalDirectory({ query: search, state: stateFilter, types: typeFilterTypes, bedFor: bedFilter || undefined, limit: PAGE_SIZE, offset: listings.length })
      .then((page) => {
        if (generation !== searchGenerationRef.current) return;
        const seen = new Set(listings.map((listing) => listing.id));
        const fresh = page.filter((listing) => !seen.has(listing.id));
        setListings([...listings, ...fresh]);
        setHasMore(page.length === PAGE_SIZE);
        fetchListingCredentials(fresh.map((listing) => listing.id))
          .then((next) => {
            if (generation !== searchGenerationRef.current || !next.available) return;
            setCredentials((current) => (current ? { ...current, ...next.byListing } : current));
          })
          .catch(() => { /* chips are decoration */ });
        return fetchGlobalPartnerStats(fresh.map((listing) => listing.id))
          .then((next) => {
            if (generation !== searchGenerationRef.current) return;
            setStats((current) => new Map([...current, ...next]));
          })
          .catch(() => { /* stats are decoration */ });
      })
      .catch((error) => Alert.alert('Could not load more', (error as Error).message))
      .finally(() => setLoadingMore(false));
  }

  function toggleListingFavorite(listing: GlobalPartner) {
    const wasFavorite = favoriteIds.has(listing.id);
    setFavoriteIds((current) => {
      const next = new Set(current);
      if (wasFavorite) next.delete(listing.id); else next.add(listing.id);
      return next;
    });
    toggleFavorite('global_partner', listing.id)
      .then((isFavorite) => {
        setFavoriteIds((current) => {
          const next = new Set(current);
          if (isFavorite) next.add(listing.id); else next.delete(listing.id);
          return next;
        });
      })
      .catch((error) => {
        setFavoriteIds((current) => {
          const next = new Set(current);
          if (wasFavorite) next.add(listing.id); else next.delete(listing.id);
          return next;
        });
        Alert.alert('Could not update favorite', (error as Error).message);
      });
  }

  // After an admin confirms beds, the card shows the new line without a
  // round trip; the next search re-reads it from the server anyway.
  // Issue a claim code for a program listing and keep it on screen to copy
  // or share. A new code replaces any unused older one for that listing.
  function issueCode(listingId: string) {
    if (issuingId) return;
    setIssuingId(listingId);
    issueClaimCode(listingId)
      .then((code) => setClaimCodes((current) => ({ ...current, [listingId]: code })))
      .catch((error) => Alert.alert('Could not issue a claim code', (error as Error).message))
      .finally(() => setIssuingId(null));
  }

  function copyInvite(listingId: string, programName: string) {
    const code = claimCodes[listingId];
    if (!code) return;
    Clipboard.setStringAsync(claimInviteMessage(programName, code))
      .then((copied) => {
        // On the web the copy can be refused (no permission): say so.
        if (copied === false) { Alert.alert('Could not copy', 'Copy the code from the screen instead.'); return; }
        setClaimCopiedId(listingId);
        setTimeout(() => setClaimCopiedId((current) => (current === listingId ? null : current)), 2500);
      })
      .catch(() => Alert.alert('Could not copy', 'Copy the code from the screen instead.'));
  }

  function shareInvite(listingId: string, programName: string) {
    const code = claimCodes[listingId];
    if (!code) return;
    Share.share({ message: claimInviteMessage(programName, code) }).catch(() => undefined);
  }

  function applyBeds(listingId: string, beds: ListingBeds) {
    setListings((current) => (current ? current.map((listing) => (listing.id === listingId ? { ...listing, beds } : listing)) : current));
  }

  // After an admin changes a listing's credentials, read that listing's again.
  function reloadListingCredentials(listingId: string) {
    fetchListingCredentials([listingId])
      .then((next) => {
        if (!next.available) return;
        setCredentials((current) => (current ? { ...current, [listingId]: next.byListing[listingId] || [] } : current));
      })
      .catch(() => { /* the next search reads them again */ });
  }

  function addToNetwork(listing: GlobalPartner) {
    if (importingId) return;
    const operationGeneration = ++operationGenerationRef.current;
    const initiatingUserId = userId;
    setImportingId(listing.id);
    importGlobalPartner(listing, initiatingUserId)
      .then((partner) => {
        if (operationGeneration !== operationGenerationRef.current) return;
        onImported(partner, listing.id, initiatingUserId);
      })
      .catch((error) => {
        if (operationGeneration !== operationGenerationRef.current) return;
        Alert.alert('Could not add to your network', (error as Error).message);
      })
      .finally(() => {
        if (operationGeneration === operationGenerationRef.current) setImportingId(null);
      });
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>ReferralFit Directory</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close directory" onPress={onClose} style={styles.closeButton}>
            <Text style={styles.closeText}>Done</Text>
          </TouchableOpacity>
        </View>

        {!entitlementKnown ? (
          <View style={styles.centered}>
            <Text accessibilityRole="alert" style={styles.errorText}>The directory needs a connection. Reopen this screen when the app is online.</Text>
          </View>
        ) : !entitled ? (
          <View style={styles.centered}>
            <Text style={styles.teaserTitle}>A verified network, maintained for you</Text>
            <Text style={styles.teaserBody}>
              The ReferralFit Directory is a continuously verified list of treatment programs,
              interventionists, and therapists — levels of care, insurance, and contacts — ready
              to add to your network in one tap.
            </Text>
            <Text style={styles.teaserFootnote}>
              The Directory is not enabled for this workspace yet. Contact ReferralFit if you expected it.
            </Text>
          </View>
        ) : loadError ? (
          <View style={styles.centered}>
            <Text accessibilityRole="alert" style={styles.errorText}>{loadError}</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => { setLoadError(''); setRetryNonce((value) => value + 1); }} style={{ minHeight: 44, justifyContent: 'center', marginTop: 12 }}>
              <Text style={styles.closeText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : listings === null ? (
          <View style={styles.centered}><ActivityIndicator color={COLORS.blue} /></View>
        ) : (
          <>
            <View style={styles.filters}>
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder="Search programs, professionals, levels, populations"
                placeholderTextColor={COLORS.gray}
                autoCorrect={false}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stateRow}>
                {TYPE_FILTERS.map((filter) => (
                  <TouchableOpacity
                    key={filter.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: typeFilter === filter.key }}
                    style={typeFilter === filter.key ? styles.statePillActive : styles.statePill}
                    onPress={() => setTypeFilter(filter.key)}
                  >
                    <Text style={typeFilter === filter.key ? styles.statePillActiveText : styles.statePillText}>{filter.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              {typeFilter === 'all' || typeFilter === 'programs' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stateRow}>
                  {BED_FILTERS.map((filter) => (
                    <TouchableOpacity
                      key={filter.key || 'any'}
                      accessibilityRole="button"
                      accessibilityState={{ selected: bedFilter === filter.key }}
                      style={bedFilter === filter.key ? styles.statePillActive : styles.statePill}
                      onPress={() => setBedFilter(filter.key)}
                    >
                      <Text style={bedFilter === filter.key ? styles.statePillActiveText : styles.statePillText}>{filter.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stateRow}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ selected: stateFilter === '' }}
                  style={stateFilter === '' ? styles.statePillActive : styles.statePill}
                  onPress={() => setStateFilter('')}
                >
                  <Text style={stateFilter === '' ? styles.statePillActiveText : styles.statePillText}>All states</Text>
                </TouchableOpacity>
                {states.map((state) => (
                  <TouchableOpacity
                    key={state}
                    accessibilityRole="button"
                    accessibilityState={{ selected: stateFilter === state }}
                    style={stateFilter === state ? styles.statePillActive : styles.statePill}
                    onPress={() => setStateFilter(stateFilter === state ? '' : state)}
                  >
                    <Text style={stateFilter === state ? styles.statePillActiveText : styles.statePillText}>{state}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
              {filtered.length === 0 ? (
                <Text style={styles.emptyText}>
                  {listings.length === 0
                    ? 'The directory is filling up — verified programs and professionals appear here as they are added.'
                    : 'Nothing matches this search.'}
                </Text>
              ) : filtered.map((listing) => {
                const imported = importedGlobalIds.has(listing.id);
                const isFavorite = favoriteIds.has(listing.id);
                const usage = statsLine(stats.get(listing.id));
                const insurance = insuranceLine(listing);
                const carriesBeds = listingCarriesBeds(listing.types);
                const beds = carriesBeds ? bedsLine(listing.beds) : '';
                const cadence = carriesBeds ? bedsCadenceLine(listing.beds) : '';
                // Programs always; an individual professional once something is on file.
                const listingCredentials = credentials ? credentials[listing.id] || [] : null;
                const integrity = listingCredentials && (listingCredentials.length || !isIndividualProfessional(listing.types))
                  ? programIntegrity(listingCredentials, today)
                  : null;
                const contact = carriesBeds && listing.beds?.admissionsContactName
                  ? [listing.beds.admissionsContactName, listing.beds.admissionsContactPhone].filter(Boolean).join(' · ')
                  : '';
                return (
                  <View key={listing.id} style={styles.card}>
                    <View style={styles.cardHeaderRow}>
                      <View style={styles.cardBody}>
                        <Text style={styles.cardTitle}>{listing.organization || listing.name}</Text>
                        {listing.organization && listing.name !== listing.organization ? (
                          <Text style={styles.cardContact}>{listing.name}</Text>
                        ) : null}
                        <Text style={styles.cardSubtitle}>{listingSubtitle(listing)}</Text>
                        {integrity ? (
                          <View style={styles.credentialChip}>
                            <ShieldChip integrity={integrity} label={integrity.chip === 'verified' ? 'Credentials verified' : undefined} />
                          </View>
                        ) : null}
                        {beds ? <Text style={beds.endsWith('Unconfirmed') ? styles.bedsUnconfirmed : styles.beds}>{beds}</Text> : null}
                        {cadence ? <Text style={styles.cadence}>{cadence}</Text> : null}
                        {contact ? <Text style={styles.cardInsurance}>Admissions: {contact}</Text> : null}
                        {insurance ? <Text style={styles.cardInsurance}>Insurance: {insurance}</Text> : null}
                        {listing.description ? (
                          <Text style={styles.cardDescription} numberOfLines={3}>{listing.description}</Text>
                        ) : null}
                        {coachingLine(coaching[listing.id]) ? <Text style={styles.coaching}>{coachingLine(coaching[listing.id])}</Text> : null}
                        {usage ? <Text style={styles.usage}>{usage}</Text> : null}
                        {listing.verifiedAt ? (
                          listing.verifiedCurrent
                            ? <Text style={styles.verified}>Verified {listing.verifiedAt.slice(0, 10)}{listing.claimed ? <Text style={styles.claimed}>  ·  Claimed</Text> : null}</Text>
                            : <Text style={styles.verificationStale}>Verification expired — last verified {listing.verifiedAt.slice(0, 10)}{listing.claimed ? <Text style={styles.claimed}>  ·  Claimed</Text> : null}</Text>
                        ) : listing.claimed ? (
                          <Text style={styles.claimed}>Claimed</Text>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={isFavorite ? `Remove ${listing.organization || listing.name} from favorites` : `Add ${listing.organization || listing.name} to favorites`}
                        accessibilityState={{ selected: isFavorite }}
                        onPress={() => toggleListingFavorite(listing)}
                        style={styles.favoriteButton}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={isFavorite ? styles.favoriteOn : styles.favoriteOff}>{isFavorite ? '★' : '☆'}</Text>
                      </TouchableOpacity>
                    </View>
                    {isPlatformAdmin && carriesBeds ? (
                      editingBedsId === listing.id ? (
                        <ListingBedsEditor
                          listingId={listing.id}
                          beds={listing.beds}
                          onSaved={(next) => applyBeds(listing.id, next)}
                          onClose={() => setEditingBedsId(null)}
                        />
                      ) : (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Update beds for ${listing.organization || listing.name}`}
                          onPress={() => setEditingBedsId(listing.id)}
                          style={styles.bedsButton}
                        >
                          <Text style={styles.bedsButtonText}>Update beds (ReferralFit admin)</Text>
                        </TouchableOpacity>
                      )
                    ) : null}
                    {isPlatformAdmin && !listing.claimed && !isIndividualProfessional(listing.types) ? (
                      claimCodes[listing.id] ? (
                        <View style={styles.claimBox}>
                          <Text style={styles.claimLabel}>Claim code (ReferralFit admin)</Text>
                          <Text selectable style={styles.claimCode}>{claimCodes[listing.id].code}</Text>
                          <Text style={styles.claimHelp}>
                            {claimExpiryDate(claimCodes[listing.id].expiresAt) ? `Works until ${claimExpiryDate(claimCodes[listing.id].expiresAt)}. ` : ''}
                            Send the invite: its link opens the program portal with the code filled in.
                          </Text>
                          <View style={styles.claimButtons}>
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Copy the claim invite for ${listing.organization || listing.name}`} onPress={() => copyInvite(listing.id, listing.organization || listing.name)} style={styles.bedsButton}>
                              <Text style={styles.bedsButtonText}>{claimCopiedId === listing.id ? 'Copied' : 'Copy invite'}</Text>
                            </TouchableOpacity>
                            {canShare ? (
                              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Share the claim invite for ${listing.organization || listing.name}`} onPress={() => shareInvite(listing.id, listing.organization || listing.name)} style={styles.bedsButton}>
                                <Text style={styles.bedsButtonText}>Share invite</Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                      ) : (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Issue a claim code for ${listing.organization || listing.name}`}
                          accessibilityState={{ busy: issuingId === listing.id }}
                          disabled={Boolean(issuingId)}
                          onPress={() => issueCode(listing.id)}
                          style={styles.bedsButton}
                        >
                          {issuingId === listing.id ? <ActivityIndicator color={COLORS.blue} /> : <Text style={styles.bedsButtonText}>Issue claim code (ReferralFit admin)</Text>}
                        </TouchableOpacity>
                      )
                    ) : null}
                    {isPlatformAdmin && credentials ? (
                      editingCredentialsId === listing.id ? (
                        <>
                          <CredentialsCard
                            program={{ partnerId: null, globalPartnerId: listing.id, name: listing.organization || listing.name, state: listing.state, website: listing.website }}
                            state={{ status: 'ready', index: { available: true, listing: { [listing.id]: credentials[listing.id] || [] }, local: {} }, error: '' }}
                            today={today}
                            whoLabel={() => ''}
                            onChanged={() => reloadListingCredentials(listing.id)}
                            canEditListing
                          />
                          <TouchableOpacity accessibilityRole="button" onPress={() => setEditingCredentialsId(null)} style={styles.bedsButton}>
                            <Text style={styles.bedsButtonText}>Done with credentials</Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Credentials for ${listing.organization || listing.name}`}
                          onPress={() => setEditingCredentialsId(listing.id)}
                          style={styles.bedsButton}
                        >
                          <Text style={styles.bedsButtonText}>Credentials (ReferralFit admin)</Text>
                        </TouchableOpacity>
                      )
                    ) : null}
                    {listing.id === ownListingId ? (
                      <View style={styles.importedBadge}><Text style={styles.importedText}>Your practice’s listing</Text></View>
                    ) : imported ? (
                      <View style={styles.importedBadge}><Text style={styles.importedText}>In your network</Text></View>
                    ) : (
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Add ${listing.organization || listing.name} to my network`}
                        accessibilityState={{ disabled: importingId !== null, busy: importingId === listing.id }}
                        disabled={importingId !== null}
                        onPress={() => addToNetwork(listing)}
                        style={styles.addButton}
                      >
                        {importingId === listing.id
                          ? <ActivityIndicator color="#fff" />
                          : <Text style={styles.addButtonText}>Add to my network</Text>}
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
              {hasMore ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ busy: loadingMore, disabled: loadingMore }}
                  disabled={loadingMore}
                  onPress={loadMore}
                  style={styles.loadMore}
                >
                  {loadingMore ? <ActivityIndicator color={COLORS.blue} /> : <Text style={styles.loadMoreText}>Load more</Text>}
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          </>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg, ...WEB_PAGE },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.ink },
  closeButton: { paddingVertical: 4, paddingHorizontal: 8 },
  closeText: { fontSize: 16, fontWeight: '600', color: COLORS.blue },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  errorText: { fontSize: 15, color: COLORS.coral, textAlign: 'center' },
  teaserTitle: { fontSize: 20, fontWeight: '700', color: COLORS.ink, textAlign: 'center' },
  teaserBody: { fontSize: 15, color: COLORS.gray, textAlign: 'center', lineHeight: 22 },
  teaserFootnote: { fontSize: 13, color: COLORS.gray, textAlign: 'center' },
  filters: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  searchInput: {
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.ink,
    backgroundColor: COLORS.card,
  },
  stateRow: { gap: 8, paddingBottom: 4 },
  statePill: { borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line },
  statePillText: { fontSize: 13, fontWeight: '600', color: COLORS.gray },
  statePillActive: { borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: COLORS.blueSoft, borderWidth: 1, borderColor: COLORS.blue },
  statePillActiveText: { fontSize: 13, fontWeight: '600', color: COLORS.blue },
  list: { padding: 16, gap: 12 },
  emptyText: { fontSize: 14, color: COLORS.gray, textAlign: 'center', paddingTop: 40, lineHeight: 20 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 16,
    gap: 12,
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cardBody: { gap: 4, flex: 1 },
  favoriteButton: { paddingHorizontal: 4, paddingVertical: 2 },
  favoriteOn: { fontSize: 22, color: COLORS.amber },
  favoriteOff: { fontSize: 22, color: COLORS.gray },
  usage: { fontSize: 12, fontWeight: '600', color: COLORS.blue, marginTop: 4 },
  verificationStale: { fontSize: 12, fontWeight: '600', color: COLORS.amber, marginTop: 4 },
  loadMore: { alignItems: 'center', paddingVertical: 14, borderRadius: 10, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.card },
  loadMoreText: { color: COLORS.blue, fontWeight: '600', fontSize: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.ink },
  cardContact: { fontSize: 14, color: COLORS.ink },
  cardSubtitle: { fontSize: 13, color: COLORS.gray },
  credentialChip: { marginTop: 6 },
  cardInsurance: { fontSize: 13, color: COLORS.gray, marginTop: 2 },
  cardDescription: { fontSize: 13, color: COLORS.gray, lineHeight: 18, marginTop: 4 },
  verified: { fontSize: 12, fontWeight: '600', color: COLORS.green, marginTop: 4 },
  claimed: { fontSize: 12, fontWeight: '600', color: COLORS.blue, marginTop: 4 },
  beds: { fontSize: 13, fontWeight: '700', color: COLORS.green, marginTop: 2 },
  bedsUnconfirmed: { fontSize: 13, fontWeight: '700', color: COLORS.amber, marginTop: 2 },
  cadence: { fontSize: 12, color: COLORS.gray },
  bedsButton: { alignSelf: 'flex-start', backgroundColor: COLORS.blueSoft, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  bedsButtonText: { color: COLORS.blue, fontWeight: '600', fontSize: 13 },
  coaching: { fontSize: 13, fontWeight: '600', color: COLORS.ink, marginTop: 4 },
  claimBox: { marginTop: 8, padding: 12, borderRadius: 10, backgroundColor: COLORS.blueSoft, gap: 6 },
  claimLabel: { fontSize: 12, fontWeight: '700', color: COLORS.blue, textTransform: 'uppercase', letterSpacing: 0.4 },
  claimCode: { fontSize: 22, fontWeight: '800', color: COLORS.ink, letterSpacing: 1 },
  claimHelp: { fontSize: 13, color: COLORS.gray, lineHeight: 18 },
  claimButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  importedBadge: { alignSelf: 'flex-start', backgroundColor: COLORS.greenSoft, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  importedText: { color: COLORS.green, fontWeight: '600', fontSize: 14 },
  addButton: { backgroundColor: COLORS.blue, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  addButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
