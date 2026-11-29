import re

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .resume_parser import find_skills


ALGORITHM_NAME = "TF-IDF cosine similarity + required-skill coverage v1"
ATS_ALGORITHM_NAME = "Resume ATS readiness checklist v1"


def ats_score(parsed, text):
    """Score how well a resume is structured for applicant-tracking systems.

    This is a transparent checklist heuristic over the parsed resume, not a
    prediction of hiring success. It returns a 0-100 percentage plus per-check
    detail so the seeker can see what to improve.
    """
    text = text or ""
    skills = parsed.get("skills") or []
    education = parsed.get("education") or []
    projects = parsed.get("projects") or []
    certifications = parsed.get("certifications") or []
    years = float(parsed.get("years_experience") or 0)
    words = len(re.findall(r"[A-Za-z0-9]+", text))
    headings = sum(
        1
        for heading in ("summary", "profile", "objective", "skills", "experience", "education", "projects", "certification")
        if re.search(
            rf"(?im)^\s*[#*•\-–]*\s*(?:technical\s+|professional\s+|work\s+)?{heading}s?\b",
            text,
        )
    )

    checks = []

    def add(label, earned, maximum, detail):
        checks.append({
            "label": label,
            "earned": round(float(earned), 1),
            "max": maximum,
            "detail": detail,
        })

    contact = (8 if parsed.get("email") else 0) + (7 if parsed.get("phone") else 0)
    add("Contact details", contact, 15, "Email and phone so recruiters can reach you.")

    add("Name header", 5 if parsed.get("name") else 0, 5, "A clear name at the top of the resume.")

    skill_points = min(len(skills), 10) * 2.0
    add("Skills", skill_points, 20, f"{len(skills)} skill keyword(s) detected (10 needed for full marks).")

    add("Education", 15 if education else 0, 15, "A recognizable education line or degree.")

    if years > 0:
        experience_points = 15
    elif re.search(r"\b(experience|internship|worked|employment)\b", text, re.I):
        experience_points = 8
    else:
        experience_points = 0
    add("Experience", experience_points, 15, "Stated years or clear experience/internship wording.")

    add("Projects", 10 if projects else 0, 10, "A dedicated projects section with concrete work.")
    add("Certifications", 5 if certifications else 0, 5, "A certifications section, if applicable.")

    if 200 <= words <= 900:
        length_points = 10
        length_detail = f"{words} words — a recruiter-friendly length."
    elif 100 <= words <= 1500:
        length_points = 6
        length_detail = f"{words} words — acceptable, but aim for 200-900."
    else:
        length_points = 2
        length_detail = f"{words} words — too short or too long for most ATS parsers."
    add("Length & readability", length_points, 10, length_detail)

    section_points = min(headings, 5) * 1.0
    add("Standard sections", section_points, 5, f"{headings} standard heading(s) found (5 for full marks).")

    total = round(min(100.0, sum(check["earned"] for check in checks)), 1)
    if total >= 80:
        label = "Excellent"
    elif total >= 60:
        label = "Good"
    elif total >= 40:
        label = "Fair"
    else:
        label = "Needs work"

    by_label = {check["label"]: check for check in checks}
    groups = (
        ("Profile & contact", "Email, phone and a clear name header.", ("Contact details", "Name header")),
        ("Skills", "Relevant skill keywords found in the resume.", ("Skills",)),
        ("Experience", "Work history, duration and project evidence.", ("Experience", "Projects")),
        ("Education", "A recognisable degree or education line.", ("Education",)),
        (
            "Structure & extras",
            "Length, section headings and certifications.",
            ("Certifications", "Length & readability", "Standard sections"),
        ),
    )
    categories = []
    for category_label, detail, members in groups:
        earned = sum(by_label[member]["earned"] for member in members)
        maximum = sum(by_label[member]["max"] for member in members)
        categories.append({
            "label": category_label,
            "detail": detail,
            "earned": round(earned, 1),
            "max": maximum,
            "score": round((earned / maximum) * 100, 1) if maximum else 0.0,
        })

    return {
        "score": total,
        "label": label,
        "algorithm": ATS_ALGORITHM_NAME,
        "checks": checks,
        "categories": categories,
    }


def screen_resume(resume_text, job_text, required_skills=None):
    required = sorted(set(required_skills or find_skills(job_text)), key=str.casefold)
    resume_skills = set(find_skills(resume_text))
    matched = [skill for skill in required if skill in resume_skills]
    missing = [skill for skill in required if skill not in resume_skills]

    semantic = 0.0
    try:
        matrix = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=12000).fit_transform(
            [resume_text, job_text]
        )
        semantic = float(cosine_similarity(matrix[0:1], matrix[1:2])[0, 0])
    except ValueError:
        pass

    coverage = len(matched) / len(required) if required else semantic
    score = round(max(0.0, min(100.0, (0.65 * semantic + 0.35 * coverage) * 100)), 1)
    suggestions = _suggestions(missing, resume_text)
    if score >= 75:
        recommendation = "Strong alignment"
    elif score >= 50:
        recommendation = "Potential alignment"
    else:
        recommendation = "Limited alignment"
    return {
        "score": score,
        "matched_skills": matched,
        "missing_skills": missing,
        "suggestions": suggestions,
        "recommendation": recommendation,
        "algorithm": ALGORITHM_NAME,
    }


def job_skills_from_text(text):
    return find_skills(text)


def _suggestions(missing, resume_text):
    suggestions = []
    if missing:
        suggestions.append(
            "If you have hands-on experience with these requested skills, make that experience easier to find: "
            + ", ".join(missing[:8])
            + "."
        )
    if not re.search(r"\b(project|built|developed|implemented|created)\b", resume_text, re.I):
        suggestions.append("Add concise project examples describing your contribution and measurable outcome.")
    if not re.search(r"\b\d+(?:\.\d+)?\s*(?:years?|yrs?)\b", resume_text, re.I):
        suggestions.append("Clarify the duration and scope of relevant work or project experience.")
    if not suggestions:
        suggestions.append("Tailor the summary and project evidence to the responsibilities in this job description.")
    return suggestions[:3]
