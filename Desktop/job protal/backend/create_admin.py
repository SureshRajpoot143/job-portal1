import os
import sys

from werkzeug.security import generate_password_hash

from app import create_app
from app.extensions import db
from app.models import User


email = os.getenv("ADMIN_EMAIL", "").strip().lower()
password = os.getenv("ADMIN_PASSWORD", "")
if not email or len(password) < 14:
    sys.exit("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 14 characters.")

app = create_app()
with app.app_context():
    existing = db.session.query(User).filter_by(email=email).one_or_none()
    if existing:
        sys.exit("An account already uses ADMIN_EMAIL; no changes were made.")
    db.session.add(User(email=email, password_hash=generate_password_hash(password), role="admin"))
    db.session.commit()
print(f"Administrator account created for {email}.")
