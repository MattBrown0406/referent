# ReferralFit audit — December 2, 2026

Base: local feature commit `2d24bb5`. Scope: the shared phone/web practice app, with the deepest coverage on partner follow-ups, Today, case contact logging, workspace changes and offline replay. Also checked the center portal, public website, Edge Functions and database. Tests used synthetic data in isolated local Supabase projects. No production writes or release.

| Round | Findings and fixes | Evidence |
| --- | --- | --- |
| 1 — Task integrity | Replaying an acknowledged outreach could close a task someone had deliberately reopened; a call from a partner promise could close a different task. Today could count another teammate’s work or show a generic cadence reminder alongside a visible, due partner commitment. | New SQL regression failed before the fix. Fixed transaction replay and the local queue overlay; exercised reopened tasks online and offline. Added mixed-assignee and purpose-specific tests. |
| 2 — Interruptions and failures | Keeping a promise open after voicemail could generate an extra reminder. An overlong sentence was silently cut off. Edits during a pending save could be lost, and rejected outreach could leave a stale last-contact date. Unsuccessful contact logs could update a case’s local contact status. Delayed device handoffs and draft-key lookups needed guards when the account or workspace changed. | Browser-tested rejected saves and retries, input retention, explicit completion, and the number of open tasks after voicemail. Added account/workspace/sign-in tests and made both Today and case-file calls wait for a confirmed or durably queued log. |
| 3 — Fresh verification | No further significant issue found in the tested scope. | Applied migrations from scratch. Ran the full database and app regression suites; repeated partner and family journeys on desktop and phone-sized browsers. Checked the public site, portal, Edge Functions and release bundles. |

Verification:

- 2,767 database assertions across 53 files; 146 Edge Function tests; app TypeScript and full regression command passed (including 84 offline-sync checks).
- Real-browser partner journey: refused meeting save → retry → due promise → cancel call → voicemail → same promise remains, without a duplicate → validation → save future topic → reload → explicitly mark promise kept.
- Real-browser family journey: public intake → New Leads → rejected attempt keeps the lead actionable → successful attempt without contact → rejected and successful case-file contact → coaching engagement and admission plan.
- Public website: 106 tests, lint, typecheck, production build and smoke test. Center portal: typecheck/build and dependency audit. Shared app: iOS and web production exports; Expo Doctor passed all 20 checks.
- App dependency gate passed with three **previously documented exceptions** for advisory entries in build tooling (image-size and zod). Those exceptions were not removed or counted as fixed.

Release limits: no physical iPhone, real phone call/SMS, live third-party messaging or payment, push delivery, production migration, or TestFlight upload was exercised. Apply the new forward migration `20261202130000_outreach_replay_receipt.sql` after the partner-purpose migration at release.
