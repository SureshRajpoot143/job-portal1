# HireSmart — Job Portal & Resume Screening

HireSmart is a full-stack capstone project for job discovery, applications, and recruiter workflows. It uses a React/Bootstrap frontend, a Flask REST API, PostgreSQL persistence, JWT authentication, PDF/DOCX text extraction, and an explainable TF-IDF/skill-overlap matching baseline.

> **Human review is required.** A match score summarizes text and listed-skill overlap only. It is not a measure of candidate quality and must not make or replace hiring decisions. Recruiters should review every application and use consistent, job-related criteria.

## What is implemented

- **Job seekers:** account registration/login, editable profile, PDF/DOCX upload and parsing, extracted contact/education/skills/experience, job search, applications/status tracking, resume-based recommendations.
- **Recruiters:** company registration, job posting/editing/closing, applicant ranking and filters, matched/missing skills and suggestions, candidate resume download, shortlist/reject/reviewing actions.
- **HR managers:** recruitment teams, recruiter assignment, shortlist review, hiring approvals, interview scheduling, and per-recruiter performance tracking.
- **Administrators:** platform totals, user/job management, account deactivation and application monitoring. Admins are provisioned by an operator and cannot self-register.
- **Career assistant (seekers):** a transparent, rule-based assistant that turns the profile, resume ATS report, and recommended jobs into practical next steps. It makes suggestions only — never hiring decisions.
- **Security:** password hashing, expiring JWTs, role checks, SQLAlchemy parameterized queries, upload size/type/signature checks, UUID-generated stored filenames, recruiter-owned job checks, and applicant-resume authorization.
- **Database:** PostgreSQL schema in [`database/schema.sql`](./database/schema.sql), with relationship constraints and query indexes.
- **NLP:** pdfplumber and python-docx extraction; a transparent skill vocabulary; TF-IDF vectorization/cosine similarity combined with required-skill coverage; personalized resume-writing suggestions. The implementation is a practical baseline, not a trained hiring model.

## Project layout

```text
backend/
  app/
    routes/       Authentication, public jobs, seeker, recruiter, admin APIs
    services/     Resume extraction and match scoring
    utils/        Role authorization and request validation
    models.py     SQLAlchemy entities and relationships
  config.py       Environment-driven database, JWT, upload, and CORS settings
  create_admin.py Operator-only admin provisioning
  requirements.txt
  run.py          Flask application entry point
database/schema.sql
examples/         Fictional sample resume and job description
frontend/         React/Vite client
```

## Prerequisites

- Python 3.10+
- Node.js 20+ and npm
- PostgreSQL 14+

## Install and run

### 1. Create a database and configure secrets

From the project root:

```bash
createdb job_portal
cp .env.example .env
```

Edit `.env`. Set distinct, random values for `SECRET_KEY` and `JWT_SECRET_KEY` (for example, generate each with `openssl rand -hex 32`). Update `DATABASE_URL` for your PostgreSQL user. Keep `.env` private; it is ignored by git.

`AUTO_CREATE_TABLES=true` is convenient for local development. For explicit schema setup instead, set it to `false` and run:

```bash
psql 'postgresql://postgres:postgres@localhost:5432/job_portal' -f database/schema.sql
```

Replace the example `psql` connection string with your local PostgreSQL connection (psql accepts `postgresql://`; the SQLAlchemy URL in `.env` uses the `+psycopg` driver suffix). The SQLAlchemy models can also create the tables in development; use a migration system such as Alembic before evolving a deployed schema.

### 2. Install and start the API

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python run.py
```

The API listens on `http://127.0.0.1:5000`. Check `GET /api/health` for database connectivity. Uploaded files are stored under `backend/uploads/` by default; configure a private persistent volume for deployment.

### 3. Provision the first administrator

With the backend virtual environment active and database initialized:

```bash
export ADMIN_EMAIL=admin@example.com
export ADMIN_PASSWORD='use-a-unique-password-of-at-least-14-characters'
python create_admin.py
unset ADMIN_PASSWORD
```

This command refuses to overwrite an existing account. Do not use a shared or sample password.

### 4. Install and start the frontend

In another terminal:

```bash
cd frontend
npm install
npm run dev
```

The Vite development server runs on `http://localhost:5173` and proxies `/api` to the local backend. The production build defaults to the HireSmart Render API; if deploying to different hosts, set `VITE_API_BASE_URL` in the frontend hosting provider's build environment to the backend's public URL ending in `/api`, then rebuild and redeploy. The project-root `.env` configures the backend; Vite does not read it when building the frontend.

## API overview

JSON errors use `{ "error": "..." }`. Protected endpoints require `Authorization: Bearer <access_token>`. Tokens expire after the configured `JWT_ACCESS_TOKEN_MINUTES` (60 by default). File upload uses `multipart/form-data` field `file`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Register as `seeker` or `recruiter` |
| POST | `/api/auth/login` | Public | Authenticate and receive an access token |
| GET | `/api/auth/me` | Authenticated | Get the current account |
| GET | `/api/jobs?q=&location=&type=` | Public | Search active jobs |
| GET | `/api/jobs/<job_id>` | Public | View an active job |
| POST | `/api/jobs/<job_id>/apply` | Seeker | Apply with optional `resume_id` and `cover_letter` |
| POST | `/api/jobs/<job_id>/report` | Seeker/recruiter | Report a job for administrator review |
| GET/PUT | `/api/seeker/profile` | Seeker | Read or update profile |
| GET/POST | `/api/seeker/resumes` | Seeker | List or upload a PDF/DOCX resume |
| GET | `/api/seeker/resumes/<id>/download` | Resume owner | Download own resume |
| GET | `/api/seeker/applications` | Seeker | Track applications and available screening details |
| GET | `/api/seeker/recommendations` | Seeker | Rank active jobs using the latest resume |
| GET/POST | `/api/recruiter/jobs` | Recruiter | List or publish recruiter-owned jobs |
| PUT/DELETE | `/api/recruiter/jobs/<id>` | Job owner | Edit or close a job (DELETE is a soft close) |
| GET | `/api/recruiter/jobs/<id>/applicants` | Job owner | Rank/filter applicants with decision-support fields |
| PATCH | `/api/recruiter/applications/<id>/status` | Job owner | Set `reviewing`, `shortlisted`, or `rejected` |
| GET | `/api/recruiter/resumes/<id>/download` | Related recruiter | Download a resume only for an applicant to their job |
| POST | `/api/seeker/assistant` | Seeker | Career-assistant reply from profile, ATS report, and matches |
| GET | `/api/hr/overview` | HR manager | Team, recruiter, job, shortlist, interview, and hire counts |
| GET/POST | `/api/hr/teams` | HR manager | List or create recruitment teams |
| DELETE | `/api/hr/teams/<id>` | Team owner | Delete a recruitment team |
| GET | `/api/hr/recruiters` | HR manager | Recruiters with assignment and job counts |
| POST/DELETE | `/api/hr/teams/<id>/recruiters[/<recruiter_id>]` | Team owner | Assign or remove a recruiter |
| GET | `/api/hr/shortlisted` | HR manager | Shortlisted candidates with ATS scores and decisions |
| PATCH | `/api/hr/applications/<id>/decision` | HR manager | Approve or reject a hiring decision |
| GET/POST | `/api/hr/interviews` | HR manager | List or schedule interviews |
| PATCH | `/api/hr/interviews/<id>` | HR manager | Mark an interview scheduled, completed, or cancelled |
| GET | `/api/hr/performance` | HR manager | Per-recruiter recruitment metrics |
| GET | `/api/admin/overview` | Admin | Platform counts and application status totals |
| GET | `/api/admin/users`, `/api/admin/jobs`, `/api/admin/applications` | Admin | Review platform records |
| GET | `/api/admin/reports` | Admin | Review reported jobs/accounts |
| PATCH | `/api/admin/reports/<id>` | Admin | Mark a report `reviewed` or `dismissed` |
| POST | `/api/reports/users/<id>` | Seeker/recruiter | Report a non-admin account |
| PATCH | `/api/admin/users/<id>/status` | Admin | Activate/deactivate an account |
| PATCH | `/api/admin/jobs/<id>/status` | Admin | Activate/deactivate a job |

Job search supports `page` (1-based) and `per_page` (max 50). Applicant filters include `skill`, `education`, and `min_experience`. Responses include `decision_support_note`/algorithm details where scores appear.

## Resume score interpretation

For each application with an uploaded resume, the API calculates:

```text
score = 65% TF-IDF cosine similarity + 35% required-skill coverage
```

The score is bounded to 0–100 and is rounded to one decimal place. If no required skills can be identified, the skill component falls back to the text similarity. Skills are detected with a deliberately small, inspectable vocabulary in `backend/app/services/resume_parser.py`; expand and test it for your domain. The recommender uses the same scoring function and does not invent a score when a seeker has not uploaded a resume.

The parser extracts email, phone, likely name, skill terms, education lines, certification/project sections, and explicitly stated experience durations. It does not claim to reliably infer every resume section. Scanned/image-only PDFs need OCR, which is not included.

## Examples

See [`examples/sample_resume.md`](./examples/sample_resume.md) and [`examples/sample_job_description.md`](./examples/sample_job_description.md). They contain fictional, non-personal test content. To exercise upload parsing, save the sample resume as PDF or DOCX first.

## Test

Backend tests use an isolated in-memory SQLite database:

```bash
cd backend
source .venv/bin/activate
pytest
```

Frontend checks/build are documented by the frontend scripts:

```bash
cd frontend
npm run build
```

## Production deployment checklist

- Set strong separate signing keys, production PostgreSQL credentials, and restrictive `CORS_ORIGINS`. `AUTO_CREATE_TABLES` defaults to `true` to initialize a fresh database; after the first successful initialization, set it to `false` and use migrations for future schema changes.
- For a separately hosted frontend, set `VITE_API_BASE_URL` in the frontend build environment to the backend origin plus `/api`, and redeploy the frontend after changing it. Set the backend's `CORS_ORIGINS` to include the frontend's public origin.
- Run behind HTTPS and a production WSGI server (for example gunicorn); do not use Flask's development server in production.
- Use a private, persistent object store or volume for resumes, malware scanning, retention/deletion policy, backups, and access auditing.
- Add database migrations, email verification/password reset, rate limits, CSRF protections if moving to cookies, monitoring, log redaction, and operational backups.
- Review legal basis, consent, accessibility, and bias impact before processing candidate data. Do not use the score as an automated hiring decision.
