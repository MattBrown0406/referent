import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';

import {
  canRetryWithEmail,
  type ClaimableListing,
  type ClaimProgress,
  cleanCode,
  codeMessage,
  codeReady,
  noCodeMessage,
  type ProgramInvite,
  requestReady,
  reviewMessage,
  searchable,
  startingWorkEmail,
  toClaimableListing,
  toClaimOutcome,
  toClaimProgress,
  toCodeOutcome,
  toMyClaimRequest,
  workEmailHint,
} from './claim-rules';
import { supabase } from './supabase';

// "Find your program": a signed-in account with no listing asks to manage
// one (migration 20261108150000). Since 20261128130000 the request can
// confirm itself: a one-time code goes to the person's email address at the
// domain of the listing's website, and the right code hands the listing over
// at once. Whatever cannot be confirmed that way waits for ReferralFit, as
// before. An invitation from a practice (/i#<token>) arrives here with its
// listing already chosen; the link alone gives no right to the listing.

type Props = {
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  // The invitation that brought this account here, and the token of its link.
  invite?: ProgramInvite | null;
  inviteToken?: string;
  // The signed-in account's own email, offered as the work address when it is not a personal one.
  accountEmail?: string;
  // The account now manages a listing: the portal opens it.
  onClaimed?: () => void;
};

const EMPTY_FORM = { name: '', role: '', phone: '', note: '' };
const MISSING = new Set(['PGRST202', '42883']);
const CLAIMED_NOTICE = 'You now manage this listing. Start with your open beds: practices see them when they look for a placement.';

export default function ClaimRequest({ onError, onNotice, invite = null, inviteToken = '', accountEmail = '', onClaimed }: Props) {
  const [mine, setMine] = useState<ClaimProgress | null | undefined>(undefined);
  const [available, setAvailable] = useState(true);
  // False on a server without 20261128130000: requests work, codes do not.
  const [canVerify, setCanVerify] = useState(true);
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const [results, setResults] = useState<ClaimableListing[] | null>(null);
  const [chosen, setChosen] = useState<ClaimableListing | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [workEmail, setWorkEmail] = useState(() => startingWorkEmail(accountEmail));
  const [code, setCode] = useState('');
  const [codeNote, setCodeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const invitedRef = useRef(false);

  const loadMine = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_program_claim_progress');
    if (!error) { setMine(toClaimProgress(data)); return; }
    if (!MISSING.has(error.code || '')) { setMine(null); return; }
    // An older server: the request without the code step.
    setCanVerify(false);
    const older = await supabase.rpc('my_program_claim_request');
    if (older.error) {
      // A server without claim requests at all: only the claim code works.
      if (MISSING.has(older.error.code || '')) setAvailable(false);
      setMine(null);
      return;
    }
    const row = toMyClaimRequest((Array.isArray(older.data) ? older.data[0] : older.data) as Record<string, unknown> | null);
    setMine(row ? { ...row, listingId: '', reviewReason: '', emailConfirmed: false, code: null } : null);
  }, []);

  useEffect(() => { void loadMine(); }, [loadMine]);

  // An invitation chooses its listing, once; "Search instead" lets go of it.
  useEffect(() => {
    if (invite?.status === 'open' && !invitedRef.current) {
      invitedRef.current = true;
      setChosen({ id: invite.listingId, name: invite.listingName, place: invite.place, website: invite.website, claimed: false });
    }
  }, [invite]);

  function claimed() {
    onNotice(CLAIMED_NOTICE);
    onClaimed?.();
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!searchable(query)) return;
    setBusy(true);
    onError('');
    const { data, error } = await supabase.rpc('claimable_program_listings', { p_query: query.trim(), p_state: state.trim() || null });
    setBusy(false);
    if (error) { onError(error.message); return; }
    setResults((Array.isArray(data) ? data : []).map((row) => toClaimableListing(row as Record<string, unknown>)).filter((row): row is ClaimableListing => row !== null));
    setChosen(null);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!chosen || !requestReady(form)) return;
    setBusy(true);
    onError('');
    const request = {
      p_global_id: chosen.id, p_contact_name: form.name.trim(), p_contact_role: form.role.trim(),
      p_contact_phone: form.phone.trim(), p_note: form.note.trim(),
    };
    let outcome = null;
    if (canVerify) {
      const { data, error } = await supabase.rpc('start_program_claim', {
        ...request, p_work_email: workEmail.trim(), p_invite_token: invite && chosen.id === invite.listingId && inviteToken ? inviteToken : null,
      });
      if (error && !MISSING.has(error.code || '')) { setBusy(false); onError(error.message); return; }
      if (error) setCanVerify(false);
      else outcome = toClaimOutcome(data);
    }
    if (!outcome) {
      const { error } = await supabase.rpc('request_program_claim', request);
      if (error) { setBusy(false); onError(error.message); return; }
    }
    setBusy(false);
    setForm(EMPTY_FORM);
    setChosen(null);
    setResults(null);
    setCode('');
    setCodeNote('');
    if (outcome?.outcome === 'approved') { claimed(); return; }
    if (outcome?.outcome === 'code_sent') onNotice(`We sent a code to ${outcome.sentTo || 'your program email'}. Enter it below.`);
    else if (outcome?.outcome === 'review') onNotice(reviewMessage(outcome.reason));
    else onNotice('Request sent. ReferralFit will email you when it is approved, usually within one business day.');
    await loadMine();
  }

  async function sendCode(event: FormEvent) {
    event.preventDefault();
    if (!workEmail.trim()) return;
    setBusy(true);
    onError('');
    setCodeNote('');
    const { data, error } = await supabase.rpc('program_claim_send_code', { p_work_email: workEmail.trim() });
    setBusy(false);
    if (error) { onError(error.message); return; }
    const outcome = toClaimOutcome(data);
    if (outcome?.outcome === 'approved') { claimed(); return; }
    if (outcome?.outcome === 'code_sent') { setCode(''); onNotice(`We sent a code to ${outcome.sentTo || 'your program email'}. Enter it below.`); }
    else if (outcome?.outcome === 'review') {
      if (outcome.kept) onError(noCodeMessage(outcome.reason));
      else onNotice(reviewMessage(outcome.reason));
    }
    await loadMine();
  }

  async function checkCode(event: FormEvent) {
    event.preventDefault();
    if (!codeReady(code)) return;
    setBusy(true);
    onError('');
    setCodeNote('');
    const { data, error } = await supabase.rpc('program_claim_check_code', { p_code: cleanCode(code) });
    setBusy(false);
    if (error) { onError(error.message); return; }
    const result = toCodeOutcome(data);
    if (result?.outcome === 'approved') { claimed(); return; }
    if (result?.outcome === 'review') onNotice(reviewMessage(result.reason));
    else if (result) { setCodeNote(codeMessage(result)); setCode(''); }
    await loadMine();
  }

  async function cancel() {
    setBusy(true);
    const { error } = await supabase.rpc('cancel_program_claim_request');
    setBusy(false);
    if (error) { onError(error.message); return; }
    setCode('');
    setCodeNote('');
    onNotice('Request cancelled.');
    await loadMine();
  }

  if (!available || mine === undefined) return null;

  if (mine?.status === 'pending') {
    const retry = canVerify && (Boolean(mine.code) || canRetryWithEmail(mine.reviewReason)) && !mine.emailConfirmed;
    return (
      <section className="card">
        <h2>{mine.code ? 'Enter your code' : 'Request sent'}</h2>
        {mine.code ? (
          <>
            <p className="help">
              You asked to manage <b>{mine.listingName}</b>. We sent an 8-digit code to <b>{mine.code.sentTo}</b>. Enter it here
              to confirm it is your program. The code works for 30 minutes.
            </p>
            <form onSubmit={checkCode} className="claim-code">
              <label htmlFor="claim-code">Code from the email</label>
              <input id="claim-code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code"
                placeholder="1234 5678" maxLength={12} />
              {codeNote ? <div className="error" role="alert">{codeNote}</div> : null}
              <div className="actions">
                <button type="submit" disabled={busy || !codeReady(code)}>{busy ? 'Checking…' : 'Confirm'}</button>
              </div>
            </form>
          </>
        ) : (
          <p className="help">
            You asked to manage <b>{mine.listingName}</b>.{' '}
            {mine.emailConfirmed
              ? 'Your email address is confirmed. ReferralFit will review your request, usually within one business day, and email you.'
              : canVerify ? reviewMessage(mine.reviewReason)
                : 'ReferralFit checks that you work at the program and will email you, usually within one business day.'}
            {' '}Once approved, this page opens your listing.
          </p>
        )}
        {retry ? (
          <form onSubmit={sendCode} className="claim-request-form">
            <h3>{mine.code ? 'Did not get it?' : 'Confirm with your program email'}</h3>
            <label htmlFor="claim-work-email">Your email address at the program</label>
            <input id="claim-work-email" type="email" value={workEmail} onChange={(e) => setWorkEmail(e.target.value)} maxLength={254} autoComplete="email" />
            <div className="actions">
              <button type="submit" className="ghost" disabled={busy || !workEmail.trim()}>{mine.code ? 'Send a new code' : 'Send me a code'}</button>
            </div>
          </form>
        ) : null}
        <div className="actions">
          <button type="button" className="ghost" disabled={busy} onClick={() => void cancel()}>Cancel the request</button>
        </div>
      </section>
    );
  }

  const invited = Boolean(invite && chosen && chosen.id === invite.listingId);
  const hint = canVerify && chosen ? workEmailHint(workEmail, chosen.website) : '';
  return (
    <section className="card">
      <h2>{invited ? 'Claim your listing' : 'Find your program'}</h2>
      {mine?.status === 'declined' ? (
        <div className="error">
          Your request for {mine.listingName} was not approved.{mine.decisionNote ? ` ${mine.decisionNote}` : ''} You can ask again below,
          or reply to ReferralFit's email.
        </div>
      ) : null}
      {invited ? (
        <p className="help">
          <b>{chosen?.name}</b>{chosen?.place ? `, ${chosen.place}` : ''}. Tell us who you are. With an email address at your
          program you are usually approved right away. It's free.{' '}
          <button type="button" className="linklike" onClick={() => setChosen(null)}>Not your program? Search instead.</button>
        </p>
      ) : (
        <>
          <p className="help">
            Search for your program and ask to manage its listing. With an email address at your program you are usually
            approved right away; otherwise ReferralFit approves it, usually within one business day. It's free.
          </p>
          <form onSubmit={search} className="claim-search">
            <label>Program name or website</label>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="For example: Juniper Ridge" autoComplete="off" />
            <label>State (optional)</label>
            <input value={state} onChange={(e) => setState(e.target.value.toUpperCase().slice(0, 2))} placeholder="OR" maxLength={2} autoComplete="off" />
            <div className="actions">
              <button type="submit" disabled={busy || !searchable(query)}>Search</button>
            </div>
          </form>
        </>
      )}
      {!invited && results ? (
        results.length ? (
          <ul className="claim-results">
            {results.map((listing) => (
              <li key={listing.id} className={chosen?.id === listing.id ? 'chosen' : ''}>
                <div>
                  <strong>{listing.name}</strong>
                  <small>{[listing.place, listing.website].filter(Boolean).join(' · ')}</small>
                </div>
                {listing.claimed
                  ? <span className="claim-taken">Managed by its program</span>
                  : <button type="button" className={chosen?.id === listing.id ? '' : 'ghost'} onClick={() => setChosen(listing)}>This is my program</button>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="help">
            No program found. If your program is not in the directory yet, email{' '}
            <a href="mailto:matt@freedominterventions.com?subject=Add%20our%20program%20to%20ReferralFit">matt@freedominterventions.com</a>{' '}
            with its name, city and state, website and main phone.
          </p>
        )
      ) : null}
      {chosen ? (
        <form onSubmit={send} className="claim-request-form">
          <h3>Ask to manage {chosen.name}</h3>
          <label>Your name</label>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} required autoComplete="name" />
          {canVerify ? (
            <>
              <label htmlFor="claim-work-email">Your email address at the program</label>
              <input id="claim-work-email" type="email" value={workEmail} onChange={(e) => setWorkEmail(e.target.value)} maxLength={254}
                placeholder="you@yourprogram.com" autoComplete="email" />
              <p className="help">
                {hint || 'We send a one-time code there. Enter it to confirm it is your program.'}
              </p>
            </>
          ) : null}
          <label>Your role (optional)</label>
          <input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} maxLength={120} placeholder="Admissions director" />
          <label>Your phone (optional)</label>
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={40} inputMode="tel" autoComplete="tel" />
          <label>Anything ReferralFit should know (optional)</label>
          <textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={500} rows={3} />
          <div className="actions">
            <button type="submit" disabled={busy || !requestReady(form)}>{busy ? 'Sending…' : canVerify && workEmail.trim() ? 'Send my code' : 'Send request'}</button>
            {invited ? null : <button type="button" className="ghost" disabled={busy} onClick={() => setChosen(null)}>Back</button>}
          </div>
        </form>
      ) : null}
    </section>
  );
}
