from flask import Blueprint, current_app, jsonify
from flask_jwt_extended import create_access_token, get_jwt_identity, jwt_required
from sqlalchemy import select
from werkzeug.security import check_password_hash, generate_password_hash

from ..extensions import db
from ..models import HrManager, JobSeeker, Recruiter, User
from ..utils.validation import clean_text, json_object, valid_email


auth_bp = Blueprint("auth", __name__)


@auth_bp.post("/register")
def register():
    data = json_object()
    if data is None:
        return jsonify({"error": "A JSON request body is required."}), 400
    email = data.get("email", "")
    if not valid_email(email):
        return jsonify({"error": "Enter a valid email address."}), 400
    email = email.strip().lower()
    password = data.get("password")
    if not isinstance(password, str) or len(password) < 10:
        return jsonify({"error": "Password must contain at least 10 characters."}), 400
    role = data.get("role")
    if role not in ("seeker", "recruiter", "hr_manager"):
        return jsonify({"error": "Role must be seeker, recruiter, or hr_manager. Admin accounts cannot self-register."}), 400
    if db.session.scalar(select(User).where(User.email == email)):
        return jsonify({"error": "An account with this email already exists."}), 409

    try:
        user = User(email=email, password_hash=generate_password_hash(password), role=role)
        db.session.add(user)
        if role == "seeker":
            user.seeker = JobSeeker(full_name=clean_text(data.get("full_name"), "Name", 200, required=True))
        elif role == "recruiter":
            user.recruiter = Recruiter(
                company_name=clean_text(data.get("company_name"), "Company name", 200, required=True)
            )
        else:
            company = clean_text(data.get("company_name"), "Company name", 200, required=True)
            user.hr_manager = HrManager(
                company_name=company,
                full_name=clean_text(data.get("full_name") or company, "Name", 200),
            )
        db.session.commit()
    except ValueError as error:
        db.session.rollback()
        return jsonify({"error": str(error)}), 400
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Unable to create user account")
        return jsonify({"error": "Unable to create account right now."}), 500
    return jsonify({"user": _user_payload(user), "access_token": _token(user)}), 201


@auth_bp.post("/login")
def login():
    data = json_object()
    if data is None:
        return jsonify({"error": "A JSON request body is required."}), 400
    email = data.get("email", "")
    password = data.get("password")
    user = db.session.scalar(select(User).where(User.email == email.strip().lower())) if isinstance(email, str) else None
    if not user or not user.is_active or not isinstance(password, str) or not check_password_hash(user.password_hash, password):
        return jsonify({"error": "Email or password is incorrect."}), 401
    return jsonify({"user": _user_payload(user), "access_token": _token(user)})


@auth_bp.get("/me")
@jwt_required()
def me():
    user = db.session.get(User, get_jwt_identity())
    if not user or not user.is_active:
        return jsonify({"error": "Account is unavailable."}), 401
    return jsonify({"user": _user_payload(user)})


def _token(user):
    return create_access_token(identity=user.id, additional_claims={"role": user.role})


def _user_payload(user):
    payload = {"id": user.id, "email": user.email, "role": user.role}
    if user.seeker:
        payload["full_name"] = user.seeker.full_name
    if user.recruiter:
        payload["company_name"] = user.recruiter.company_name
    if user.hr_manager:
        payload["company_name"] = user.hr_manager.company_name
        payload["full_name"] = user.hr_manager.full_name
    return payload
