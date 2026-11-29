import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { shortDate } from '../../data';
import { checkInSchedule } from '../../lib/outcomes';
import { admitCheckTitle } from '../../lib/today';
import { localDateStamp } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { DropdownField } from '../components/DropdownField';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

export function OutcomeCaptureModal({ app }: { app: AppModel }) {
  const {
    partners, referrals, outcomeFollowUp, outcomeAnswer, setOutcomeAnswer, outcomeAdmittedOn, setOutcomeAdmittedOn, outcomeStars, setOutcomeStars,
    outcomeNote, setOutcomeNote, outcomeStatus, setOutcomeStatus, closeOutcomeSheet, saveOutcome, outcomeNotYet,
  } = app;
  if (!outcomeFollowUp) return null;
  const referral = referrals.find((item) => item.id === outcomeFollowUp.referralId);
  const checkIn = outcomeFollowUp.kind === 'check_in';
  if (checkIn) {
    const partnerName = partners.find((item) => item.id === (referral?.partnerId || outcomeFollowUp.partnerId))?.organization;
    const intro = [referral?.clientLabel, partnerName ? `at ${partnerName}` : '', referral?.admittedOn ? `· admitted ${shortDate(referral.admittedOn)}` : '']
      .filter(Boolean).join(' ');
    const statusOptions: { value: 'enrolled' | 'completed' | 'left'; label: string }[] = [
      { value: 'enrolled', label: 'Still enrolled' },
      { value: 'completed', label: 'Completed the program' },
      { value: 'left', label: 'Left before completing' },
    ];
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={closeOutcomeSheet}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close check-in" onPress={closeOutcomeSheet} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>{outcomeFollowUp.checkInDays ? `${outcomeFollowUp.checkInDays}-day check-in` : 'Check-in'}</Text>
              <View style={styles.closeButton} />
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>{intro || outcomeFollowUp.title}</Text>
              <Text style={styles.fieldLabel}>HOW IS IT GOING?</Text>
              <View style={styles.wrapPills}>
                {statusOptions.map((option) => (
                  <Pill key={option.value} label={option.label} active={outcomeStatus === option.value} onPress={() => setOutcomeStatus(option.value)} />
                ))}
              </View>
              <TouchableOpacity onPress={outcomeNotYet} style={styles.outcomeNotYet}>
                <AppIcon name="time-outline" size={15} color={COLORS.blue} />
                <Text style={styles.outcomeNotYetText}>Haven't reached them — snooze this check-in 4 days</Text>
              </TouchableOpacity>
              <Text style={styles.fieldLabel}>HOW HAS THE FAMILY'S EXPERIENCE BEEN? (OPTIONAL)</Text>
              <View style={styles.starRow}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <TouchableOpacity key={star} accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`} onPress={() => setOutcomeStars(star === outcomeStars ? 0 : star)} style={styles.starButton}>
                    <AppIcon name={star <= outcomeStars ? 'star' : 'star-outline'} size={30} color={star <= outcomeStars ? COLORS.gold : COLORS.gray} />
                  </TouchableOpacity>
                ))}
              </View>
              <FormField label="NOTE (OPTIONAL)" value={outcomeNote} onChangeText={setOutcomeNote} placeholder="What the family told you, in a line" multiline />
              <TouchableOpacity style={[styles.primaryButton, !outcomeStatus && { opacity: 0.45 }]} disabled={!outcomeStatus} onPress={saveOutcome}>
                <Text style={styles.primaryButtonText}>Save check-in</Text>
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }
  // Which program this answer is about: a family can have two referrals out.
  const admitProgram = partners.find((item) => item.id === (referral?.partnerId || outcomeFollowUp.partnerId))?.organization;
  const upcomingCheckIns = outcomeAnswer === 'yes' ? checkInSchedule(outcomeAdmittedOn || localDateStamp(), localDateStamp()) : [];
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={closeOutcomeSheet}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close outcome capture" onPress={closeOutcomeSheet} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Outcome check-in</Text>
            <View style={styles.closeButton} />
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>
              {admitCheckTitle(outcomeFollowUp.title, admitProgram)}{referral ? ` — ${referral.clientLabel}` : ''}
            </Text>
            <Text style={styles.fieldLabel}>{admitProgram ? `DID THEY ADMIT AT ${admitProgram.toUpperCase()}?` : 'DID THEY ADMIT?'}</Text>
            <View style={styles.segmented}>
              {([['yes', 'Yes'], ['no', 'No']] as const).map(([answer, label]) => (
                <TouchableOpacity key={answer} accessibilityRole="radio" accessibilityLabel={`${label}, admitted`} accessibilityState={{ selected: outcomeAnswer === answer, checked: outcomeAnswer === answer }} onPress={() => setOutcomeAnswer(answer)} style={[styles.segment, outcomeAnswer === answer && styles.segmentActive]}>
                  <AppIcon name={answer === 'yes' ? 'checkmark-circle' : 'close-circle'} size={16} color={outcomeAnswer === answer ? COLORS.white : COLORS.inkSoft} />
                  <Text style={[styles.segmentText, outcomeAnswer === answer && styles.segmentTextActive]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity onPress={outcomeNotYet} style={styles.outcomeNotYet}>
              <AppIcon name="time-outline" size={15} color={COLORS.blue} />
              <Text style={styles.outcomeNotYetText}>Not yet — snooze this check-in 4 days</Text>
            </TouchableOpacity>

            {outcomeAnswer === 'yes' ? (
              <>
                <DropdownField
                  label="ADMITTED ON"
                  value={outcomeAdmittedOn}
                  icon="calendar-outline"
                  onChange={setOutcomeAdmittedOn}
                  options={Array.from({ length: 15 }, (_, index) => {
                    const date = new Date();
                    date.setDate(date.getDate() - index);
                    const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                    return { label: index === 0 ? `Today (${shortDate(stamp)})` : shortDate(stamp), value: stamp };
                  })}
                />
                {upcomingCheckIns.length ? (
                  <Text style={styles.todayRowMeta}>
                    Check-ins will land on Today {upcomingCheckIns.map((item) => `${shortDate(item.dueOn)} (${item.days} days)`).join(', ')}.
                  </Text>
                ) : null}
                <Text style={styles.fieldLabel}>HOW WAS THE FAMILY'S EXPERIENCE SO FAR? (OPTIONAL)</Text>
                <View style={styles.starRow}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <TouchableOpacity key={star} accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`} onPress={() => setOutcomeStars(star === outcomeStars ? 0 : star)} style={styles.starButton}>
                      <AppIcon name={star <= outcomeStars ? 'star' : 'star-outline'} size={30} color={star <= outcomeStars ? COLORS.gold : COLORS.gray} />
                    </TouchableOpacity>
                  ))}
                </View>
                <FormField label="NOTE (OPTIONAL)" value={outcomeNote} onChangeText={setOutcomeNote} placeholder="Anything worth remembering for next time" multiline />
              </>
            ) : null}
            {outcomeAnswer === 'no' ? (
              <FormField label="NOTE (OPTIONAL)" value={outcomeNote} onChangeText={setOutcomeNote} placeholder="What happened instead?" multiline />
            ) : null}

            <TouchableOpacity style={[styles.primaryButton, !outcomeAnswer && { opacity: 0.45 }]} disabled={!outcomeAnswer} onPress={saveOutcome}>
              <Text style={styles.primaryButtonText}>Save outcome</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
