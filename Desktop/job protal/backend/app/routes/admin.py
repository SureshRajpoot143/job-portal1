from flask import Blueprint, jsonify, request
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from ..extensions import db
from ..models import Application, Job, PlatformReport, User
from ..utils.auth import roles_required
from .jobs import _job_payload


admin_bp = Blueprint("admin", __name__)


@admin_bp.get("/overview")
@roles_required("admin")
def overview():
    counts = {
        "users": db.session.scalar(select(func.count(User.id))) or 0,
        "seekers": db.session.scalar(select(func.count(User.id)).where(User.role == "seeker", User.is_active.is_(True))) or 0,
        "recruiters": db.session.scalar(select(func.count(User.id)).where(User.role == "recruiter", User.is_active.is_(True))) or 0,
        "active_jobs": db.session.scalar(select(func.count(Job.id)).where(Job.is_active.is_(True))) or 0,
        "applications": db.session.scalar(select(func.count(Application.id))) or 0,
    }
    statuses = db.session.execute(
        select(Application.status, func.count(Application.id)).group_by(Application.status)
    ).all()
    return jsonify({"counts": counts, "applications_by_status": {status: count for status, count in statuses}})


@admin_bp.get("/users")
@roles_required("admin")
def list_users():
    users = db.session.scalars(select(User).options(selectinload(User.seeker), selectinload(User.recruiter)).order_by(User.created_at.desc()).limit(500)).all()
    return jsonify({"items": [{
        "id": user.id,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "created_at": user.created_at.isoformat(),
        "display_name": user.seeker.full_name if user.seeker else (user.recruiter.company_name if user.recruiter else "Administrator"),
    } for user in users]})


@admin_bp.patch("/users/<user_id>/status")
@roles_required("admin")
def set_user_status(user_id):
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("is_active"), bool):
        return jsonify({"error": "is_active must be a boolean."}), 400
    user.is_active = data["is_active"]
    db.session.commit()
    return jsonify({"id": user.id, "is_active": user.is_active})


@admin_bp.get("/jobs")
@roles_required("admin")
def list_all_jobs():
    jobs = db.session.scalars(select(Job).options(selectinload(Job.skills)).order_by(Job.created_at.desc()).limit(500)).all()
    return jsonify({"items": [{**_job_payload(job), "is_active": job.is_active} for job in jobs]})


@admin_bp.patch("/jobs/<job_id>/status")
@roles_required("admin")
def set_job_status(job_id):
    job = db.session.get(Job, job_id)
    if not job:
        return jsonify({"error": "Job not found."}), 404
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("is_active"), bool):
        return jsonify({"error": "is_active must be a boolean."}), 400
    job.is_active = data["is_active"]
    db.session.commit()
    return jsonify({"id": job.id, "is_active": job.is_active})


@admin_bp.get("/applications")
@roles_required("admin")
def list_applications():
    rows = db.session.scalars(
        select(Application).options(selectinload(Application.job), selectinload(Application.seeker))
        .order_by(Application.created_at.desc()).limit(500)
    ).all()
    return jsonify({"items": [{
        "id": row.id,
        "job_title": row.job.title,
        "company": row.job.company,
        "candidate_name": row.seeker.full_name,
        "status": row.status,
        "created_at": row.created_at.isoformat(),
    } for row in rows]})


@admin_bp.get("/reports")
@roles_required("admin")
def list_reports():
    rows = db.session.scalars(
        select(PlatformReport).order_by(PlatformReport.created_at.desc()).limit(500)
    ).all()
    return jsonify({"items": [{
        "id": row.id,
        "target_type": "job" if row.job_id else "user",
        "target_id": row.job_id or row.reported_user_id,
        "reason": row.reason,
        "status": row.status,
        "created_at": row.created_at.isoformat(),
    } for row in rows]})


@admin_bp.patch("/reports/<report_id>")
@roles_required("admin")
def update_report(report_id):
    report = db.session.get(PlatformReport, report_id)
    if not report:
        return jsonify({"error": "Report not found."}), 404
    data = request.get_json(silent=True)
    status = data.get("status") if isinstance(data, dict) else None
    if status not in {"reviewed", "dismissed"}:
        return jsonify({"error": "Status must be reviewed or dismissed."}), 400
    report.status = status
    db.session.commit()
    return jsonify({"id": report.id, "status": report.status})
