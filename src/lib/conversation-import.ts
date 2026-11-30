// Add a conversation: one way in for any recorder's file. A transcript
// (.txt, .md, captions .vtt/.srt, a Word .docx, a .json export) is read as
// text on this device; a recording (.m4a, .mp3, .wav, ...) is turned into
// text on the iPhone (audio-transcribe.ts). Either way the words go into the
// Review notes box in parts no longer than one review reads, and nothing is
// sent to the AI until the practitioner taps Find. The file itself is never
// uploaded or kept. docs/DAY_REVIEW.md ("Add a conversation").
//
// Pure rules only (no React Native; fflate is plain JavaScript), so scripts/conversation-import-test.mjs
// can load them in plain node. Reading the file: conversation-file.ts.

import { strFromU8, unzipSync } from 'fflate';

import { capForReview, cleanSharedText, REVIEW_TEXT_MAX } from './share-intake';

export type ConversationFileKind = 'text' | 'captions' | 'docx' | 'json' | 'audio';

/** The most of one file that is read (later parts are left out, and the sheet says so). */
export const MAX_PARTS = 20;
/** A transcript file larger than this is not read. */
export const TEXT_FILE_MAX_BYTES = 3 * 1024 * 1024;
/** A Word file larger than this is not read. */
export const DOCX_FILE_MAX_BYTES = 15 * 1024 * 1024;
/** A recording larger than this is not read (about five hours of a phone's voice memo). */
export const AUDIO_FILE_MAX_BYTES = 300 * 1024 * 1024;

const TEXT_EXT = new Set(['txt', 'text', 'md', 'markdown', 'rtf']);
const CAPTION_EXT = new Set(['vtt', 'srt']);
const AUDIO_EXT = new Set(['m4a', 'mp3', 'wav', 'aac', 'caf', 'aif', 'aiff', 'aifc', 'flac', 'mp4a']);

/** The file's extension, lower case, without the dot ('' when it has none). */
export function extensionOf(name: string | null | undefined): string {
  const base = String(name || '').split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** What kind of file this is, by its name first, then by its type. Null: not one ReferralFit reads. */
export function conversationFileKind(name: string | null | undefined, mimeType?: string | null): ConversationFileKind | null {
  const ext = extensionOf(name);
  if (ext === 'rtf') return null; // RTF is markup, not words: ask for a plain-text export.
  if (TEXT_EXT.has(ext)) return 'text';
  if (CAPTION_EXT.has(ext)) return 'captions';
  if (ext === 'docx') return 'docx';
  if (ext === 'json') return 'json';
  if (AUDIO_EXT.has(ext)) return 'audio';
  if (ext) return null;
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (mime === 'text/plain' || mime === 'text/markdown') return 'text';
  if (mime === 'text/vtt' || mime === 'application/x-subrip') return 'captions';
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (mime === 'application/json') return 'json';
  if (mime.startsWith('audio/')) return 'audio';
  return null;
}

/** Too big to read, for its kind. */
export function fileTooLarge(kind: ConversationFileKind, size: number | null | undefined): boolean {
  if (typeof size !== 'number' || !Number.isFinite(size)) return false;
  const max = kind === 'audio' ? AUDIO_FILE_MAX_BYTES : kind === 'docx' ? DOCX_FILE_MAX_BYTES : TEXT_FILE_MAX_BYTES;
  return size > max;
}

/** What the sheet says about a file it cannot read. */
export function unreadableFileMessage(name: string | null | undefined): string {
  const ext = extensionOf(name);
  if (ext === 'pdf') return 'ReferralFit cannot read the words in a PDF. In your recorder\'s app, export the transcript as text (.txt) or Word (.docx), and choose that file.';
  if (['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm'].includes(ext)) return 'That is a video. Export the audio (or the transcript) from your recorder\'s app, and choose that file.';
  if (ext === 'doc' || ext === 'pages' || ext === 'rtf') return 'ReferralFit reads Word .docx and plain text files. Save the transcript as .docx or .txt, and choose that file.';
  return 'ReferralFit reads transcripts (.txt, .docx, .vtt, .srt, .json) and, on an iPhone, recordings (.m4a, .mp3, .wav). Export one of those from your recorder\'s app.';
}

// ─── Captions (.vtt from Zoom or Teams, .srt from most recorders) ─────────

const TIMING = /^\s*(\d{1,3}:)?\d{1,2}:\d{2}([.,]\d{1,3})?\s*-->\s*(\d{1,3}:)?\d{1,2}:\d{2}([.,]\d{1,3})?/;

/** Captions made into a plain transcript: no timings or cue numbers; one line per turn, with the speaker when the file names one. */
export function transcriptFromCaptions(raw: string): string {
  const lines = cleanSharedText(raw).replace(/^﻿/, '').split('\n');
  const turns: { speaker: string; text: string }[] = [];
  let skipping = false;
  // The speaker of the cue being read: a cue's later lines are theirs too.
  let cueSpeaker = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) { skipping = false; cueSpeaker = ''; continue; }
    if (skipping) continue;
    if (i === 0 && /^WEBVTT\b/.test(line)) { skipping = true; continue; }
    if (/^(NOTE|STYLE|REGION)\b/.test(line)) { skipping = true; continue; }
    if (TIMING.test(line)) continue;
    // A cue number (srt) or a cue id (vtt): directly above a timing line. (A
    // number said in the conversation, alone on a line, is kept.)
    if (lines[i + 1] !== undefined && TIMING.test(lines[i + 1])) continue;
    let speaker = '';
    let text = line;
    const voice = /^<v(?:\.[^\s>]*)?\s+([^>]+)>/.exec(text);
    if (voice) speaker = voice[1].trim();
    text = text.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
    if (!voice) {
      // "Name: words" is how Zoom and many recorders mark the speaker.
      const named = /^([A-Z][\w .'-]{0,40}):\s+(.+)$/.exec(text);
      if (named) { speaker = named[1].trim(); text = named[2].trim(); }
    }
    if (speaker) cueSpeaker = speaker;
    else speaker = cueSpeaker;
    if (!text) continue;
    const last = turns[turns.length - 1];
    // Rolling captions repeat a line (dropped when it is more than a word or
    // two: "Yes." said twice is two answers); the same speaker's lines join into one turn.
    if (last && last.speaker === speaker) {
      if (text.length > 15 && last.text.endsWith(text)) continue;
      last.text = `${last.text} ${text}`;
    } else {
      turns.push({ speaker, text });
    }
  }
  return turns.map((turn) => (turn.speaker ? `${turn.speaker}: ${turn.text}` : turn.text)).join('\n');
}

// ─── Word (.docx) ───────────────────────────────────────────────────────────

function decodeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeChar(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeChar(parseInt(dec, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'')
    .replace(/&amp;/g, '&');
}

function safeChar(code: number): string {
  try { return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : ''; } catch { return ''; }
}

/** The words of a Word document's body (word/document.xml): one line per paragraph. */
export function textFromDocxXml(xml: string): string {
  const body = /<w:body[\s>]([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const paragraphs = body.split(/<\/w:p>/);
  const out: string[] = [];
  for (const paragraph of paragraphs) {
    let line = '';
    // Runs in order: text, tabs and line breaks.
    const token = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:(?:br|cr)\s*[^>]*\/>/g;
    let match: RegExpExecArray | null;
    while ((match = token.exec(paragraph))) {
      if (match[1] !== undefined) line += decodeXml(match[1]);
      else if (match[0].startsWith('<w:tab')) line += '\t';
      else line += '\n';
    }
    out.push(line.replace(/[ \t]+$/g, ''));
  }
  return cleanSharedText(out.join('\n'));
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_INDEX = (() => {
  const table = new Uint8Array(256).fill(255);
  for (let i = 0; i < BASE64.length; i += 1) table[BASE64.charCodeAt(i)] = i;
  return table;
})();

/** Base64 to bytes (no atob needed). */
export function bytesFromBase64(value: string): Uint8Array {
  const clean = value.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i + 1 < clean.length; i += 4) {
    const a = BASE64_INDEX[clean.charCodeAt(i)];
    const b = BASE64_INDEX[clean.charCodeAt(i + 1)];
    const c = i + 2 < clean.length ? BASE64_INDEX[clean.charCodeAt(i + 2)] : 0;
    const d = i + 3 < clean.length ? BASE64_INDEX[clean.charCodeAt(i + 3)] : 0;
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length && o < out.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length && o < out.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

// The body of a Word file, once unzipped, larger than this is not read (a zip can unpack to far more than its size).
const DOCX_XML_MAX = 40 * 1024 * 1024;

/** The words in a Word file's bytes. Empty when it is not one. */
export function textFromDocxBytes(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (entry) => entry.name === 'word/document.xml' && entry.originalSize <= DOCX_XML_MAX });
  const xml = files['word/document.xml'];
  return xml ? textFromDocxXml(strFromU8(xml)) : '';
}

// ─── JSON exports ──────────────────────────────────────────────────────────

const TEXT_KEYS = ['text', 'content', 'transcript', 'sentence', 'words', 'utterance', 'body'];
const SPEAKER_KEYS = ['speaker', 'speaker_name', 'speakerName', 'speaker_label', 'speakerLabel', 'name', 'participant'];

function stringField(item: Record<string, unknown>, keys: string[], numbers = false): string {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    // A speaker given as a number (speaker: 0): "Speaker 1".
    if (numbers && typeof value === 'number' && Number.isFinite(value)) return `Speaker ${value + 1}`;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const named = (value as Record<string, unknown>).name;
      if (typeof named === 'string' && named.trim()) return named.trim();
    }
  }
  return '';
}

const textOf = (turns: { text: string }[]) => turns.reduce((sum, turn) => sum + turn.text.length, 0);

/**
 * The list of turns (objects with words) with the most words anywhere in the
 * export: the transcript, not a longer list of short chapter titles.
 */
function findTurns(value: unknown, depth = 0): { speaker: string; text: string }[] {
  if (depth > 6 || !value || typeof value !== 'object') return [];
  let best: { speaker: string; text: string }[] = [];
  if (Array.isArray(value)) {
    const turns = value
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
      .map((item) => ({ speaker: stringField(item, SPEAKER_KEYS, true), text: stringField(item, TEXT_KEYS) }))
      .filter((turn) => turn.text);
    if (turns.length) best = turns;
    for (const item of value.slice(0, 50)) {
      const inner = findTurns(item, depth + 1);
      if (textOf(inner) > textOf(best)) best = inner;
    }
    return best;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    const inner = findTurns(child, depth + 1);
    if (textOf(inner) > textOf(best)) best = inner;
  }
  return best;
}

/**
 * The transcript in a recorder's JSON export (a list of turns with words and
 * a speaker, or one transcript field). Empty when there is none.
 */
export function textFromJsonExport(raw: string): string {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return ''; }
  const turns = findTurns(parsed);
  const joined: { speaker: string; text: string }[] = [];
  for (const turn of turns) {
    const last = joined[joined.length - 1];
    if (last && last.speaker === turn.speaker) last.text = `${last.text} ${turn.text}`;
    else joined.push({ ...turn });
  }
  const fromTurns = joined.map((turn) => (turn.speaker ? `${turn.speaker}: ${turn.text}` : turn.text)).join('\n');
  if (fromTurns.length >= 20) return cleanSharedText(fromTurns);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const single = stringField(parsed as Record<string, unknown>, ['transcript', 'text', 'content', 'summary']);
    if (single) return cleanSharedText(single);
  }
  return cleanSharedText(fromTurns);
}

/** A transcript file's words, by its kind (audio is not read here). */
export function transcriptFromText(kind: Exclude<ConversationFileKind, 'audio' | 'docx'>, raw: string): string {
  const text = String(raw || '').replace(/^﻿/, '');
  if (kind === 'captions') return transcriptFromCaptions(text);
  if (kind === 'json') return textFromJsonExport(text);
  return cleanSharedText(text);
}

// ─── Parts ─────────────────────────────────────────────────────────────────

/** The line above each part in the box. */
export function partHeader(name: string, index: number, total: number): string {
  const label = fileLabel(name);
  return total > 1 ? `From ${label} (part ${index + 1} of ${total}):` : `From ${label}:`;
}

/** A file's name for the box and the sheet: one line, no folders, not too long. */
export function fileLabel(name: string | null | undefined): string {
  const base = (String(name || '').split(/[\\/]/).pop() || '').replace(/\s+/g, ' ').trim();
  const line = cleanSharedText(base);
  if (!line) return 'the file';
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}

// Room for the header line ("From <80 characters> (part 20 of 20):") and the line break after it.
const HEADER_ROOM = 120;

/**
 * The transcript cut into parts that each fit one review with their header,
 * at a paragraph end where there is one near the limit, then a line end, then
 * a space. At most MAX_PARTS; `left` says how much was beyond them.
 */
export function splitTranscript(text: string, max = REVIEW_TEXT_MAX): { parts: string[]; left: boolean } {
  const size = Math.max(200, max - HEADER_ROOM);
  const parts: string[] = [];
  let rest = cleanSharedText(text);
  while (rest && parts.length < MAX_PARTS) {
    if (rest.length <= size) { parts.push(rest); rest = ''; break; }
    const window = rest.slice(0, size);
    const floor = Math.floor(size * 0.6);
    let cut = window.lastIndexOf('\n\n');
    if (cut < floor) cut = window.lastIndexOf('\n');
    if (cut < floor) cut = window.lastIndexOf('. ') >= floor ? window.lastIndexOf('. ') + 1 : -1;
    if (cut < floor) cut = window.lastIndexOf(' ');
    if (cut < floor) cut = size;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return { parts: parts.filter(Boolean), left: Boolean(rest) };
}

/** A part as it goes into the box: its header, then its words (never over one review). */
export function partForBox(name: string, parts: string[], index: number): string {
  const body = `${partHeader(name, index, parts.length)}\n${parts[index] ?? ''}`;
  return capForReview(body).text;
}

export type ImportQueue = {
  /** Which import this is (a new file replaces the parts waiting from the last). */
  id: string;
  name: string;
  parts: string[];
  /** The next part to go into the box. */
  next: number;
  /** The file was longer than MAX_PARTS parts: the end was left out. */
  left: boolean;
  /** Turned into text from a recording on this iPhone. */
  fromAudio: boolean;
};

/** Whether the next part fits in the box with what is already typed there. */
export function partFits(current: string, part: string, max = REVIEW_TEXT_MAX): boolean {
  const before = current.trim();
  return (before ? before.length + 2 : 0) + part.length <= max;
}

const NUMBER = new Intl.NumberFormat('en-US');

/** What the sheet says once a part is in the box. */
export function partInBoxMessage(queue: ImportQueue, index: number, { appended }: { appended: boolean }): string {
  const total = queue.parts.length;
  const said: string[] = [];
  const what = queue.fromAudio ? 'The recording, as text,' : 'The transcript';
  if (total === 1) said.push(`${what} is in the box${appended ? ', below the notes that were already there' : ''}.`);
  else said.push(`Part ${index + 1} of ${total} is in the box${appended ? ', below the notes that were already there' : ''}. One review reads up to ${NUMBER.format(REVIEW_TEXT_MAX)} characters, so a long conversation is read in parts.`);
  said.push('Check it, then tap Find what\'s in it.');
  if (index + 1 < total) said.push(`After this review, tap "Read part ${index + 2}" for the next part.`);
  if (queue.left && index + 1 === total) said.push(`The file was longer than ${MAX_PARTS} parts; the rest was left out. Export a shorter piece for the rest.`);
  return said.join(' ');
}
