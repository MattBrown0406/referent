import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Action } from './PracticeCasePanel';
import {
  type Decision,
  readEngagements,
  readReceipts,
  usePracticeRead,
  sums,
  money,
} from './practice-work';
import {
  revenueForCase,
  uniqueIntegrations,
  type BusinessData,
} from './business';
import type { CaseRecord } from './cases';
import { styles } from '../app/styles';
import { supabase } from './supabase';
import { fetchAllPages } from './paging';

export default function PracticeFinance({
  cases,
  data,
  open,
}: {
  cases: CaseRecord[];
  data: BusinessData;
  open: (id: string) => void;
}) {
  const state = usePracticeRead(
    () =>
      Promise.all([
        readReceipts(),
        readEngagements(),
        fetchAllPages<Decision>((a, b) =>
          supabase
            .from('case_balance_decisions')
            .select('*')
            .order('case_id')
            .range(a, b),
        ),
      ]),
    [data],
  );
  const [range, setRange] = useState<'Month' | 'Quarter'>('Month');
  const [previous, setPrevious] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  if (!state.data)
    return (
      <View>
        <Text>{state.error || 'Loading dated receipts…'}</Text>
        {state.error && <Action label="Retry" onPress={state.reload} />}
      </View>
    );
  const [all, services, decisions] = state.data;
  const now = new Date(),
    start = new Date(
      now.getFullYear(),
      range === 'Month' ? now.getMonth() : Math.floor(now.getMonth() / 3) * 3,
      1,
    );
  const end = previous ? new Date(start) : now;
  if (previous) start.setMonth(start.getMonth() - (range === 'Month' ? 1 : 3));
  const receipts = all.filter(
    (r) =>
      r.cash_state === 'counted' &&
      Date.parse(r.occurred_at) >= +start &&
      (previous
        ? Date.parse(r.occurred_at) < +end
        : Date.parse(r.occurred_at) <= +end),
  );
  const kinds = new Map(services.map((e) => [e.id, e.kind]));
  const integrations = uniqueIntegrations(data.integrations);
  const needsDates = cases.filter(
    (c) =>
      !c.isSample &&
      (all.some((r) => r.case_id === c.id && r.cash_state === 'review') ||
        // Either way: a total corrected down leaves the old receipt counted.
        Math.round(revenueForCase(c, integrations).collected * 100) !==
          all
            .filter(
              (r) =>
                r.case_id === c.id &&
                r.cash_state === 'counted' &&
                r.currency === 'USD',
            )
            .reduce((total, r) => total + Number(r.cents), 0)),
  );
  const balances = cases
    .filter((c) => !c.isSample)
    .map((c) => ({
      c,
      cents: Math.round(
        revenueForCase({ ...c, status: 'engaged' }, integrations).outstanding *
          100,
      ),
    }))
    .filter((b) => b.cents > 0);
  async function decide(id: string, cents: number, decision: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      const result = await supabase.from('case_balance_decisions').upsert(
        {
          case_id: id,
          amount_cents: cents,
          decision,
          decided_at: new Date().toISOString(),
        },
        { onConflict: 'case_id' },
      );
      if (result.error) throw result.error;
      setError('');
      state.reload();
      if (decision === 'Correct') open(id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
    }
  }
  return (
    <View style={styles.credentialWatchCard}>
      <Text style={styles.sectionTitle}>
        Cash received {previous ? 'last' : 'this'} {range.toLowerCase()}
      </Text>
      <Action
        label={range === 'Month' ? 'View by quarter' : 'View by month'}
        onPress={() => setRange(range === 'Month' ? 'Quarter' : 'Month')}
      />
      <Action
        label={previous ? 'Show current period' : 'Show previous period'}
        onPress={() => setPrevious(!previous)}
      />
      <Text>
        {sums(receipts)} after dated refunds · {receipts.length} entries
      </Text>
      {['Coaching', 'Intervention', 'Unassigned'].map((kind) => (
        <Text key={kind}>
          {kind} ·{' '}
          {sums(
            receipts.filter(
              (r) =>
                (kinds.get(r.engagement_id || '') || 'Unassigned') === kind,
            ),
          )}
        </Text>
      ))}
      <Text>
        Undated balances and possible duplicate payments are excluded. Assign
        receipts to an engagement in the case file.
      </Text>
      {needsDates.length > 0 && (
        <View>
          <Text style={styles.infoTitle}>Reconcile payment history</Text>
          <Text>
            Some recorded totals don't match their dated payments, or have
            manual payments to review. Check the case and its payment links;
            exclude a payment that was entered wrong.
          </Text>
          {needsDates.map((c) => (
            <Action key={c.id} label={c.title} onPress={() => open(c.id)} />
          ))}
        </View>
      )}
      <Text style={styles.sectionTitle}>Balance decisions</Text>
      <Text>
        Collect keeps a balance in follow-up. Waive records a practice decision
        not to collect. Correct opens the case to update the source amount.
        These decisions never change a Square invoice.
      </Text>
      <Text>
        Marked for collection:{' '}
        {money(
          balances
            .filter(({ c, cents }) =>
              decisions.some(
                (d) =>
                  d.case_id === c.id &&
                  +d.amount_cents === cents &&
                  d.decision === 'Collect',
              ),
            )
            .reduce((sum, b) => sum + b.cents, 0),
        )}
      </Text>
      {!balances.length && <Text>No outstanding balances.</Text>}
      {balances.map(({ c, cents }) => {
        const prior = decisions.find(
          (d) => d.case_id === c.id && +d.amount_cents === cents,
        );
        return (
          <View key={c.id}>
            <Action
              label={c.title + ' · ' + money(cents)}
              onPress={() => open(c.id)}
            />
            <Text>
              {prior ? 'Decision: ' + prior.decision : 'Needs a decision'}
              {c.status === 'lost' ? ' · lost case' : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              {['Collect', 'Waive', 'Correct'].map((d) => (
                <Action
                  key={d}
                  label={d}
                  onPress={() => void decide(c.id, cents, d)}
                />
              ))}
            </View>
          </View>
        );
      })}
      {!!error && <Text>{error}</Text>}
    </View>
  );
}
