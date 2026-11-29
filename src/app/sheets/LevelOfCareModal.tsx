import { Modal } from 'react-native';
import LevelOfCareSheet from '../../lib/LevelOfCareSheet';
import { reasonNames } from '../../lib/level-of-care';
import { CaseRecord } from '../../lib/cases';
import type { AppModel } from '../useAppModel';

// ─── Insurance workflow editors (swapped inside the case sheet) ──────────

// Level-of-care assessment (src/lib/LevelOfCareSheet.tsx), inside the case
// file's own native Modal: CaseDetailModal swaps the contents, so nothing
// is ever presented over the case sheet. "Find placement with this level"
// closes the case file and opens the match through startMatchForCase.
export function LevelOfCareModal(app: AppModel, record: CaseRecord) {
  const {
    setAssessmentCaseId, levelOfCareSeed, setLevelOfCareSeed, assessmentBackRef, activeUserId, caseAssessments, caseContactNames, applyCaseEvent,
    startMatchForCase,
  } = app;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => assessmentBackRef.current()}>
      <LevelOfCareSheet
        caseId={record.id}
        seed={levelOfCareSeed}
        names={reasonNames({ caseTitle: record.title, contactNames: caseContactNames(record.id) })}
        previous={caseAssessments.currentFor(record.id)}
        backRef={assessmentBackRef}
        onClose={() => { setAssessmentCaseId(null); setLevelOfCareSeed(null); }}
        onSaved={(saved) => {
          setLevelOfCareSeed(null);
          caseAssessments.saved(saved.assessment);
          // The server wrote the timeline entry under the assessment's id.
          applyCaseEvent({ id: saved.assessment.id, caseId: record.id, kind: 'system', body: saved.eventBody, occurredAt: saved.assessment.assessedAt, actorId: activeUserId.toLowerCase() });
        }}
        onFindPlacement={(level) => startMatchForCase(record, level)}
      />
    </Modal>
  );
}
