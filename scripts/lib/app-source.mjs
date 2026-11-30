// The app's own screen code as one string, for the tests that read it as text.
//
// It used to be one file, App.tsx. It is now App.tsx plus everything under
// src/app/, joined here in the order the single file had, so a test that cuts
// the text between two markers still gets the code that sat between them.
// A file under src/app/ that is not in the list yet is added at the end.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const ORDER = [
  'src/app/theme.ts',
  'src/app/types.ts',
  'src/app/constants.ts',
  'src/app/helpers/async.ts',
  'src/app/helpers/forms.ts',
  'src/app/helpers/dates.ts',
  'src/app/helpers/icons.ts',
  'src/app/helpers/partners.ts',
  'src/app/components/AppIcon.tsx',
  'src/app/components/Pill.tsx',
  'src/app/components/DropdownField.tsx',
  'src/app/components/MultiSelectDropdown.tsx',
  'src/app/components/SectionTitle.tsx',
  'src/app/components/Initials.tsx',
  'src/app/components/PartnerCard.tsx',
  'src/app/components/EmptyState.tsx',
  'src/app/model/shell.ts',
  'src/app/model/session.ts',
  'src/app/model/network.ts',
  'src/app/model/cases.ts',
  'src/app/model/benefits.ts',
  'src/app/model/packets.ts',
  'src/app/model/referrals.ts',
  'src/app/model/directory.ts',
  'src/app/model/workspace.ts',
  'src/app/model/today.ts',
  'src/app/model/leads.ts',
  'src/app/model/match.ts',
  'src/app/model/recordings.ts',
  'src/app/model/live.ts',
  'src/app/model/lookups.ts',
  'src/app/model/outreach.ts',
  'src/app/useAppModel.ts',
  'src/app/sheets/OutreachSheetView.tsx',
  'src/app/screens/chrome.tsx',
  'src/app/sheets/RejectedWritesSheet.tsx',
  'src/app/screens/HomeScreen.tsx',
  'src/app/screens/MatchScreen.tsx',
  'src/app/screens/CasesScreen.tsx',
  'src/app/screens/DirectoryScreen.tsx',
  'src/app/screens/ReferralsScreen.tsx',
  'src/app/screens/Navigation.tsx',
  'src/app/sheets/CaseDetailModal.tsx',
  'src/app/sheets/CasePlacementSection.tsx',
  'src/app/sheets/AttachCaseSheet.tsx',
  'src/app/sheets/NewCaseModal.tsx',
  'src/app/sheets/EditCaseModal.tsx',
  'src/app/sheets/CaseBusinessDetailsModal.tsx',
  'src/app/sheets/AddCasePaymentModal.tsx',
  'src/app/sheets/CaseContactModal.tsx',
  'src/app/sheets/QuickNoteModal.tsx',
  'src/app/sheets/DocViewModal.tsx',
  'src/app/sheets/PartnerDetailModal.tsx',
  'src/app/sheets/OrgProfileModal.tsx',
  'src/app/sheets/AddPartnerModal.tsx',
  'src/app/sheets/AddReferralModal.tsx',
  'src/app/sheets/LogTouchModal.tsx',
  'src/app/sheets/WelcomeModal.tsx',
  'src/app/sheets/NotifPrePromptModal.tsx',
  'src/app/sheets/PacketComposeModal.tsx',
  'src/app/sheets/PacketSendConfirmModal.tsx',
  'src/app/sheets/OutcomeCaptureModal.tsx',
  'src/app/sheets/StepFormFields.tsx',
  'src/app/sheets/LevelOfCareModal.tsx',
  'src/app/sheets/CaseBenefitsModal.tsx',
  'src/app/sheets/FamilyAssessmentModal.tsx',
  'src/app/sheets/VobRequestModal.tsx',
  'src/app/sheets/VobAnswerModal.tsx',
  'src/app/sheets/CaseNextStepModal.tsx',
  'src/app/sheets/DoneSheet.tsx',
  'src/app/sheets/NextStepSheet.tsx',
  'src/app/sheets/SnoozeSheet.tsx',
  'src/app/sheets/QuickAddSheet.tsx',
  'src/app/sheets/ContactPickSheet.tsx',
  'src/app/sheets/TodayQuickNoteSheet.tsx',
  'App.tsx',
  'src/app/components/FormField.tsx',
  'src/app/styles.ts',
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(path.join(repoRoot, dir)).sort()) {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(repoRoot, rel)).isDirectory()) out.push(...walk(rel));
    else if (/\.tsx?$/.test(name)) out.push(rel);
  }
  return out;
}

// The files, in reading order.
export function appSourceFiles() {
  for (const file of ORDER) {
    if (!existsSync(path.join(repoRoot, file))) throw new Error(`scripts/lib/app-source.mjs lists ${file}, which is not there; update the list`);
  }
  const extra = walk('src/app').filter((file) => !ORDER.includes(file));
  return [...ORDER, ...extra];
}

// Each file with its text, in reading order.
export function appSourceParts() {
  return appSourceFiles().map((file) => ({ file, text: readFileSync(path.join(repoRoot, file), 'utf8') }));
}

// App.tsx and src/app/ as one string.
export function readAppSource() {
  return appSourceParts().map((part) => part.text).join('\n');
}
