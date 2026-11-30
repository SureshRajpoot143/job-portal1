from flask import Flask, jsonify
from flask_cors import CORS
from sqlalchemy import text
from werkzeug.exceptions import RequestEntityTooLarge

from config import Config
from .extensions import db, jwt


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)
    if not app.testing and (
        not app.config["SECRET_KEY"]
        or not app.config["JWT_SECRET_KEY"]
        or len(app.config["SECRET_KEY"]) < 32
        or len(app.config["JWT_SECRET_KEY"]) < 32
        or app.config["SECRET_KEY"] == app.config["JWT_SECRET_KEY"]
    ):
        raise RuntimeError("Set distinct, random SECRET_KEY and JWT_SECRET_KEY values of at least 32 characters.")
    app.config["CORS_ORIGINS"] = list(dict.fromkeys(
        origin.strip()
        for origin in [
            *app.config["CORS_ORIGINS"],
            "https://hiresmart-ai-vecc.onrender.com",
        ]
        if origin.strip()
    ))

    db.init_app(app)
    jwt.init_app(app)
    CORS(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=True,
    )

    from . import models  # noqa: F401
    from .routes.admin import admin_bp
    from .routes.auth import auth_bp
    from .routes.hr import hr_bp
    from .routes.jobs import jobs_bp
    from .routes.reports import reports_bp
    from .routes.recruiter import recruiter_bp
    from .routes.seeker import seeker_bp

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(jobs_bp, url_prefix="/api/jobs")
    app.register_blueprint(reports_bp, url_prefix="/api/reports")
    app.register_blueprint(seeker_bp, url_prefix="/api/seeker")
    app.register_blueprint(recruiter_bp, url_prefix="/api/recruiter")
    app.register_blueprint(hr_bp, url_prefix="/api/hr")
    app.register_blueprint(admin_bp, url_prefix="/api/admin")

    @app.get("/")
    def index():
        return jsonify({"service": "HireSmart API", "health": "/api/health"})

    @app.get("/api/health")
    def health():
        db.session.execute(text("SELECT 1"))
        return jsonify({"status": "ok"})

    @app.errorhandler(RequestEntityTooLarge)
    def file_too_large(_error):
        return jsonify({"error": "Upload exceeds the configured file size limit."}), 413

    @app.errorhandler(404)
    def not_found(_error):
        return jsonify({"error": "Resource not found."}), 404

    @app.errorhandler(500)
    def internal_error(_error):
        db.session.rollback()
        app.logger.exception("Unhandled server error")
        return jsonify({"error": "An unexpected server error occurred."}), 500

    if app.config["AUTO_CREATE_TABLES"]:
        with app.app_context():
            db.create_all()

    return app
