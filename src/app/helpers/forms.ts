import { ReferralMatch } from '../../data';
import { defaultMustHaveNeeds } from '../../lib/matching';
import { type OrgDirectoryProfile } from '../../lib/directory';
import type { CaseFormState, CaseContactFormState, PartnerForm, OrgProfileForm } from '../types';

// The Match form's fields in one comparable string (App's appliedMatchFormRef).
export function matchFormSignature(values: unknown[]): string {
  return JSON.stringify(values);
}

export function matchFormValuesFor(match: ReferralMatch | null): unknown[] {
  return [
    match?.id || null, match?.clientLabel || '', match?.levelOfCare || 'Any type', match?.state || 'ANY',
    match?.insurance || 'Cash pay', match?.networkPreferences?.length ? match.networkPreferences : ['In-network'],
    match?.maxBudget ? String(match.maxBudget) : '', match?.therapies || [],
    match ? (match.mustHaveTherapies ?? defaultMustHaveNeeds(match.therapies)) : [],
    match?.population || 'Any', match?.locationPreference || 'No preference',
  ];
}

export function makeEmptyCaseForm(): CaseFormState {
  return {
    title: '',
    status: 'inquiry',
    summary: '',
    leadSource: 'Unspecified',
    leadSourceDetail: '',
    contactName: '',
    contactRelationship: '',
    contactPhone: '',
    contactEmail: '',
  };
}

export function makeEmptyCaseContactForm(): CaseContactFormState {
  return { id: null, name: '', relationship: '', phone: '', email: '', note: '', isPrimary: false };
}

export function makeEmptyPartnerForm(): PartnerForm {
  return {
  name: '',
  organization: '',
  types: ['Inpatient'],
  city: '',
  state: '',
  phone: '',
  email: '',
  website: '',
  monthlyCost: '',
  insurance: [],
  insuranceNetworks: {},
  privatePayOnly: false,
  therapies: [],
  note: '',
  touchCadence: '',
  financialRelationship: 'none',
  financialRelationshipNote: '',
  };
}

export function makeEmptyOrgProfileForm(): OrgProfileForm {
  return {
    name: '',
    organization: '',
    types: ['Interventionist'],
    city: '',
    state: '',
    phone: '',
    email: '',
    website: '',
    monthlyCost: '',
    insurance: [],
    insuranceNetworks: {},
    therapies: [],
    description: '',
  };
}

export function orgProfileFormFromListing(profile: OrgDirectoryProfile): OrgProfileForm {
  return {
    name: profile.name,
    organization: profile.organization,
    types: profile.types.length ? profile.types : ['Interventionist'],
    city: profile.city,
    state: profile.state,
    phone: profile.phone,
    email: profile.email,
    website: profile.website || '',
    monthlyCost: profile.monthlyCost ? String(profile.monthlyCost) : '',
    insurance: profile.insurance,
    insuranceNetworks: profile.insuranceNetworks,
    therapies: profile.therapies,
    description: profile.description,
  };
}
