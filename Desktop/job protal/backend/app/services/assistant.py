"""A small, transparent rule-based career assistant for job seekers.

It combines the seeker's profile, latest resume ATS report, and recommended
jobs to produce practical next steps. This is deliberately explainable: no
hidden model, no hiring decisions, no invented facts.
"""

DISCLAIMER = (
    "This assistant uses rules over your profile, resume, and job matches. "
    "It offers suggestions only and never makes hiring decisions."
)

SUGGESTIONS = [
    "How is my resume score?",
    "Which skills should I add?",
    "What jobs fit me?",
    "How do I prepare for interviews?",
]


def _first_name(profile):
    value = profile.get("full_name") or profile.get("name") or ""
    value = value.strip()
    return value.split()[0] if value else "there"


def _skills_gap(recommendations):
    counts = {}
    for item in recommendations:
        for skill in item.get("missing_skills") or []:
            counts[skill] = counts.get(skill, 0) + 1
    return sorted(counts.items(), key=lambda pair: (-pair[1], pair[0].casefold()))


def career_advice(profile, resume, ats, recommendations, message=""):
    name = _first_name(profile)
    text = (message or "").strip().lower()
    tips = []
    resume_tips = []
    if ats:
        for check in ats.get("checks", []):
            if check["earned"] < check["max"]:
                resume_tips.append(
                    f"{check['label']}: {check['detail']} (+{round(check['max'] - check['earned'], 1)} pts)"
                )
    gap = _skills_gap(recommendations)

    if not resume:
        tips.append("Upload a PDF or DOCX resume on My profile so I can score it and rank roles for you.")
    elif ats:
        tips.append(
            f"Your latest resume scores {ats['score']}% for ATS readiness ({ats['label'].lower()})."
        )
        if resume_tips:
            tips.append("Start with: " + resume_tips[0])

    if recommendations:
        top = recommendations[0]
        tips.append(
            f"Your strongest current match is {top['title']} at {top['company']} ({top['score']}% text match)."
        )
    elif resume:
        tips.append("No matches yet. Browse Find a job and apply to a few roles to improve recommendations.")

    if gap:
        tips.append("Skills that appear most often in your missing lists: " + ", ".join(skill for skill, _ in gap[:5]) + ".")

    tips = tips[:4]

    if any(word in text for word in ("ats", "score", "resume", "format", "keyword")):
        if not resume:
            reply = f"Hi {name} — I don't see a resume yet. Upload one on My profile and I'll compute an ATS score with a full breakdown."
        else:
            lines = [f"Hi {name} — your resume's ATS score is {ats['score']}% ({ats['label']})."]
            if resume_tips:
                lines.append("The quickest wins:")
                lines.extend(f"• {item}" for item in resume_tips[:3])
            else:
                lines.append("It already covers the main ATS checks. Tailor the summary to each role before applying.")
            reply = "\n".join(lines)
    elif any(word in text for word in ("skill", "learn", "course", "gap")):
        if gap:
            reply = (
                f"Hi {name} — across your matching jobs, these skills show up most in the 'missing' lists: "
                + ", ".join(skill for skill, _ in gap[:6])
                + ". Add only the ones you genuinely have, with a concrete project or result as evidence."
            )
        else:
            reply = f"Hi {name} — I don't see a clear skills gap from your current matches. Apply to a few more roles so I can compare."
    elif any(word in text for word in ("job", "role", "recommend", "apply", "match")):
        if recommendations:
            lines = [f"Hi {name} — here are roles that fit your resume today:"]
            for item in recommendations[:3]:
                lines.append(f"• {item['title']} at {item['company']} — {item['score']}% match")
            lines.append("Open For you to see matched and missing skills for each.")
            reply = "\n".join(lines)
        else:
            reply = f"Hi {name} — I need a resume and a few active jobs before I can recommend roles. Upload a resume, then check For you."
    elif "interview" in text:
        reply = (
            f"Hi {name} — for interviews, prepare three concrete project stories (problem, action, measurable result), "
            "re-read the job's required skills, and prepare one question about the team's goals. "
            "If you've scheduled an interview, confirm the time and format on My applications."
        )
    elif any(word in text for word in ("salary", "pay", "compensation")):
        reply = (
            f"Hi {name} — salary is best negotiated with role-specific data. Check the posted range on the job, "
            "compare similar roles in the same location, and anchor on the value you bring rather than a single number."
        )
    else:
        reply = (
            f"Hi {name} — I can help with your resume ATS score, skills to strengthen, matching jobs, and interview prep. "
            "Ask me one of the suggestions below to get started."
        )

    return {
        "reply": reply,
        "tips": tips,
        "suggestions": SUGGESTIONS,
        "ats": {"score": ats["score"], "label": ats["label"]} if ats else None,
        "disclaimer": DISCLAIMER,
    }
