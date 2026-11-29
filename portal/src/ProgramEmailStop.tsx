import { useEffect, useState } from 'react';

import { stopTokenFrom } from './claim-rules';
import { tokenForTab } from './email-rules';
import { signedOutSupabase as supabase } from './supabase';

// /s#<token>: the "Don't email me again" page in a program invitation or a
// claim code email (migration 20261128130000). Signed out: those emails go
// to a program's own address, which may have no account. Nothing changes on
// opening the page (mail scanners open links): stopping takes a press. The
// token is in the fragment, goes only in the body of the one call, and can
// do nothing but stop ReferralFit's mail to that one address.

export default function ProgramEmailStop() {
  const [token] = useState(() => tokenForTab('referralfit.programStop.v1', window.location.hash, stopTokenFrom));
  const [state, setState] = useState<'ask' | 'saving' | 'done' | 'unavailable' | 'failed'>(token ? 'ask' : 'unavailable');

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function stop() {
    if (!token) return;
    setState('saving');
    try {
      const { error } = await supabase.rpc('public_program_email_stop', { p_token: token });
      if (error) { setState(error.code === 'P0002' ? 'unavailable' : 'failed'); return; }
      setState('done');
    } catch {
      setState('failed');
    }
  }

  return (
    <main className="shell">
      <div className="brand"><h1>ReferralFit</h1><span>Email settings</span></div>
      <section className="card">
        {state === 'unavailable' ? (
          <>
            <h2>This link is not active</h2>
            <p className="help">It may have been copied incompletely. Reply to any ReferralFit email and we will stop emailing you.</p>
          </>
        ) : state === 'done' ? (
          <>
            <h2>Done</h2>
            <div className="success" role="status">ReferralFit will not email this address again.</div>
            <p className="help">
              That covers invitations to claim a listing and one-time codes. If your program wants to manage its listing later,
              write to matt@freedominterventions.com.
            </p>
          </>
        ) : (
          <>
            <h2>Stop emails from ReferralFit?</h2>
            <p className="help">
              ReferralFit emailed this address about a treatment program's directory listing. Press the button and we will
              not email this address again: no invitations and no codes.
            </p>
            {state === 'failed' ? <div className="error" role="alert">Not saved. Check the connection and try again.</div> : null}
            <button type="button" className="handoff-action" disabled={state === 'saving'} onClick={() => void stop()}>
              {state === 'saving' ? 'Saving…' : "Don't email me again"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
