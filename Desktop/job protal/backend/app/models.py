from datetime import datetime, timezone
from uuid import uuid4

from .extensions import db


def new_id():
    return str(uuid4())


def utcnow():
    return datetime.now(timezone.utc)


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, index=True)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    seeker = db.relationship("JobSeeker", back_populates="user", uselist=False, cascade="all, delete-orphan")
    recruiter = db.relationship("Recruiter", back_populates="user", uselist=False, cascade="all, delete-orphan")
    hr_manager = db.relationship("HrManager", back_populates="user", uselist=False, cascade="all, delete-orphan")


class JobSeeker(db.Model):
    __tablename__ = "job_seekers"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    full_name = db.Column(db.String(200), nullable=False, default="")
    phone = db.Column(db.String(40))
    location = db.Column(db.String(160))
    headline = db.Column(db.String(240))
    years_experience = db.Column(db.Float, nullable=False, default=0)
    education = db.Column(db.String(300))

    user = db.relationship("User", back_populates="seeker")
    resumes = db.relationship("Resume", back_populates="seeker", cascade="all, delete-orphan")


class Recruiter(db.Model):
    __tablename__ = "recruiters"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    company_name = db.Column(db.String(200), nullable=False, default="")
    company_website = db.Column(db.String(300))
    user = db.relationship("User", back_populates="recruiter")


class HrManager(db.Model):
    __tablename__ = "hr_managers"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    full_name = db.Column(db.String(200), nullable=False, default="")
    company_name = db.Column(db.String(200), nullable=False, default="")

    user = db.relationship("User", back_populates="hr_manager")
    teams = db.relationship(
        "RecruitmentTeam",
        back_populates="hr_manager",
        cascade="all, delete-orphan",
        primaryjoin="HrManager.user_id == foreign(RecruitmentTeam.hr_manager_id)",
    )


class RecruitmentTeam(db.Model):
    __tablename__ = "recruitment_teams"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    hr_manager_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = db.Column(db.String(160), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    hr_manager = db.relationship(
        "HrManager",
        back_populates="teams",
        primaryjoin="foreign(RecruitmentTeam.hr_manager_id) == HrManager.user_id",
    )
    members = db.relationship("TeamMember", back_populates="team", cascade="all, delete-orphan")


class TeamMember(db.Model):
    __tablename__ = "team_members"
    __table_args__ = (db.UniqueConstraint("team_id", "recruiter_id", name="uq_team_recruiter"),)

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    team_id = db.Column(db.String(36), db.ForeignKey("recruitment_teams.id", ondelete="CASCADE"), nullable=False, index=True)
    recruiter_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    team = db.relationship("RecruitmentTeam", back_populates="members")
    recruiter = db.relationship("User")


class Interview(db.Model):
    __tablename__ = "interviews"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    application_id = db.Column(db.String(36), db.ForeignKey("applications.id", ondelete="CASCADE"), nullable=False, index=True)
    scheduled_by = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    scheduled_at = db.Column(db.DateTime(timezone=True), nullable=False)
    mode = db.Column(db.String(40), nullable=False, default="Video call")
    location = db.Column(db.String(300))
    notes = db.Column(db.String(1000))
    status = db.Column(db.String(20), nullable=False, default="scheduled", index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    application = db.relationship("Application", back_populates="interviews")


class HiringDecision(db.Model):
    __tablename__ = "hiring_decisions"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    application_id = db.Column(db.String(36), db.ForeignKey("applications.id", ondelete="CASCADE"), unique=True, nullable=False)
    decided_by = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    decision = db.Column(db.String(20), nullable=False)
    note = db.Column(db.String(1000))
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    application = db.relationship("Application", back_populates="decision")


class Job(db.Model):
    __tablename__ = "jobs"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    recruiter_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = db.Column(db.String(200), nullable=False, index=True)
    company = db.Column(db.String(200), nullable=False)
    location = db.Column(db.String(160), nullable=False)
    employment_type = db.Column(db.String(40), nullable=False, default="Full-time")
    description = db.Column(db.Text, nullable=False)
    requirements = db.Column(db.Text, nullable=False, default="")
    experience_years = db.Column(db.Float, nullable=False, default=0)
    salary_min = db.Column(db.Integer)
    salary_max = db.Column(db.Integer)
    is_active = db.Column(db.Boolean, nullable=False, default=True, index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)

    skills = db.relationship("JobSkill", back_populates="job", cascade="all, delete-orphan")


class Resume(db.Model):
    __tablename__ = "resumes"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    seeker_id = db.Column(db.String(36), db.ForeignKey("job_seekers.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = db.Column(db.String(255), nullable=False)
    stored_filename = db.Column(db.String(255), nullable=False, unique=True)
    extracted_text = db.Column(db.Text, nullable=False)
    parsed_data = db.Column(db.JSON, nullable=False, default=dict)
    is_primary = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    seeker = db.relationship("JobSeeker", back_populates="resumes")
    skills = db.relationship("ExtractedSkill", back_populates="resume", cascade="all, delete-orphan")


class Application(db.Model):
    __tablename__ = "applications"
    __table_args__ = (db.UniqueConstraint("job_id", "seeker_id", name="uq_application_job_seeker"),)

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    job_id = db.Column(db.String(36), db.ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    seeker_id = db.Column(db.String(36), db.ForeignKey("job_seekers.id", ondelete="CASCADE"), nullable=False, index=True)
    resume_id = db.Column(db.String(36), db.ForeignKey("resumes.id", ondelete="SET NULL"))
    status = db.Column(db.String(20), nullable=False, default="submitted", index=True)
    cover_letter = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    job = db.relationship("Job")
    seeker = db.relationship("JobSeeker")
    resume = db.relationship("Resume")
    screening = db.relationship("ScreeningResult", back_populates="application", uselist=False, cascade="all, delete-orphan")
    interviews = db.relationship("Interview", back_populates="application", cascade="all, delete-orphan")
    decision = db.relationship("HiringDecision", back_populates="application", uselist=False, cascade="all, delete-orphan")


class ExtractedSkill(db.Model):
    __tablename__ = "extracted_skills"
    __table_args__ = (db.UniqueConstraint("resume_id", "name", name="uq_resume_skill"),)

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    resume_id = db.Column(db.String(36), db.ForeignKey("resumes.id", ondelete="CASCADE"), nullable=False, index=True)
    name = db.Column(db.String(100), nullable=False, index=True)
    confidence = db.Column(db.Float, nullable=False, default=1.0)
    resume = db.relationship("Resume", back_populates="skills")


class JobSkill(db.Model):
    __tablename__ = "job_skills"
    __table_args__ = (db.UniqueConstraint("job_id", "name", name="uq_job_skill"),)

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    job_id = db.Column(db.String(36), db.ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    name = db.Column(db.String(100), nullable=False, index=True)
    required = db.Column(db.Boolean, nullable=False, default=True)
    job = db.relationship("Job", back_populates="skills")


class ScreeningResult(db.Model):
    __tablename__ = "screening_results"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    application_id = db.Column(db.String(36), db.ForeignKey("applications.id", ondelete="CASCADE"), unique=True, nullable=False)
    score = db.Column(db.Float, nullable=False)
    matched_skills = db.Column(db.JSON, nullable=False, default=list)
    missing_skills = db.Column(db.JSON, nullable=False, default=list)
    suggestions = db.Column(db.JSON, nullable=False, default=list)
    recommendation = db.Column(db.String(40), nullable=False)
    algorithm = db.Column(db.String(80), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    application = db.relationship("Application", back_populates="screening")


class Notification(db.Model):
    __tablename__ = "notifications"

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    message = db.Column(db.String(500), nullable=False)
    is_read = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)


class PlatformReport(db.Model):
    __tablename__ = "platform_reports"
    __table_args__ = (
        db.CheckConstraint(
            "(job_id IS NOT NULL AND reported_user_id IS NULL) OR "
            "(job_id IS NULL AND reported_user_id IS NOT NULL)",
            name="ck_report_single_target",
        ),
    )

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    reporter_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    job_id = db.Column(db.String(36), db.ForeignKey("jobs.id", ondelete="CASCADE"), index=True)
    reported_user_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), index=True)
    reason = db.Column(db.String(2000), nullable=False)
    status = db.Column(db.String(20), nullable=False, default="open", index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
