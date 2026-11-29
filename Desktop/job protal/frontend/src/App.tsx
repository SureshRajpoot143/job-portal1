import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Chart from "chart.js/auto";
import type { Chart as ChartInstance } from "chart.js";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Compass,
  FileText,
  LayoutDashboard,
  LogOut,
  ImagePlus,
  MapPin,
  Menu,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  Users,
  X,
} from "lucide-react";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  jsonBody,
  listFrom,
  normalizeApplication,
  normalizeApplicant,
  normalizeEmployerJob,
  normalizeJob,
  normalizeProfile,
  normalizeReport,
  normalizeResume,
  requestBlob,
  request,
} from "./api";
import { useAuth } from "./auth";
import type { Applicant, Application, EmployerJob, Job, PlatformReport, Resume, Role, SeekerProfile } from "./types";

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function textOf(value: unknown) {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

type HrMember = { id: string; recruiterId: string; email: string; company: string };
type HrTeam = { id: string; name: string; members: HrMember[] };
type HrRecruiter = { id: string; email: string; company: string; jobs: number; teams: string[] };
type HrInterview = { id: string; applicationId: string; scheduledAt: string; mode: string; location: string; notes: string; status: string; candidate: string; job: string };
type HrCandidate = {
  id: string; status: string; candidate: string; email: string; job: string; company: string;
  score?: number; decision: string | null; interview: HrInterview | null;
};
type HrPerformance = { recruiterId: string; email: string; company: string; jobs: number; applications: number; shortlisted: number; hires: number; interviews: number };

function parseInterview(value: unknown): HrInterview | null {
  const raw = recordOf(value);
  if (!raw.id) return null;
  return {
    id: textOf(raw.id),
    applicationId: textOf(raw.application_id),
    scheduledAt: textOf(raw.scheduled_at),
    mode: textOf(raw.mode),
    location: textOf(raw.location),
    notes: textOf(raw.notes),
    status: textOf(raw.status),
    candidate: textOf(raw.candidate),
    job: textOf(raw.job),
  };
}

function parseTeam(value: unknown): HrTeam {
  const raw = recordOf(value);
  return {
    id: textOf(raw.id),
    name: textOf(raw.name),
    members: Array.isArray(raw.members) ? raw.members.map((entry) => {
      const member = recordOf(entry);
      return { id: textOf(member.id), recruiterId: textOf(member.recruiter_id), email: textOf(member.email), company: textOf(member.company) };
    }) : [],
  };
}

function parseCandidate(value: unknown): HrCandidate {
  const raw = recordOf(value);
  const interview = parseInterview(raw.interview);
  return {
    id: textOf(raw.id),
    status: textOf(raw.status),
    candidate: textOf(raw.candidate),
    email: textOf(raw.email),
    job: textOf(raw.job),
    company: textOf(raw.company),
    score: typeof raw.score === "number" ? raw.score : undefined,
    decision: typeof raw.decision === "string" ? raw.decision : null,
    interview,
  };
}

function dateLabel(date?: string) {
  if (!date) return "Recently posted";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "Recently posted";
  const days = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 86_400_000));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}

function salaryLabel(job: Job) {
  if (job.salaryMin == null && job.salaryMax == null) return null;
  if (!job.currency) {
    if (job.salaryMin != null && job.salaryMax != null) return `${job.salaryMin.toLocaleString()} – ${job.salaryMax.toLocaleString()}`;
    return job.salaryMin != null ? `From ${job.salaryMin.toLocaleString()}` : `Up to ${job.salaryMax!.toLocaleString()}`;
  }
  const currency = job.currency;
  const format = (amount: number) =>
    new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  if (job.salaryMin != null && job.salaryMax != null) {
    return `${format(job.salaryMin)} – ${format(job.salaryMax)}`;
  }
  return job.salaryMin != null ? `From ${format(job.salaryMin)}` : `Up to ${format(job.salaryMax!)}`;
}

function DisplayError({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="notice notice-error" role="alert">
      <span>{children}</span>
      {onRetry && <button className="button button-outline button-small" onClick={onRetry}>Try again</button>}
    </div>
  );
}

function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

function MetricGrid({ items }: { items: Array<{ label: string; value: string; hint?: string; tone?: "lime" | "forest" | "sand" }> }) {
  return (
    <div className="metric-grid">
      {items.map((item) => (
        <div className={`metric-card metric-${item.tone ?? "forest"}`} key={item.label}>
          <span className="metric-label">{item.label}</span>
          <strong className="metric-value">{item.value}</strong>
          {item.hint && <small className="metric-hint">{item.hint}</small>}
        </div>
      ))}
    </div>
  );
}

function MatchBadge({ score }: { score: number }) {
  return (
    <span className="match-badge" aria-label={`Resume and job text match score: ${score}%`}>
      {score}% match
    </span>
  );
}

function ScoreRing({ score, label }: { score: number; label: string }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);
  return (
    <div className="ats-ring" role="img" aria-label={`ATS score ${score} percent, ${label}`}>
      <svg viewBox="0 0 120 120" className="ats-ring-svg" aria-hidden="true">
        <circle className="ats-ring-track" cx="60" cy="60" r={radius} />
        <circle
          className="ats-ring-fill"
          cx="60"
          cy="60"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <div className="ats-ring-center">
        <strong>{score}%</strong>
        <span>{label.toUpperCase()}</span>
      </div>
    </div>
  );
}

function AtsPanel({ resume }: { resume: Resume }) {
  if (resume.atsScore == null) return null;
  const score = Math.max(0, Math.min(100, resume.atsScore));
  const tone = score >= 80 ? "excellent" : score >= 60 ? "good" : score >= 40 ? "fair" : "weak";
  const categories = resume.atsCategories ?? [];
  const checks = resume.atsChecks ?? [];
  const improvements = checks.filter((check) => check.earned < check.max);
  const skills = resume.skills ?? [];
  return (
    <section className={`ats-report ats-${tone}`}>
      <header className="ats-report-head">
        <div>
          <span className="ats-eyebrow">Resume analysis</span>
          <h3>ATS readiness report</h3>
          <p className="ats-report-file"><FileText size={13} /> {resume.filename}</p>
        </div>
        <span className="ats-analyzed"><Check size={13} /> Auto analysed</span>
      </header>

      <div className="ats-report-grid">
        <div className="ats-score-card">
          <ScoreRing score={score} label={resume.atsLabel ?? "Readiness"} />
          <p>How easily an applicant-tracking system can read and rank this resume.</p>
        </div>
        <div className="ats-breakdown">
          <h4>Score breakdown</h4>
          {categories.map((category) => (
            <div className="ats-breakdown-row" key={category.label}>
              <div className="ats-breakdown-label">
                <span>{category.label}</span>
                <small>{category.detail}</small>
              </div>
              <div className="ats-breakdown-track" role="progressbar" aria-valuenow={Math.round(category.score)} aria-valuemin={0} aria-valuemax={100} aria-label={`${category.label} ${Math.round(category.score)} percent`}>
                <span style={{ width: `${Math.max(0, Math.min(100, category.score))}%` }} />
              </div>
              <b>{Math.round(category.score)}%</b>
            </div>
          ))}
        </div>
      </div>

      {skills.length > 0 && (
        <div className="ats-skills">
          <div className="ats-subhead"><h4>Skills detected</h4><span>{skills.length}</span></div>
          <div className="ats-skill-chips">
            {skills.map((skill) => <span key={skill} className="ats-skill-chip">{skill}</span>)}
          </div>
        </div>
      )}

      {improvements.length > 0 && (
        <div className="ats-improvements">
          <div className="ats-subhead"><h4>Ways to raise the score</h4></div>
          <ul>
            {improvements.map((check) => (
              <li key={check.label}>
                <span className="ats-improvement-dot" />
                <span><strong>{check.label}</strong> — {check.detail} <em>+{(check.max - check.earned).toFixed(1)} pts</em></span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="ats-disclaimer">This is a formatting and keyword-readiness checklist, not a judgment of candidate quality. Recruiters should review every application.</p>
    </section>
  );
}

function ReportForm({ type, targetId, label }: { type: "job" | "user"; targetId: string; label: string }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      await request(type === "job"
        ? `/jobs/${encodeURIComponent(targetId)}/report`
        : `/reports/users/${encodeURIComponent(targetId)}`, {
        method: "POST",
        body: jsonBody({ reason: data.get("reason") }),
      });
      setSuccess("Report submitted for review.");
      form.reset();
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setLoading(false);
    }
  }

  if (!user || !["seeker", "recruiter"].includes(user.role)) return null;
  return (
    <details className="report-control">
      <summary>Report {label}</summary>
      <form className="report-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor={`report-${type}-${targetId}`}>Tell us what concerns you</label>
        <textarea id={`report-${type}-${targetId}`} name="reason" maxLength={2000} minLength={1} required rows={3} placeholder="Please describe the issue (up to 2,000 characters)." />
        {error && <p className="report-error" role="alert">{error}</p>}
        {success && <p className="report-success" role="status">{success}</p>}
        <button className="button button-outline button-small" disabled={loading}>{loading ? "Sending…" : "Submit report"}</button>
      </form>
    </details>
  );
}

function Header() {
  const { user, signOut, loading: authLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  async function handleSignOut() {
    try {
      await signOut();
      navigate("/");
    } catch (error) {
      window.alert(messageOf(error));
    }
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label="HireSmart home">
          <span className="brand-mark"><Compass size={17} strokeWidth={2.2} /></span>
          <span>HireSmart<span className="brand-period">.</span></span>
        </Link>
        <button
          className="mobile-menu-toggle"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav className={`main-nav ${menuOpen ? "main-nav-open" : ""}`} aria-label="Main navigation">
          <NavLink to="/" end>Find a job</NavLink>
          {user?.role === "seeker" && <>
            <NavLink to="/applications">Applications</NavLink>
            <NavLink to="/profile">My profile</NavLink>
            <NavLink to="/recommendations">For you</NavLink>
            <NavLink to="/assistant">Assistant</NavLink>
          </>}
          {user?.role === "recruiter" && <NavLink to="/recruiter">Hiring desk</NavLink>}
          {user?.role === "hr_manager" && <NavLink to="/hr">People ops</NavLink>}
          {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
          {!user && <a href="#how-it-works">How it works</a>}
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              <span className="header-user">{user.name}</span>
              <button className="avatar-button" onClick={handleSignOut} title="Sign out" aria-label="Sign out">
                <span>{user.name.trim().charAt(0).toUpperCase() || "A"}</span>
                <LogOut size={14} />
              </button>
            </>
          ) : authLoading ? (
            <span className="auth-loading-label"><span className="spinner" />Restoring session</span>
          ) : (
            <>
              <Link className="sign-in-link" to="/login" state={{ from: location.pathname }}>Sign in</Link>
              <Link className="button button-dark button-small" to="/register">Create account <ArrowUpRight size={14} /></Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { authError } = useAuth();
  return (
    <>
      <Header />
      {authError && <div className="auth-restore-error" role="status">{authError}</div>}
      <main className="page-shell">{children}</main>
      <footer className="site-footer">
        <Link className="brand brand-footer" to="/">
          <span className="brand-mark"><Compass size={15} /></span>
          <span>HireSmart<span className="brand-period">.</span></span>
        </Link>
        <span>Work should take you somewhere.</span>
        <a href="mailto:hello@hiresmart.jobs">Need a hand? <ArrowUpRight size={13} /></a>
      </footer>
    </>
  );
}

const ROLE_LABEL: Record<Role, string> = {
  seeker: "Job seeker",
  recruiter: "Recruiter",
  hr_manager: "HR manager",
  admin: "Administrator",
};

type SidebarItem = { to: string; label: string; icon: ReactNode; end?: boolean };
type SidebarGroup = { label: string; items: SidebarItem[] };

function sidebarGroups(role: Role): SidebarGroup[] {
  if (role === "recruiter") {
    return [
      { label: "Hiring", items: [
        { to: "/recruiter", label: "Hiring desk", icon: <LayoutDashboard size={17} /> },
        { to: "/", label: "Browse roles", icon: <Search size={17} />, end: true },
      ] },
    ];
  }
  if (role === "hr_manager") {
    return [
      { label: "People operations", items: [
        { to: "/hr", label: "HR desk", icon: <Users size={17} /> },
        { to: "/", label: "Browse roles", icon: <Search size={17} />, end: true },
      ] },
    ];
  }
  if (role === "admin") {
    return [
      { label: "Oversight", items: [
        { to: "/admin", label: "Admin overview", icon: <LayoutDashboard size={17} /> },
        { to: "/", label: "Browse roles", icon: <Search size={17} />, end: true },
      ] },
    ];
  }
  return [
    { label: "Your search", items: [
      { to: "/", label: "Find a job", icon: <Search size={17} />, end: true },
      { to: "/recommendations", label: "For you", icon: <Sparkles size={17} /> },
      { to: "/applications", label: "Applications", icon: <FileText size={17} /> },
    ] },
    { label: "Your space", items: [
      { to: "/assistant", label: "Career assistant", icon: <Compass size={17} /> },
      { to: "/profile", label: "My profile", icon: <UserRound size={17} /> },
    ] },
  ];
}

function pageTitleFor(pathname: string) {
  if (pathname.startsWith("/recruiter/jobs/")) return "Applicants";
  if (pathname === "/recruiter") return "Hiring desk";
  if (pathname === "/applications") return "Applications";
  if (pathname === "/profile") return "My profile";
  if (pathname === "/recommendations") return "For you";
  if (pathname === "/assistant") return "Career assistant";
  if (pathname === "/hr") return "People ops";
  if (pathname === "/admin") return "Admin overview";
  return "Find a job";
}

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const { user, signOut, authError } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  useEffect(() => { setOpen(false); }, [location.pathname]);

  const role = user?.role ?? "seeker";
  const groups = sidebarGroups(role);
  const initial = user?.name.trim().charAt(0).toUpperCase() || "N";

  async function handleSignOut() {
    try {
      await signOut();
      navigate("/");
    } catch (error) {
      window.alert(messageOf(error));
    }
  }

  return (
    <div className="app-shell">
      <aside className={`app-sidebar ${open ? "app-sidebar-open" : ""}`} aria-label="Workspace navigation">
        <Link className="sidebar-brand" to="/" aria-label="HireSmart home">
          <span className="sidebar-brand-mark"><Compass size={18} strokeWidth={2.2} /></span>
          <span className="sidebar-brand-word">HireSmart<span>.</span></span>
        </Link>

        <div className="sidebar-identity">
          <span className="sidebar-identity-label">{ROLE_LABEL[role]}</span>
          <strong>{user?.name || "Your workspace"}</strong>
          <small>{user?.email}</small>
        </div>

        <nav className="sidebar-nav">
          {groups.map((group) => (
            <div className="sidebar-group" key={group.label}>
              <span className="sidebar-group-label">{group.label}</span>
              {group.items.map((item) => (
                <NavLink
                  key={item.to + item.label}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `sidebar-link${isActive ? " active" : ""}`}
                >
                  <span className="sidebar-link-icon">{item.icon}</span>
                  <span>{item.label}</span>
                  <ChevronRight className="sidebar-link-chevron" size={14} />
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-tip">
            <Sparkles size={14} />
            <p>Thoughtful applications beat volume. Quality over quantity, every time.</p>
          </div>
          <div className="sidebar-user">
            <span className="sidebar-avatar">{initial}</span>
            <div className="sidebar-user-text">
              <strong>{user?.name || "Account"}</strong>
              <small>{ROLE_LABEL[role]}</small>
            </div>
            <button type="button" onClick={() => void handleSignOut()} title="Sign out" aria-label="Sign out">
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {open && <button type="button" className="sidebar-scrim" aria-label="Close navigation" onClick={() => setOpen(false)} />}

      <div className="app-body">
        <header className="app-topbar">
          <button type="button" className="app-menu-button" aria-label="Open navigation" onClick={() => setOpen(true)}>
            <Menu size={20} />
          </button>
          <div className="app-topbar-title">
            <span>HireSmart workspace</span>
            <strong>{pageTitleFor(location.pathname)}</strong>
          </div>
          <div className="app-topbar-actions">
            <Link className="app-topbar-link" to="/">Job board <ArrowUpRight size={14} /></Link>
            <span className="app-topbar-avatar" title={user?.name}>{initial}</span>
          </div>
        </header>
        {authError && <div className="auth-restore-error" role="status">{authError}</div>}
        <main className="app-main">{children}</main>
        <footer className="app-footer">
          <span>© {new Date().getFullYear()} HireSmart</span>
          <span>Work should take you somewhere.</span>
        </footer>
      </div>
    </div>
  );
}

function RoleRoute({ role, children }: { role: Role; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Frame><div className="page-loading"><span className="spinner" />Checking your account…</div></Frame>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.role !== role && user.role !== "admin") {
    return (
      <Frame>
        <section className="access-panel">
          <span className="eyebrow">Different path, same destination</span>
          <h1>This page is for {role === "seeker" ? "job seekers" : role === "recruiter" ? "recruiters" : role === "hr_manager" ? "HR managers" : "administrators"}.</h1>
          <p>Your account is set up as a {user.role.replace("_", " ")}. Choose a page that fits what you’re here to do.</p>
          <div className="access-actions">
            <Link to="/" className="button button-dark">Browse open roles <ArrowRight size={16} /></Link>
            {user.role === "recruiter" && <Link to="/recruiter" className="button button-outline">Go to hiring desk</Link>}
            {user.role === "hr_manager" && <Link to="/hr" className="button button-outline">Go to people ops</Link>}
            {user.role === "seeker" && <Link to="/applications" className="button button-outline">View applications</Link>}
          </div>
        </section>
      </Frame>
    );
  }
  return <>{children}</>;
}

function JobRow({ job, index = 0 }: { job: Job; index?: number }) {
  const mark = job.companyMark?.trim() || job.company?.trim().charAt(0) || "•";
  const salary = salaryLabel(job);
  return (
    <Link className="job-row" to={`/jobs/${encodeURIComponent(job.id)}`} style={{ animationDelay: `${Math.min(index, 6) * 55}ms` }}>
      <span className="company-mark">{mark.toUpperCase()}</span>
      <span className="job-main">
        <span className="job-title">{job.title}</span>
        <span className="job-company">{job.company}</span>
      </span>
      <span className="job-facts">
        <span><MapPin size={14} />{job.location}</span>
        {job.workMode && <span className="job-mode">{job.workMode}</span>}
      </span>
      <span className="job-meta">
        {salary && <span className="job-salary">{salary}</span>}
        <span className="job-posted">{dateLabel(job.postedAt)}</span>
      </span>
      <span className="job-arrow"><ArrowUpRight size={17} /></span>
    </Link>
  );
}

function JobsPage() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [locationText, setLocationText] = useState(params.get("location") ?? "");
  const [typeFilter, setTypeFilter] = useState(params.get("type") ?? "");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const page = Math.max(1, Number(params.get("page")) || 1);
  const perPage = Math.max(1, Number(params.get("per_page")) || 20);

  const loadJobs = useCallback(async (searchParams = params) => {
    setLoading(true);
    setError("");
    const query = new URLSearchParams();
    for (const key of ["q", "location", "type", "page", "per_page"]) {
      const value = searchParams.get(key);
      if (value) query.set(key, value);
    }
    if (!query.has("page")) query.set("page", "1");
    if (!query.has("per_page")) query.set("per_page", "20");
    try {
      const queryString = query.toString();
      const result = await request<unknown>(`/jobs${queryString ? `?${queryString}` : ""}`);
      setJobs(listFrom<unknown>(result).map(normalizeJob));
    } catch (reason) {
      setError(messageOf(reason));
      setJobs([]);
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    setSearch(params.get("q") ?? "");
    setLocationText(params.get("location") ?? "");
    setTypeFilter(params.get("type") ?? "");
    void loadJobs(params);
  }, [loadJobs, params]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (search.trim()) next.set("q", search.trim());
    if (locationText.trim()) next.set("location", locationText.trim());
    if (typeFilter) next.set("type", typeFilter);
    next.set("page", "1");
    next.set("per_page", "20");
    setParams(next);
  }

  function clearFilters() {
    setSearch("");
    setLocationText("");
    setTypeFilter("");
    setParams({});
  }

  function goToPage(nextPage: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(nextPage));
    next.set("per_page", String(perPage));
    setParams(next);
  }

  return (
    <div className="jobs-page">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><span className="eyebrow-dot" />A more human way to work</span>
          <h1>Your next chapter<br />starts <em>somewhere.</em></h1>
          <p>Find thoughtful teams and work that feels like a good fit — not just another job title.</p>
        </div>
        <div className="hero-side-note">
          <span className="orbit-mark"><Compass size={24} /></span>
          <p>Less scrolling.<br /><strong>More finding your place.</strong></p>
        </div>
        <div className="hero-index"><span>01</span><span className="index-line" /><span>THE SEARCH</span></div>
      </section>

      <section className="search-section" aria-label="Search jobs">
        <form className="search-form" onSubmit={applyFilters}>
          <label className="search-field">
            <Search size={18} />
            <span className="sr-only">Role, skill, or company</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Role, skill, or company" />
          </label>
          <span className="search-divider" />
          <label className="search-field search-location">
            <MapPin size={18} />
            <span className="sr-only">City or region</span>
            <input value={locationText} onChange={(event) => setLocationText(event.target.value)} placeholder="City or region" />
          </label>
          <label className="select-field">
            <SlidersHorizontal size={17} />
            <span className="sr-only">Work arrangement</span>
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              <option value="">Any employment type</option>
              <option value="full-time">Full time</option>
              <option value="part-time">Part time</option>
              <option value="contract">Contract</option>
              <option value="internship">Internship</option>
            </select>
            <ChevronDown size={14} />
          </label>
          <button type="submit" className="button button-lime">Find roles <ArrowRight size={16} /></button>
        </form>
        <div className="search-caption">
          <span>Start with what matters to you.</span>
          <span>No scores. No noise. Just real opportunities.</span>
        </div>
      </section>

      <section className="openings-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">The open door</span>
            <h2>Roles worth a look<span className="lime-period">.</span></h2>
          </div>
          <div className="results-note">
            <span className="live-dot" />
            {loading ? "Finding current roles" : error ? "Roles unavailable" : `${jobs.length} ${jobs.length === 1 ? "role" : "roles"} on this page`}
          </div>
        </div>
        {error && <DisplayError onRetry={() => void loadJobs()}>{error}</DisplayError>}
        {loading ? (
          <div className="job-list" aria-label="Loading roles">
            {[1, 2, 3].map((item) => <div className="job-skeleton" key={item}><span /><div><i /><i /></div><i /><i /></div>)}
          </div>
        ) : !error && jobs.length === 0 ? (
          <EmptyState
            icon={<Search size={22} />}
            title={["q", "location", "type"].some((key) => params.has(key)) ? "Nothing matches just yet." : "The next great role is on its way."}
            body={["q", "location", "type"].some((key) => params.has(key)) ? "Try a broader title or location, or clear a filter to see more possibilities." : "There are no open roles to show right now. Check back soon, or adjust your search."}
            action={["q", "location", "type"].some((key) => params.has(key)) ? <button className="button button-outline" onClick={clearFilters}>Clear filters <X size={15} /></button> : undefined}
          />
        ) : !error ? (
          <>
            <div className="job-list">{jobs.map((job, index) => <JobRow key={job.id} job={job} index={index} />)}</div>
            {(page > 1 || jobs.length >= perPage) && <div className="pagination">
              <button className="button button-outline button-small" disabled={page <= 1} onClick={() => goToPage(page - 1)}><ArrowLeft size={14} />Previous</button>
              <span>Page {page}</span>
              <button className="button button-outline button-small" disabled={jobs.length < perPage} onClick={() => goToPage(page + 1)}>Next<ArrowRight size={14} /></button>
            </div>}
          </>
        ) : null}
      </section>

      <section className="quiet-note" id="how-it-works">
        <div className="quiet-note-icon"><Sparkles size={20} /></div>
        <div>
          <span className="eyebrow">A note on the process</span>
          <p>Good work starts with a real conversation. Explore roles, learn about the team, and apply when it feels right.</p>
        </div>
        <ArrowDownRight className="quiet-arrow" size={27} />
      </section>
    </div>
  );
}

function JobDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [job, setJob] = useState<Job | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [applying, setApplying] = useState(false);
  const [notice, setNotice] = useState("");

  const loadJob = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await request<unknown>(`/jobs/${encodeURIComponent(id)}`);
      const wrapper = result as { job?: unknown };
      setJob(normalizeJob(wrapper?.job ?? result));
    } catch (reason) {
      setError(messageOf(reason));
      setJob(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void loadJob(); }, [loadJob]);

  async function apply() {
    if (!user) {
      navigate("/login", { state: { from: `/jobs/${id}` } });
      return;
    }
    setApplying(true);
    setNotice("");
    try {
      await request(`/jobs/${encodeURIComponent(id)}/apply`, {
        method: "POST",
        body: jsonBody({}),
      });
      setNotice("Your application has been sent. You can follow its progress in My applications.");
    } catch (reason) {
      setNotice(messageOf(reason));
    } finally {
      setApplying(false);
    }
  }

  if (loading) return <div className="page-loading"><span className="spinner" />Loading role…</div>;
  if (error || !job) {
    return (
      <div className="detail-page">
        <Link to="/" className="back-link"><ArrowLeft size={15} />All roles</Link>
        <EmptyState icon={<BriefcaseBusiness size={22} />} title="We couldn’t find that role." body={error || "It may have closed or moved."} action={<Link className="button button-dark" to="/">Browse open roles</Link>} />
      </div>
    );
  }
  const salary = salaryLabel(job);
  return (
    <div className="detail-page">
      <Link to="/" className="back-link"><ArrowLeft size={15} />All roles</Link>
      <div className="detail-layout">
        <article className="detail-content">
          <div className="detail-company-row">
            <span className="company-mark company-mark-large">{job.companyMark || job.company.charAt(0)}</span>
            <div><span className="eyebrow">{job.company}</span><span className="detail-posted">{dateLabel(job.postedAt)}</span></div>
          </div>
          <h1>{job.title}</h1>
          <div className="detail-facts">
            <span><MapPin size={15} />{job.location}</span>
            {job.workMode && <span>{job.workMode}</span>}
            {job.employmentType && <span>{job.employmentType}</span>}
            {salary && <span>{salary}</span>}
          </div>
          <div className="detail-rule" />
          <h2>About the role</h2>
          <div className="job-description">{job.description.split(/\n{2,}/).map((part, index) => <p key={index}>{part}</p>)}</div>
        </article>
        <aside className="apply-panel">
          <span className="apply-kicker">A thoughtful next step</span>
          <h2>Could this be your place?</h2>
          <p>Take a closer look, then send your application when you’re ready.</p>
          {!user || user.role === "seeker" || user.role === "admin" ? (
            <button className="button button-lime button-wide" onClick={() => void apply()} disabled={applying}>
              {applying ? "Sending…" : "Apply for this role"} <ArrowUpRight size={16} />
            </button>
          ) : (
            <p className="apply-note">Sign in with a seeker account to apply.</p>
          )}
          {notice && <p className={`inline-message ${notice.includes("sent") ? "message-success" : "message-error"}`} role="status">{notice}</p>}
          {!user && <p className="apply-note">Already have an account? <Link to="/login">Sign in</Link></p>}
          <div className="apply-panel-footer"><Check size={14} />Your application is shared with this team only.</div>
          <div className="detail-report-tools">
            <ReportForm type="job" targetId={job.id} label="this job" />
            {job.recruiterId && <ReportForm type="user" targetId={job.recruiterId} label="this account" />}
          </div>
        </aside>
      </div>
    </div>
  );
}

function ApplicationsPage() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setApplications(listFrom<unknown>(await request<unknown>("/seeker/applications")).map(normalizeApplication));
    } catch (reason) {
      setError(messageOf(reason));
      setApplications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadApplications(); }, [loadApplications]);

  const summary = useMemo(() => {
    const total = applications.length;
    const active = applications.filter((a) => !["rejected", "hired", "closed", "withdrawn"].includes(a.status.toLowerCase())).length;
    const advanced = applications.filter((a) => ["shortlisted", "hired", "offer", "interview", "interviewing"].includes(a.status.toLowerCase())).length;
    const scores = applications.map((a) => a.screening?.score).filter((n): n is number => typeof n === "number");
    const avg = scores.length ? Math.round(scores.reduce((sum, n) => sum + n, 0) / scores.length) : null;
    return { total, active, advanced, avg };
  }, [applications]);

  return (
    <div className="workspace-page">
      <div className="workspace-heading">
        <div>
          <span className="eyebrow">Your work in progress</span>
          <h1>My applications<span className="lime-period">.</span></h1>
          <p>Keep an eye on the conversations you’ve started.</p>
        </div>
        <Link className="button button-dark" to="/">Explore roles <ArrowRight size={16} /></Link>
      </div>
      <div className="workspace-rule" />
      {!loading && !error && applications.length > 0 && (
        <MetricGrid items={[
          { label: "Applications", value: String(summary.total), hint: "Conversations started", tone: "forest" },
          { label: "In progress", value: String(summary.active), hint: "Still moving forward", tone: "lime" },
          { label: "Advanced", value: String(summary.advanced), hint: "Shortlisted or beyond", tone: "sand" },
          { label: "Avg. match", value: summary.avg != null ? `${summary.avg}%` : "—", hint: "Resume-to-role text match" },
        ]} />
      )}
      {error && <DisplayError onRetry={() => void loadApplications()}>{error}</DisplayError>}
      {loading ? <div className="page-loading"><span className="spinner" />Loading your applications…</div> :
        !error && applications.length === 0 ? (
          <EmptyState
            icon={<FileText size={22} />}
            title="Nothing in motion yet."
            body="When you apply for a role, it will show up here so you can keep track of the next steps."
            action={<Link to="/" className="button button-lime">Find your next role <ArrowRight size={15} /></Link>}
          />
        ) : !error ? (
          <div className="application-list">
            {applications.map((application) => (
              <Link className="application-row" to={`/jobs/${encodeURIComponent(application.job.id)}`} key={application.id}>
                <span className="company-mark">{application.job.companyMark || application.job.company.charAt(0)}</span>
                <span className="application-job">
                  <strong>{application.job.title}</strong>
                  <span>{application.job.company} <i>·</i> {application.job.location}</span>
                  {application.screening && <span className="application-match"><MatchBadge score={application.screening.score} />Resume-to-job match (decision support)</span>}
                </span>
                <span className={`status-tag status-${application.status.toLowerCase().replace(/[^a-z]+/g, "-")}`}>{application.status}</span>
                {application.screening && <span className="application-row-match"><MatchBadge score={application.screening.score} /></span>}
                <span className="application-date">{application.appliedAt ? `Applied ${dateLabel(application.appliedAt).toLowerCase()}` : "Application sent"}</span>
                <ArrowUpRight className="application-arrow" size={16} />
              </Link>
            ))}
          </div>
        ) : null}
    </div>
  );
}

function RecruiterPage() {
  const [jobs, setJobs] = useState<EmployerJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const [editingJob, setEditingJob] = useState<EmployerJob | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setJobs(listFrom<unknown>(await request<unknown>("/recruiter/jobs")).map(normalizeEmployerJob));
    } catch (reason) {
      setError(messageOf(reason));
      setJobs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadJobs(); }, [loadJobs]);

  const summary = useMemo(() => {
    const total = jobs.length;
    const applicants = jobs.reduce((sum, job) => sum + (job.applicationCount ?? 0), 0);
    const active = jobs.filter((job) => !["closed", "inactive", "archived"].includes((job.status ?? "").toLowerCase())).length;
    const best = jobs.reduce((max, job) => Math.max(max, job.applicationCount ?? 0), 0);
    return { total, applicants, active, best };
  }, [jobs]);

  async function deleteRecruiterJob(id: string) {
    if (!window.confirm("Close this role? It will no longer appear in public search.")) return;
    try {
      await request(`/recruiter/jobs/${encodeURIComponent(id)}`, { method: "DELETE" });
      setFormSuccess("The role was closed.");
      await loadJobs();
    } catch (reason) {
      setError(messageOf(reason));
    }
  }

  async function createJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setFormSuccess("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      title: data.get("title"),
      location: data.get("location"),
      employment_type: data.get("employmentType"),
      description: data.get("description"),
    };
    setSaving(true);
    try {
      if (editingJob) {
        await request(`/recruiter/jobs/${encodeURIComponent(editingJob.id)}`, {
          method: "PUT",
          body: jsonBody(payload),
        });
        setFormSuccess("Your role was updated.");
      } else {
        await request("/recruiter/jobs", { method: "POST", body: jsonBody(payload) });
        setFormSuccess("Your role is live.");
      }
      form.reset();
      setFormOpen(false);
      setEditingJob(null);
      await loadJobs();
    } catch (reason) {
      setFormError(messageOf(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="workspace-page employer-page">
      <div className="workspace-heading">
        <div>
          <span className="eyebrow">Your hiring desk</span>
          <h1>Make a good match<span className="lime-period">.</span></h1>
          <p>Thoughtful teams begin with a clear invitation.</p>
        </div>
        <button className="button button-dark" onClick={() => {
          setFormOpen((open) => !open);
          setEditingJob(null);
          setFormError("");
        }}>
          {formOpen ? "Close form" : "Post a role"} {formOpen ? <X size={16} /> : <ArrowUpRight size={16} />}
        </button>
      </div>
      {formSuccess && <div className="notice notice-success" role="status">{formSuccess}</div>}
      {formOpen && (
        <form className="job-form" key={editingJob?.id ?? "new"} onSubmit={(event) => void createJob(event)}>
          <div className="form-heading"><div><span className="eyebrow">{editingJob ? "Update listing" : "New opportunity"}</span><h2>{editingJob ? "Refresh the role details." : "Tell the story of the role."}</h2></div><Building2 size={22} /></div>
          <label>Role title<input name="title" required defaultValue={editingJob?.title} placeholder="e.g. Product Designer" /></label>
          <div className="form-row">
            <label>Location<input name="location" required defaultValue={editingJob?.location} placeholder="City or region" /></label>
            <label>Employment type<select name="employmentType" defaultValue={editingJob?.employmentType ?? "full-time"}><option value="full-time">Full time</option><option value="part-time">Part time</option><option value="contract">Contract</option><option value="internship">Internship</option></select></label>
          </div>
          <label>About this role<textarea name="description" rows={6} required defaultValue={editingJob?.description} placeholder="What will this person do? What makes your team a good place to grow?" /></label>
          {formError && <DisplayError>{formError}</DisplayError>}
          <div className="form-actions"><span>Clear, specific details help people decide if it’s right for them.</span><button className="button button-lime" disabled={saving}>{saving ? "Publishing…" : "Publish role"} <ArrowUpRight size={16} /></button></div>
        </form>
      )}
      <div className="workspace-rule" />
      {!loading && !error && jobs.length > 0 && (
        <MetricGrid items={[
          { label: "Open roles", value: String(summary.active), hint: `${summary.total} total on your desk`, tone: "forest" },
          { label: "Applicants", value: String(summary.applicants), hint: "Across every role", tone: "lime" },
          { label: "Busiest role", value: String(summary.best), hint: "Applications received", tone: "sand" },
        ]} />
      )}
      <div className="table-section-heading"><h2>Your roles</h2><span>{loading ? "Loading" : error ? "Unavailable" : `${jobs.length} total`}</span></div>
      {error && <DisplayError onRetry={() => void loadJobs()}>{error}</DisplayError>}
      {loading ? <div className="page-loading"><span className="spinner" />Loading your roles…</div> :
        !error && jobs.length === 0 ? (
          <EmptyState
            icon={<BriefcaseBusiness size={22} />}
            title="Your next great hire starts with a post."
            body="Create a role to invite thoughtful candidates into a conversation."
            action={<button className="button button-lime" onClick={() => setFormOpen(true)}>Post your first role <ArrowRight size={15} /></button>}
          />
        ) : !error ? (
          <div className="employer-list">
            {jobs.map((job) => (
              <div className="employer-row" key={job.id}>
                <span className="company-mark"><BriefcaseBusiness size={17} /></span>
                <span className="employer-job-title"><strong>{job.title}</strong><span>{job.location}{job.workMode ? ` · ${job.workMode}` : ""}</span></span>
                <span className={`status-tag status-${(job.status ?? "unavailable").toLowerCase().replace(/[^a-z]+/g, "-")}`}>{job.status ?? "Status unavailable"}</span>
                <span className="applicant-count">{job.applicationCount == null ? "—" : `${job.applicationCount} ${job.applicationCount === 1 ? "application" : "applications"}`}</span>
                <span className="employer-actions">
                  <Link to={`/recruiter/jobs/${encodeURIComponent(job.id)}/applicants`} className="employer-view-link">Applicants</Link>
                  <button className="text-action" onClick={() => { setEditingJob(job); setFormOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>
                  <button className="text-action text-danger" onClick={() => void deleteRecruiterJob(job.id)}>Close</button>
                  <Link to={`/jobs/${encodeURIComponent(job.id)}`} className="employer-view-link" aria-label="View listing"><ArrowUpRight size={14} /></Link>
                </span>
              </div>
            ))}
          </div>
        ) : null}
    </div>
  );
}

function SeekerProfilePage() {
  const [profile, setProfile] = useState<SeekerProfile | null>(null);
  const [resumes, setResumes] = useState<ReturnType<typeof normalizeResume>[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [resumeError, setResumeError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setProfileError("");
    setResumeError("");
    const [profileResult, resumeResult] = await Promise.allSettled([
      request<unknown>("/seeker/profile"),
      request<unknown>("/seeker/resumes"),
    ]);
    if (profileResult.status === "fulfilled") setProfile(normalizeProfile(profileResult.value));
    else setProfileError(messageOf(profileResult.reason));
    if (resumeResult.status === "fulfilled") {
      setResumes(listFrom<unknown>(resumeResult.value).map(normalizeResume));
    } else {
      setResumeError(messageOf(resumeResult.reason));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!profile?.hasPhoto) { setPhotoUrl(""); return; }
    let active = true;
    let objectUrl = "";
    void requestBlob("/seeker/profile/photo").then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (active) setPhotoUrl(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => setPhotoUrl(""));
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [profile?.hasPhoto]);

  useEffect(() => { void load(); }, [load]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const years = String(data.get("experienceYears") ?? "").trim();
    setSaving(true);
    setFeedback("");
    setProfileError("");
    try {
      const saved = await request<unknown>("/seeker/profile", {
        method: "PUT",
        body: jsonBody({
          full_name: data.get("name"),
          phone: data.get("phone"),
          location: data.get("location"),
          headline: data.get("headline"),
          education: data.get("education"),
          ...(years ? { years_experience: Number(years) } : {}),
        }),
      });
      setProfile(normalizeProfile(saved));
      setFeedback("Profile saved.");
    } catch (reason) {
      setProfileError(messageOf(reason));
    } finally {
      setSaving(false);
    }
  }

  async function uploadResume(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const form = event.currentTarget;
    const data = new FormData();
    data.append("file", file);
    setUploading(true);
    setResumeError("");
    setFeedback("");
    try {
      const uploaded = normalizeResume(await request<unknown>("/seeker/resumes", { method: "POST", body: data }));
      setFile(null);
      form.reset();
      const refreshed = await request<unknown>("/seeker/resumes");
      setResumes(listFrom<unknown>(refreshed).map(normalizeResume));
      setFeedback(uploaded.atsScore != null ? `Resume uploaded — ATS score ${uploaded.atsScore}%.` : "Resume uploaded.");
    } catch (reason) {
      setResumeError(messageOf(reason));
    } finally {
      setUploading(false);
    }
  }

  async function uploadPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!photoFile) return;
    const data = new FormData();
    data.append("file", photoFile);
    setPhotoBusy(true);
    setProfileError("");
    setFeedback("");
    try {
      await request<unknown>("/seeker/profile/photo", { method: "POST", body: data });
      const saved = normalizeProfile(await request<unknown>("/seeker/profile"));
      setProfile(saved);
      setPhotoFile(null);
      setFeedback("Profile photo updated.");
    } catch (reason) {
      setProfileError(messageOf(reason));
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <div className="workspace-page">
      <div className="workspace-heading">
        <div><span className="eyebrow">Your story, on your terms</span><h1>My profile<span className="lime-period">.</span></h1><p>Keep your details current and share a resume when you’re ready.</p></div>
      </div>
      {loading ? <div className="page-loading"><span className="spinner" />Loading your profile…</div> : (
        <>
          {resumes.length > 0 && <AtsPanel resume={resumes[0]} />}
          <div className="profile-layout">
          <section className="profile-section">
            <div className="table-section-heading"><h2>Profile details</h2></div>
            {profileError && <DisplayError onRetry={() => void load()}>{profileError}</DisplayError>}
            {profile && (
              <>
              <form className="profile-photo-upload" onSubmit={(event) => void uploadPhoto(event)}>
                <div className="profile-photo-preview">{photoUrl ? <img src={photoUrl} alt="Your profile" /> : <span>{profile.name.trim().charAt(0).toUpperCase() || "?"}</span>}</div>
                <div className="profile-photo-copy"><strong>Profile photo</strong><small>JPG, PNG, or WebP · up to 5 MB</small></div>
                <label className="button button-outline button-small profile-photo-choose" htmlFor="profile-photo">Choose image</label>
                <input id="profile-photo" className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)} />
                <button className="button button-dark button-small" disabled={!photoFile || photoBusy}>{photoBusy ? "Uploading…" : "Upload"} <ImagePlus size={14} /></button>
              </form>
              <form className="job-form profile-form" onSubmit={(event) => void saveProfile(event)}>
                <label>Full name<input name="name" required defaultValue={profile.name} /></label>
                <label>Email address<input name="email" type="email" value={profile.email} readOnly /></label>
                <div className="form-row">
                  <label>Phone<input name="phone" defaultValue={profile.phone} /></label>
                  <label>Location<input name="location" defaultValue={profile.location} /></label>
                </div>
                <label>Professional headline<input name="headline" defaultValue={profile.headline} /></label>
                <div className="form-row">
                  <label>Education<input name="education" defaultValue={profile.education} /></label>
                  <label>Years of experience<input name="experienceYears" type="number" min="0" max="80" step="any" defaultValue={profile.experienceYears} /></label>
                </div>
                {feedback && <div className="notice notice-success" role="status">{feedback}</div>}
                <div className="form-actions"><span>Your profile is only used to support your job search.</span><button className="button button-lime" disabled={saving}>{saving ? "Saving…" : "Save profile"} <Check size={15} /></button></div>
              </form>
              </>
            )}
          </section>
          <section className="resume-section">
            <div className="table-section-heading"><h2>Your resumes</h2><span>{resumes.length} uploaded</span></div>
            <p className="section-description">Upload a resume to keep it ready for your applications.</p>
            {resumeError && <DisplayError onRetry={() => void load()}>{resumeError}</DisplayError>}
            <form className="resume-upload" onSubmit={(event) => void uploadResume(event)}>
              <label htmlFor="resume-file">Choose a resume file</label>
              <input id="resume-file" type="file" accept=".pdf,.docx" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
              <button className="button button-dark" disabled={!file || uploading}>{uploading ? "Uploading…" : "Upload resume"} <ArrowUpRight size={15} /></button>
            </form>
            {resumes.length ? (
              <ul className="resume-list">
                {resumes.map((resume) => (
                  <li key={resume.id}>
                    <FileText size={17} />
                    <span><strong>{resume.filename}</strong><small>{resume.createdAt ? dateLabel(resume.createdAt) : "Uploaded"}</small></span>
                    {resume.atsScore != null && <span className="ats-chip" title="Resume ATS score">{resume.atsScore}% ATS</span>}
                  </li>
                ))}
              </ul>
            ) : !resumeError ? <p className="subtle-empty">No resumes uploaded yet.</p> : null}
          </section>
          </div>
        </>
      )}
    </div>
  );
}

function RecommendationsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const payload = await request<unknown>("/seeker/recommendations");
      setJobs(listFrom<unknown>(payload).map((item) => {
        const raw = recordOf(item);
        const job = normalizeJob(raw.job ?? item);
        return {
          ...job,
          matchScore: typeof raw.match === "number" ? raw.match : undefined,
          matchedSkills: Array.isArray(raw.matched_skills) ? raw.matched_skills.map(String) : [],
        };
      }));
    } catch (reason) {
      setError(messageOf(reason));
      setJobs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  return (
    <div className="workspace-page">
      <div className="workspace-heading">
        <div><span className="eyebrow">Based on what you’re looking for</span><h1>For you<span className="lime-period">.</span></h1><p>Explore current openings selected from your profile and preferences.</p></div>
        <Link className="button button-dark" to="/profile">Update profile <ArrowRight size={15} /></Link>
      </div>
      <div className="workspace-rule" />
      {error && <DisplayError onRetry={() => void load()}>{error}</DisplayError>}
      {loading ? <div className="page-loading"><span className="spinner" />Loading recommendations…</div> :
        !error && !jobs.length ? <EmptyState icon={<Sparkles size={22} />} title="No recommendations yet." body="Recommendations will appear here when the service has current roles to suggest. Keep exploring open roles in the meantime." action={<Link className="button button-outline" to="/">Browse all roles <ArrowRight size={15} /></Link>} /> :
          !error ? <div className="job-list">
            {jobs.map((job, index) => (
              <div className="recommendation-row" key={job.id}>
                <JobRow job={job} index={index} />
                {job.matchScore != null && <div className="recommendation-match">
                  <MatchBadge score={job.matchScore} />
                  <span>Resume-to-job text match · decision support only</span>
                  {!!job.matchedSkills?.length && <span>Matched skills: {job.matchedSkills.join(", ")}</span>}
                </div>}
              </div>
            ))}
          </div> : null}
    </div>
  );
}

function ApplicantsPage() {
  const { id = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const [skill, setSkill] = useState(search.get("skill") ?? "");
  const [education, setEducation] = useState(search.get("education") ?? "");
  const [minExperience, setMinExperience] = useState(search.get("min_experience") ?? "");
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [jobTitle, setJobTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const load = useCallback(async (filters = search) => {
    setLoading(true);
    setError("");
    const query = new URLSearchParams();
    for (const key of ["skill", "education", "min_experience"]) {
      const value = filters.get(key);
      if (value) query.set(key, value);
    }
    const suffix = query.toString();
    try {
      const result = await request<unknown>(`/recruiter/jobs/${encodeURIComponent(id)}/applicants${suffix ? `?${suffix}` : ""}`);
      setJobTitle(String(recordOf(recordOf(result).job).title ?? ""));
      setApplicants(listFrom<unknown>(result).map(normalizeApplicant));
    } catch (reason) {
      setApplicants([]);
      setError(messageOf(reason));
    } finally {
      setLoading(false);
    }
  }, [id, search]);

  useEffect(() => {
    setSkill(search.get("skill") ?? "");
    setEducation(search.get("education") ?? "");
    setMinExperience(search.get("min_experience") ?? "");
    void load(search);
  }, [load, search]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (skill.trim()) next.set("skill", skill.trim());
    if (education.trim()) next.set("education", education.trim());
    if (minExperience) next.set("min_experience", minExperience);
    setSearch(next);
  }

  async function updateStatus(event: FormEvent<HTMLFormElement>, applicant: Applicant) {
    event.preventDefault();
    const status = String(new FormData(event.currentTarget).get("status") ?? "").trim();
    if (!status) return;
    setActionError("");
    setActionMessage("");
    try {
      await request(`/recruiter/applications/${encodeURIComponent(applicant.id)}/status`, {
        method: "PATCH",
        body: jsonBody({ status }),
      });
      setActionMessage(`Status updated for ${applicant.candidateName}.`);
      setApplicants((current) => current.map((item) => item.id === applicant.id ? { ...item, status } : item));
    } catch (reason) {
      setActionError(messageOf(reason));
    }
  }

  async function downloadResume(applicant: Applicant) {
    if (!applicant.resumeId) return;
    setActionError("");
    try {
      const blob = await requestBlob(`/recruiter/resumes/${encodeURIComponent(applicant.resumeId)}/download`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `resume-${applicant.resumeId}`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setActionError(messageOf(reason));
    }
  }

  return (
    <div className="workspace-page">
      <Link to="/recruiter" className="back-link"><ArrowLeft size={15} />Hiring desk</Link>
      <div className="workspace-heading applicants-heading">
        <div><span className="eyebrow">A closer look at your applicants</span><h1>People, not profiles<span className="lime-period">.</span></h1><p>{jobTitle ? `Applicants for ${jobTitle}. Review each application and move the conversation forward.` : "Review applications and move each conversation forward."}</p></div>
      </div>
      <form className="applicant-filters" onSubmit={applyFilters}>
        <label>Skill<input value={skill} onChange={(event) => setSkill(event.target.value)} placeholder="e.g. Research" /></label>
        <label>Education<input value={education} onChange={(event) => setEducation(event.target.value)} placeholder="e.g. Computer science" /></label>
        <label>Minimum experience (years)<input type="number" min="0" max="80" step="any" value={minExperience} onChange={(event) => setMinExperience(event.target.value)} placeholder="Any" /></label>
        <button className="button button-dark">Filter applicants <SlidersHorizontal size={15} /></button>
      </form>
      {actionError && <DisplayError>{actionError}</DisplayError>}
      {actionMessage && <div className="notice notice-success" role="status">{actionMessage}</div>}
      {error && <DisplayError onRetry={() => void load()}>{error}</DisplayError>}
      {loading ? <div className="page-loading"><span className="spinner" />Loading applicants…</div> :
        !error && !applicants.length ? <EmptyState icon={<FileText size={22} />} title="No applicants to show." body="Applications for this role will appear here. You can adjust the filters to broaden your view." /> :
          !error ? <div className="applicant-list">{applicants.map((applicant) => (
            <article className="applicant-row" key={applicant.id}>
              <span className="company-mark">{applicant.candidateName.charAt(0).toUpperCase()}</span>
              <div className="applicant-main">
                <strong>{applicant.candidateName}</strong>
                <span>{jobTitle || "Application"}{applicant.appliedAt ? ` · Applied ${dateLabel(applicant.appliedAt).toLowerCase()}` : ""}</span>
                {applicant.screening && <span className="applicant-match"><MatchBadge score={applicant.screening.score} />{applicant.screening.recommendation} · resume/job text match</span>}
                {applicant.skills?.length ? <small>{applicant.skills.join(" · ")}</small> : null}
                {applicant.screening?.missingSkills.length ? <small>Missing listed skills: {applicant.screening.missingSkills.join(" · ")}</small> : null}
                {(applicant.education || applicant.experienceYears != null) && <small>{[applicant.education, applicant.experienceYears != null ? `${applicant.experienceYears} years’ experience` : null].filter(Boolean).join(" · ")}</small>}
              </div>
              <div className="applicant-actions">
                {applicant.userId && <ReportForm type="user" targetId={applicant.userId} label="this applicant" />}
                {applicant.resumeId && <button className="button button-outline button-small" onClick={() => void downloadResume(applicant)}><FileText size={14} />Resume</button>}
                <form key={`${applicant.id}:${applicant.status}`} onSubmit={(event) => void updateStatus(event, applicant)}>
                  <select aria-label={`Status for ${applicant.candidateName}`} name="status" defaultValue={applicant.status}>
                    {!["reviewing", "shortlisted", "rejected"].includes(applicant.status.toLowerCase()) && <option value={applicant.status}>{applicant.status}</option>}
                    <option value="reviewing">Reviewing</option>
                    <option value="shortlisted">Shortlisted</option>
                    <option value="rejected">Rejected</option>
                  </select>
                  <button className="text-action">Update status</button>
                </form>
              </div>
            </article>
          ))}</div> : null}
    </div>
  );
}

type AdminEntity = Record<string, unknown> & { id: string };

function adminEntity(value: unknown): AdminEntity {
  const raw = recordOf(value);
  return { ...raw, id: String(raw.id ?? raw.user_id ?? raw.job_id ?? raw.application_id ?? "") };
}

function AdminCharts({
  counts,
  statuses,
}: {
  counts: Array<[string, number]>;
  statuses: Array<[string, number]>;
}) {
  const countsCanvas = useRef<HTMLCanvasElement>(null);
  const statusesCanvas = useRef<HTMLCanvasElement>(null);
  const charts = useRef<ChartInstance[]>([]);
  const chartColors = ["#1c4a3a", "#b9d94f", "#7fa88f", "#c99a5b", "#5f7d95", "#b7745f"];

  useEffect(() => {
    charts.current.forEach((chart) => chart.destroy());
    charts.current = [];
    if (counts.length && countsCanvas.current) {
      charts.current.push(new Chart(countsCanvas.current, {
        type: "bar",
        data: {
          labels: counts.map(([key]) => key.replaceAll("_", " ")),
          datasets: [{
            label: "Current count",
            data: counts.map(([, value]) => value),
            backgroundColor: counts.map((_, index) => chartColors[index % chartColors.length]),
            borderRadius: 8,
            borderSkipped: false,
            maxBarThickness: 44,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (context) => ` ${context.parsed.y?.toLocaleString() ?? "—"}` } },
          },
          scales: {
            x: { ticks: { color: "#5c6b63", maxRotation: 0, autoSkip: false, font: { size: 11, family: "DM Sans" } }, grid: { display: false }, border: { display: false } },
            y: { beginAtZero: true, ticks: { color: "#7d8a83", precision: 0, font: { size: 11, family: "DM Sans" } }, grid: { color: "rgba(28, 74, 58, .09)" }, border: { display: false } },
          },
        },
      }));
    }
    if (statuses.length && statusesCanvas.current) {
      charts.current.push(new Chart(statusesCanvas.current, {
        type: "doughnut",
        data: {
          labels: statuses.map(([key]) => key),
          datasets: [{
            label: "Applications by status",
            data: statuses.map(([, value]) => value),
            backgroundColor: statuses.map((_, index) => chartColors[index % chartColors.length]),
            borderColor: "#fffdf8",
            borderWidth: 4,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "68%",
          plugins: {
            legend: { position: "bottom", labels: { color: "#5c6b63", padding: 16, usePointStyle: true, pointStyle: "circle", font: { size: 11, family: "DM Sans" } } },
            tooltip: { callbacks: { label: (context) => ` ${context.label}: ${Number(context.raw).toLocaleString()}` } },
          },
        },
      }));
    }
    return () => {
      charts.current.forEach((chart) => chart.destroy());
      charts.current = [];
    };
  }, [counts, statuses]);

  return (
    <div className="row g-4 admin-chart-grid" aria-label="Charts of live admin overview data">
      <div className="col-12 col-lg-7">
        <section className="admin-chart-panel" aria-labelledby="admin-count-chart-title">
          <h3 id="admin-count-chart-title">Platform counts</h3>
          {counts.length ? <>
            <p className="chart-description">Values returned by the admin overview endpoint.</p>
            <div className="chart-canvas-wrap"><canvas ref={countsCanvas} role="img" aria-label={`Bar chart of platform counts: ${counts.map(([key, value]) => `${key.replaceAll("_", " ")} ${value}`).join(", ")}`} /></div>
            <div className="chart-data-table">
              <table>
                <caption>Platform count values from the API</caption>
                <thead><tr><th scope="col">Metric</th><th scope="col">Count</th></tr></thead>
                <tbody>{counts.map(([key, value]) => <tr key={key}><th scope="row">{key.replaceAll("_", " ")}</th><td>{value.toLocaleString()}</td></tr>)}</tbody>
              </table>
            </div>
          </> : <p className="subtle-empty">No numeric platform counts returned by the API.</p>}
        </section>
      </div>
      <div className="col-12 col-lg-5">
        <section className="admin-chart-panel" aria-labelledby="admin-status-chart-title">
          <h3 id="admin-status-chart-title">Applications by status</h3>
          {statuses.length ? <>
            <p className="chart-description">Distribution based on current application statuses.</p>
            <div className="chart-canvas-wrap chart-doughnut-wrap"><canvas ref={statusesCanvas} role="img" aria-label={`Doughnut chart of application statuses: ${statuses.map(([key, value]) => `${key} ${value}`).join(", ")}`} /></div>
            <div className="chart-data-table">
              <table>
                <caption>Application status values from the API</caption>
                <thead><tr><th scope="col">Status</th><th scope="col">Count</th></tr></thead>
                <tbody>{statuses.map(([key, value]) => <tr key={key}><th scope="row">{key}</th><td>{value.toLocaleString()}</td></tr>)}</tbody>
              </table>
            </div>
          </> : <p className="subtle-empty">No application status counts returned by the API.</p>}
        </section>
      </div>
    </div>
  );
}

function AdminPage() {
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [users, setUsers] = useState<AdminEntity[]>([]);
  const [jobs, setJobs] = useState<AdminEntity[]>([]);
  const [applications, setApplications] = useState<AdminEntity[]>([]);
  const [reports, setReports] = useState<PlatformReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [updating, setUpdating] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const endpoints = [
      request<unknown>("/admin/overview"),
      request<unknown>("/admin/users"),
      request<unknown>("/admin/jobs"),
      request<unknown>("/admin/applications"),
      request<unknown>("/admin/reports"),
    ];
    const [overviewResult, usersResult, jobsResult, applicationsResult, reportsResult] = await Promise.allSettled(endpoints);
    const nextErrors: Record<string, string> = {};
    if (overviewResult.status === "fulfilled") {
      const value = recordOf(overviewResult.value);
      setOverview(recordOf(value.overview ?? value.data ?? value));
    } else nextErrors.overview = messageOf(overviewResult.reason);
    if (usersResult.status === "fulfilled") setUsers(listFrom<unknown>(usersResult.value).map(adminEntity));
    else nextErrors.users = messageOf(usersResult.reason);
    if (jobsResult.status === "fulfilled") setJobs(listFrom<unknown>(jobsResult.value).map(adminEntity));
    else nextErrors.jobs = messageOf(jobsResult.reason);
    if (applicationsResult.status === "fulfilled") setApplications(listFrom<unknown>(applicationsResult.value).map(adminEntity));
    else nextErrors.applications = messageOf(applicationsResult.reason);
    if (reportsResult.status === "fulfilled") setReports(listFrom<unknown>(reportsResult.value).map(normalizeReport));
    else nextErrors.reports = messageOf(reportsResult.reason);
    setErrors(nextErrors);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function setActive(kind: "users" | "jobs", entity: AdminEntity) {
    const isActive = entity.is_active;
    if (typeof isActive !== "boolean") return;
    const key = `${kind}:${entity.id}`;
    setUpdating(key);
    setErrors((current) => ({ ...current, action: "" }));
    try {
      await request(`/admin/${kind}/${encodeURIComponent(entity.id)}/status`, {
        method: "PATCH",
        body: jsonBody({ is_active: !isActive }),
      });
      const update = (items: AdminEntity[]) => items.map((item) => item.id === entity.id ? { ...item, is_active: !isActive } : item);
      if (kind === "users") setUsers(update);
      else setJobs(update);
    } catch (reason) {
      setErrors((current) => ({ ...current, action: messageOf(reason) }));
    } finally {
      setUpdating("");
    }
  }

  async function updateReport(report: PlatformReport, status: "reviewed" | "dismissed") {
    setUpdating(`report:${report.id}`);
    setErrors((current) => ({ ...current, reportAction: "" }));
    try {
      await request(`/admin/reports/${encodeURIComponent(report.id)}`, {
        method: "PATCH",
        body: jsonBody({ status }),
      });
      setReports((current) => current.map((item) => item.id === report.id ? { ...item, status } : item));
    } catch (reason) {
      setErrors((current) => ({ ...current, reportAction: messageOf(reason) }));
    } finally {
      setUpdating("");
    }
  }

  function section(title: string, labelKey: string, items: AdminEntity[], errorKey: string, kind?: "users" | "jobs") {
    return (
      <section className="admin-section">
        <div className="table-section-heading"><h2>{title}</h2><span>{errors[errorKey] ? "Unavailable" : `${items.length} shown`}</span></div>
        {errors[errorKey] ? <DisplayError onRetry={() => void load()}>{errors[errorKey]}</DisplayError> : items.length ? (
          <div className="admin-list">{items.map((item) => {
            const label = String(item[labelKey] ?? item.display_name ?? item.name ?? item.title ?? item.email ?? item.id);
            const active = item.is_active;
            return <div className="admin-row" key={item.id}>
              <span><strong>{label}</strong><small>{String(item.email ?? item.role ?? item.job_title ?? item.company_name ?? item.status ?? "")}</small></span>
              {typeof active === "boolean" && <span className={`status-tag ${active ? "status-open" : "status-closed"}`}>{active ? "Active" : "Inactive"}</span>}
              {kind && typeof active === "boolean" && <button className="text-action" disabled={updating === `${kind}:${item.id}`} onClick={() => void setActive(kind, item)}>{updating === `${kind}:${item.id}` ? "Saving…" : active ? "Deactivate" : "Activate"}</button>}
            </div>;
          })}</div>
        ) : <p className="subtle-empty">No records returned.</p>}
      </section>
    );
  }

  const countData = recordOf(overview?.counts);
  const statusData = recordOf(overview?.applications_by_status);
  const counts = useMemo(() => Object.entries(countData).filter((entry): entry is [string, number] =>
    typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0,
  ), [overview]);
  const statuses = useMemo(() => Object.entries(statusData).filter((entry): entry is [string, number] =>
    typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0,
  ), [overview]);
  return (
    <div className="workspace-page admin-page">
      <div className="workspace-heading"><div><span className="eyebrow">Platform oversight</span><h1>Admin overview<span className="lime-period">.</span></h1><p>Current platform records and account controls.</p></div></div>
      {loading ? <div className="page-loading"><span className="spinner" />Loading platform data…</div> : (
        <>
          {errors.overview ? <DisplayError onRetry={() => void load()}>{errors.overview}</DisplayError> :
            <section className="admin-overview"><div className="table-section-heading"><h2>Overview</h2><span>Live platform data</span></div>
              {counts.length > 0 && (
                <MetricGrid items={counts.slice(0, 6).map(([key, value], index) => ({
                  label: key.replaceAll("_", " ").replace(/\b\w/g, (char) => char.toUpperCase()),
                  value: value.toLocaleString(),
                  hint: "Current platform total",
                  tone: index % 3 === 0 ? "forest" as const : index % 3 === 1 ? "lime" as const : "sand" as const,
                }))} />
              )}
              <AdminCharts counts={counts} statuses={statuses} />
            </section>}
          {errors.action && <DisplayError>{errors.action}</DisplayError>}
          {errors.reportAction && <DisplayError>{errors.reportAction}</DisplayError>}
          <div className="admin-columns">
            {section("Users", "name", users, "users", "users")}
            {section("Jobs", "title", jobs, "jobs", "jobs")}
          </div>
          {section("Applications", "candidate_name", applications, "applications")}
          <section className="admin-section reports-section">
            <div className="table-section-heading"><h2>Platform reports</h2><span>{errors.reports ? "Unavailable" : `${reports.length} shown`}</span></div>
            {errors.reports ? <DisplayError onRetry={() => void load()}>{errors.reports}</DisplayError> :
              reports.length ? <div className="admin-list">{reports.map((report) => (
                <article className="admin-report-row" key={report.id}>
                  <div className="admin-report-details">
                    <strong>{report.targetType} report <span className="report-target">· {report.targetId}</span></strong>
                    <p>{report.reason}</p>
                    <small>{report.createdAt ? dateLabel(report.createdAt) : "Date unavailable"} · <span className={`status-tag status-${report.status}`}>{report.status}</span></small>
                  </div>
                  {report.status !== "reviewed" && report.status !== "dismissed" && <div className="report-admin-actions">
                    <button className="text-action" disabled={updating === `report:${report.id}`} onClick={() => void updateReport(report, "reviewed")}>{updating === `report:${report.id}` ? "Saving…" : "Mark reviewed"}</button>
                    <button className="text-action text-danger" disabled={updating === `report:${report.id}`} onClick={() => void updateReport(report, "dismissed")}>Dismiss</button>
                  </div>}
                </article>
              ))}</div> : <p className="subtle-empty">No reports returned.</p>}
          </section>
        </>
      )}
    </div>
  );
}

type AssistantMessage = { id: string; role: "user" | "assistant"; text: string };

function AssistantPage() {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [tips, setTips] = useState<string[]>([]);
  const [ats, setAts] = useState<{ score: number; label: string } | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const started = useRef(false);

  const ask = useCallback(async (message: string) => {
    setLoading(true);
    setError("");
    if (message.trim()) {
      setMessages((current) => [...current, { id: `u-${Date.now()}`, role: "user", text: message.trim() }]);
    }
    try {
      const raw = recordOf(await request<unknown>("/seeker/assistant", { method: "POST", body: jsonBody({ message }) }));
      setMessages((current) => [...current, { id: `a-${Date.now()}`, role: "assistant", text: textOf(raw.reply) || "I’m here — ask me about your resume, skills, or matching jobs." }]);
      setSuggestions(Array.isArray(raw.suggestions) ? raw.suggestions.map(String) : []);
      setTips(Array.isArray(raw.tips) ? raw.tips.map(String) : []);
      const atsRaw = recordOf(raw.ats);
      setAts(typeof atsRaw.score === "number" ? { score: atsRaw.score, label: textOf(atsRaw.label) } : null);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void ask("");
  }, [ask]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim() || loading) return;
    const message = input;
    setInput("");
    void ask(message);
  }

  return (
    <div className="workspace-page assistant-page">
      <div className="workspace-heading">
        <div>
          <span className="eyebrow">A steady second opinion</span>
          <h1>Career assistant<span className="lime-period">.</span></h1>
          <p>Practical next steps from your profile, resume score, and job matches.</p>
        </div>
        {ats && <div className="assistant-ats"><strong>{ats.score}%</strong><span>Resume ATS · {ats.label}</span></div>}
      </div>
      <div className="assistant-layout">
        <section className="assistant-chat" aria-label="Career assistant conversation">
          <div className="assistant-messages">
            {messages.map((message) => (
              <div key={message.id} className={`assistant-bubble assistant-${message.role}`}>
                <p>{message.text}</p>
              </div>
            ))}
            {loading && <div className="assistant-bubble assistant-assistant assistant-typing"><span className="spinner" />Thinking…</div>}
          </div>
          {error && <DisplayError onRetry={() => void ask("")}>{error}</DisplayError>}
          {!!suggestions.length && (
            <div className="assistant-suggestions">
              {suggestions.map((suggestion) => (
                <button key={suggestion} type="button" className="assistant-chip" disabled={loading} onClick={() => void ask(suggestion)}>{suggestion}</button>
              ))}
            </div>
          )}
          <form className="assistant-input" onSubmit={submit}>
            <input value={input} onChange={(event) => setInput(event.target.value)} maxLength={500} placeholder="Ask about your resume, skills, or interviews…" aria-label="Message the career assistant" />
            <button className="button button-lime button-small" disabled={loading || !input.trim()}>Send <ArrowRight size={14} /></button>
          </form>
        </section>
        <aside className="assistant-side">
          <section className="assistant-tips">
            <div className="table-section-heading"><h2>Why this advice</h2></div>
            {tips.length ? <ul>{tips.map((tip) => <li key={tip}><Sparkles size={13} />{tip}</li>)}</ul> : <p className="subtle-empty">Upload a resume to unlock personalised tips.</p>}
          </section>
          <p className="assistant-disclaimer"><CircleHelp size={13} /> Rule-based guidance from your own data. It never makes hiring decisions.</p>
        </aside>
      </div>
    </div>
  );
}

function HrPage() {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [teams, setTeams] = useState<HrTeam[]>([]);
  const [recruiters, setRecruiters] = useState<HrRecruiter[]>([]);
  const [shortlisted, setShortlisted] = useState<HrCandidate[]>([]);
  const [interviews, setInterviews] = useState<HrInterview[]>([]);
  const [performance, setPerformance] = useState<HrPerformance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const [overviewResult, teamsResult, recruitersResult, shortResult, interviewsResult, performanceResult] = await Promise.allSettled([
      request<unknown>("/hr/overview"),
      request<unknown>("/hr/teams"),
      request<unknown>("/hr/recruiters"),
      request<unknown>("/hr/shortlisted"),
      request<unknown>("/hr/interviews"),
      request<unknown>("/hr/performance"),
    ]);
    if (overviewResult.status === "fulfilled") {
      const raw = recordOf(recordOf(overviewResult.value).counts);
      setCounts(Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, numberValue(value)])));
    }
    if (teamsResult.status === "fulfilled") setTeams(listFrom<unknown>(teamsResult.value).map(parseTeam));
    if (recruitersResult.status === "fulfilled") {
      setRecruiters(listFrom<unknown>(recruitersResult.value).map((entry) => {
        const raw = recordOf(entry);
        return {
          id: textOf(raw.id),
          email: textOf(raw.email),
          company: textOf(raw.company),
          jobs: numberValue(raw.jobs),
          teams: Array.isArray(raw.teams) ? raw.teams.map((team) => textOf(recordOf(team).name)) : [],
        };
      }));
    }
    if (shortResult.status === "fulfilled") setShortlisted(listFrom<unknown>(shortResult.value).map(parseCandidate));
    if (interviewsResult.status === "fulfilled") setInterviews(listFrom<unknown>(interviewsResult.value).map(parseInterview).filter((item): item is HrInterview => item !== null));
    if (performanceResult.status === "fulfilled") {
      setPerformance(listFrom<unknown>(performanceResult.value).map((entry) => {
        const raw = recordOf(entry);
        return {
          recruiterId: textOf(raw.recruiter_id),
          email: textOf(raw.email),
          company: textOf(raw.company),
          jobs: numberValue(raw.jobs),
          applications: numberValue(raw.applications),
          shortlisted: numberValue(raw.shortlisted),
          hires: numberValue(raw.hires),
          interviews: numberValue(raw.interviews),
        };
      }));
    }
    const failed = [overviewResult, teamsResult, recruitersResult, shortResult, interviewsResult, performanceResult].find((result) => result.status === "rejected");
    if (failed && failed.status === "rejected") setError(messageOf(failed.reason));
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function run(key: string, action: () => Promise<unknown>, success: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await action();
      await load();
      setNotice(success);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy("");
    }
  }

  function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (!name) return;
    void run("team", async () => {
      await request("/hr/teams", { method: "POST", body: jsonBody({ name }) });
      form.reset();
    }, "Team created.");
  }

  function assignRecruiter(event: FormEvent<HTMLFormElement>, teamId: string) {
    event.preventDefault();
    const recruiterId = String(new FormData(event.currentTarget).get("recruiterId") ?? "");
    if (!recruiterId) return;
    void run(`assign:${teamId}`, () => request(`/hr/teams/${encodeURIComponent(teamId)}/recruiters`, {
      method: "POST",
      body: jsonBody({ recruiter_id: recruiterId }),
    }), "Recruiter assigned.");
  }

  function decide(candidateId: string, decision: "approved" | "rejected") {
    void run(`decide:${candidateId}`, () => request(`/hr/applications/${encodeURIComponent(candidateId)}/decision`, {
      method: "PATCH",
      body: jsonBody({ decision }),
    }), decision === "approved" ? "Hiring approved." : "Candidate rejected.");
  }

  function scheduleInterview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      application_id: data.get("application_id"),
      scheduled_at: data.get("scheduled_at"),
      mode: data.get("mode"),
      location: data.get("location"),
      notes: data.get("notes"),
    };
    void run("interview", async () => {
      await request("/hr/interviews", { method: "POST", body: jsonBody(payload) });
      form.reset();
    }, "Interview scheduled.");
  }

  function setInterviewStatus(interviewId: string, status: string) {
    void run(`interview-status:${interviewId}`, () => request(`/hr/interviews/${encodeURIComponent(interviewId)}`, {
      method: "PATCH",
      body: jsonBody({ status }),
    }), `Interview marked ${status}.`);
  }

  const statCards = [
    ["teams", "Teams"],
    ["recruiters", "Recruiters"],
    ["open_jobs", "Open jobs"],
    ["shortlisted", "Shortlisted"],
    ["interviews", "Interviews"],
    ["hires", "Hires approved"],
  ];

  return (
    <div className="workspace-page hr-page">
      <div className="workspace-heading">
        <div>
          <span className="eyebrow">People operations</span>
          <h1>HR manager desk<span className="lime-period">.</span></h1>
          <p>Build teams, review shortlists, approve hires, and schedule interviews.</p>
        </div>
        <button className="button button-outline button-small" onClick={() => void load()} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
      </div>
      {error && <DisplayError onRetry={() => void load()}>{error}</DisplayError>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}

      <div className="hr-stats">
        {statCards.map(([key, label]) => (
          <div className="hr-stat" key={key}><strong>{counts[key] ?? 0}</strong><span>{label}</span></div>
        ))}
      </div>

      {loading ? <div className="page-loading"><span className="spinner" />Loading your teams…</div> : (
        <div className="hr-grid">
          <section className="hr-panel">
            <div className="table-section-heading"><h2>Recruitment teams</h2><span>{teams.length}</span></div>
            <form className="hr-inline-form" onSubmit={createTeam}>
              <input name="name" placeholder="Team name" maxLength={160} required />
              <button className="button button-dark button-small" disabled={busy === "team"}>Create team</button>
            </form>
            {teams.length ? teams.map((team) => (
              <div className="hr-team" key={team.id}>
                <div className="hr-team-head">
                  <strong>{team.name}</strong>
                  <button className="text-action text-danger" disabled={busy === `team:${team.id}`} onClick={() => void run(`team:${team.id}`, () => request(`/hr/teams/${encodeURIComponent(team.id)}`, { method: "DELETE" }), "Team deleted.")}>Delete</button>
                </div>
                <div className="hr-team-members">
                  {team.members.length ? team.members.map((member) => (
                    <span className="hr-chip" key={member.id}>
                      {member.email}
                      <button type="button" aria-label={`Remove ${member.email}`} disabled={busy === `unassign:${member.id}`} onClick={() => void run(`unassign:${member.id}`, () => request(`/hr/teams/${encodeURIComponent(team.id)}/recruiters/${encodeURIComponent(member.recruiterId)}`, { method: "DELETE" }), "Recruiter removed.")}>×</button>
                    </span>
                  )) : <small>No recruiters assigned yet.</small>}
                </div>
                <form className="hr-assign" onSubmit={(event) => assignRecruiter(event, team.id)}>
                  <select name="recruiterId" defaultValue="" required>
                    <option value="" disabled>Assign a recruiter…</option>
                    {recruiters.filter((recruiter) => !team.members.some((member) => member.recruiterId === recruiter.id)).map((recruiter) => (
                      <option key={recruiter.id} value={recruiter.id}>{recruiter.email}{recruiter.company ? ` — ${recruiter.company}` : ""}</option>
                    ))}
                  </select>
                  <button className="button button-outline button-small" disabled={busy === `assign:${team.id}`}>Assign</button>
                </form>
              </div>
            )) : <p className="subtle-empty">Create a team to group and assign recruiters.</p>}
          </section>

          <section className="hr-panel">
            <div className="table-section-heading"><h2>Shortlisted candidates</h2><span>{shortlisted.length}</span></div>
            {shortlisted.length ? shortlisted.map((candidate) => (
              <article className="hr-candidate" key={candidate.id}>
                <div className="hr-candidate-main">
                  <strong>{candidate.candidate}</strong>
                  <small>{candidate.email}</small>
                  <span>{candidate.job} · {candidate.company}</span>
                  <div className="hr-candidate-tags">
                    <span className={`status-tag status-${candidate.status.toLowerCase().replace(/[^a-z]+/g, "-")}`}>{candidate.status}</span>
                    {candidate.score != null && <MatchBadge score={candidate.score} />}
                  </div>
                </div>
                <div className="hr-candidate-side">
                  {candidate.decision ? (
                    <span className={`hr-decision hr-decision-${candidate.decision}`}>{candidate.decision}</span>
                  ) : (
                    <div className="hr-actions">
                      <button className="button button-lime button-small" disabled={busy === `decide:${candidate.id}`} onClick={() => decide(candidate.id, "approved")}>Approve</button>
                      <button className="button button-outline button-small" disabled={busy === `decide:${candidate.id}`} onClick={() => decide(candidate.id, "rejected")}>Reject</button>
                    </div>
                  )}
                  {candidate.interview && <small>Interview {dateLabel(candidate.interview.scheduledAt).toLowerCase()} · {candidate.interview.mode} · {candidate.interview.status}</small>}
                </div>
              </article>
            )) : <p className="subtle-empty">Shortlisted candidates will appear here once recruiters shortlist them.</p>}
          </section>

          <section className="hr-panel">
            <div className="table-section-heading"><h2>Schedule an interview</h2></div>
            <form className="hr-schedule" onSubmit={scheduleInterview}>
              <label>Candidate
                <select name="application_id" required defaultValue="">
                  <option value="" disabled>Choose a shortlisted candidate…</option>
                  {shortlisted.filter((candidate) => !candidate.decision).map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>{candidate.candidate} — {candidate.job}</option>
                  ))}
                </select>
              </label>
              <label>Date & time<input type="datetime-local" name="scheduled_at" required /></label>
              <label>Mode
                <select name="mode" defaultValue="Video call">
                  <option>Video call</option>
                  <option>Phone</option>
                  <option>On-site</option>
                </select>
              </label>
              <label>Location / link<input name="location" maxLength={300} placeholder="Meeting link or address" /></label>
              <label>Notes<input name="notes" maxLength={1000} placeholder="Panel, topics, prep" /></label>
              <button className="button button-lime button-small" disabled={busy === "interview"}>Schedule interview</button>
            </form>
          </section>

          <section className="hr-panel">
            <div className="table-section-heading"><h2>Interviews</h2><span>{interviews.length}</span></div>
            {interviews.length ? interviews.map((interview) => (
              <div className="hr-interview" key={interview.id}>
                <div>
                  <strong>{interview.candidate}</strong>
                  <span>{interview.job}</span>
                  <small>{new Date(interview.scheduledAt).toLocaleString()} · {interview.mode}{interview.location ? ` · ${interview.location}` : ""}</small>
                </div>
                <div className="hr-interview-side">
                  <span className={`status-tag status-${interview.status === "scheduled" ? "open" : interview.status === "completed" ? "shortlisted" : "closed"}`}>{interview.status}</span>
                  {interview.status === "scheduled" && <div className="hr-actions">
                    <button className="text-action" disabled={busy === `interview-status:${interview.id}`} onClick={() => setInterviewStatus(interview.id, "completed")}>Complete</button>
                    <button className="text-action text-danger" disabled={busy === `interview-status:${interview.id}`} onClick={() => setInterviewStatus(interview.id, "cancelled")}>Cancel</button>
                  </div>}
                </div>
              </div>
            )) : <p className="subtle-empty">No interviews scheduled yet.</p>}
          </section>

          <section className="hr-panel hr-panel-wide">
            <div className="table-section-heading"><h2>Recruitment performance</h2><span>{performance.length} recruiters</span></div>
            {performance.length ? (
              <div className="hr-table-wrap">
                <table className="hr-table">
                  <thead><tr><th scope="col">Recruiter</th><th scope="col">Jobs</th><th scope="col">Applications</th><th scope="col">Shortlisted</th><th scope="col">Interviews</th><th scope="col">Hires</th></tr></thead>
                  <tbody>{performance.map((row) => (
                    <tr key={row.recruiterId}>
                      <th scope="row">{row.email}<small>{row.company}</small></th>
                      <td>{row.jobs}</td><td>{row.applications}</td><td>{row.shortlisted}</td><td>{row.interviews}</td><td>{row.hires}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="subtle-empty">Assign recruiters to see their performance.</p>}
          </section>
        </div>
      )}
    </div>
  );
}

function AuthPage({ mode }: { mode: "login" | "register" }) {
  const isRegister = mode === "register";
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? (isRegister ? "/" : "/");
  const [role, setRole] = useState<Role>("seeker");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    setLoading(true);
    try {
      if (isRegister) await signUp(String(data.get("name") ?? ""), email, password, role);
      else await signIn(email, password);
      navigate(from, { replace: true });
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-aside">
        <span className="auth-aside-label"><Compass size={15} /> THE HIRESMART APPROACH</span>
        <div className="auth-aside-quote">
          <span className="quote-mark">“</span>
          <h2>Work should move you <em>forward.</em></h2>
          <p>Make room for work that feels like you.</p>
        </div>
        <span className="auth-aside-foot">A little more human, by design.</span>
        <span className="auth-orbit auth-orbit-one" />
        <span className="auth-orbit auth-orbit-two" />
      </div>
      <div className="auth-main">
        <Link to="/" className="back-link auth-back"><ArrowLeft size={15} />Back to roles</Link>
        <div className="auth-form-wrap">
          <span className="eyebrow">{isRegister ? "A new direction" : "Good to see you again"}</span>
          <h1>{isRegister ? "Find your place." : "Welcome back."}</h1>
          <p className="auth-intro">{isRegister ? "Create an account to find your next chapter." : "Sign in to pick up where you left off."}</p>
          {error && <DisplayError>{error}</DisplayError>}
          <form onSubmit={(event) => void submit(event)} className="auth-form">
            {isRegister && (
              <>
                <fieldset className="role-picker">
                  <legend>I’m here to…</legend>
                  <button type="button" className={role === "seeker" ? "role-option selected" : "role-option"} onClick={() => setRole("seeker")}>
                    <span><Search size={17} /></span><strong>Find a role</strong><small>Explore your next move</small>
                  </button>
                  <button type="button" className={role === "recruiter" ? "role-option selected" : "role-option"} onClick={() => setRole("recruiter")}>
                    <span><Building2 size={17} /></span><strong>Build a team</strong><small>Meet thoughtful people</small>
                  </button>
                  <button type="button" className={role === "hr_manager" ? "role-option selected" : "role-option"} onClick={() => setRole("hr_manager")}>
                    <span><BriefcaseBusiness size={17} /></span><strong>Lead hiring</strong><small>Teams & approvals</small>
                  </button>
                </fieldset>
                <label>{role === "seeker" ? "Full name" : "Company name"}<input name="name" autoComplete={role === "seeker" ? "name" : undefined} required placeholder={role === "seeker" ? "What should we call you?" : "Your organization"} /></label>
              </>
            )}
            <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></label>
            <label>Password
              <span className="password-wrap">
                <input name="password" type={showPassword ? "text" : "password"} autoComplete={isRegister ? "new-password" : "current-password"} minLength={isRegister ? 10 : undefined} required placeholder={isRegister ? "At least 10 characters" : "Your password"} />
                <button type="button" className="password-toggle" onClick={() => setShowPassword((show) => !show)}>{showPassword ? "Hide" : "Show"}</button>
              </span>
            </label>
            <button className="button button-lime button-wide auth-submit" disabled={loading}>
              {loading ? (isRegister ? "Creating account…" : "Signing in…") : isRegister ? "Create your account" : "Sign in"} <ArrowRight size={16} />
            </button>
          </form>
          <p className="auth-switch">
            {isRegister ? "Already have an account?" : "New to HireSmart?"}{" "}
            <Link to={isRegister ? "/login" : "/register"}>{isRegister ? "Sign in" : "Create an account"}</Link>
          </p>
          <p className="auth-privacy"><CircleHelp size={13} /> Your details stay between you and the teams you choose.</p>
        </div>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="not-found">
      <span className="eyebrow">A small detour</span>
      <h1>We can’t find that page<span className="lime-period">.</span></h1>
      <p>The address may have changed, but your next step is still out there.</p>
      <Link className="button button-dark" to="/">Back to open roles <ArrowRight size={16} /></Link>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [location.pathname]);
  return (
    <Routes>
      <Route path="/" element={<Frame><JobsPage /></Frame>} />
      <Route path="/jobs/:id" element={<Frame><JobDetailPage /></Frame>} />
      <Route path="/login" element={<Frame><AuthPage mode="login" /></Frame>} />
      <Route path="/register" element={<Frame><AuthPage mode="register" /></Frame>} />
      <Route path="/applications" element={<RoleRoute role="seeker"><WorkspaceFrame><ApplicationsPage /></WorkspaceFrame></RoleRoute>} />
      <Route path="/profile" element={<RoleRoute role="seeker"><WorkspaceFrame><SeekerProfilePage /></WorkspaceFrame></RoleRoute>} />
      <Route path="/recommendations" element={<RoleRoute role="seeker"><WorkspaceFrame><RecommendationsPage /></WorkspaceFrame></RoleRoute>} />
      <Route path="/assistant" element={<RoleRoute role="seeker"><WorkspaceFrame><AssistantPage /></WorkspaceFrame></RoleRoute>} />
      <Route path="/hr" element={<RoleRoute role="hr_manager"><WorkspaceFrame><HrPage /></WorkspaceFrame></RoleRoute>} />
      <Route path="/recruiter" element={<RoleRoute role="recruiter"><WorkspaceFrame><RecruiterPage /></WorkspaceFrame></RoleRoute>} />
      <Route path="/recruiter/jobs/:id/applicants" element={<RoleRoute role="recruiter"><WorkspaceFrame><ApplicantsPage /></WorkspaceFrame></RoleRoute>} />
      <Route path="/admin" element={<RoleRoute role="admin"><WorkspaceFrame><AdminPage /></WorkspaceFrame></RoleRoute>} />
      <Route path="*" element={<Frame><NotFound /></Frame>} />
    </Routes>
  );
}
