export type Role = "seeker" | "recruiter" | "hr_manager" | "admin";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface Job {
  id: string;
  recruiterId?: string;
  title: string;
  company: string;
  location: string;
  workMode?: string;
  employmentType?: string;
  description: string;
  postedAt?: string;
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
  companyMark?: string;
  matchScore?: number;
  matchedSkills?: string[];
}

export interface Application {
  id: string;
  job: Job;
  status: string;
  appliedAt?: string;
  updatedAt?: string;
  screening?: ScreeningSummary;
}

export interface EmployerJob extends Job {
  applicationCount?: number;
  status?: string;
}

export interface AtsCheck {
  label: string;
  earned: number;
  max: number;
  detail: string;
}

export interface AtsCategory {
  label: string;
  detail: string;
  earned: number;
  max: number;
  score: number;
}

export interface Resume {
  id: string;
  filename: string;
  createdAt?: string;
  skills?: string[];
  atsScore?: number;
  atsLabel?: string;
  atsChecks?: AtsCheck[];
  atsCategories?: AtsCategory[];
}

export interface Applicant {
  id: string;
  userId?: string;
  status: string;
  appliedAt?: string;
  candidateName: string;
  education?: string;
  skills?: string[];
  experienceYears?: number;
  resumeId?: string;
  screening?: ScreeningSummary;
}

export interface ScreeningSummary {
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  recommendation: string;
  algorithm?: string;
}

export interface SeekerProfile {
  name: string;
  email: string;
  phone?: string;
  location?: string;
  headline?: string;
  education?: string;
  experienceYears?: number;
  hasPhoto?: boolean;
}

export interface PlatformReport {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  status: string;
  createdAt?: string;
}
