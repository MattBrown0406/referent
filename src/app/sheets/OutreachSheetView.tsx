import OutreachSheet from '../../lib/OutreachSheet';
import type { AppModel } from '../useAppModel';

export function OutreachSheetView({ app }: { app: AppModel }) {
  const { touches, outreach, setOutreach, caseEvents, activeUserId, senderName, loadOutreachCaseEvents, recordOutreach } = app;
  return (
    <OutreachSheet
      request={outreach}
      userId={activeUserId}
      senderName={senderName}
      touches={touches}
      caseEvents={caseEvents}
      loadCaseEvents={loadOutreachCaseEvents}
      onClose={() => setOutreach(null)}
      onSent={recordOutreach}
    />
  );
}
