import { financialRelationshipLabel, formatMoney, stateOptions } from '../data';
import type { InsuranceNetworkPreference, Partner, ReferralMatch } from '../data';
import { hasFinancialRelationship, knownMonthlyCostForPartner, type ProgramScore } from './matching';

// ─── Match Packet generator ─────────────────────────────────────────────────
// Pure text builder — no React, no Supabase, no side effects — so it can be
// unit-tested in plain node (see scripts/packet-test.mjs) and reused anywhere.
// The packet is deliberately plain text (no PDF in v1) so it pastes cleanly
// into iMessage or an email body.

export type PacketAudience = 'family' | 'partner';

// The fit signals come straight from the ranking (src/lib/matching.ts
// scoreProgram), so the packet always says what the matcher actually found:
// the same components, no generic fluff. Scores stay out of the text; the
// packet is for a family, not a leaderboard.
export type PacketFitInput = Pick<ProgramScore,
  'networkStatus' | 'verifyBenefits' | 'requiredNeeds' | 'matchedNeeds' | 'regionFit' | 'sameState'
> & {
  paymentFit: boolean;
  locationPreference?: ReferralMatch['locationPreference'];
};

export function packetFitInput(score: ProgramScore, profile: Pick<ReferralMatch, 'locationPreference'>): PacketFitInput {
  return {
    networkStatus: score.networkStatus,
    verifyBenefits: score.verifyBenefits,
    requiredNeeds: score.requiredNeeds,
    matchedNeeds: score.matchedNeeds,
    regionFit: score.regionFit,
    sameState: score.sameState,
    paymentFit: !score.failedRequirements.includes('payment'),
    locationPreference: profile.locationPreference,
  };
}

// Plain disclosure wording. Needs healthcare counsel review before launch.
export function disclosureLine(partner: Pick<Partner, 'financialRelationship' | 'financialRelationshipNote'>): string | null {
  if (!hasFinancialRelationship(partner)) return null;
  const note = partner.financialRelationshipNote?.trim();
  return `Disclosure: our practice has a financial relationship with this program (${financialRelationshipLabel(partner.financialRelationship).toLowerCase()}${note ? `: ${note}` : ''}). It played no part in this recommendation, which is based on fit alone. You are free to choose any program.`;
}

// The packet text is editable before it is shared. For a program with a
// disclosed financial relationship (EKRA), the disclosure must still go out:
// when the edited text no longer contains it word for word, it is appended
// to the end. `added` tells the composer to say it was put back.
export function withDisclosure(
  text: string,
  partner: Pick<Partner, 'financialRelationship' | 'financialRelationshipNote'>,
): { text: string; added: boolean } {
  const line = disclosureLine(partner);
  if (!line || text.includes(line)) return { text, added: false };
  const body = text.replace(/\s+$/, '');
  return { text: body ? `${body}\n\n${line}` : line, added: true };
}

// De-identification heuristic (per brief): two or more capitalized words
// looks like a full name. Used to show a gentle inline reminder in the
// compose preview — advisory only, never blocks.
export function labelLooksLikeFullName(label: string): boolean {
  const capitalized = label
    .trim()
    .split(/\s+/)
    .filter((word) => /^[A-Z][a-z]/.test(word));
  return capitalized.length >= 2;
}

function stateName(code: string): string {
  if (!code || code === 'ANY') return 'Any state';
  return stateOptions.find((state) => state.code === code)?.name || code;
}

// 3-5 concrete "why this fits" bullets from the actual match dimensions.
// The family's budget stays between the practitioner and the family: the
// program's copy never mentions it (it would tell the program the most the
// family can pay, and the family never agreed to share it).
export function buildFitReasons(matchProfile: ReferralMatch, partner: Partner, fit: PacketFitInput, audience: PacketAudience = 'family'): string[] {
  const reasons: string[] = [];
  if (matchProfile.levelOfCare !== 'Any type') {
    reasons.push(`Provides ${matchProfile.levelOfCare} level of care`);
  }
  if (matchProfile.insurance === 'Cash pay') {
    // 0 is how a cost that was never entered is stored: say so, never "$0 —
    // within budget". A budget of 0 is no budget, as in the ranking.
    const monthlyCost = knownMonthlyCostForPartner(partner);
    const budget = audience === 'family' && matchProfile.maxBudget && matchProfile.maxBudget > 0 ? matchProfile.maxBudget : null;
    if (monthlyCost == null) reasons.push('Monthly cash cost not on file — confirm it with the program');
    else if (budget != null && monthlyCost <= budget) reasons.push(`Monthly cash cost is ${formatMoney(monthlyCost)} — within the ${formatMoney(budget)} budget`);
    else reasons.push(`Monthly cash cost: ${formatMoney(monthlyCost)}`);
  } else if (fit.networkStatus === 'In-network') {
    reasons.push(`In-network with ${matchProfile.insurance}`);
  } else if (fit.networkStatus === 'Out-of-network') {
    reasons.push(`Accepts ${matchProfile.insurance} out-of-network — verify benefits`);
  }
  if (fit.regionFit && matchProfile.state && matchProfile.state !== 'ANY') {
    const preference = fit.locationPreference;
    if (preference === 'Close to family' && fit.sameState) reasons.push(`In ${stateName(matchProfile.state)}, close to family`);
    else if (preference === 'Away from home' && fit.sameState === false) reasons.push(`Outside ${stateName(matchProfile.state)}, away from home`);
    // Away from home: the state is home, not the search area, so a program
    // there gets no location bullet (it does not fit the preference).
    else if (preference !== 'Away from home') reasons.push(`Serves ${stateName(matchProfile.state)}`);
  }
  if (fit.requiredNeeds.length) {
    reasons.push(`Provides ${fit.requiredNeeds.join(', ')} (required)`);
  }
  for (const therapy of fit.matchedNeeds.slice(0, 2)) {
    reasons.push(`Offers ${therapy}`);
  }
  return reasons.slice(0, 5);
}

// Order the packet's two body sections by audience: the family version leads
// with the program and why it fits; the partner version leads with the client
// criteria ("Looking for placement for...").
//
// familyCostLines: the side-by-side estimate for this program
// (familyCostPacketLines in family-cost.ts). The family's copy only: the
// program's copy never carries the family's finances (like the budget
// above), whatever is passed.
//
// levelOfCareLines: the level-of-care rationale (levelOfCarePacketLines in
// level-of-care.ts). The program's copy only, after the client criteria: it
// is clinical reasoning for the program and the payer. The family's copy
// never carries ratings or the rationale, whatever is passed; its "Level of
// care" line already says the level in plain words.
export function buildPacket(
  matchProfile: ReferralMatch,
  partner: Partner,
  fitReasons: string[],
  audience: PacketAudience,
  familyCostLines: string[] = [],
  levelOfCareLines: string[] = [],
): string {
  const header = `Placement recommendation — ${matchProfile.clientLabel}`;

  const criteriaLines = [
    'CLIENT CRITERIA',
    `- Level of care: ${matchProfile.levelOfCare === 'Any type' ? 'Any level of care' : matchProfile.levelOfCare}`,
    // Under "Away from home" the state is where the family lives, not where to look.
    matchProfile.locationPreference === 'Away from home' && matchProfile.state && matchProfile.state !== 'ANY'
      ? `- Home state: ${stateName(matchProfile.state)}`
      : `- Location: ${stateName(matchProfile.state)}`,
    `- Payment: ${matchProfile.insurance}`,
    audience === 'family' && matchProfile.insurance === 'Cash pay' && matchProfile.maxBudget != null && matchProfile.maxBudget > 0
      ? `- Budget: up to ${formatMoney(matchProfile.maxBudget)}`
      : '',
    matchProfile.population && matchProfile.population !== 'Any' ? `- Client: ${matchProfile.population}` : '',
    matchProfile.locationPreference && matchProfile.locationPreference !== 'No preference' ? `- Location preference: ${matchProfile.locationPreference}` : '',
    matchProfile.therapies.length ? `- Needs: ${matchProfile.therapies.join(', ')}` : '',
    matchProfile.mustHaveTherapies?.length ? `- Must have: ${matchProfile.mustHaveTherapies.join(', ')}` : '',
  ].filter(Boolean);

  const programLines = [
    'PROGRAM',
    partner.organization,
    `Contact: ${partner.name}`,
    partner.phone ? `Phone: ${partner.phone}` : '',
    partner.email ? `Email: ${partner.email}` : '',
    partner.website ? `Website: ${partner.website}` : '',
    `Location: ${partner.city}, ${partner.state}`,
  ].filter(Boolean);

  const whyLines = ['WHY THIS FITS', ...fitReasons.map((reason) => `- ${reason}`)];

  // A financial relationship is always disclosed, in every audience's copy.
  const disclosure = disclosureLine(partner);
  const disclosureLines = disclosure ? ['', disclosure] : [];

  const costLines = audience === 'family' && familyCostLines.length ? ['', ...familyCostLines] : [];
  const rationaleLines = audience === 'partner' && levelOfCareLines.length ? ['', ...levelOfCareLines] : [];

  const partnerLead = [
    `Looking for placement for ${matchProfile.clientLabel.replace(/\.+$/, '')}. Details below — does this look like a fit for your program?`,
    '',
  ];

  const body = audience === 'partner'
    ? [header, '', ...partnerLead, ...criteriaLines, ...rationaleLines, '', ...whyLines, ...disclosureLines, '', ...programLines]
    : [header, '', ...programLines, '', ...whyLines, ...disclosureLines, ...costLines, '', ...criteriaLines];

  return [...body, '', 'Sent via ReferralFit'].join('\n');
}
