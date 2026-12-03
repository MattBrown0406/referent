import React, { useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { styles } from '../app/styles';
import { FormField } from '../app/components/FormField';
import { supabase } from './supabase';
import { newUuid } from './cases';
import {
  type Engagement,
  type Admission,
  readEngagements,
  readAdmission,
  readReceipts,
  usePracticeRead,
  sums,
  dated,
  money,
  parseWall,
  wallTime,
} from './practice-work';

export function Action({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 44,
        justifyContent: 'center',
        alignSelf: 'flex-start',
      }}
    >
      <Text style={styles.saveText}>{label}</Text>
    </TouchableOpacity>
  );
}
const deviceZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
function engagementForm(caseId: string, row?: Engagement) {
  return {
    id: row?.id || newUuid(),
    case_id: caseId,
    version: row?.version || 0,
    kind: row?.kind || ('Coaching' as Engagement['kind']),
    goal: row?.goal || '',
    purchased: String(row?.purchased || 0),
    used: String(row?.used || 0),
    next: wallTime(row?.next_session || null, deviceZone()),
    finished: row?.finished || false,
  };
}
function planForm(program: string, row: Admission | null) {
  const zone = row?.zone || deviceZone();
  return {
    version: row?.version || 0,
    program: row?.program || program,
    confirmed_by: row?.confirmed_by || '',
    zone,
    hold: wallTime(row?.hold_until || null, zone),
    arrival: wallTime(row?.arrival_by || null, zone),
    transport: row?.transport || '',
    fallback_call: row?.fallback_call || '',
  };
}
export default function PracticeCasePanel({
  caseId,
  program,
}: {
  caseId: string;
  program: string;
}) {
  const state = usePracticeRead(
    () =>
      Promise.all([
        readEngagements(caseId),
        readAdmission(caseId),
        readReceipts(caseId),
      ]),
    [caseId],
  );
  const [editing, setEditing] = useState<ReturnType<
    typeof engagementForm
  > | null>(null);
  const [plan, setPlan] = useState<ReturnType<typeof planForm> | null>(null);
  const [assign, setAssign] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function save(work: () => Promise<void>, close: () => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
      close();
      state.reload();
    } catch (e) {
      setError((e as Error).message || 'Could not save.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function saveEngagement() {
    if (!editing) return;
    const e = editing;
    void save(
      async () => {
        if (
          !e.goal.trim() ||
          !/^\d{1,4}$/.test(e.purchased) ||
          !/^\d{1,4}$/.test(e.used) ||
          // 0 purchased is open-ended: any number used (as practice_coaching_due reads it).
          (+e.purchased > 0 && +e.used > +e.purchased) ||
          +e.purchased > 1000
        )
          throw Error(
            'Enter a goal and valid session counts. Used sessions cannot exceed those purchased (0 purchased means open-ended).',
          );
        const payload = {
          kind: e.kind,
          goal: e.goal.trim(),
          purchased: +e.purchased,
          used: +e.used,
          finished: e.finished,
          next_session: e.finished ? null : parseWall(e.next, deviceZone()),
        };
        const query = e.version
          ? supabase
              .from('case_engagements')
              .update(payload)
              .eq('id', e.id)
              .eq('version', e.version)
          : supabase
              .from('case_engagements')
              .insert({ ...payload, id: e.id, case_id: caseId });
        const result = await query.select('id').maybeSingle();
        if (result.error) throw result.error;
        if (!result.data)
          throw Error(
            'Changed elsewhere. Cancel and reload to review the newer record.',
          );
      },
      () => setEditing(null),
    );
  }
  function savePlan() {
    if (!plan) return;
    const p = plan;
    void save(
      async () => {
        if (!p.program.trim() || !p.confirmed_by.trim())
          throw Error(
            'Enter the program and the person who confirmed arrangements.',
          );
        new Intl.DateTimeFormat('en', { timeZone: p.zone });
        const payload = {
          case_id: caseId,
          program: p.program.trim(),
          confirmed_by: p.confirmed_by.trim(),
          confirmed_at: new Date().toISOString(),
          zone: p.zone,
          hold_until: parseWall(p.hold, p.zone),
          arrival_by: parseWall(p.arrival, p.zone),
          transport: p.transport.trim(),
          fallback_call: p.fallback_call.trim(),
        };
        const query = p.version
          ? supabase
              .from('case_admission_plans')
              .update(payload)
              .eq('case_id', caseId)
              .eq('version', p.version)
          : supabase.from('case_admission_plans').insert(payload);
        const result = await query.select('case_id').maybeSingle();
        if (result.error) throw result.error;
        if (!result.data)
          throw Error(
            'Plan changed elsewhere. Cancel and reload before editing.',
          );
      },
      () => setPlan(null),
    );
  }
  if (!state.data)
    return (
      <View>
        <Text>{state.error || 'Loading case services…'}</Text>
        {state.error && <Action label="Retry" onPress={state.reload} />}
      </View>
    );
  const [engagements, admission, receipts] = state.data;
  return (
    <View style={styles.credentialWatchCard}>
      <Text style={styles.infoTitle}>Services for this family</Text>
      {engagements.map((e) => (
        <View key={e.id}>
          <Text>
            {e.kind} · {e.finished ? 'Finished' : 'Active'} · {e.goal}
          </Text>
          <Text>
            {e.purchased > 0 ? `${e.used}/${e.purchased} sessions used` : `${e.used} ${e.used === 1 ? 'session' : 'sessions'} used (open-ended)`} ·{' '}
            {sums(receipts.filter((r) => r.engagement_id === e.id))} received
          </Text>
          <Text>
            {e.next_session ? dated(e.next_session) : 'No next appointment'}
          </Text>
          <Action
            label="Edit engagement"
            onPress={() => setEditing(engagementForm(caseId, e))}
          />
        </View>
      ))}
      {!editing && (
        <Action
          label="Add engagement"
          onPress={() => setEditing(engagementForm(caseId))}
        />
      )}
      {editing && (
        <View>
          {(['Coaching', 'Intervention'] as const).map((kind) => (
            <Action
              key={kind}
              label={(editing.kind === kind ? '✓ ' : '') + kind}
              onPress={() => setEditing({ ...editing, kind })}
            />
          ))}
          {(
            [
              ['goal', 'Family goal'],
              ['purchased', 'Sessions purchased'],
              ['used', 'Sessions used'],
              [
                'next',
                'Next session · ' + deviceZone() + ' · YYYY-MM-DD HH:MM',
              ],
            ] as const
          ).map(([k, label]) => (
            <FormField
              key={k}
              label={label}
              value={editing[k]}
              placeholder=""
              onChangeText={(v) => setEditing({ ...editing, [k]: v })}
            />
          ))}
          <Action
            label={
              editing.finished ? 'Finished · reopen' : 'Active · mark finished'
            }
            onPress={() =>
              setEditing({ ...editing, finished: !editing.finished })
            }
          />
          <Action
            label="Save engagement"
            disabled={busy}
            onPress={saveEngagement}
          />
          <Action
            label="Cancel"
            onPress={() => {
              setEditing(null);
              state.reload();
            }}
          />
        </View>
      )}
      {!!receipts.length && (
        <Text style={styles.infoTitle}>Assign payments to services</Text>
      )}
      {receipts.map((r) => (
        <View key={r.receipt}>
          {r.receipt.startsWith('manual:') && (
            <View>
              <Text>
                Manual payment ·{' '}
                {r.cash_state === 'review'
                  ? 'excluded until reconciled'
                  : r.cash_state}
              </Text>
              {(['separate', 'duplicate'] as const).map((choice) => (
                <Action
                  key={choice}
                  disabled={busy}
                  label={
                    choice === 'separate'
                      ? 'Count as separate payment'
                      : 'Exclude as duplicate'
                  }
                  onPress={() =>
                    void save(
                      async () => {
                        const { error } = await supabase
                          .from('case_receipt_assignments')
                          .upsert(
                            {
                              case_id: caseId,
                              receipt: r.receipt,
                              manual_choice: choice,
                            },
                            {
                              onConflict: 'case_id,receipt',
                              defaultToNull: false,
                            },
                          );
                        if (error) throw error;
                      },
                      () => setAssign(''),
                    )
                  }
                />
              ))}
            </View>
          )}
          <Action
            label={
              dated(r.occurred_at) +
              ' · ' +
              money(r.cents, r.currency) +
              ' · ' +
              (engagements.find((e) => e.id === r.engagement_id)?.goal ||
                'Unassigned')
            }
            onPress={() => setAssign(assign === r.receipt ? '' : r.receipt)}
          />
          {assign === r.receipt &&
            [
              ...engagements.map((e) => ({
                id: e.id as string | null,
                label: e.kind + ' · ' + e.goal,
              })),
              { id: null, label: 'Unassigned' },
            ].map((option) => (
              <Action
                key={option.id || 'none'}
                label={option.label}
                disabled={busy}
                onPress={() =>
                  void save(
                    async () => {
                      const result = await supabase
                        .from('case_receipt_assignments')
                        .upsert(
                          {
                            case_id: caseId,
                            receipt: r.receipt,
                            engagement_id: option.id,
                          },
                          {
                            onConflict: 'case_id,receipt',
                            defaultToNull: false,
                          },
                        );
                      if (result.error) throw result.error;
                    },
                    () => setAssign(''),
                  )
                }
              />
            ))}
        </View>
      ))}
      <Text style={styles.infoTitle}>Admission day</Text>
      {admission && (
        <View>
          <Text>
            {admission.program} · confirmed by {admission.confirmed_by}{' '}
            {dated(admission.confirmed_at, admission.zone)}
          </Text>
          <Text>
            Hold until {dated(admission.hold_until, admission.zone)}
            {admission.hold_until &&
            Date.parse(admission.hold_until) <= Date.now()
              ? ' · expired, reconfirm'
              : ''}
          </Text>
          <Text>Arrive by {dated(admission.arrival_by, admission.zone)}</Text>
          <Text>Transport: {admission.transport || 'Unassigned'}</Text>
          <Text>
            If plans change: {admission.fallback_call || 'Unassigned'}
          </Text>
        </View>
      )}
      {!plan && (
        <Action
          label={admission ? 'Update confirmed plan' : 'Add admission plan'}
          onPress={() => setPlan(planForm(program, admission))}
        />
      )}
      {plan && (
        <View>
          {(
            [
              ['program', 'Selected program'],
              ['confirmed_by', 'Confirmed by'],
              ['zone', 'Program time zone (e.g. America/Denver)'],
              ['hold', 'Bed held until · YYYY-MM-DD HH:MM'],
              ['arrival', 'Latest arrival · YYYY-MM-DD HH:MM'],
              ['transport', 'Transportation owner'],
              ['fallback_call', 'Next call if plans change'],
            ] as const
          ).map(([k, label]) => (
            <FormField
              key={k}
              label={label}
              value={plan[k]}
              placeholder=""
              onChangeText={(v) => setPlan({ ...plan, [k]: v })}
            />
          ))}
          <Action label="Confirm and save" disabled={busy} onPress={savePlan} />
          <Action
            label="Cancel"
            onPress={() => {
              setPlan(null);
              state.reload();
            }}
          />
        </View>
      )}
      {!!error && <Text accessibilityRole="alert">{error}</Text>}
    </View>
  );
}
