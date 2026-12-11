export interface ApplicationProfile {
  phone: string;
  city: string;
  state: string;
  zip: string;
  linkedinUrl: string;
  portfolioUrl: string;
  workAuthorizedUs: boolean;
  requiresSponsorship: boolean;
  noticePeriod: string;
  earliestStartDate: string;
  pronouns: string;
  eeoPreference: string;
}

export const DEFAULT_APPLICATION_PROFILE: ApplicationProfile = {
  phone: "",
  city: "",
  state: "",
  zip: "",
  linkedinUrl: "",
  portfolioUrl: "",
  workAuthorizedUs: true,
  requiresSponsorship: false,
  noticePeriod: "2 weeks",
  earliestStartDate: "",
  pronouns: "",
  eeoPreference: "Decline to self-identify",
};

export interface PreansweredQuestion {
  id: string;
  question: string;
  answer: string;
  groundingSource: string;
}

export interface ApplicationPromptRecord {
  id: string;
  opportunityId: string | null;
  discoveredJobId: string | null;
  sourceUrl: string;
  company: string;
  role: string;
  resumeVariantId: string | null;
  resumeExportUrl: string | null;
  resumeExportFilename: string;
  promptMarkdown: string;
  preansweredQuestions: PreansweredQuestion[];
  copiedAt: string | null;
  markedAppliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BrowserPromptAssemblyParams {
  sourceUrl: string;
  company: string;
  role: string;
  candidateName: string;
  email: string;
  location: string;
  timezone: string;
  applicationProfile: ApplicationProfile;
  salaryExpectation: string;
  resumeFilename: string;
  resumeHighlights: string[];
  coverLetterText?: string | null;
  preansweredQuestions: PreansweredQuestion[];
}

export interface BrowserPromptTargetOption {
  id: string;
  opportunityId: string | null;
  discoveredJobId: string | null;
  company: string;
  role: string;
  stage: string;
  sourceUrl: string;
  resumeVariantId: string | null;
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
}

export interface BrowserPromptResumeOption {
  id: string;
  name: string;
  version: string;
  archetype: string;
  isDefault: boolean;
  exportFilename: string;
}
