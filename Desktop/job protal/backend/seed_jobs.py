"""Bulk-import job postings from a JSON file.

The first run creates (or reuses) a recruiter account, then inserts each job in
the file. Re-running is safe: jobs with the same title for that recruiter are
skipped.

Usage (from the backend folder, with the venv active):

    export SEED_RECRUITER_EMAIL=jobs@yourcompany.com
    export SEED_RECRUITER_PASSWORD='use-at-least-10-characters'
    export SEED_COMPANY='Your Company'
    python seed_jobs.py                     # uses database/seed_jobs.json
    python seed_jobs.py path/to/jobs.json   # or your own file

Each job object supports:
    title, company, location, employment_type, description, requirements,
    experience_years, salary_min, salary_max, skills (list of strings)

`title`, `location`, `description` are required by the API, so provide them.
"""

import json
import os
import sys
from pathlib import Path

from sqlalchemy import select
from werkzeug.security import generate_password_hash

from app import create_app
from app.extensions import db
from app.models import Job, JobSkill, Recruiter, User

DEFAULT_FILE = Path(__file__).resolve().parent.parent / "database" / "seed_jobs.json"


def required_env(name):
    value = os.getenv(name, "").strip()
    if not value:
        sys.exit(f"Set {name} first.")
    return value


def load_jobs(path):
    if not path.exists():
        sys.exit(f"Jobs file not found: {path}")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        sys.exit(f"Jobs file is not valid JSON: {error}")
    jobs = payload.get("jobs", payload) if isinstance(payload, dict) else payload
    if not isinstance(jobs, list) or not jobs:
        sys.exit("Jobs file must contain a non-empty list of job objects.")
    return jobs


def get_or_create_recruiter(email, password, company):
    user = db.session.scalar(select(User).where(User.email == email))
    if user:
        if user.role != "recruiter" or not user.recruiter:
            sys.exit(f"{email} already exists but is not a recruiter account.")
        return user, False
    user = User(email=email, password_hash=generate_password_hash(password), role="recruiter")
    user.recruiter = Recruiter(company_name=company)
    db.session.add(user)
    db.session.flush()
    return user, True


def build_job(item, recruiter_id, fallback_company):
    title = str(item.get("title") or "").strip()
    if not title:
        raise ValueError("Every job needs a title.")
    description = str(item.get("description") or "").strip()
    if not description:
        raise ValueError(f"Job '{title}' needs a description.")
    skills = item.get("skills") or []
    if not isinstance(skills, list):
        raise ValueError(f"Job '{title}' skills must be a list of names.")
    return Job(
        recruiter_id=recruiter_id,
        title=title[:200],
        company=str(item.get("company") or fallback_company)[:200],
        location=str(item.get("location") or "Remote")[:160],
        employment_type=str(item.get("employment_type") or "Full-time")[:40],
        description=description[:20000],
        requirements=str(item.get("requirements") or "")[:12000],
        experience_years=float(item.get("experience_years") or 0),
        salary_min=item.get("salary_min"),
        salary_max=item.get("salary_max"),
        skills=[
            JobSkill(name=str(name).strip()[:100], required=True)
            for name in dict.fromkeys(skills)
            if str(name).strip()
        ],
    )


def main():
    email = required_env("SEED_RECRUITER_EMAIL").lower()
    password = os.getenv("SEED_RECRUITER_PASSWORD", "")
    if len(password) < 10:
        sys.exit("SEED_RECRUITER_PASSWORD must be at least 10 characters.")
    company = required_env("SEED_COMPANY")
    path = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else DEFAULT_FILE
    jobs = load_jobs(path)

    app = create_app()
    with app.app_context():
        user, created_user = get_or_create_recruiter(email, password, company)
        if created_user:
            db.session.commit()
            print(f"Created recruiter {email} for {company}.")

        created = skipped = 0
        for index, item in enumerate(jobs, start=1):
            if not isinstance(item, dict):
                print(f"Skipping entry {index}: not an object.")
                continue
            title = str(item.get("title") or "").strip()
            existing = db.session.scalar(
                select(Job).where(Job.recruiter_id == user.id, Job.title == title[:200])
            )
            if existing:
                skipped += 1
                continue
            try:
                db.session.add(build_job(item, user.id, company))
                created += 1
            except (TypeError, ValueError) as error:
                print(f"Skipping '{title or index}': {error}")
        db.session.commit()
        print(f"Added {created} job(s), skipped {skipped} already present.")
        print("Open the site home page and refresh to see them.")


if __name__ == "__main__":
    main()
