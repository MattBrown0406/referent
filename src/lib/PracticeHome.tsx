import { Text, View } from 'react-native';
import type { AppModel } from '../app/useAppModel';
import { styles } from '../app/styles';
import { readDueCoaching, usePracticeRead } from './practice-work';
import { Action } from './PracticeCasePanel';

export default function PracticeHome({ app }: { app: AppModel }) {
  const data = usePracticeRead(readDueCoaching, [
    app.activeUserId,
    app.activeCaseId,
    app.cases,
  ]);
  const visible = app.cases.filter(
    (c) =>
      !c.isSample &&
      (!app.teamWorkspace ||
        app.todayScope !== 'mine' ||
        !c.assignedTo ||
        c.assignedTo === app.activeUserId),
  );
  const attempted = visible.filter(
    (c) =>
      c.leadCapturedAt &&
      c.firstTouchAt &&
      !c.firstReachedAt &&
      ['inquiry', 'deciding', 'consult'].includes(c.status),
  );
  const due = (data.data || []).filter((e) =>
    visible.some((c) => c.id === e.case_id),
  );
  return (
    <View>
      {!!attempted.length && (
        <View style={styles.todaySection}>
          <Text style={styles.todaySectionHeader}>
            Tried, still haven’t reached
          </Text>
          {attempted.map((c) => (
            <Action
              key={c.id}
              label={
                c.title +
                (c.callbackPreference ? ' · ' + c.callbackPreference : '')
              }
              onPress={() => app.openCaseById(c.id)}
            />
          ))}
        </View>
      )}
      {!!due.length && (
        <View style={styles.todaySection}>
          <Text style={styles.todaySectionHeader}>
            Paid coaching · next appointment needed
          </Text>
          {due.map((e) => (
            <Action
              key={e.id}
              label={
                (app.caseById.get(e.case_id)?.title || 'Case') + ' · ' + e.goal
              }
              onPress={() => app.openCaseById(e.case_id)}
            />
          ))}
        </View>
      )}
      {data.error && (
        <Action
          label="Coaching list unavailable · retry"
          onPress={data.reload}
        />
      )}
    </View>
  );
}
