from flask import Blueprint, jsonify
from flask_jwt_extended import get_jwt_identity
from sqlalchemy import select

from ..extensions import db
from ..models import PlatformReport, User
from ..utils.auth import roles_required
from ..utils.validation import json_object


reports_bp = Blueprint("reports", __name__)


@reports_bp.post("/users/<target_user_id>")
@roles_required("seeker", "recruiter")
def report_user(target_user_id):
    reporter_id = get_jwt_identity()
    if target_user_id == reporter_id:
        return jsonify({"error": "You cannot report your own account."}), 400
    target = db.session.scalar(select(User).where(User.id == target_user_id, User.role != "admin"))
    if not target:
        return jsonify({"error": "Account not found."}), 404
    data = json_object()
    reason = data.get("reason", "").strip() if data and isinstance(data.get("reason"), str) else ""
    if not reason or len(reason) > 2000:
        return jsonify({"error": "Provide a reason of 1-2,000 characters."}), 400
    report = PlatformReport(reporter_id=reporter_id, reported_user_id=target_user_id, reason=reason)
    db.session.add(report)
    db.session.commit()
    return jsonify({"id": report.id, "status": report.status}), 201
