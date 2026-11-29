import { FlatList, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { countOf, partnerTypes, plansPartnersTake } from '../../data';
import { contactFilesAvailable, deviceContactsAvailable } from '../../lib/partner-import-api';
import { partnerIsSample } from '../../lib/sample-data';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { EmptyState } from '../components/EmptyState';
import { DropdownField } from '../components/DropdownField';
import { Pill } from '../components/Pill';
import { PartnerCard } from '../components/PartnerCard';
import { renderHeader, renderRefreshNotice, renderRefreshControl } from './chrome';
import type { AppModel } from '../useAppModel';

// A FlatList, not a ScrollView of cards: a large network renders only the
// cards on screen (a few thousand partners was tens of thousands of views
// re-rendered on every keystroke). Everything above the cards is its header.
export function DirectoryScreen({ app }: { app: AppModel }) {
  const {
    partners, realPartners, setSelectedPartner, directoryPlan, setDirectoryPlan, setShowGlobalDirectory, setShowPartnerImport, search, setSearch, directoryType,
    setDirectoryType, lastReferralByPartner, directoryPlanStatuses, directoryPartners, directoryChipFor, openNewPartner, sharePartner, sampleIdx,
  } = app;
  const header = (
    <>
      {renderHeader(app, 'Directory')}
      {renderRefreshNotice({ app })}
      <View style={styles.directoryTitleRow}>
        <View style={styles.directoryTitleCopy}><Text style={styles.screenTitle}>Your network</Text><Text style={styles.screenSubtitle}>{countOf(realPartners.length, 'person or program', 'people and programs')}{realPartners.length < partners.length ? ', not counting samples' : ''}</Text></View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add a person or program to your network" style={styles.addButton} onPress={openNewPartner}><AppIcon name="add" size={22} color={COLORS.white} /><Text style={styles.addButtonText}>Add</Text></TouchableOpacity>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Browse the ReferralFit directory"
        style={styles.globalDirectoryBanner}
        onPress={() => setShowGlobalDirectory(true)}
      >
        <AppIcon name="globe-outline" size={20} color={COLORS.blue} />
        <View style={styles.globalDirectoryCopy}>
          <Text style={styles.globalDirectoryTitle}>ReferralFit Directory</Text>
          <Text style={styles.globalDirectorySubtitle}>Verified programs and professionals, ready to add to your network</Text>
        </View>
        <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
      </TouchableOpacity>
      {deviceContactsAvailable() || contactFilesAvailable() ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={deviceContactsAvailable() ? 'Import partners from your contacts' : 'Import partners from a contacts file'}
          style={styles.globalDirectoryBanner}
          onPress={() => setShowPartnerImport(true)}
        >
          <AppIcon name="person-add-outline" size={20} color={COLORS.forest} />
          <View style={styles.globalDirectoryCopy}>
            <Text style={styles.globalDirectoryTitle}>Import partners</Text>
            <Text style={styles.globalDirectorySubtitle}>
              {deviceContactsAvailable()
                ? 'Pick the contacts you refer with; ReferralFit sees only the ones you pick'
                : 'From a spreadsheet (.csv) or a contacts file (.vcf), reviewed before anything is saved'}
            </Text>
          </View>
          <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
        </TouchableOpacity>
      ) : null}
      <View style={styles.searchBox}>
        <AppIcon name="search" size={19} color={COLORS.gray} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Name, program, location, specialty" placeholderTextColor="#91A09B" style={styles.searchInput} />
        {search ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear directory search" style={styles.searchClearButton} onPress={() => setSearch('')}><AppIcon name="close-circle" size={18} color={COLORS.gray} /></TouchableOpacity> : null}
      </View>
      <View style={styles.directoryDropdown}>
        <DropdownField
          label="CATEGORY"
          value={directoryType}
          icon="layers-outline"
          onChange={setDirectoryType}
          options={[{ label: 'All categories', value: 'All' }, ...partnerTypes.map((type) => ({ label: type, value: type }))]}
        />
      </View>
      <View style={styles.directoryDropdown}>
        <DropdownField
          label="TAKES PLAN"
          value={directoryPlan}
          icon="shield-checkmark-outline"
          onChange={setDirectoryPlan}
          options={[{ label: 'Any plan', value: '' }, ...plansPartnersTake(partners).map((plan) => ({ label: plan, value: plan }))]}
        />
      </View>
      {directoryPlan ? (
        <View style={[styles.wrapPills, { marginBottom: 10 }]}>
          <Pill label={`Takes ${directoryPlan} · per program`} active icon="close" onPress={() => setDirectoryPlan('')} />
          <Text style={styles.inputCaption}>{directoryPlanStatuses ? 'In-network as each program reports it, from your partner records and linked directory listings. Confirm with a VOB before placement.' : 'Checking the directory…'}</Text>
        </View>
      ) : null}
      <View style={styles.directoryCountRow}><Text style={styles.directoryCount}>{countOf(directoryPartners.length, 'RESULT', 'RESULTS')}</Text><AppIcon name="options-outline" size={18} color={COLORS.gray} /></View>
    </>
  );
  return (
    <FlatList
      data={directoryPartners}
      keyExtractor={(partner) => partner.id}
      renderItem={({ item: partner }) => <PartnerCard partner={partner} lastReferralOn={lastReferralByPartner[partner.id]} integrity={directoryChipFor(partner)} sample={partnerIsSample(partner, sampleIdx)} onPress={() => setSelectedPartner(partner)} onShare={() => sharePartner(partner)} />}
      ListHeaderComponent={header}
      ListEmptyComponent={<EmptyState icon="people-outline" title={directoryPlan ? `Nobody lists ${directoryPlan} in-network` : 'No partners found'} body={directoryPlan ? 'Programs report their own networks and lists are often incomplete. Clear the plan filter, or request a VOB from the case to find out for sure.' : 'Try another search or add a new relationship.'} />}
      initialNumToRender={12}
      maxToRenderPerBatch={12}
      windowSize={7}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      refreshControl={renderRefreshControl({ app })}
    />
  );
}
