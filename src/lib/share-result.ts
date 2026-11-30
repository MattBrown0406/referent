// What a share sheet reported, for the usage counts (docs/USAGE_COUNTS.md):
// a share is counted when it happened, not when the sheet was opened.
//
// Share.share resolves either way. On iOS it says `dismissedAction` when the
// sheet was closed without sending; in a browser the app's own share
// (web-share.ts) says the same when the browser's sheet was cancelled.
// Android cannot tell and always says `sharedAction`. A share that threw has
// no result at all. The two strings are React Native's Share.sharedAction and
// Share.dismissedAction, written out so this file runs in a plain test.

/** True when the share sheet reported that something was sent. */
export function shareHappened(result: { action?: string } | null | undefined): boolean {
  return result?.action === 'sharedAction';
}
