CREATE TABLE users (
    id VARCHAR(36) PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('seeker', 'recruiter', 'admin')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_users_role ON users(role);

CREATE TABLE job_seekers (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name VARCHAR(200) NOT NULL DEFAULT '',
    phone VARCHAR(40),
    location VARCHAR(160),
    headline VARCHAR(240),
    years_experience DOUBLE PRECISION NOT NULL DEFAULT 0,
    education VARCHAR(300)
);

CREATE TABLE recruiters (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    company_name VARCHAR(200) NOT NULL DEFAULT '',
    company_website VARCHAR(300)
);

CREATE TABLE jobs (
    id VARCHAR(36) PRIMARY KEY,
    recruiter_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    company VARCHAR(200) NOT NULL,
    location VARCHAR(160) NOT NULL,
    employment_type VARCHAR(40) NOT NULL DEFAULT 'Full-time',
    description TEXT NOT NULL,
    requirements TEXT NOT NULL DEFAULT '',
    experience_years DOUBLE PRECISION NOT NULL DEFAULT 0,
    salary_min INTEGER,
    salary_max INTEGER,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_jobs_recruiter_id ON jobs(recruiter_id);
CREATE INDEX ix_jobs_title ON jobs(title);
CREATE INDEX ix_jobs_is_active ON jobs(is_active);
CREATE INDEX ix_jobs_created_at ON jobs(created_at);

CREATE TABLE resumes (
    id VARCHAR(36) PRIMARY KEY,
    seeker_id VARCHAR(36) NOT NULL REFERENCES job_seekers(id) ON DELETE CASCADE,
    original_filename VARCHAR(255) NOT NULL,
    stored_filename VARCHAR(255) NOT NULL UNIQUE,
    extracted_text TEXT NOT NULL,
    parsed_data JSON NOT NULL DEFAULT '{}'::json,
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_resumes_seeker_id ON resumes(seeker_id);

CREATE TABLE applications (
    id VARCHAR(36) PRIMARY KEY,
    job_id VARCHAR(36) NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    seeker_id VARCHAR(36) NOT NULL REFERENCES job_seekers(id) ON DELETE CASCADE,
    resume_id VARCHAR(36) REFERENCES resumes(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'submitted',
    cover_letter TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_application_job_seeker UNIQUE(job_id, seeker_id)
);
CREATE INDEX ix_applications_job_id ON applications(job_id);
CREATE INDEX ix_applications_seeker_id ON applications(seeker_id);
CREATE INDEX ix_applications_status ON applications(status);

CREATE TABLE extracted_skills (
    id VARCHAR(36) PRIMARY KEY,
    resume_id VARCHAR(36) NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    CONSTRAINT uq_resume_skill UNIQUE(resume_id, name)
);
CREATE INDEX ix_extracted_skills_resume_id ON extracted_skills(resume_id);
CREATE INDEX ix_extracted_skills_name ON extracted_skills(name);

CREATE TABLE job_skills (
    id VARCHAR(36) PRIMARY KEY,
    job_id VARCHAR(36) NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    required BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_job_skill UNIQUE(job_id, name)
);
CREATE INDEX ix_job_skills_job_id ON job_skills(job_id);
CREATE INDEX ix_job_skills_name ON job_skills(name);

CREATE TABLE screening_results (
    id VARCHAR(36) PRIMARY KEY,
    application_id VARCHAR(36) NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
    score DOUBLE PRECISION NOT NULL,
    matched_skills JSON NOT NULL DEFAULT '[]'::json,
    missing_skills JSON NOT NULL DEFAULT '[]'::json,
    suggestions JSON NOT NULL DEFAULT '[]'::json,
    recommendation VARCHAR(40) NOT NULL,
    algorithm VARCHAR(80) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE notifications (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message VARCHAR(500) NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_notifications_user_id ON notifications(user_id);

CREATE TABLE platform_reports (
    id VARCHAR(36) PRIMARY KEY,
    reporter_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id VARCHAR(36) REFERENCES jobs(id) ON DELETE CASCADE,
    reported_user_id VARCHAR(36) REFERENCES users(id) ON DELETE CASCADE,
    reason VARCHAR(2000) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_report_single_target CHECK (
        (job_id IS NOT NULL AND reported_user_id IS NULL) OR
        (job_id IS NULL AND reported_user_id IS NOT NULL)
    )
);
CREATE INDEX ix_platform_reports_reporter_id ON platform_reports(reporter_id);
CREATE INDEX ix_platform_reports_job_id ON platform_reports(job_id);
CREATE INDEX ix_platform_reports_reported_user_id ON platform_reports(reported_user_id);
CREATE INDEX ix_platform_reports_status ON platform_reports(status);

CREATE TABLE hr_managers (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name VARCHAR(200) NOT NULL DEFAULT '',
    company_name VARCHAR(200) NOT NULL DEFAULT ''
);

CREATE TABLE recruitment_teams (
    id VARCHAR(36) PRIMARY KEY,
    hr_manager_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(160) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_recruitment_teams_hr_manager_id ON recruitment_teams(hr_manager_id);

CREATE TABLE team_members (
    id VARCHAR(36) PRIMARY KEY,
    team_id VARCHAR(36) NOT NULL REFERENCES recruitment_teams(id) ON DELETE CASCADE,
    recruiter_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_team_recruiter UNIQUE (team_id, recruiter_id)
);
CREATE INDEX ix_team_members_team_id ON team_members(team_id);
CREATE INDEX ix_team_members_recruiter_id ON team_members(recruiter_id);

CREATE TABLE interviews (
    id VARCHAR(36) PRIMARY KEY,
    application_id VARCHAR(36) NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    scheduled_by VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scheduled_at TIMESTAMPTZ NOT NULL,
    mode VARCHAR(40) NOT NULL DEFAULT 'Video call',
    location VARCHAR(300),
    notes VARCHAR(1000),
    status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_interviews_application_id ON interviews(application_id);
CREATE INDEX ix_interviews_status ON interviews(status);

CREATE TABLE hiring_decisions (
    id VARCHAR(36) PRIMARY KEY,
    application_id VARCHAR(36) NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
    decided_by VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    decision VARCHAR(20) NOT NULL,
    note VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
