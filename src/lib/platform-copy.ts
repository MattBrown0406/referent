// Words that depend on where the app is running. The iPhone has Messages,
// Mail and a share sheet; a browser has none of the three by those names, and
// a browser cannot send a text at all (the text is copied to send from a
// phone). Each line is shown as written for its platform, never the iPhone's
// wording in a browser. Plain strings only, so a test can read every one.

type Os = string; // Platform.OS

const web = (os: Os) => os === 'web';

/** Under "Share packet…" in the packet composer. */
export function packetShareHint(os: Os): string {
  return web(os)
    ? 'Opens your browser’s share options, or copies the packet for you to paste into an email or a message. Then we ask whether it went out, and log everything.'
    : 'Opens the share sheet: Messages, Mail, or anything else. After it closes we’ll confirm it went out, then log everything.';
}

/** "Did you send it?" after the packet was shared. */
export function packetConfirmLine(os: Os): string {
  const who = os === 'ios' ? 'iOS can’t always tell us' : web(os) ? 'A browser can’t tell us' : 'The phone can’t always tell us';
  return `${who} whether the packet actually went out. Confirming logs the referral, records the touch, and sets the check-in follow-up.`;
}

/** The send button of a follow-up text or email. */
export function outreachSendLabel(channel: 'text' | 'email', os: Os): string {
  if (channel === 'text') return web(os) ? 'Copy the text' : 'Open in Messages';
  return web(os) ? 'Open in your email app' : 'Open in Mail';
}

/** Under that button: where the message is sent from. */
export function outreachSendLine(channel: 'text' | 'email' | 'call', os: Os): string {
  if (channel === 'text') return web(os) ? 'A browser can’t send texts: it is copied for you to send from your phone.' : 'You send it from Messages.';
  return web(os) ? 'You send it from your email app.' : 'You send it from Mail.';
}

/** "Did it go out?": why the app has to ask. */
export function outreachUnknownLine(channel: 'text' | 'email' | 'call', os: Os): string {
  if (web(os)) return 'ReferralFit can’t see whether you sent it.';
  return `${channel === 'text' ? 'Messages' : 'Your mail app'} doesn’t tell ReferralFit whether you sent it.`;
}
