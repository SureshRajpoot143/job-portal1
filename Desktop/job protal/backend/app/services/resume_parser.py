import re
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from docx import Document
from pypdf import PdfReader


SKILL_TERMS = (
    "Python", "Java", "JavaScript", "TypeScript", "React", "Node.js", "Flask", "FastAPI",
    "Django", "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "AWS", "Azure", "GCP",
    "Docker", "Kubernetes", "Git", "Linux", "HTML", "CSS", "Bootstrap", "Tailwind",
    "Machine Learning", "Deep Learning", "Natural Language Processing", "NLP", "Scikit-learn",
    "TensorFlow", "PyTorch", "pandas", "NumPy", "Data Analysis", "Power BI", "Tableau",
    "REST API", "GraphQL", "Microservices", "C++", "C#", "Go", "Ruby", "PHP", "Spring",
    "Agile", "CI/CD", "Terraform", "Figma", "Excel",
)

EDUCATION_TERMS = ("b.tech", "b.e.", "bachelor", "master", "m.tech", "mca", "bca", "ph.d", "degree")
SECTION_HEADINGS = {
    "summary", "profile", "objective", "skills", "technical skills", "experience",
    "work experience", "employment", "education", "certification", "certifications",
    "projects", "selected projects", "awards", "publications", "languages", "references",
}


def extract_text(path, extension):
    if extension == ".pdf":
        pdf = PdfReader(str(path))
        if pdf.is_encrypted:
            raise ValueError("Password-protected PDF resumes are not supported.")
        if len(pdf.pages) > 100:
            raise ValueError("Resume PDF must contain no more than 100 pages.")
        pages = [page.extract_text() or "" for page in pdf.pages]
        text = "\n".join(pages)
    elif extension == ".docx":
        try:
            with ZipFile(path) as archive:
                entries = archive.infolist()
                if len(entries) > 1000 or sum(entry.file_size for entry in entries) > 25 * 1024 * 1024:
                    raise ValueError("DOCX resume contents exceed the processing limits.")
                if any(entry.flag_bits & 0x1 for entry in entries):
                    raise ValueError("Encrypted DOCX resumes are not supported.")
        except BadZipFile as error:
            raise ValueError("The uploaded file is not a valid DOCX document.") from error
        document = Document(path)
        text = "\n".join(paragraph.text for paragraph in document.paragraphs)
        for table in document.tables:
            text += "\n" + "\n".join(cell.text for row in table.rows for cell in row.cells)
    else:
        raise ValueError("Only PDF and DOCX resumes are supported.")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if len(text) > 1_000_000:
        raise ValueError("Extracted resume text exceeds the processing limit.")
    if not text:
        raise ValueError("No readable text was found in the uploaded resume.")
    return text


def find_skills(text):
    lowered = text.lower()
    found = []
    for skill in SKILL_TERMS:
        pattern = rf"(?<![\w+#]){re.escape(skill.lower())}(?![\w+#])"
        if re.search(pattern, lowered):
            found.append(skill)
    return sorted(found, key=str.casefold)


def parse_resume(text):
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    email_match = re.search(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", text, re.I)
    phone_match = re.search(r"(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)", text)
    name = next(
        (line for line in lines[:8] if len(line) < 80 and not re.search(r"[@\d]|resume|curriculum vitae", line, re.I)),
        "",
    )
    education = [line[:240] for line in lines if any(term in line.lower() for term in EDUCATION_TERMS)][:8]
    certifications = _section_lines(lines, ("certification", "certifications", "licenses"))
    projects = _section_lines(lines, ("projects", "selected projects"))
    experience = re.findall(r"\b(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b", text, re.I)
    return {
        "name": name,
        "email": email_match.group(0) if email_match else "",
        "phone": phone_match.group(0).strip() if phone_match else "",
        "skills": find_skills(text),
        "education": education,
        "certifications": certifications,
        "projects": projects,
        "years_experience": max((float(value) for value in experience), default=0),
    }


def _section_lines(lines, headings):
    result = []
    capture = False
    for line in lines:
        normalized = re.sub(r"[^a-z ]", "", line.casefold()).strip()
        if normalized in SECTION_HEADINGS:
            if capture:
                break
            if any(normalized == heading or normalized.startswith(f"{heading} ") for heading in headings):
                capture = True
            continue
        if not capture and any(normalized == heading for heading in headings):
            capture = True
        if capture:
            result.append(line[:240])
            if len(result) == 8:
                break
    return result
