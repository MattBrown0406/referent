import { Modal } from 'react-native';
import { insuranceProvidersForState, stateCodeInText } from '../../data';
import FamilyAssessmentSheet from '../../lib/FamilyAssessmentSheet';
import { pathLabel } from '../../lib/level-of-care';
import { CaseRecord } from '../../lib/cases';
import type { AppModel } from '../useAppModel';

// The family assessment, inside the case file's own native Modal like the
// level-of-care sheet. Rating the level of care from it opens that sheet
// with the family's answers (and an AI suggestion, when asked); closing it
// comes back here.
export function FamilyAssessmentModal(app: AppModel, record: CaseRecord) {
  const {
    referralMatches, benefitsByCase, setAssessmentCaseId, setFamilyAssessmentCaseId, setLevelOfCareSeed, cardReadRef, activeUserId,
    caseAssessments, handoffCaseNames, primaryContactByCase, benefitsEditorBlock, startMatchFromAssessment,
  } = app;
  const primary = primaryContactByCase.get(record.id);
  // The Benefits form's carrier list for this case, for reading the card.
  const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
  // As the Benefits form lists them: the match's state, else a state the case's title or summary names.
  const planState = linked?.state && linked.state !== 'ANY' ? linked.state : stateCodeInText(`${record.title} ${record.summary}`);
  const carriers = insuranceProvidersForState(planState).filter((plan) => plan !== 'Cash pay');
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setFamilyAssessmentCaseId(null)}>
      <FamilyAssessmentSheet
        caseId={record.id}
        userId={activeUserId}
        recipient={{ name: primary?.name || '', email: primary?.email || '' }}
        onClose={() => setFamilyAssessmentCaseId(null)}
        onRateLevel={(seed) => { setLevelOfCareSeed(seed); setAssessmentCaseId(record.id); }}
        onMatch={(answers) => startMatchFromAssessment(record, answers)}
        planCarrier={benefitsByCase[record.id]?.carrier || ''}
        rated={(() => {
          const rating = caseAssessments.currentFor(record.id);
          return rating ? { chosenLevel: rating.chosenLevel, recommended: pathLabel(rating.recommendation) } : null;
        })()}
        caseNames={handoffCaseNames(record.id)}
        carriers={carriers}
        benefitsBlock={benefitsEditorBlock(record.id)}
        onCardRead={(caseId, reading) => cardReadRef.current(caseId, reading)}
      />
    </Modal>
  );
}
