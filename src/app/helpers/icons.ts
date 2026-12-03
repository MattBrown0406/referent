import { TodayCard } from '../../lib/today';
import { CaseEventKind } from '../../lib/cases';
import type { IconName } from '../theme';

export function caseEventIcon(kind: CaseEventKind): IconName {
  switch (kind) {
    case 'call': return 'call';
    case 'text': return 'chatbubble';
    case 'email': return 'mail';
    case 'meeting': return 'people';
    case 'voice_note': return 'mic';
    case 'status_change': return 'flag';
    case 'payment': return 'card';
    case 'referral': return 'paper-plane';
    case 'document': return 'document';
    case 'system': return 'cog';
    default: return 'create';
  }
}

export function documentIcon(mimeType: string): IconName {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'application/pdf') return 'document-text';
  return 'document';
}

export function todayKindIcon(card: TodayCard): IconName {
  switch (card.kind) {
    case 'first_call': return 'call-outline';
    case 'promised_call': return 'call';
    case 'partner_promise': return 'flag-outline';
    case 'partner_topic': return 'chatbubble-outline';
    case 'consult': return 'calendar';
    case 'waiting_on': return 'hourglass-outline';
    case 'touch': return 'hand-left-outline';
    case 'check_in': return 'clipboard-outline';
    case 'referral_handshake': return 'paper-plane-outline';
    case 'cadence': return 'repeat';
    case 'no_next_step': return 'alert-circle-outline';
    default: return 'return-up-back';
  }
}
