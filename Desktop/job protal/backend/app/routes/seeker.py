import re
import uuid
from pathlib import Path

from flask import Blueprint, current_app, jsonify, request, send_file
from flask_jwt_extended import get_jwt_identity
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from werkzeug.utils import secure_filename

from ..extensions import db
from ..models import Application, ExtractedSkill, Job, JobSeeker, JobSkill, Notification, Resume, User
from ..services.assistant import career_advice
from ..services.resume_parser import extract_text, parse_resume
from ..services.screening import ats_score, screen_resume
from ..utils.auth import roles_required
from ..utils.validation import clean_text, json_object
from .jobs import _application_payload, _job_payload


seeker_bp = Blueprint("seeker", __name__)
ALLOWED_EXTENSIONS = {".pdf", ".docx"}
PROFILE_IMAGE_TYPES = {
    ".jpg": ("image/jpeg", lambda data: data.startswith(b"\xff\xd8\xff")),
    ".jpeg": ("image/jpeg", lambda data: data.startswith(b"\xff\xd8\xff")),
    ".png": ("image/png", lambda data: data.startswith(b"\x89PNG\r\n\x1a\n")),
    ".webp": ("image/webp", lambda data: data.startswith(b"RIFF") and data[8:12] == b"WEBP"),
}


@seeker_bp.get("/profile")
@roles_required("seeker")
def get_profile():
    seeker = _current_seeker()
    return jsonify({"profile": _profile_payload(seeker)})


@seeker_bp.put("/profile")
@roles_required("seeker")
def update_profile():
    seeker = _current_seeker()
    data = json_object()
    if data is None:
        return jsonify({"error": "A JSON request body is required."}), 400
    try:
        for field, limit in (("full_name", 200), ("phone", 40), ("location", 160), ("headline", 240), ("education", 300)):
            if field in data:
                setattr(seeker, field, clean_text(data[field], field.replace("_", " ").title(), limit, field == "full_name"))
        if "years_experience" in data:
            years = float(data["years_experience"])
            if not 0 <= years <= 80:
                raise ValueError("Years of experience must be between 0 and 80.")
            seeker.years_experience = years
        db.session.commit()
    except (ValueError, TypeError) as error:
        db.session.rollback()
        return jsonify({"error": str(error)}), 400
    return jsonify({"profile": _profile_payload(seeker)})


@seeker_bp.post("/profile/photo")
@roles_required("seeker")
def upload_profile_photo():
    seeker = _current_seeker()
    uploaded = request.files.get("file")
    if not uploaded or not uploaded.filename:
        return jsonify({"error": "Choose a JPG, PNG, or WebP image to upload."}), 400
    extension = Path(secure_filename(uploaded.filename)).suffix.lower()
    if extension not in PROFILE_IMAGE_TYPES:
        return jsonify({"error": "Only JPG, PNG, and WebP images are supported."}), 400
    contents = uploaded.read(5 * 1024 * 1024 + 1)
    content_type, matches_signature = PROFILE_IMAGE_TYPES[extension]
    if len(contents) > 5 * 1024 * 1024:
        return jsonify({"error": "Profile images must be 5 MB or smaller."}), 413
    if not matches_signature(contents):
        return jsonify({"error": "The selected file is not a valid image."}), 400
    upload_dir = Path(current_app.config["UPLOAD_FOLDER"]).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    target = upload_dir / f"profile-{seeker.id}{extension}"
    for old_extension in PROFILE_IMAGE_TYPES:
        if old_extension != extension:
            (upload_dir / f"profile-{seeker.id}{old_extension}").unlink(missing_ok=True)
    target.write_bytes(contents)
    return jsonify({"photo_url": "/profile/photo"}), 201


@seeker_bp.get("/profile/photo")
@roles_required("seeker")
def get_profile_photo():
    seeker = _current_seeker()
    upload_dir = Path(current_app.config["UPLOAD_FOLDER"]).resolve()
    for extension, (content_type, _) in PROFILE_IMAGE_TYPES.items():
        target = upload_dir / f"profile-{seeker.id}{extension}"
        if target.is_file():
            return send_file(target, mimetype=content_type, max_age=0)
    return jsonify({"error": "No profile photo has been uploaded."}), 404


@seeker_bp.get("/resumes")
@roles_required("seeker")
def list_resumes():
    seeker = _current_seeker()
    resumes = db.session.scalars(
        select(Resume).where(Resume.seeker_id == seeker.id).order_by(Resume.created_at.desc())
    ).all()
    return jsonify({"items": [_resume_payload(resume) for resume in resumes]})


@seeker_bp.post("/resumes")
@roles_required("seeker")
def upload_resume():
    seeker = _current_seeker()
    uploaded = request.files.get("file")
    if not uploaded or not uploaded.filename:
        return jsonify({"error": "Choose a PDF or DOCX resume to upload."}), 400
    original = secure_filename(uploaded.filename)
    extension = Path(original).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        return jsonify({"error": "Only PDF and DOCX resumes are supported."}), 400

    upload_dir = Path(current_app.config["UPLOAD_FOLDER"]).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    stored = f"{uuid.uuid4().hex}{extension}"
    target = (upload_dir / stored).resolve()
    if target.parent != upload_dir:
        return jsonify({"error": "Invalid upload filename."}), 400
    uploaded.save(target)

    try:
        with target.open("rb") as file_handle:
            signature = file_handle.read(4)
        if extension == ".pdf" and not signature.startswith(b"%PDF"):
            raise ValueError("The uploaded file is not a valid PDF.")
        if extension == ".docx" and not signature.startswith(b"PK"):
            raise ValueError("The uploaded file is not a valid DOCX document.")
        text = extract_text(target, extension)
        parsed = parse_resume(text)
        resume = Resume(
            seeker=seeker,
            original_filename=original[:255],
            stored_filename=stored,
            extracted_text=text,
            parsed_data=parsed,
        )
        resume.skills = [ExtractedSkill(name=name) for name in parsed["skills"]]
        if parsed["name"] and not seeker.full_name:
            seeker.full_name = parsed["name"][:200]
        if parsed["phone"] and not seeker.phone:
            seeker.phone = parsed["phone"][:40]
        db.session.add(resume)
        db.session.commit()
    except (ValueError, OSError) as error:
        db.session.rollback()
        target.unlink(missing_ok=True)
        return jsonify({"error": str(error)}), 400
    except Exception:
        db.session.rollback()
        target.unlink(missing_ok=True)
        current_app.logger.exception("Unable to process resume upload")
        return jsonify({"error": "Unable to process this resume. Confirm it is readable and try again."}), 422
    return jsonify({"resume": _resume_payload(resume)}), 201


@seeker_bp.get("/resumes/<resume_id>/download")
@roles_required("seeker")
def download_resume(resume_id):
    seeker = _current_seeker()
    resume = db.session.scalar(select(Resume).where(Resume.id == resume_id, Resume.seeker_id == seeker.id))
    if not resume:
        return jsonify({"error": "Resume not found."}), 404
    path = Path(current_app.config["UPLOAD_FOLDER"]).resolve() / resume.stored_filename
    return send_file(path, as_attachment=True, download_name=resume.original_filename)


@seeker_bp.get("/applications")
@roles_required("seeker")
def applications():
    seeker = _current_seeker()
    rows = db.session.scalars(
        select(Application).where(Application.seeker_id == seeker.id)
        .options(selectinload(Application.job).selectinload(Job.skills), selectinload(Application.screening))
        .order_by(Application.created_at.desc())
    ).all()
    return jsonify({"items": [_application_payload(row) for row in rows]})


@seeker_bp.get("/recommendations")
@roles_required("seeker")
def recommendations():
    seeker = _current_seeker()
    resume = db.session.scalar(
        select(Resume).where(Resume.seeker_id == seeker.id).order_by(Resume.created_at.desc())
    )
    if not resume:
        return jsonify({"items": [], "message": "Upload a resume to receive job recommendations."})
    jobs = db.session.scalars(
        select(Job).where(Job.is_active.is_(True)).options(selectinload(Job.skills)).order_by(Job.created_at.desc()).limit(100)
    ).all()
    applied_ids = set(db.session.scalars(select(Application.job_id).where(Application.seeker_id == seeker.id)).all())
    ranked = []
    for job in jobs:
        if job.id in applied_ids:
            continue
        result = screen_resume(resume.extracted_text, f"{job.description}\n{job.requirements}", [s.name for s in job.skills])
        ranked.append({"job": _job_payload(job), "match": result["score"], "matched_skills": result["matched_skills"]})
    ranked.sort(key=lambda item: item["match"], reverse=True)
    return jsonify({"items": ranked[:20], "algorithm": "Resume-to-job TF-IDF and skill overlap; decision support only."})


@seeker_bp.post("/assistant")
@roles_required("seeker")
def assistant():
    seeker = _current_seeker()
    data = json_object() or {}
    message = data.get("message") if isinstance(data, dict) else ""
    resume = db.session.scalar(
        select(Resume).where(Resume.seeker_id == seeker.id).order_by(Resume.created_at.desc())
    )
    ats = ats_score(resume.parsed_data, resume.extracted_text) if resume else None
    ranked = []
    if resume:
        jobs = db.session.scalars(
            select(Job).where(Job.is_active.is_(True)).options(selectinload(Job.skills)).limit(60)
        ).all()
        applied = set(db.session.scalars(select(Application.job_id).where(Application.seeker_id == seeker.id)).all())
        for job in jobs:
            if job.id in applied:
                continue
            result = screen_resume(resume.extracted_text, f"{job.description}\n{job.requirements}", [s.name for s in job.skills])
            ranked.append({
                "title": job.title,
                "company": job.company,
                "score": result["score"],
                "matched_skills": result["matched_skills"],
                "missing_skills": result["missing_skills"],
            })
        ranked.sort(key=lambda item: item["score"], reverse=True)
    return jsonify(career_advice(_profile_payload(seeker), resume, ats, ranked[:5], message if isinstance(message, str) else ""))


@seeker_bp.get("/notifications")
@roles_required("seeker")
def notifications():
    user_id = get_jwt_identity()
    items = db.session.scalars(
        select(Notification).where(Notification.user_id == user_id).order_by(Notification.created_at.desc()).limit(50)
    ).all()
    return jsonify({"items": [{"id": item.id, "message": item.message, "is_read": item.is_read, "created_at": item.created_at.isoformat()} for item in items]})


def _current_seeker():
    user = db.session.scalar(select(User).where(User.id == get_jwt_identity()).options(selectinload(User.seeker)))
    return user.seeker if user and user.seeker else None


def _profile_payload(seeker):
    upload_dir = Path(current_app.config["UPLOAD_FOLDER"]).resolve()
    has_photo = any((upload_dir / f"profile-{seeker.id}{extension}").is_file() for extension in PROFILE_IMAGE_TYPES)
    return {
        "id": seeker.id,
        "full_name": seeker.full_name,
        "email": seeker.user.email,
        "phone": seeker.phone or "",
        "location": seeker.location or "",
        "headline": seeker.headline or "",
        "years_experience": seeker.years_experience,
        "education": seeker.education or "",
        "has_photo": has_photo,
    }


def _resume_payload(resume):
    parsed = resume.parsed_data
    ats = ats_score(parsed, resume.extracted_text)
    return {
        "id": resume.id,
        "filename": resume.original_filename,
        "created_at": resume.created_at.isoformat(),
        "parsed": parsed,
        "skills": parsed.get("skills", []),
        "ats_score": ats["score"],
        "ats_label": ats["label"],
        "ats_checks": ats["checks"],
        "ats_categories": ats["categories"],
        "ats_algorithm": ats["algorithm"],
    }
