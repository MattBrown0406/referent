// Share to ReferralFit, the native side: the iOS share extension added by
// expo-share-intent (app.json) saves what was shared in the app group and
// opens referralfit://dataUrl=…, and its hook hands the share to App.tsx.
// Only on an iPhone build that has the extension: a JS update reaching an
// older build (no ExpoShareIntentModule or ExpoLinking module) never loads
// expo-share-intent, whose import would need them. The web app has none of it.
// Rules for the text itself: share-intake.ts. docs/DAY_REVIEW.md.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import type { ShareIntent } from 'expo-share-intent';
import type { ShareIntentOptions } from 'expo-share-intent/build/ExpoShareIntentModule.types';

import { conversationFileKind } from './conversation-import';
import { sharedNote, type SharedNote, type SharedPayload } from './share-intake';

type ShareHook = (options: ShareIntentOptions) => {
  hasShareIntent: boolean;
  shareIntent: ShareIntent;
  resetShareIntent: (clearNativeModule?: boolean) => void;
  error: string | null;
};

const EMPTY: ShareIntent = { files: null, text: null, webUrl: null, type: null };
const noShare: ShareHook = () => ({ hasShareIntent: false, shareIntent: EMPTY, resetShareIntent: () => undefined, error: null });

function shareHook(): ShareHook {
  try {
    if (Platform.OS !== 'ios' || !requireOptionalNativeModule('ExpoShareIntentModule') || !requireOptionalNativeModule('ExpoLinking')) return noShare;
    return (require('expo-share-intent') as { useShareIntent: ShareHook }).useShareIntent;
  } catch {
    return noShare;
  }
}

// Chosen once, so every render calls the same hook.
const useShareHook = shareHook();

/** This build can receive a share from another app (the ReferralFit share extension is in it). */
export const shareToAppSupported = useShareHook !== noShare;

// Kept by App.tsx until it is taken: iOS clears nothing here once it is read,
// and a Face ID prompt or a trip to Settings must not drop it.
const SHARE_OPTIONS: ShareIntentOptions = { resetOnBackground: false, disabled: !shareToAppSupported };

/**
 * Calls `onShare` for each share that arrives, with what it says, and clears
 * it from the share extension's storage at once. iOS can deliver one share
 * twice (as the app opens and as it becomes active): App.tsx drops the
 * repeat by its shareKey.
 */
export function useIncomingShare(onShare: (payload: SharedPayload) => void): void {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareHook(SHARE_OPTIONS);
  const onShareRef = useRef(onShare);
  onShareRef.current = onShare;
  const resetRef = useRef(resetShareIntent);
  resetRef.current = resetShareIntent;
  useEffect(() => {
    if (!hasShareIntent) return;
    // A new object for each delivery, so a second one runs this again.
    resetRef.current(true);
    rememberShareFolder(shareIntent as SharedPayload);
    onShareRef.current(shareIntent as SharedPayload);
  }, [hasShareIntent, shareIntent]);
}

/**
 * The note a share makes. Text and links go into the box as they are. A
 * transcript or recording file (copied into the app group by the extension)
 * is handed on whole, the first one ReferralFit reads, for Review notes to
 * read like a chosen file; that copy is deleted once read there
 * (conversation-file.ts discardFile). Every other copied file is deleted
 * now: nothing shared stays on the phone outside the box.
 */
export async function readSharedNote(payload: SharedPayload): Promise<SharedNote | null> {
  const files = (payload.files || []).filter((file) => file?.path);
  const textFirst = !isBlank(payload.text) || !isBlank(payload.webUrl);
  const handed = textFirst ? undefined : files.find((file) => conversationFileKind(file.fileName || file.path, file.mimeType));
  await Promise.all(files.filter((file) => file !== handed).map((file) => FileSystem.deleteAsync(file.path!, { idempotent: true }).catch(() => undefined)));
  if (handed) {
    return {
      text: '',
      trimmed: false,
      kind: 'file',
      file: { uri: handed.path!, name: handed.fileName || '', mimeType: handed.mimeType ?? null, size: typeof handed.size === 'number' ? handed.size : null },
    };
  }
  return sharedNote(payload, []);
}

/** A shared file never read (the share was dropped): its copy goes. */
export async function discardSharedFile(note: Pick<SharedNote, 'file'> | null | undefined): Promise<void> {
  const uri = note?.file?.uri;
  if (uri && uri.startsWith('file://')) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

function isBlank(value: string | null | undefined): boolean {
  return !(typeof value === 'string' && value.trim());
}

// ─── Copies left in the app group ───────────────────────────────────────────
// The share extension copies a shared file into the app group as
// <UUID>.<ext>, and only ReferralFit deletes it. A share that was never taken
// (signed out, Face ID up, the app closed) left that copy there for good, and
// iOS never clears the app group. The folder is learned from the first share
// (JS has no other way to it) and swept as the app starts.
const SHARE_FOLDER_KEY = 'referralfit.shareFolder.v1';
const SHARED_COPY_NAME = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\.[A-Za-z0-9]{1,8}$/i;
// Every file of a share delivered while the app runs is left alone (a copy
// keeps the recording's own dates, so its age says nothing).
const deliveredCopies = new Set<string>();

function rememberShareFolder(payload: SharedPayload): void {
  try {
    for (const file of payload.files || []) if (file?.path) deliveredCopies.add(file.path);
    const path = (payload.files || []).find((file) => file?.path?.startsWith('file://'))?.path;
    if (!path) return;
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    if (folder.length > 'file://'.length) void AsyncStorage.setItem(SHARE_FOLDER_KEY, folder).catch(() => undefined);
  } catch {
    // Only a cleanup aid.
  }
}

/**
 * Deletes shared copies no share is waiting on. Run once, a while after the
 * app starts, so a share that opened the app has been delivered first.
 */
export async function sweepSharedCopies(): Promise<void> {
  if (!shareToAppSupported) return;
  const folder = await AsyncStorage.getItem(SHARE_FOLDER_KEY).catch(() => null);
  if (!folder || !folder.startsWith('file://') || !folder.endsWith('/')) return;
  const names = await FileSystem.readDirectoryAsync(folder).catch(() => [] as string[]);
  for (const name of names.filter((item) => SHARED_COPY_NAME.test(item))) {
    const uri = `${folder}${name}`;
    if (deliveredCopies.has(uri)) continue;
    const info = await FileSystem.getInfoAsync(uri).catch(() => null);
    if (!info?.exists || info.isDirectory) continue;
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}
