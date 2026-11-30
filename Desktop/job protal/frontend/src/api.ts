import type { Application, EmployerJob, Job } from "./types";

const DEFAULT_API_BASE = import.meta.env.PROD
  ? "https://joke-genrate-langgraph-2.onrender.com/api"
  : "/api";
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE).replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function authHeaders(headers?: HeadersInit): Headers {
  const result = new Headers(headers);
  const token = window.localStorage.getItem("hiresmart_token") ?? window.localStorage.getItem("northstar_token");
  if (token && !result.has("Authorization")) {
    result.set("Authorization", "Bearer " + token);
  }
  return result;
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    const headers = authHeaders(init.headers);
    if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    response = await fetch(API_BASE + path, {
      ...init,
      credentials: "include",
      headers,
    });
  } catch {
    throw new ApiError("We couldn’t connect. Check your connection and try again.", 0);
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("content-type") ?? "";
  const payload: unknown = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : await response.text().catch(() => "");

  if (!response.ok) {
    const body = payload as { message?: string; error?: string } | null;
    const detail = body?.message ?? body?.error ?? (typeof payload === "string" ? payload : "");
    throw new ApiError(detail || "Something went wrong. Please try again.", response.status);
  }
  return payload as T;
}

export async function requestBlob(path: string): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(API_BASE + path, {
      credentials: "include",
      headers: authHeaders(),
    });
  } catch {
    throw new ApiError("We couldn’t connect. Check your connection and try again.", 0);
  }
  if (!response.ok) {
    const contentType = response.headers.get("content-type") ?? "";
    const payload: unknown = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : await response.text().catch(() => "");
    const body = payload as { message?: string; error?: string } | null;
    const detail = body?.message ?? body?.error ?? (typeof payload === "string" ? payload : "");
    throw new ApiError(detail || "The file could not be downloaded.", response.status);
  }
  return response.blob();
}

export function listFrom<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === "object") {
    const data = payload as { items?: unknown; results?: unknown; data?: unknown };
    if (Array.isArray(data.items)) return data.items as T[];
    if (Array.isArray(data.results)) return data.results as T[];
    if (Array.isArray(data.data)) return data.data as T[];
    if (data.data && typeof data.data === "object") return listFrom<T>(data.data);
  }
  return [];
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function responseObject(value: unknown, key?: string): Record<string, unknown> {
  const raw = objectValue(value);
  const data = raw.data && typeof raw.data === "object" ? objectValue(raw.data) : raw;
  return objectValue((key && data[key]) ?? data);
}

function firstString(...values: unknown[]): string {
  const found = values.find((value) => typeof value === "string" && value.trim());
  return typeof found === "string" ? found : "";
}

export function normalizeJob(value: unknown): Job {
  const raw = responseObject(value, "job");
  const companyRaw = raw.company;
  const companyObject = objectValue(companyRaw);
  const company = firstString(companyObject.name, raw.company_name, companyRaw);
  const salaryMin = raw.salaryMin ?? raw.salary_min;
  const salaryMax = raw.salaryMax ?? raw.salary_max;
  return {
    id: String(raw.id ?? raw.job_id ?? ""),
    recruiterId: typeof (raw.recruiter_id ?? raw.recruiterId) === "string"
      ? String(raw.recruiter_id ?? raw.recruiterId)
      : undefined,
    title: firstString(raw.title, raw.job_title) || "Untitled role",
    company: company || "Company",
    location: firstString(raw.location, raw.location_name) || "Location not specified",
    workMode: firstString(raw.workMode, raw.work_mode, raw.work_arrangement) || undefined,
    employmentType: firstString(raw.employmentType, raw.employment_type, raw.type) || undefined,
    description: firstString(raw.description, raw.job_description),
    postedAt: firstString(raw.postedAt, raw.posted_at, raw.created_at) || undefined,
    salaryMin: typeof salaryMin === "number" ? salaryMin : undefined,
    salaryMax: typeof salaryMax === "number" ? salaryMax : undefined,
    currency: firstString(raw.currency) || undefined,
    companyMark: firstString(raw.companyMark, raw.company_mark, companyObject.logo_initial) || undefined,
  };
}

export function normalizeApplication(value: unknown): Application {
  const raw = responseObject(value, "application");
  const screening = objectValue(raw.screening);
  return {
    id: String(raw.id ?? raw.application_id ?? ""),
    job: normalizeJob(raw.job ?? raw.job_listing ?? raw),
    status: firstString(raw.status, raw.application_status) || "Status unavailable",
    appliedAt: firstString(raw.appliedAt, raw.applied_at, raw.created_at) || undefined,
    updatedAt: firstString(raw.updatedAt, raw.updated_at) || undefined,
    screening: typeof screening.score === "number" ? {
      score: screening.score,
      matchedSkills: Array.isArray(screening.matched_skills) ? screening.matched_skills.map(String) : [],
      missingSkills: Array.isArray(screening.missing_skills) ? screening.missing_skills.map(String) : [],
      recommendation: firstString(screening.recommendation),
      algorithm: firstString(screening.algorithm) || undefined,
    } : undefined,
  };
}

export function normalizeEmployerJob(value: unknown): EmployerJob {
  const raw = responseObject(value, "job");
  const job = normalizeJob(value);
  const count = raw.applicationCount ?? raw.application_count;
  const status = typeof raw.is_active === "boolean"
    ? raw.is_active ? "Open" : "Closed"
    : firstString(raw.status, raw.listing_status) || undefined;
  return {
    ...job,
    applicationCount: typeof count === "number" ? count : undefined,
    status,
  };
}

export function normalizeResume(value: unknown) {
  const raw = responseObject(value, "resume");
  const checks = Array.isArray(raw.ats_checks)
    ? raw.ats_checks.map((check) => {
      const item = objectValue(check);
      return {
        label: firstString(item.label),
        earned: typeof item.earned === "number" ? item.earned : 0,
        max: typeof item.max === "number" ? item.max : 0,
        detail: firstString(item.detail),
      };
    })
    : [];
  const categories = Array.isArray(raw.ats_categories)
    ? raw.ats_categories.map((category) => {
      const item = objectValue(category);
      return {
        label: firstString(item.label),
        detail: firstString(item.detail),
        earned: typeof item.earned === "number" ? item.earned : 0,
        max: typeof item.max === "number" ? item.max : 0,
        score: typeof item.score === "number" ? item.score : 0,
      };
    })
    : [];
  const skills = Array.isArray(raw.skills) ? raw.skills.map(String) : [];
  return {
    id: String(raw.id ?? raw.resume_id ?? ""),
    filename: firstString(raw.filename, raw.file_name, raw.original_filename, raw.name) || "Resume",
    createdAt: firstString(raw.created_at, raw.createdAt) || undefined,
    skills: skills.length ? skills : undefined,
    atsScore: typeof raw.ats_score === "number" ? raw.ats_score : undefined,
    atsLabel: firstString(raw.ats_label) || undefined,
    atsChecks: checks.length ? checks : undefined,
    atsCategories: categories.length ? categories : undefined,
  };
}

export function normalizeProfile(value: unknown) {
  const raw = responseObject(value, "profile");
  const seeker = raw.profile && typeof raw.profile === "object" ? objectValue(raw.profile) : raw;
  return {
    name: firstString(seeker.name, seeker.full_name),
    hasPhoto: seeker.has_photo === true,
    email: firstString(seeker.email),
    phone: firstString(seeker.phone) || undefined,
    location: firstString(seeker.location) || undefined,
    headline: firstString(seeker.headline) || undefined,
    education: firstString(seeker.education) || undefined,
    experienceYears: typeof seeker.experience_years === "number"
      ? seeker.experience_years
      : typeof seeker.years_experience === "number"
        ? seeker.years_experience
        : typeof seeker.experienceYears === "number" ? seeker.experienceYears : undefined,
  };
}

export function normalizeApplicant(value: unknown) {
  const raw = objectValue(value);
  const application = objectValue(raw.application ?? raw);
  const user = objectValue(raw.seeker ?? raw.candidate ?? raw.user);
  const resume = objectValue(raw.resume);
  const screening = objectValue(raw.screening);
  const skills = raw.skills ?? user.skills ?? screening.matched_skills;
  return {
    id: String(application.id ?? application.application_id ?? ""),
    userId: firstString(raw.user_id, user.user_id, user.userId) || undefined,
    status: firstString(application.status, application.application_status) || "Status unavailable",
    appliedAt: firstString(application.applied_at, application.appliedAt, application.created_at) || undefined,
    candidateName: firstString(raw.candidate_name, raw.seeker_name, user.name, user.full_name) || "Applicant",
    education: firstString(raw.education, user.education) || undefined,
    skills: Array.isArray(skills) ? skills.map(String) : undefined,
    experienceYears: typeof (raw.experience_years ?? user.experience_years ?? user.years_experience) === "number"
      ? Number(raw.experience_years ?? user.experience_years ?? user.years_experience)
      : undefined,
    resumeId: firstString(raw.resume_id, resume.id) || undefined,
    screening: typeof screening.score === "number" ? {
      score: screening.score,
      matchedSkills: Array.isArray(screening.matched_skills) ? screening.matched_skills.map(String) : [],
      missingSkills: Array.isArray(screening.missing_skills) ? screening.missing_skills.map(String) : [],
      recommendation: firstString(screening.recommendation),
      algorithm: firstString(screening.algorithm) || undefined,
    } : undefined,
  };
}

export function normalizeReport(value: unknown) {
  const raw = objectValue(value);
  return {
    id: String(raw.id ?? ""),
    targetType: firstString(raw.target_type, raw.targetType) || "unknown",
    targetId: firstString(raw.target_id, raw.targetId) || "Unavailable",
    reason: firstString(raw.reason) || "No reason provided.",
    status: firstString(raw.status) || "pending",
    createdAt: firstString(raw.created_at, raw.createdAt) || undefined,
  };
}

export const jsonBody = (value: unknown) => JSON.stringify(value);
