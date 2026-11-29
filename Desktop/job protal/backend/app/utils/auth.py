from functools import wraps

from flask import jsonify
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request

from ..extensions import db
from ..models import User


def roles_required(*roles):
    def decorator(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            verify_jwt_in_request()
            user = db.session.get(User, get_jwt_identity())
            if not user or not user.is_active:
                return jsonify({"error": "Account is unavailable."}), 401
            if user.role not in roles:
                return jsonify({"error": "You are not authorized to access this resource."}), 403
            return view(*args, **kwargs)
        return wrapped
    return decorator
