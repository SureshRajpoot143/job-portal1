from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import selectinload
from flask_jwt_extended import get_jwt_identity, jwt_required

from ..extensions import db
from ..models import Application, Job, JobSeeker, JobSkill, PlatformReport, Resume
from ..services.screening import job_skills_from_text, screen_resume
from ..utils.auth import roles_required
from ..utils.validation import clean_text, json_object


jobs_bp = Blueprint("jobs", __name__)


@jobs_bp.get("")
def list_jobs():
    query = select(Job).where(Job.is_active.is_(True)).options(selectinload(Job.skills)).order_by(Job.created_at.desc())
    search = request.args.get("q", "").strip()
    location = request.args.get("location", "").strip()
    employment_type = request.args.get("type", "").strip()
    if search:
        pattern = f"%{search}%"
        query = query.where(or_(Job.title.ilike(pattern), Job.company.ilike(pattern), Job.description.ilike(pattern)))
    if location:
        query = query.where(Job.location.ilike(f"%{location}%"))
    if employment_type:
        query = query.where(Job.employment_type == employment_type)
    page, per_page = _pagination()
    jobs = db.session.scalars(query.offset((page - 1) * per_page).limit(per_page)).all()
    return jsonify({"items": [_job_payload(job) for job in jobs], "page": page, "per_page": per_page})


@jobs_bp.get("/<job_id>")
def get_job(job_id):
    job = db.session.scalar(select(Job).where(Job.id == job_id).options(selectinload(Job.skills)))
    if not job or not job.is_active:
        return jsonify({"error": "Job not found."}), 404
    return jsonify({"job": _job_payload(job)})


@jobs_bp.post("/<job_id>/report")
@roles_required("seeker", "recruiter")
def report_job(job_id):
    job = db.session.get(Job, job_id)
    if not job:
        return jsonify({"error": "Job not found."}), 404
    data = json_object()
    if data is None or not isinstance(data.get("reason"), str) or not data["reason"].strip():
        return jsonify({"error": "A reason is required to submit a report."}), 400
    reason = data["reason"].strip()
    if len(reason) > 2000:
        return jsonify({"error": "Report reason must be 2,000 characters or fewer."}), 400
    report = PlatformReport(reporter_id=get_jwt_identity(), job_id=job.id, reason=reason)
    db.session.add(report)
    db.session.commit()
    return jsonify({"id": report.id, "status": report.status}), 201


@jobs_bp.post("/<job_id>/apply")
@roles_required("seeker")
def apply(job_id):
    job = db.session.scalar(select(Job).where(Job.id == job_id, Job.is_active.is_(True)).options(selectinload(Job.skills)))
    if not job:
        return jsonify({"error": "Job not found."}), 404
    user_id = get_jwt_identity()
    seeker = db.session.scalar(select(JobSeeker).where(JobSeeker.user_id == user_id))
    if not seeker:
        return jsonify({"error": "Complete your seeker profile before applying."}), 400
    data = json_object() or {}
    cover_letter = data.get("cover_letter", "")
    if not isinstance(cover_letter, str) or len(cover_letter) > 5000:
        return jsonify({"error": "Cover letter must be 5,000 characters or fewer."}), 400
    if db.session.scalar(select(Application).where(Application.job_id == job.id, Application.seeker_id == seeker.id)):
        return jsonify({"error": "You have already applied for this job."}), 409
    resume = None
    resume_id = data.get("resume_id")
    if resume_id:
        resume = db.session.scalar(select(Resume).where(Resume.id == resume_id, Resume.seeker_id == seeker.id))
        if not resume:
            return jsonify({"error": "The selected resume is not available in your account."}), 400
    else:
        resume = db.session.scalar(
            select(Resume).where(Resume.seeker_id == seeker.id).order_by(Resume.created_at.desc())
        )
    application = Application(job=job, seeker=seeker, resume=resume, cover_letter=cover_letter.strip())
    if resume:
        result = screen_resume(resume.extracted_text, f"{job.description}\n{job.requirements}", [s.name for s in job.skills])
        from ..models import ScreeningResult
        application.screening = ScreeningResult(**result)
    db.session.add(application)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "You have already applied for this job."}), 409
    except SQLAlchemyError:
        db.session.rollback()
        current_app.logger.exception("Unable to persist job application")
        return jsonify({"error": "Unable to submit application. Please try again."}), 500
    return jsonify({"application": _application_payload(application)}), 201


def _job_payload(job):
    return {
        "id": job.id,
        "title": job.title,
        "company": job.company,
        "location": job.location,
        "employment_type": job.employment_type,
        "description": job.description,
        "requirements": job.requirements,
        "experience_years": job.experience_years,
        "salary_min": job.salary_min,
        "salary_max": job.salary_max,
        "created_at": job.created_at.isoformat(),
        "skills": [skill.name for skill in job.skills],
    }


def _application_payload(application):
    screening = application.screening
    return {
        "id": application.id,
        "status": application.status,
        "created_at": application.created_at.isoformat(),
        "job": _job_payload(application.job),
        "screening": {
            "score": screening.score,
            "matched_skills": screening.matched_skills,
            "missing_skills": screening.missing_skills,
            "recommendation": screening.recommendation,
            "algorithm": screening.algorithm,
        } if screening else None,
    }


def _pagination():
    try:
        page = max(1, int(request.args.get("page", 1)))
        per_page = min(50, max(1, int(request.args.get("per_page", 20))))
    except ValueError:
        return 1, 20
    return page, per_page
