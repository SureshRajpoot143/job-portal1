from datetime import datetime, timezone

from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from ..extensions import db
from ..models import (
    Application,
    HiringDecision,
    Interview,
    Job,
    JobSeeker,
    RecruitmentTeam,
    TeamMember,
    User,
)
from ..utils.auth import roles_required
from ..utils.validation import clean_text, json_object


hr_bp = Blueprint("hr", __name__)
DECISIONS = {"approved", "rejected"}
INTERVIEW_STATUSES = {"scheduled", "completed", "cancelled"}


def _current_hr():
    user = db.session.get(User, get_jwt_identity())
    return user.hr_manager if user else None


def _managed_recruiter_ids(hr_user_id):
    """Recruiters assigned to this HR manager's teams.

    If no recruiters have been assigned yet, fall back to every active
    recruiter so a new HR manager still sees a populated workspace.
    """
    team_ids = select(RecruitmentTeam.id).where(RecruitmentTeam.hr_manager_id == hr_user_id)
    assigned = set(db.session.scalars(select(TeamMember.recruiter_id).where(TeamMember.team_id.in_(team_ids))).all())
    if assigned:
        return assigned
    return set(db.session.scalars(select(User.id).where(User.role == "recruiter", User.is_active.is_(True))).all())


def _company_for(user):
    return user.recruiter.company_name if user and user.recruiter else ""


def _member_payload(member):
    return {
        "id": member.id,
        "recruiter_id": member.recruiter_id,
        "email": member.recruiter.email if member.recruiter else "",
        "company": _company_for(member.recruiter),
    }


def _team_payload(team):
    return {
        "id": team.id,
        "name": team.name,
        "created_at": team.created_at.isoformat(),
        "members": [_member_payload(member) for member in team.members],
    }


def _interview_payload(interview):
    application = interview.application
    seeker = application.seeker if application else None
    return {
        "id": interview.id,
        "application_id": interview.application_id,
        "scheduled_at": interview.scheduled_at.isoformat(),
        "mode": interview.mode,
        "location": interview.location or "",
        "notes": interview.notes or "",
        "status": interview.status,
        "candidate": (seeker.full_name or seeker.user.email) if seeker else "",
        "job": application.job.title if application and application.job else "",
    }


def _candidate_payload(application):
    screening = application.screening
    decision = application.decision
    interviews = sorted(application.interviews, key=lambda item: item.scheduled_at)
    upcoming = next((item for item in interviews if item.status == "scheduled"), interviews[-1] if interviews else None)
    seeker = application.seeker
    return {
        "id": application.id,
        "status": application.status,
        "candidate": (seeker.full_name or seeker.user.email) if seeker else "",
        "email": seeker.user.email if seeker and seeker.user else "",
        "job": application.job.title,
        "company": application.job.company,
        "job_id": application.job.id,
        "score": screening.score if screening else None,
        "recommendation": screening.recommendation if screening else "",
        "missing_skills": screening.missing_skills if screening else [],
        "decision": decision.decision if decision else None,
        "decision_note": decision.note if decision else None,
        "interview": _interview_payload(upcoming) if upcoming else None,
    }


def _parse_datetime(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("A date and time is required.")
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("Provide a valid date and time.") from error
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _scoped_application(application_id, recruiter_ids):
    application = db.session.scalar(
        select(Application)
        .where(Application.id == application_id)
        .options(
            selectinload(Application.job),
            selectinload(Application.seeker).selectinload(JobSeeker.user),
            selectinload(Application.screening),
            selectinload(Application.interviews),
            selectinload(Application.decision),
        )
    )
    if not application or application.job.recruiter_id not in recruiter_ids:
        return None
    return application


@hr_bp.get("/overview")
@roles_required("hr_manager")
def overview():
    hr = _current_hr()
    recruiter_ids = _managed_recruiter_ids(hr.user_id)
    team_ids = select(RecruitmentTeam.id).where(RecruitmentTeam.hr_manager_id == hr.user_id)
    counts = {
        "teams": db.session.scalar(select(func.count(RecruitmentTeam.id)).where(RecruitmentTeam.hr_manager_id == hr.user_id)) or 0,
        "recruiters": len(recruiter_ids),
        "assigned": db.session.scalar(select(func.count(func.distinct(TeamMember.recruiter_id))).where(TeamMember.team_id.in_(team_ids))) or 0,
        "open_jobs": db.session.scalar(select(func.count(Job.id)).where(Job.recruiter_id.in_(recruiter_ids), Job.is_active.is_(True))) or 0,
        "shortlisted": db.session.scalar(
            select(func.count(Application.id)).join(Job).where(Job.recruiter_id.in_(recruiter_ids), Application.status == "shortlisted")
        ) or 0,
        "interviews": db.session.scalar(
            select(func.count(Interview.id)).join(Application).join(Job).where(
                Job.recruiter_id.in_(recruiter_ids), Interview.status == "scheduled"
            )
        ) or 0,
        "hires": db.session.scalar(
            select(func.count(HiringDecision.id)).join(Application).join(Job).where(
                Job.recruiter_id.in_(recruiter_ids), HiringDecision.decision == "approved"
            )
        ) or 0,
    }
    return jsonify({"counts": counts})


@hr_bp.get("/teams")
@roles_required("hr_manager")
def list_teams():
    hr = _current_hr()
    teams = db.session.scalars(
        select(RecruitmentTeam)
        .where(RecruitmentTeam.hr_manager_id == hr.user_id)
        .options(selectinload(RecruitmentTeam.members).selectinload(TeamMember.recruiter).selectinload(User.recruiter))
        .order_by(RecruitmentTeam.created_at.desc())
    ).all()
    return jsonify({"items": [_team_payload(team) for team in teams]})


@hr_bp.post("/teams")
@roles_required("hr_manager")
def create_team():
    hr = _current_hr()
    data = json_object()
    if data is None:
        return jsonify({"error": "A JSON request body is required."}), 400
    try:
        name = clean_text(data.get("name"), "Team name", 160, required=True)
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    team = RecruitmentTeam(hr_manager_id=hr.user_id, name=name)
    db.session.add(team)
    db.session.commit()
    return jsonify({"team": _team_payload(team)}), 201


@hr_bp.delete("/teams/<team_id>")
@roles_required("hr_manager")
def delete_team(team_id):
    hr = _current_hr()
    team = db.session.scalar(
        select(RecruitmentTeam).where(RecruitmentTeam.id == team_id, RecruitmentTeam.hr_manager_id == hr.user_id)
    )
    if not team:
        return jsonify({"error": "Team not found."}), 404
    db.session.delete(team)
    db.session.commit()
    return jsonify({"id": team_id, "deleted": True})


@hr_bp.get("/recruiters")
@roles_required("hr_manager")
def list_recruiters():
    hr = _current_hr()
    recruiters = db.session.scalars(
        select(User)
        .where(User.role == "recruiter", User.is_active.is_(True))
        .options(selectinload(User.recruiter))
        .order_by(User.created_at.desc())
    ).all()
    teams = db.session.scalars(
        select(RecruitmentTeam)
        .where(RecruitmentTeam.hr_manager_id == hr.user_id)
        .options(selectinload(RecruitmentTeam.members))
    ).all()
    assignment = {}
    for team in teams:
        for member in team.members:
            assignment.setdefault(member.recruiter_id, []).append({"id": team.id, "name": team.name})
    job_counts = dict(
        db.session.execute(
            select(Job.recruiter_id, func.count(Job.id)).group_by(Job.recruiter_id)
        ).all()
    )
    return jsonify({"items": [{
        "id": user.id,
        "email": user.email,
        "company": _company_for(user),
        "jobs": int(job_counts.get(user.id, 0)),
        "teams": assignment.get(user.id, []),
    } for user in recruiters]})


@hr_bp.post("/teams/<team_id>/recruiters")
@roles_required("hr_manager")
def assign_recruiter(team_id):
    hr = _current_hr()
    team = db.session.scalar(
        select(RecruitmentTeam).where(RecruitmentTeam.id == team_id, RecruitmentTeam.hr_manager_id == hr.user_id)
    )
    if not team:
        return jsonify({"error": "Team not found."}), 404
    data = json_object() or {}
    recruiter = db.session.get(User, data.get("recruiter_id"))
    if not recruiter or recruiter.role != "recruiter" or not recruiter.is_active:
        return jsonify({"error": "Choose an active recruiter to assign."}), 400
    existing = db.session.scalar(
        select(TeamMember).where(TeamMember.team_id == team.id, TeamMember.recruiter_id == recruiter.id)
    )
    if existing:
        return jsonify({"error": "That recruiter is already on this team."}), 409
    member = TeamMember(team_id=team.id, recruiter_id=recruiter.id)
    db.session.add(member)
    db.session.commit()
    return jsonify({"member": _member_payload(member)}), 201


@hr_bp.delete("/teams/<team_id>/recruiters/<recruiter_id>")
@roles_required("hr_manager")
def unassign_recruiter(team_id, recruiter_id):
    hr = _current_hr()
    team = db.session.scalar(
        select(RecruitmentTeam).where(RecruitmentTeam.id == team_id, RecruitmentTeam.hr_manager_id == hr.user_id)
    )
    if not team:
        return jsonify({"error": "Team not found."}), 404
    member = db.session.scalar(
        select(TeamMember).where(TeamMember.team_id == team.id, TeamMember.recruiter_id == recruiter_id)
    )
    if not member:
        return jsonify({"error": "Recruiter is not on this team."}), 404
    db.session.delete(member)
    db.session.commit()
    return jsonify({"removed": True})


@hr_bp.get("/shortlisted")
@roles_required("hr_manager")
def shortlisted():
    hr = _current_hr()
    recruiter_ids = _managed_recruiter_ids(hr.user_id)
    applications = db.session.scalars(
        select(Application)
        .join(Job)
        .where(Job.recruiter_id.in_(recruiter_ids), Application.status.in_(("shortlisted", "hired")))
        .options(
            selectinload(Application.job),
            selectinload(Application.seeker).selectinload(JobSeeker.user),
            selectinload(Application.screening),
            selectinload(Application.interviews),
            selectinload(Application.decision),
        )
        .order_by(Application.created_at.desc())
        .limit(200)
    ).all()
    return jsonify({"items": [_candidate_payload(application) for application in applications]})


@hr_bp.patch("/applications/<application_id>/decision")
@roles_required("hr_manager")
def decide(application_id):
    hr = _current_hr()
    recruiter_ids = _managed_recruiter_ids(hr.user_id)
    application = _scoped_application(application_id, recruiter_ids)
    if not application:
        return jsonify({"error": "Application not found."}), 404
    data = json_object()
    decision = data.get("decision") if isinstance(data, dict) else None
    if decision not in DECISIONS:
        return jsonify({"error": "Decision must be approved or rejected."}), 400
    note = clean_text(data.get("note"), "Note", 1000) if data.get("note") is not None else ""
    if application.decision:
        application.decision.decision = decision
        application.decision.note = note
        application.decision.decided_by = hr.user_id
    else:
        application.decision = HiringDecision(
            decision=decision, note=note, decided_by=hr.user_id
        )
    application.status = "hired" if decision == "approved" else "rejected"
    db.session.commit()
    return jsonify({"candidate": _candidate_payload(application)})


@hr_bp.get("/interviews")
@roles_required("hr_manager")
def list_interviews():
    hr = _current_hr()
    recruiter_ids = _managed_recruiter_ids(hr.user_id)
    interviews = db.session.scalars(
        select(Interview)
        .join(Application)
        .join(Job)
        .where(Job.recruiter_id.in_(recruiter_ids))
        .options(
            selectinload(Interview.application).selectinload(Application.job),
            selectinload(Interview.application).selectinload(Application.seeker).selectinload(JobSeeker.user),
        )
        .order_by(Interview.scheduled_at.desc())
        .limit(200)
    ).all()
    return jsonify({"items": [_interview_payload(interview) for interview in interviews]})


@hr_bp.post("/interviews")
@roles_required("hr_manager")
def schedule_interview():
    hr = _current_hr()
    recruiter_ids = _managed_recruiter_ids(hr.user_id)
    data = json_object()
    if data is None:
        return jsonify({"error": "A JSON request body is required."}), 400
    application = _scoped_application(data.get("application_id"), recruiter_ids)
    if not application:
        return jsonify({"error": "Application not found."}), 404
    if application.status not in ("shortlisted", "reviewing", "hired"):
        return jsonify({"error": "Shortlist the candidate before scheduling an interview."}), 400
    try:
        scheduled_at = _parse_datetime(data.get("scheduled_at"))
        mode = clean_text(data.get("mode") or "Video call", "Mode", 40, required=True)
        location = clean_text(data.get("location"), "Location", 300)
        notes = clean_text(data.get("notes"), "Notes", 1000)
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    interview = Interview(
        application_id=application.id,
        scheduled_by=hr.user_id,
        scheduled_at=scheduled_at,
        mode=mode,
        location=location,
        notes=notes,
    )
    db.session.add(interview)
    db.session.commit()
    return jsonify({"interview": _interview_payload(interview)}), 201


@hr_bp.patch("/interviews/<interview_id>")
@roles_required("hr_manager")
def update_interview(interview_id):
    hr = _current_hr()
    recruiter_ids = _managed_recruiter_ids(hr.user_id)
    interview = db.session.scalar(
        select(Interview)
        .where(Interview.id == interview_id)
        .options(
            selectinload(Interview.application).selectinload(Application.job),
            selectinload(Interview.application).selectinload(Application.seeker).selectinload(JobSeeker.user),
        )
    )
    if not interview or interview.application.job.recruiter_id not in recruiter_ids:
        return jsonify({"error": "Interview not found."}), 404
    data = json_object()
    status = data.get("status") if isinstance(data, dict) else None
    if status not in INTERVIEW_STATUSES:
        return jsonify({"error": "Status must be scheduled, completed, or cancelled."}), 400
    interview.status = status
    db.session.commit()
    return jsonify({"interview": _interview_payload(interview)})


@hr_bp.get("/performance")
@roles_required("hr_manager")
def performance():
    hr = _current_hr()
    recruiter_ids = _managed_recruiter_ids(hr.user_id)
    rows = []
    if recruiter_ids:
        recruiters = db.session.scalars(
            select(User).where(User.id.in_(recruiter_ids)).options(selectinload(User.recruiter))
        ).all()
        for recruiter in recruiters:
            jobs = db.session.scalar(select(func.count(Job.id)).where(Job.recruiter_id == recruiter.id)) or 0
            applications = db.session.scalar(
                select(func.count(Application.id)).join(Job).where(Job.recruiter_id == recruiter.id)
            ) or 0
            shortlisted = db.session.scalar(
                select(func.count(Application.id)).join(Job).where(
                    Job.recruiter_id == recruiter.id, Application.status == "shortlisted"
                )
            ) or 0
            hires = db.session.scalar(
                select(func.count(HiringDecision.id)).join(Application).join(Job).where(
                    Job.recruiter_id == recruiter.id, HiringDecision.decision == "approved"
                )
            ) or 0
            interviews = db.session.scalar(
                select(func.count(Interview.id)).join(Application).join(Job).where(Job.recruiter_id == recruiter.id)
            ) or 0
            rows.append({
                "recruiter_id": recruiter.id,
                "email": recruiter.email,
                "company": _company_for(recruiter),
                "jobs": jobs,
                "applications": applications,
                "shortlisted": shortlisted,
                "hires": hires,
                "interviews": interviews,
            })
    return jsonify({"items": rows})
