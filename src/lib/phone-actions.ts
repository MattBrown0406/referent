import { Alert, AppState, Linking, Platform } from 'react-native';

export type PhoneActionResult = 'done' | 'talked' | 'voicemail' | 'no_answer' | 'declined' | 'failed';

// A call or a text from the phone's own dialer or Messages, which the
// caller then logs. A browser can do neither: it shows the number, and the
// action counts as done only when the person says they did it from their
// phone, so the timeline never claims a call or text that did not happen.
export async function openCallOrText(kind: 'call' | 'text', phone: string, who: string, current: () => boolean = () => true): Promise<PhoneActionResult> {
  const digits = phone.replace(/[^\d+]/g, '');
  if (!digits) return 'failed';
  if (Platform.OS === 'web') {
    const confirmed = await new Promise<PhoneActionResult>((resolve) => {
      Alert.alert(
        `${kind === 'call' ? 'Call' : 'Text'} ${who}`,
        `${phone.trim()}\n\nA browser can't ${kind === 'call' ? 'place calls' : 'send texts'}. Use your phone, then log it here.`,
        [
          { text: 'Not now', style: 'cancel', onPress: () => resolve('declined') },
          { text: kind === 'call' ? 'I called' : 'I texted', onPress: () => resolve('done') },
        ],
        { cancelable: true, onDismiss: () => resolve('declined') },
      );
    });
    if (!current()) return 'declined';
    return confirmed === 'done' && kind === 'call' ? callOutcome() : confirmed;
  }
  const url = `${kind === 'call' ? 'tel' : 'sms'}:${digits}`;
  try {
    if (!(await Linking.canOpenURL(url))) return 'failed';
    if (!current()) return 'declined';
    await Linking.openURL(url);
    await untilAppInFront();
    if (!current()) return 'declined';
    if (kind === 'call') return callOutcome();
    return new Promise(resolve => Alert.alert('Was the text sent?', who, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve('declined') },
      { text: 'Sent', onPress: () => resolve('done') },
    ], {cancelable:true,onDismiss:()=>resolve('declined')}));

  } catch {
    return 'failed';
  }
}

/**
 * After opening another app (dialer, Messages, Mail): resolves once
 * ReferralFit is in front again. The OS may still be showing the other app,
 * and a background alert on iOS can be dropped, leaving its question
 * unresolved.
 */
export function untilAppInFront(): Promise<void> {
  return new Promise<void>(resolve => {
    const sub=AppState.addEventListener('change',state=>{if(state==='active'){sub.remove();resolve();}});
    setTimeout(()=>{if(AppState.currentState==='active'||AppState.currentState==null){sub.remove();resolve();}},350);
  });
}

function callOutcome(): Promise<PhoneActionResult> {
  return new Promise(resolve => Alert.alert('How did the call go?', 'Dismiss if you did not call.', [
    { text: 'Talked', onPress: () => resolve('talked') },
    { text: 'Voicemail', onPress: () => resolve('voicemail') },
    { text: 'Other', onPress: () => Alert.alert('Call result', '', [
      { text: 'No answer', onPress: () => resolve('no_answer') },
      { text: 'Did not call', style: 'cancel', onPress: () => resolve('declined') },
    ], {cancelable:true,onDismiss:()=>resolve('declined')}) },
  ], {cancelable:true,onDismiss:()=>resolve('declined')}));
}
export function outcomeSuffix(result: PhoneActionResult): string {
  return result === 'talked' ? ' — talked' : result === 'voicemail' ? ' — left a voicemail' : result === 'no_answer' ? ' — no answer' : '';
}
