from io import BytesIO

import pytest
from docx import Document

from app import create_app
from app.extensions import db


@pytest.fixture()
def client(tmp_path):
    app = create_app({
        "TESTING": True,
        "SECRET_KEY": "test-key-not-for-production-32-bytes",
        "JWT_SECRET_KEY": "test-jwt-key-not-for-production-32-bytes",
        "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
        "UPLOAD_FOLDER": tmp_path,
        "CORS_ORIGINS": ["http://localhost:5173"],
        "AUTO_CREATE_TABLES": False,
    })
    with app.app_context():
        db.create_all()
    with app.test_client() as test_client:
        yield test_client
    with app.app_context():
        db.session.remove()
        db.drop_all()


def register(client, email, role, **extra):
    response = client.post("/api/auth/register", json={
        "email": email,
        "password": "a-secure-test-password",
        "role": role,
        **extra,
    })
    assert response.status_code == 201
    return response.json["access_token"]


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_root_route_points_to_health_check(client):
    response = client.get("/")

    assert response.status_code == 200
    assert response.json == {"service": "HireSmart API", "health": "/api/health"}


def test_api_cors_allows_frontend_credentials(client):
    response = client.get(
        "/api/health",
        headers={"Origin": "https://hiresmart-ai-vecc.onrender.com"},
    )

    assert response.headers["Access-Control-Allow-Origin"] == "https://hiresmart-ai-vecc.onrender.com"
    assert response.headers["Access-Control-Allow-Credentials"] == "true"


def test_registration_login_and_role_protection(client):
    token = register(client, "seeker@example.test", "seeker", full_name="Alex Morgan")
    profile = client.get("/api/seeker/profile", headers=auth(token))
    assert profile.status_code == 200
    assert profile.json["profile"]["full_name"] == "Alex Morgan"
    assert client.get("/api/recruiter/jobs", headers=auth(token)).status_code == 403
    assert client.post("/api/auth/register", json={
        "email": "admin@example.test",
        "password": "a-secure-test-password",
        "role": "admin",
    }).status_code == 400
    assert client.post("/api/auth/login", json={
        "email": "seeker@example.test",
        "password": "wrong-password",
    }).status_code == 401


def test_resume_upload_application_screening_and_status(client):
    seeker_token = register(client, "alex@example.test", "seeker", full_name="Alex Morgan")
    recruiter_token = register(
        client,
        "recruiter@example.test",
        "recruiter",
        company_name="Northstar Example",
    )
    job_response = client.post("/api/recruiter/jobs", headers=auth(recruiter_token), json={
        "title": "Junior Full-Stack Engineer",
        "location": "Remote",
        "employment_type": "Full-time",
        "description": "Build web applications with Python, Flask, React, PostgreSQL, and Docker.",
        "requirements": "Experience with Python, React, SQL, and REST API.",
        "skills": ["Python", "React", "PostgreSQL", "Docker"],
    })
    assert job_response.status_code == 201
    job_id = job_response.json["job"]["id"]
    report_response = client.post(
        f"/api/jobs/{job_id}/report",
        headers=auth(seeker_token),
        json={"reason": "The job description appears misleading."},
    )
    assert report_response.status_code == 201

    document = Document()
    document.add_paragraph("Alex Morgan")
    document.add_paragraph("alex@example.test | +1 555 010 2048")
    document.add_paragraph("Python React PostgreSQL REST API Docker")
    document.add_paragraph("Software Engineer — 2 years")
    document.add_paragraph("Built and developed web applications.")
    document.add_paragraph("Certifications")
    document.add_paragraph("AWS Cloud Practitioner")
    document.add_paragraph("Projects")
    document.add_paragraph("Job Portal API")
    document.add_paragraph("Education")
    document.add_paragraph("B.Tech in Computer Science, 2024")
    buffer = BytesIO()
    document.save(buffer)
    upload = client.post(
        "/api/seeker/resumes",
        headers=auth(seeker_token),
        data={"file": (BytesIO(buffer.getvalue()), "alex-resume.docx")},
        content_type="multipart/form-data",
    )
    assert upload.status_code == 201
    assert {"Python", "React", "PostgreSQL"}.issubset(set(upload.json["resume"]["skills"]))
    parsed = upload.json["resume"]["parsed"]
    assert parsed["name"] == "Alex Morgan"
    assert parsed["email"] == "alex@example.test"
    assert parsed["years_experience"] == 2.0
    assert parsed["certifications"] == ["AWS Cloud Practitioner"]
    assert parsed["projects"] == ["Job Portal API"]
    assert "B.Tech in Computer Science, 2024" in parsed["education"]
    resume_payload = upload.json["resume"]
    assert 0 <= resume_payload["ats_score"] <= 100
    assert resume_payload["ats_label"]
    assert len(resume_payload["ats_checks"]) >= 8
    listed = client.get("/api/seeker/resumes", headers=auth(seeker_token))
    assert listed.json["items"][0]["ats_score"] == resume_payload["ats_score"]

    application = client.post(
        f"/api/jobs/{job_id}/apply",
        headers=auth(seeker_token),
        json={"cover_letter": "I am interested in the role."},
    )
    assert application.status_code == 201
    screening = application.json["application"]["screening"]
    assert screening["score"] > 0
    assert "Python" in screening["matched_skills"]

    ranking = client.get(f"/api/recruiter/jobs/{job_id}/applicants", headers=auth(recruiter_token))
    assert ranking.status_code == 200
    assert ranking.json["items"][0]["candidate"]["email"] == "alex@example.test"
    updated = client.patch(
        f"/api/recruiter/applications/{application.json['application']['id']}/status",
        headers=auth(recruiter_token),
        json={"status": "shortlisted"},
    )
    assert updated.json["status"] == "shortlisted"
    tracked = client.get("/api/seeker/applications", headers=auth(seeker_token))
    assert tracked.json["items"][0]["status"] == "shortlisted"


def test_create_job_with_minimal_payload(client):
    token = register(client, "minimal@example.test", "recruiter", company_name="Minimal Co")
    response = client.post("/api/recruiter/jobs", headers=auth(token), json={
        "title": "Support Engineer",
        "location": "Remote",
        "employment_type": "Full-time",
        "description": "Help customers use our Python and React products.",
    })
    assert response.status_code == 201
    job = response.json["job"]
    assert job["title"] == "Support Engineer"
    assert job["company"] == "Minimal Co"
    assert job["requirements"] == ""


def test_hr_manager_teams_shortlist_interview_and_assistant(client):
    recruiter_token = register(client, "hr.recruiter@example.test", "recruiter", company_name="Talent Co")
    recruiter_id = client.get("/api/auth/me", headers=auth(recruiter_token)).json["user"]["id"]
    job = client.post("/api/recruiter/jobs", headers=auth(recruiter_token), json={
        "title": "Platform Engineer",
        "location": "Remote",
        "employment_type": "Full-time",
        "description": "Build services with Python, Flask, PostgreSQL, and Docker.",
    }).json["job"]

    seeker_token = register(client, "hr.seeker@example.test", "seeker", full_name="Jamie Lee")
    document = Document()
    document.add_paragraph("Jamie Lee")
    document.add_paragraph("jamie@example.test | +1 555 010 3000")
    document.add_paragraph("Python Flask PostgreSQL Docker")
    document.add_paragraph("Projects")
    document.add_paragraph("Built a job portal API")
    document.add_paragraph("Education")
    document.add_paragraph("B.Tech in Computer Science")
    buffer = BytesIO()
    document.save(buffer)
    upload = client.post(
        "/api/seeker/resumes",
        headers=auth(seeker_token),
        data={"file": (BytesIO(buffer.getvalue()), "jamie.docx")},
        content_type="multipart/form-data",
    )
    assert upload.status_code == 201
    application = client.post(f"/api/jobs/{job['id']}/apply", headers=auth(seeker_token), json={}).json["application"]
    shortlist = client.patch(
        f"/api/recruiter/applications/{application['id']}/status",
        headers=auth(recruiter_token),
        json={"status": "shortlisted"},
    )
    assert shortlist.status_code == 200

    hr_token = register(client, "hr.manager@example.test", "hr_manager", company_name="Talent Co", full_name="Morgan")
    team = client.post("/api/hr/teams", headers=auth(hr_token), json={"name": "Engineering"})
    assert team.status_code == 201
    team_id = team.json["team"]["id"]
    assigned = client.post(
        f"/api/hr/teams/{team_id}/recruiters",
        headers=auth(hr_token),
        json={"recruiter_id": recruiter_id},
    )
    assert assigned.status_code == 201

    listed = client.get("/api/hr/shortlisted", headers=auth(hr_token))
    assert any(item["id"] == application["id"] for item in listed.json["items"])

    interview = client.post("/api/hr/interviews", headers=auth(hr_token), json={
        "application_id": application["id"],
        "scheduled_at": "2030-01-01T10:00:00Z",
        "mode": "Video call",
        "location": "meet.example.test",
    })
    assert interview.status_code == 201

    decision = client.patch(
        f"/api/hr/applications/{application['id']}/decision",
        headers=auth(hr_token),
        json={"decision": "approved", "note": "Strong fit."},
    )
    assert decision.status_code == 200
    assert decision.json["candidate"]["decision"] == "approved"

    overview = client.get("/api/hr/overview", headers=auth(hr_token)).json["counts"]
    assert overview["hires"] == 1
    performance = client.get("/api/hr/performance", headers=auth(hr_token)).json["items"]
    assert performance[0]["hires"] == 1

    assistant = client.post("/api/seeker/assistant", headers=auth(seeker_token), json={"message": "How is my resume score?"})
    assert assistant.status_code == 200
    assert assistant.json["ats"]["score"] > 0
    assert assistant.json["reply"]


def test_invalid_resume_upload_is_rejected(client):
    token = register(client, "invalid@example.test", "seeker", full_name="Invalid Upload")
    response = client.post(
        "/api/seeker/resumes",
        headers=auth(token),
        data={"file": (BytesIO(b"not a pdf"), "resume.pdf")},
        content_type="multipart/form-data",
    )
    assert response.status_code == 400
    assert "valid PDF" in response.json["error"]
