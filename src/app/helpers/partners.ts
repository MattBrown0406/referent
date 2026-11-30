import { Partner, shortDate } from '../../data';
import { typesForPartner } from '../../lib/matching';

// typesForPartner, monthlyCostForPartner and networkCapabilitiesForPartner
// live in src/lib/matching.ts so the ranking and the UI read one definition.
export function partnerTypeLabel(partner: Partner) {
  return typesForPartner(partner).join(' · ');
}

// Neutral activity line for partner cards and profiles: when, how many
// received, how many sent. No tallies of who owes whom.
export function partnerActivityLine(partner: Partner, lastReferralOn?: string): string {
  const parts = [
    lastReferralOn ? `Last referral ${shortDate(lastReferralOn)}` : 'No referrals yet',
    `${partner.inbound} received`,
    `${partner.outbound} sent`,
  ];
  return parts.join(' · ');
}

export function partnerShareMessage(partner: Partner) {
  return [
    partner.organization,
    `Contact: ${partner.name}`,
    partner.phone ? `Phone: ${partner.phone}` : '',
    partner.website ? `Website: ${partner.website}` : '',
  ].filter(Boolean).join('\n');
}
