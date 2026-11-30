// Add a conversation (docs/DAY_REVIEW.md): the rules in
// src/lib/conversation-import.ts (which files are read, captions / Word /
// JSON made into a transcript, parts that each fit one review) and the
// wiring that keeps a file from ever being sent on its own, uploaded, kept
// on the phone, or read on a build or platform that cannot.
// Run with: node scripts/conversation-import-test.mjs

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(repoRoot, 'node_modules', '.cache', 'conversation-import-test');
const require = createRequire(import.meta.url);
const ts = require(path.join(repoRoot, 'node_modules', 'typescript'));
const fflate = require(path.join(repoRoot, 'node_modules', 'fflate'));
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');

function load(relSrc, outName) {
  const js = ts.transpileModule(read(relSrc), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const outPath = path.join(tmpDir, outName);
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, js);
  return require(outPath);
}

let checks = 0;
const check = (fn, label) => {
  try { fn(); } catch (error) { console.error(`FAIL ${label || ''}`); throw error; }
  checks += 1;
};

load('src/lib/share-intake.ts', 'share-intake.js');
const lib = load('src/lib/conversation-import.ts', 'conversation-import.js');
const { REVIEW_TEXT_MAX } = require(path.join(tmpDir, 'share-intake.js'));

// ─── Which files ───────────────────────────────────────────────────────────
check(() => {
  assert.equal(lib.conversationFileKind('Call with Mom.txt'), 'text');
  assert.equal(lib.conversationFileKind('notes.MD'), 'text');
  assert.equal(lib.conversationFileKind('zoom.vtt'), 'captions');
  assert.equal(lib.conversationFileKind('otter.srt'), 'captions');
  assert.equal(lib.conversationFileKind('Plaud export.docx'), 'docx');
  assert.equal(lib.conversationFileKind('fireflies.json'), 'json');
  assert.equal(lib.conversationFileKind('New Recording 4.m4a'), 'audio');
  assert.equal(lib.conversationFileKind('call.MP3'), 'audio');
  assert.equal(lib.conversationFileKind('call.wav'), 'audio');
  assert.equal(lib.conversationFileKind('scan.pdf'), null, 'no PDFs');
  assert.equal(lib.conversationFileKind('photo.jpg'), null);
  assert.equal(lib.conversationFileKind('video.mp4'), null, 'no video');
  assert.equal(lib.conversationFileKind('old.doc'), null, 'only .docx');
  assert.equal(lib.conversationFileKind('styled.rtf'), null, 'RTF is markup');
  assert.equal(lib.conversationFileKind('noext', 'audio/x-m4a'), 'audio', 'by type when the name has no extension');
  assert.equal(lib.conversationFileKind('noext', 'text/plain; charset=utf-8'), 'text');
  assert.equal(lib.conversationFileKind('weird.xyz', 'text/plain'), null, 'an unknown extension is not read on its type');
  assert.equal(lib.conversationFileKind('file:///a/b/Call.SRT'), 'captions', 'a path works as a name');
}, 'kinds');

check(() => {
  assert.equal(lib.fileTooLarge('text', lib.TEXT_FILE_MAX_BYTES + 1), true);
  assert.equal(lib.fileTooLarge('text', 1000), false);
  assert.equal(lib.fileTooLarge('audio', 100 * 1024 * 1024), false);
  assert.equal(lib.fileTooLarge('audio', lib.AUDIO_FILE_MAX_BYTES + 1), true);
  assert.equal(lib.fileTooLarge('docx', null), false, 'an unknown size is read (and capped by parts)');
  assert.match(lib.unreadableFileMessage('a.pdf'), /PDF/);
  assert.match(lib.unreadableFileMessage('a.mov'), /video/);
}, 'sizes and messages');

// ─── Captions ──────────────────────────────────────────────────────────────
check(() => {
  const vtt = [
    'WEBVTT', 'Kind: captions', '',
    'NOTE this is a note', 'still the note', '',
    '1', '00:00:01.000 --> 00:00:04.000', '<v Matt Brown>Hi, this is Matt.</v>', '',
    '2', '00:00:04.500 --> 00:00:06.000', '<v Matt Brown>Thanks for calling.', '',
    'cue-3', '00:00:06.000 --> 00:00:09.000', '<v Sarah>My son is using again &amp; I need help.', '',
  ].join('\n');
  assert.equal(lib.transcriptFromCaptions(vtt), 'Matt Brown: Hi, this is Matt. Thanks for calling.\nSarah: My son is using again & I need help.');
  const srt = ['1', '00:00:01,000 --> 00:00:02,000', 'Speaker 1: Hello there, thanks for calling', '', '2', '00:00:02,000 --> 00:00:03,000', 'Speaker 1: Hello there, thanks for calling', '', '3', '00:00:03,000 --> 00:00:04,000', 'Speaker 2: Hi'].join('\r\n');
  assert.equal(lib.transcriptFromCaptions(srt), 'Speaker 1: Hello there, thanks for calling\nSpeaker 2: Hi', 'rolling repeats dropped, CRLF read');
  const answers = ['1', '00:00:01,000 --> 00:00:02,000', 'Mary: Yes.', '', '2', '00:00:02,000 --> 00:00:03,000', 'Mary: Yes.', '', '3', '00:00:03,000 --> 00:00:04,000', '2024', '', '4', '100:00:04,000 --> 100:00:05,000', 'John: It started that', 'winter, he said.'].join('\n');
  assert.equal(lib.transcriptFromCaptions(answers), 'Mary: Yes. Yes.\n2024\nJohn: It started that winter, he said.', 'short answers twice are kept; a number said alone is kept; a cue\'s second line keeps its speaker; long hours are timings');
  assert.equal(lib.transcriptFromCaptions('﻿WEBVTT\n\n00:01.000 --> 00:02.000\nplain words'), 'plain words', 'a BOM and short timings');
}, 'captions');

// ─── Word ──────────────────────────────────────────────────────────────────
check(() => {
  const xml = '<?xml version="1.0"?><w:document><w:body>'
    + '<w:p><w:r><w:t>Speaker 1</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve">00:01 </w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Tom &amp; Ann said &quot;yes&quot; &#8212; finally</w:t></w:r><w:r><w:br/><w:t>next line</w:t></w:r></w:p>'
    + '<w:p></w:p><w:sectPr/></w:body></w:document>';
  assert.equal(lib.textFromDocxXml(xml), 'Speaker 1\t00:01\nTom & Ann said "yes" — finally\nnext line');
  const bytes = fflate.zipSync({ 'word/document.xml': fflate.strToU8(xml), '[Content_Types].xml': fflate.strToU8('<x/>') });
  assert.match(lib.textFromDocxBytes(bytes), /Tom & Ann said/);
  const base64 = Buffer.from(bytes).toString('base64');
  assert.deepEqual(Array.from(lib.bytesFromBase64(base64)), Array.from(bytes), 'base64 decodes byte for byte');
  for (const sample of ['', 'a', 'ab', 'abc', 'abcd', 'hello world!']) {
    assert.equal(Buffer.from(lib.bytesFromBase64(Buffer.from(sample).toString('base64'))).toString(), sample, `base64 of "${sample}"`);
  }
  assert.equal(lib.textFromDocxBytes(fflate.zipSync({ 'other.xml': fflate.strToU8('<x/>') })), '', 'not a Word file: nothing');
  assert.throws(() => lib.textFromDocxBytes(new Uint8Array([1, 2, 3])), 'not a zip: an error the sheet turns into a message');
}, 'docx');

// ─── JSON ──────────────────────────────────────────────────────────────────
check(() => {
  const fireflies = JSON.stringify({ data: { transcript: { sentences: [
    { speaker_name: 'Matt', text: 'How is he doing?' },
    { speaker_name: 'Matt', text: 'Any use this week?' },
    { speaker_name: 'Linda', text: 'He relapsed Saturday.' },
  ] } } });
  assert.equal(lib.textFromJsonExport(fireflies), 'Matt: How is he doing? Any use this week?\nLinda: He relapsed Saturday.');
  const whisper = JSON.stringify({ text: 'The whole call as one block of text here.', segments: [{ text: 'The whole call' }] });
  assert.equal(lib.textFromJsonExport(whisper), 'The whole call as one block of text here.', 'one transcript field beats a stub list');
  const nested = JSON.stringify([{ speaker: { name: 'A' }, content: 'first words here and more' }, { speaker: { name: 'B' }, content: 'second' }]);
  assert.equal(lib.textFromJsonExport(nested), 'A: first words here and more\nB: second');
  const chapters = JSON.stringify({ chapters: [{ text: 'Intro' }, { text: 'Plan' }, { text: 'Wrap' }], transcript: [{ speaker: 0, text: 'We talked about the detox options for her.' }, { speaker: 1, text: 'She agreed to go Monday.' }] });
  assert.equal(lib.textFromJsonExport(chapters), 'Speaker 1: We talked about the detox options for her.\nSpeaker 2: She agreed to go Monday.', 'the list with the most words wins; numeric speakers are named');
  assert.equal(lib.textFromJsonExport('not json'), '');
  assert.equal(lib.textFromJsonExport('{"id": 4}'), '');
}, 'json');

// ─── Parts ─────────────────────────────────────────────────────────────────
check(() => {
  const short = 'A short call about a detox bed for M.F.';
  assert.deepEqual(lib.splitTranscript(short), { parts: [short], left: false });
  const paragraph = 'Family call notes. '.repeat(40).trim();
  const long = Array.from({ length: 60 }, () => paragraph).join('\n\n');
  const { parts, left } = lib.splitTranscript(long);
  assert.equal(left, false);
  assert.ok(parts.length > 1);
  assert.equal(parts.join('\n\n').replace(/\s+/g, ' '), long.replace(/\s+/g, ' '), 'nothing lost or repeated between parts');
  for (let i = 0; i < parts.length; i += 1) {
    const box = lib.partForBox('A very long file name '.repeat(10) + '.txt', parts, i);
    assert.ok(box.length <= REVIEW_TEXT_MAX, `part ${i + 1} with its header fits one review`);
    assert.match(box, new RegExp(`\\(part ${i + 1} of ${parts.length}\\):\\n`));
  }
  assert.ok(!parts.some((part) => /^\s|\s$/.test(part)), 'parts are trimmed');
  // No spaces at all: still cut, never stuck.
  const solid = 'x'.repeat(REVIEW_TEXT_MAX * 3);
  const cut = lib.splitTranscript(solid);
  assert.equal(cut.parts.join(''), solid);
  // More than MAX_PARTS: the rest is left out, and said.
  const huge = lib.splitTranscript('word '.repeat(REVIEW_TEXT_MAX * (lib.MAX_PARTS + 2) / 5));
  assert.equal(huge.parts.length, lib.MAX_PARTS);
  assert.equal(huge.left, true);
  assert.equal(lib.partHeader('call.txt', 0, 1), 'From call.txt:');
  assert.equal(lib.fileLabel('/private/var/folders/x/Call  with\nMom.txt'), 'Call with Mom.txt', 'no folders, one line');
  assert.equal(lib.fileLabel(''), 'the file');
}, 'parts');

check(() => {
  assert.equal(lib.partFits('', 'x'.repeat(REVIEW_TEXT_MAX)), true);
  assert.equal(lib.partFits('abc', 'x'.repeat(REVIEW_TEXT_MAX - 5)), true);
  assert.equal(lib.partFits('abcd', 'x'.repeat(REVIEW_TEXT_MAX - 5)), false);
  const queue = { id: 'q', name: 'call.vtt', parts: ['a', 'b', 'c'], next: 0, left: true, fromAudio: false };
  assert.match(lib.partInBoxMessage(queue, 0, { appended: false }), /Part 1 of 3 is in the box\..*Read part 2/);
  assert.doesNotMatch(lib.partInBoxMessage(queue, 0, { appended: false }), /left out/);
  assert.match(lib.partInBoxMessage(queue, 2, { appended: true }), /below the notes.*left out/);
  assert.match(lib.partInBoxMessage({ ...queue, parts: ['a'], left: false, fromAudio: true }, 0, { appended: false }), /^The recording, as text, is in the box\./);
}, 'messages');

// ─── Wiring ────────────────────────────────────────────────────────────────
const sheet = read('src/lib/DayReviewSheet.tsx');
const file = read('src/lib/conversation-file.ts');
const audio = read('src/lib/audio-transcribe.ts');
const receiver = read('src/lib/share-receiver.ts');
const appJson = JSON.parse(read('app.json'));
const pkg = JSON.parse(read('package.json'));

check(() => {
  // Never sent on its own: the import only fills the box; Find is the only way to the AI.
  const importer = sheet.slice(sheet.indexOf('async function importFile('), sheet.indexOf('async function pasteFromClipboard('));
  assert.ok(importer.length > 500, 'the importer is found');
  assert.doesNotMatch(importer, /find\(|requestDayReview|getAnthropicKey/, 'reading a file never starts a review');
  assert.match(importer, /finally \{\s*void discardCopy\(copy\);\s*void discardFile\(file\);/, 'every copy is deleted, read or not');
  assert.match(importer, /if \(!current\(\)\) return;\s*if \(failed\)/, 'a sheet closed (or a reading dropped) meanwhile gets nothing');
  // Closing stops a recording being read and drops its parts.
  assert.match(sheet, /function finish\(hold = false\) \{[\s\S]{0,260}dropImport\(\);/);
  assert.match(sheet, /voice\.cancel\(\);\s*dropImport\(\);\s*setOpenReady\(false\);/, 'a new opening or account starts with no file');
  assert.match(sheet, /const voiceActive = voiceOn \|\| importing !== null;/, 'the box and Find wait while a file is read');
  assert.match(sheet, /\{ text: 'Stop and close', style: 'destructive', onPress: \(\) => \{ dropImport\(\); close\(true, true\); \} \}/, '"Stop and close" closes (never asks again)');
  assert.match(sheet, /if \(importing && !importStopped\) \{/);
  assert.match(sheet, /function dropImport\(\) \{\s*importIdRef\.current \+= 1;/, 'a dropped reading changes nothing when it finishes');
  assert.match(sheet, /if \(!current\(\)\) return;\s*if \(failed\)/);
  assert.match(sheet, /transcriptionRef\.current = job;\s*if \(stopRequestedRef\.current\) job\.stop\(\);/, 'Stop tapped before the reading started still stops it');
  assert.match(sheet, /if \(busy \|\| voiceActive \|\| pickingRef\.current\) return;[\s\S]{0,260}?pickingRef\.current = Platform\.OS !== 'web';/, 'one chooser at a time');
  assert.doesNotMatch(sheet, /onPress=\{close\}|onRequestClose=\{close\}/, 'close is never handed an event as its argument');
}, 'sheet wiring');

check(() => {
  assert.match(file, /requireOptionalNativeModule\('ExpoDocumentPicker'\)/, 'the picker only on a build that has it');
  assert.doesNotMatch(file, /^import[^\n]*expo-document-picker/m, 'never imported at the top (an older build would crash)');
  assert.doesNotMatch(file, /fetch\(|from '\.\/supabase'|\.upload\(|XMLHttpRequest/, 'a file is never uploaded');
  assert.match(file, /copyToCacheDirectory: true/);
  assert.match(file, /discardCopy[\s\S]*uri\.startsWith\('file:\/\/'\)/, 'only file copies are deleted');
  assert.doesNotMatch(/const WEB_ACCEPT = '([^']*)'/.exec(file)[1], /audio|m4a|mp3|wav/, 'the web chooser offers no recordings');
}, 'file wiring');

check(() => {
  assert.match(audio, /requiresOnDeviceRecognition: true/, 'a recording is turned into text only on the iPhone');
  assert.match(audio, /if \(!recordingsOnDevice\(\)\) return 'not-on-device';/);
  assert.match(audio, /requestSpeechRecognizerPermissionsAsync\(\)/, 'no microphone permission for a file');
  assert.match(audio, /!safeFileUri\(uri\)/, 'the recognizer gets only a plain file address (it force-unwraps the URL)');
  assert.match(audio, /ExpoKeepAwake/, 'the screen stays on while it works');
  assert.match(audio, /recordingsOnDevice\(\): boolean \{\s*return onDeviceFor\(LANG\);/, 'on-device is checked for the language the recording is read in');
  assert.match(audio, /lang: LANG,/);
  const patch = readFileSync(path.join(repoRoot, 'patches', 'expo-speech-recognition+57.1.1.patch'), 'utf8');
  assert.match(patch, /\+\s*if options\.audioSource\?\.uri == nil \{\s*\n\+\s*guard await AVAudioSession\.sharedInstance\(\)\.hasPermissionToRecord\(\)/, 'a file needs no microphone (native patch)');
  assert.match(patch, /\+\s*if options\.audioSource\?\.uri != nil && options\.requiresOnDeviceRecognition && !recognizer\.supportsOnDeviceRecognition \{/, 'a file that must stay on the phone is never sent to Apple (native patch)');
  assert.match(patch, /\+\s*Function\("supportsOnDeviceRecognition"\) \{ \(locale: String\?\) -> Bool in/, 'on-device asked for a given language (native patch)');
  assert.equal(pkg.scripts.postinstall, 'patch-package', 'the patch is applied on every install (EAS too)');
  assert.match(audio, /deactivate\(KEEP_AWAKE_TAG\)/);
  assert.match(file, /conversation-\$\{newUuid\(\)\}\.\$\{ext\}/, 'the copy has a plain name');
}, 'audio wiring');

check(() => {
  // safeFileUri, as written in audio-transcribe.ts.
  const pattern = new RegExp(/return \/(.+)\/\.test\(uri\);/.exec(audio)[1]);
  assert.equal(pattern.test('file:///var/mobile/Containers/Data/Application/AB-12/Library/Caches/conversation-1f2e.m4a'), true);
  assert.equal(pattern.test('file:///var/mobile/My Recording.m4a'), false, 'a space is refused');
  assert.equal(pattern.test('https://example.com/a.m4a'), false);
}, 'safe addresses');

check(() => {
  assert.match(receiver, /const handed = textFirst \? undefined : files\.find\(\(file\) => conversationFileKind\(/, 'a shared transcript or recording is handed to Review notes');
  assert.match(receiver, /files\.filter\(\(file\) => file !== handed\)\.map\(\(file\) => FileSystem\.deleteAsync\(file\.path!/, 'every other shared copy is deleted at once');
  const rules = appJson.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-share-intent')[1].iosActivationRules;
  assert.equal(rules.NSExtensionActivationSupportsFileWithMaxCount, 1);
  assert.equal(rules.NSExtensionActivationSupportsImageWithMaxCount, undefined, 'no photos');
  assert.equal(pkg.dependencies['expo-document-picker'], '57.0.1');
  assert.equal(pkg.dependencies.fflate, '0.8.2');
  assert.ok(!appJson.expo.plugins.some((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === 'expo-document-picker'), 'no picker plugin: it would add iCloud entitlements (new provisioning)');
}, 'share and build wiring');

console.log(`Add a conversation: PASS (${checks} checks)`);
