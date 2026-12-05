export type RemoteStatus = "Remote" | "Hybrid" | "On-site";

export type JobInboxStatus = "inbox" | "pipeline" | "dismissed";

export type FeedbackSentiment = "positive" | "negative";

export interface AgentFeedbackEntry {
  id: string;
  jobId: string;
  jobLabel: string;
  sentiment: FeedbackSentiment;
  userScore?: number;
  agentScore?: number;
  tags: string[];
  note: string;
  memorySummary: string;
  createdAtLabel: string;
}

export interface DiscoveredJob {
  id: string;
  title: string;
  company: string;
  companyDomain: string;
  companyStage: string;
  remoteStatus: RemoteStatus;
  location: string;
  salaryMin: number;
  salaryMax: number;
  equityNote?: string;
  matchScore: number;
  discoveredAgo: string;
  source: "Greenhouse" | "Ashby" | "Lever" | "LinkedIn";
  applyUrl: string;
  status: JobInboxStatus;
  recommendedResume: string;
  warmPathsCount: number;
  warmPathHighlight?: string;
  agentSummary: string;
  agentRationale: string;
  matchStrengths: string[];
  matchGaps: string[];
  description: string;
  responsibilities: string[];
  requirements: string[];
  skills: string[];
}
