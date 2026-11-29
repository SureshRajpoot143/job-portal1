from flask import Blueprint, current_app, jsonify, request, send_file
from flask_jwt_extended import get_jwt_identity
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from pathlib import Path

from ..extensions import db
from ..models import Application, Job, JobSeeker, JobSkill, Notification, Recruiter, Resume, User
from ..services.screening import job_skills_from_text
from ..utils.auth import roles_required
from ..utils.validation import clean_text, json_object
from .jobs import _job_payload


recruiter_bp = Blueprint("recruiter", __name__)
APPLICATION_STATUSES = {"reviewing", "shortlisted", "rejected"}


@recruiter_bp.get("/jobs")
@roles_required("recruiter")
def my_jobs():
    user_id = get_jwt_identity()
    jobs = db.session.scalars(
        select(Job).where(Job.recruiter_id == user_id).options(selectinload(Job.skills)).order_by(Job.created_at.desc())
    ).all()
    return jsonify({"items": [{**_job_payload(job), "is_active": job.is_active} for job in jobs]})


@recruiter_bp.post("/jobs")
@roles_required("recruiter")
def create_job():
    data = json_object()
    if data is None:
        return jsonify({"error": "A JSON request body is required."}), 400
    try:
        job = _job_from_data(data, get_jwt_identity())
        db.session.add(job)
        db.session.commit()
    except ValueError as error:
        db.session.rollback()
        return jsonify({"error": str(error)}), 400
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Unable to create job")
        return jsonify({"error": "Unable to publish job right now."}), 500
    return jsonify({"job": _job_payload(job)}), 201


@recruiter_bp.put("/jobs/<job_id>")
@roles_required("recruiter")
def update_job(job_id):
    job = _owned_job(job_id)
    if not job:
        return jsonify({"error": "Job not found."}), 404
    data = json_object()
    if data is None:
        return jsonify({"error": "A JSON request body is required."}), 400
    try:
        updated = _job_from_data(data, job.recruiter_id, current=job)
        db.session.commit()
    except ValueError as error:
        db.session.rollback()
        return jsonify({"error": str(error)}), 400
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Unable to update job")
        return jsonify({"error": "Unable to update job right now."}), 500
    return jsonify({"job": _job_payload(updated)})


@recruiter_bp.delete("/jobs/<job_id>")
@roles_required("recruiter")
def close_job(job_id):
    job = _owned_job(job_id)
    if not job:
        return jsonify({"error": "Job not found."}), 404
    job.is_active = False
    db.session.commit()
    return jsonify({"message": "Job closed."})


@recruiter_bp.get("/jobs/<job_id>/applicants")
@roles_required("recruiter")
def applicants(job_id):
    job = _owned_job(job_id)
    if not job:
        return jsonify({"error": "Job not found."}), 404
    query = select(Application).where(Application.job_id == job.id).options(
        selectinload(Application.seeker).selectinload(JobSeeker.user),
        selectinload(Application.screening),
        selectinload(Application.resume),
    )
    skill = request.args.get("skill", "").strip().lower()
    education = request.args.get("education", "").strip()
    if education:
        query = query.join(JobSeeker).where(JobSeeker.education.ilike(f"%{education}%"))
    rows = db.session.scalars(query.order_by(Application.created_at.desc())).all()
    if skill:
        rows = [
            row for row in rows
            if row.screening and any(skill in item.lower() for item in row.screening.matched_skills)
        ]
    try:
        min_experience = float(request.args.get("min_experience", "0"))
        if not 0 <= min_experience <= 80:
            raise ValueError
    except ValueError:
        return jsonify({"error": "min_experience must be a number between 0 and 80."}), 400
    rows = [row for row in rows if row.seeker.years_experience >= min_experience]
    rows.sort(key=lambda row: row.screening.score if row.screening else -1, reverse=True)
    return jsonify({
        "job": {"id": job.id, "title": job.title},
        "items": [_applicant_payload(row) for row in rows],
        "decision_support_note": "Scores summarize textual and listed-skill overlap; review each application yourself.",
    })


@recruiter_bp.patch("/applications/<application_id>/status")
@roles_required("recruiter")
def update_application_status(application_id):
    application = db.session.scalar(
        select(Application).join(Job).where(
            Application.id == application_id,
            Job.recruiter_id == get_jwt_identity(),
        ).options(selectinload(Application.seeker))
    )
    if not application:
        return jsonify({"error": "Application not found."}), 404
    data = json_object()
    if data is None or data.get("status") not in APPLICATION_STATUSES:
        return jsonify({"error": "Status must be reviewing, shortlisted, or rejected."}), 400
    application.status = data["status"]
    db.session.add(Notification(
        user_id=application.seeker.user_id,
        message=f"Your application for {application.job.title} was updated to {application.status}.",
    ))
    db.session.commit()
    return jsonify({"id": application.id, "status": application.status})


@recruiter_bp.get("/resumes/<resume_id>/download")
@roles_required("recruiter")
def download_candidate_resume(resume_id):
    resume = db.session.scalar(
        select(Resume).join(Application, Application.resume_id == Resume.id)
        .join(Job, Job.id == Application.job_id)
        .where(Resume.id == resume_id, Job.recruiter_id == get_jwt_identity())
    )
    if not resume:
        return jsonify({"error": "Resume not found or you do not have access to it."}), 404
    path = Path(current_app.config["UPLOAD_FOLDER"]).resolve() / resume.stored_filename
    if not path.is_file():
        return jsonify({"error": "The stored resume file is unavailable."}), 404
    return send_file(path, as_attachment=True, download_name=resume.original_filename)


def _job_from_data(data, user_id, current=None):
    user = db.session.scalar(select(User).where(User.id == user_id).options(selectinload(User.recruiter)))
    if not user or not user.recruiter:
        raise ValueError("Recruiter profile is unavailable.")
    fields = {
        "title": (200, True),
        "location": (160, True),
        "employment_type": (40, True),
        "description": (20000, True),
        "requirements": (12000, False),
    }
    values = {}
    for field, (limit, required) in fields.items():
        # On create, read every field from the request (missing optional ones
        # become empty). On update, only touch fields the client sent so an
        # edit never silently clears existing values.
        if current is not None and field not in data:
            continue
        values[field] = clean_text(data.get(field), field.replace("_", " ").title(), limit, required)
    company = clean_text(data.get("company", user.recruiter.company_name), "Company", 200, required=True)
    job = current or Job(recruiter_id=user_id)
    for key, value in values.items():
        setattr(job, key, value)
    job.company = company
    if "experience_years" in data or current is None:
        try:
            experience = float(data.get("experience_years", 0))
        except (TypeError, ValueError) as error:
            raise ValueError("Required experience must be a number between 0 and 80 years.") from error
        if not 0 <= experience <= 80:
            raise ValueError("Required experience must be between 0 and 80 years.")
        job.experience_years = experience
    for field in ("salary_min", "salary_max"):
        if field in data or current is None:
            raw = data.get(field)
            if raw is not None and (not isinstance(raw, (int, float)) or raw < 0 or raw > 100_000_000):
                raise ValueError(f"{field.replace('_', ' ').title()} must be a non-negative number.")
            setattr(job, field, int(raw) if raw is not None else None)
    skill_names = data.get("skills")
    if skill_names is not None and (
        not isinstance(skill_names, list) or len(skill_names) > 60 or any(not isinstance(item, str) for item in skill_names)
    ):
        raise ValueError("Skills must be a list of up to 60 names.")
    if skill_names is None:
        skill_names = job_skills_from_text(f"{job.title}\n{job.description}\n{job.requirements}")
    cleaned = sorted({item.strip()[:100] for item in skill_names if item.strip()}, key=str.casefold)
    job.skills.clear()
    job.skills.extend(JobSkill(name=name, required=True) for name in cleaned)
    return job


def _owned_job(job_id):
    return db.session.scalar(
        select(Job).where(Job.id == job_id, Job.recruiter_id == get_jwt_identity()).options(selectinload(Job.skills))
    )


def _applicant_payload(application):
    result = application.screening
    seeker = application.seeker
    return {
        "id": application.id,
        "status": application.status,
        "applied_at": application.created_at.isoformat(),
        "candidate": {
            "id": seeker.id,
            "name": seeker.full_name,
            "email": seeker.user.email,
            "location": seeker.location or "",
            "education": seeker.education or "",
            "years_experience": seeker.years_experience,
        },
        "resume_id": application.resume_id,
        "screening": {
            "score": result.score,
            "matched_skills": result.matched_skills,
            "missing_skills": result.missing_skills,
            "suggestions": result.suggestions,
            "recommendation": result.recommendation,
            "algorithm": result.algorithm,
        } if result else None,
    }
