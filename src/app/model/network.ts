import { emptyPartnerPurpose } from '../../lib/partner-purpose';
import { useRef, useState } from 'react';
import { initialPartners, initialReferralMatches, initialReferrals, Partner, Referral, ReferralMatch } from '../../data';
import { FollowUp, PartnerScorecard, Snapshot, Touch, TouchKind } from '../../lib/store';

// The referral network as last read: partners, referrals, saved matches,
// touches, follow-ups and scorecards, plus the open partner and the touch
// form.
export function useNetworkState() {
  const [partners, setPartners] = useState<Partner[]>(initialPartners);
  const [referrals, setReferrals] = useState<Referral[]>(initialReferrals);
  const [referralMatches, setReferralMatches] = useState<ReferralMatch[]>(initialReferralMatches);
  const [touches, setTouches] = useState<Touch[]>([]);
  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);
  const [showAddPartner, setShowAddPartner] = useState(false);
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [showAddReferral, setShowAddReferral] = useState(false);
  const [activeReferralMatchId, setActiveReferralMatchId] = useState<string | null>(null);
  const [touchPartner, setTouchPartner] = useState<Partner | null>(null);
  const [touchKind, setTouchKind] = useState<TouchKind>('call');
  const [touchPurpose, setTouchPurpose] = useState(() => emptyPartnerPurpose());
  const [touchNote, setTouchNote] = useState('');
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [scorecards, setScorecards] = useState<Record<string, PartnerScorecard>>({});
  // Latest state for work that runs after an await or a retry timer (the
  // first follow-up of a newly added partner), where the render closure is stale.
  const latestSnapshotRef = useRef<Snapshot | null>(null);

  function openTouchLogger(partner: Partner) {
    setTouchPartner(partner);
    setTouchPurpose(emptyPartnerPurpose(partner.touchCadenceDays));
    setTouchKind('call');
    setTouchNote('');
  }

  return {
    partners, setPartners, referrals, setReferrals, referralMatches, setReferralMatches, touches, setTouches, selectedPartner, setSelectedPartner,
    showAddPartner, setShowAddPartner, editingPartnerId, setEditingPartnerId, showAddReferral, setShowAddReferral, activeReferralMatchId,
    setActiveReferralMatchId, touchPurpose, setTouchPurpose, touchPartner, setTouchPartner, touchKind, setTouchKind, touchNote, setTouchNote, followUps, setFollowUps, scorecards,
    setScorecards, latestSnapshotRef, openTouchLogger,
  };
}

export type NetworkStateModel = ReturnType<typeof useNetworkState>;
