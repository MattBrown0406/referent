// Add a conversation, the device side: choosing a file (iPhone: the Files
// sheet; web: the browser's file chooser), reading a transcript's words, and
// making the copy of a recording that audio-transcribe.ts reads. Every copy
// made here is deleted once read; the file is never uploaded. Rules for the
// words: conversation-import.ts. docs/DAY_REVIEW.md ("Add a conversation").
//
// The iPhone picker only on a build that has its native module: a JS update
// reaching an older build never loads expo-document-picker (its import would
// need the module).
import { requireOptionalNativeModule } from 'expo';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { bytesFromBase64, conversationFileKind, extensionOf, textFromDocxBytes, transcriptFromText, type ConversationFileKind } from './conversation-import';
import { newUuid } from './cases';

export type ConversationFile = {
  /** file:// on the iPhone (a copy this app may delete); '' on the web. */
  uri: string;
  name: string;
  mimeType: string | null;
  size: number | null;
  /** The browser's File, on the web. */
  webFile?: Blob;
  /** A copy that is ReferralFit's to delete once read (the picker's or the share extension's). */
  owned: boolean;
};

type PickerModule = {
  getDocumentAsync(options: { type?: string | string[]; copyToCacheDirectory?: boolean; multiple?: boolean }): Promise<{
    canceled: boolean;
    assets: { uri: string; name: string; mimeType?: string | null; size?: number | null }[] | null;
  }>;
};

function nativePicker(): PickerModule | null {
  if (Platform.OS !== 'ios') return null;
  try {
    if (!requireOptionalNativeModule('ExpoDocumentPicker')) return null;
    return require('expo-document-picker') as PickerModule;
  } catch {
    return null;
  }
}

const picker = nativePicker();

/** This build can choose a file (the web, or an iPhone build with the picker in it). */
export const filePickingSupported = Platform.OS === 'web' || Boolean(picker);

/** What the web chooser offers: transcripts only (a browser cannot turn a recording into text here). */
const WEB_ACCEPT = '.txt,.md,.vtt,.srt,.docx,.json,text/plain,text/vtt,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// The chooser still open from an earlier tap (a browser without the input's
// cancel event never says it was closed): settled as nothing chosen before
// a new one opens, so no hidden input or promise is left behind.
let openWebPick: (() => void) | null = null;

function pickOnWeb(): Promise<ConversationFile | null> {
  openWebPick?.();
  return new Promise((resolve) => {
    if (typeof document === 'undefined') { resolve(null); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = WEB_ACCEPT;
    input.style.display = 'none';
    let settled = false;
    const settle = (value: ConversationFile | null) => {
      if (settled) return;
      settled = true;
      if (openWebPick === cancelThis) openWebPick = null;
      input.remove();
      resolve(value);
    };
    const cancelThis = () => settle(null);
    openWebPick = cancelThis;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      settle(file ? { uri: '', name: file.name, mimeType: file.type || null, size: file.size, webFile: file, owned: false } : null);
    });
    input.addEventListener('cancel', () => settle(null));
    document.body.appendChild(input);
    input.click();
  });
}

/** Opens the chooser. Null when nothing was chosen. */
export async function pickConversationFile(): Promise<ConversationFile | null> {
  if (Platform.OS === 'web') return pickOnWeb();
  if (!picker) return null;
  // Any file: a transcript's type (.vtt, .srt) is often not one iOS calls text. Checked by its name after.
  const result = await picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset?.uri) return null;
  return { uri: asset.uri, name: asset.name || '', mimeType: asset.mimeType ?? null, size: typeof asset.size === 'number' ? asset.size : null, owned: true };
}

export function kindOf(file: ConversationFile): ConversationFileKind | null {
  return conversationFileKind(file.name || file.uri, file.mimeType);
}

/** A transcript file's words (not a recording: see copyRecordingForReading). */
export async function readTranscriptFile(file: ConversationFile, kind: Exclude<ConversationFileKind, 'audio'>): Promise<string> {
  if (kind === 'docx') {
    const bytes = file.webFile
      ? new Uint8Array(await file.webFile.arrayBuffer())
      : bytesFromBase64(await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }));
    return textFromDocxBytes(bytes);
  }
  const raw = file.webFile ? await file.webFile.text() : await FileSystem.readAsStringAsync(file.uri);
  return transcriptFromText(kind, raw);
}

/**
 * A copy of the recording under a plain name in this app's own cache, which
 * the speech recognizer can open (it takes the address as is). Deleted with
 * discardCopy once read.
 */
export async function copyRecordingForReading(file: ConversationFile): Promise<string> {
  const base = FileSystem.cacheDirectory;
  if (!base) throw new Error('no cache');
  const ext = extensionOf(file.name || file.uri).replace(/[^a-z0-9]/g, '') || 'm4a';
  const target = `${base}conversation-${newUuid()}.${ext}`;
  await FileSystem.copyAsync({ from: file.uri, to: target });
  return target;
}

/** Deletes a copy ReferralFit made or was handed (never a file the person owns elsewhere). */
export async function discardCopy(uri: string | null | undefined): Promise<void> {
  if (!uri || Platform.OS === 'web' || !uri.startsWith('file://')) return;
  await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

/**
 * Copies left from a reading the app never finished (it was closed or
 * stopped mid-way): the picker's and the recognizer's, in this app's own
 * cache. Run once as the app starts, when no reading can be under way.
 */
export async function sweepConversationCopies(): Promise<void> {
  const base = FileSystem.cacheDirectory;
  if (!base || Platform.OS === 'web') return;
  await FileSystem.deleteAsync(`${base}DocumentPicker`, { idempotent: true }).catch(() => undefined);
  const names = await FileSystem.readDirectoryAsync(base).catch(() => [] as string[]);
  await Promise.all(names
    .filter((name) => /^conversation-[0-9a-f-]{8,}\.[a-z0-9]+$/i.test(name))
    .map((name) => FileSystem.deleteAsync(`${base}${name}`, { idempotent: true }).catch(() => undefined)));
}

/** Deletes the chosen or shared file's copy when it is ReferralFit's. */
export async function discardFile(file: ConversationFile | null | undefined): Promise<void> {
  if (file?.owned) await discardCopy(file.uri);
}
