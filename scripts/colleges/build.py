#!/usr/bin/env python3
"""Turns scripts/colleges/raw/ into src/data/colleges.js: every college the app
lists, and the top 30 for each major. Run fetch.py first.

The ranking is Clearpath's own, from public data, so it can be explained and
rebuilt. A college must graduate a real number of people in the major to be
listed at all. After that it is scored on four things, weighted by the kind of
major:

  research  top-cited papers in the field since 2019 (OpenAlex)
  students  how selective the college is and how many finish
  pay       what its graduates in that major earn four years on
  size      how many people graduate in the major each year, up to a point: past
            that a program is simply big
  focus     how much of the college is that field, for the arts
"""
import csv, io, json, math, pathlib, re, statistics as st, zipfile
from urllib.parse import urlparse

HERE = pathlib.Path(__file__).parent
RAW = HERE / "raw"
OUT = HERE / "../../src/data/colleges.js"
TOP = 30

# The four or five weights, and `enough`: how many graduates a year is plenty.
SCIENCE      = dict(research=.44, students=.30, pay=.12, size=.14, enough=100)
ENGINEERING  = dict(research=.50, students=.24, pay=.14, size=.12, enough=80)
BUSINESS     = dict(research=.22, students=.40, pay=.26, size=.12, enough=200)
PEOPLE       = dict(research=.42, students=.40, pay=.04, size=.14, enough=100)
HEALTH       = dict(research=.30, students=.34, pay=.14, size=.22, enough=150)
ARCHITECTURE = dict(research=.12, students=.40, pay=.10, size=.22, focus=.16, enough=100)
ART          = dict(students=.36, size=.36, focus=.28, enough=400)
STAGE        = dict(students=.50, size=.26, focus=.24, enough=100)

# Plenty of business schools give one general degree with a concentration inside
# it, so a share of those count toward finance, accounting and marketing.
GENERAL_BUSINESS = [("5201", .25), ("5202", .25), ("5213", .25), ("5299", .25)]

# major id (as in src/data/majors.js): (CIP codes, fewest graduates a year, research field, weights)
MAJORS = {
    "computer-science": (["1107", "1101", "1104", "1409"], 40, "cs", ENGINEERING),
    "data-science": (["2705", "3070", "3071", "2706"], 20, "stats", ENGINEERING),
    "mechanical-engineering": (["1419"], 18, "mech", ENGINEERING),
    "aerospace-engineering": (["1402"], 10, "aero", ENGINEERING),
    "electrical-engineering": (["1410", "1409", "1447"], 18, "ee", ENGINEERING),
    "civil-engineering": (["1408"], 12, "civil", ENGINEERING),
    "chemical-engineering": (["1407"], 12, "cheme", ENGINEERING),
    "biomedical-engineering": (["1405"], 15, "bme", ENGINEERING),
    "biology": (["2601", "2602", "2604", "2605", "2608", "2609"], 60, "bio", SCIENCE),
    "neuroscience": (["2615", "3024"], 20, "neuro", SCIENCE),
    "chemistry": (["4005"], 12, "chem", SCIENCE),
    "physics": (["4008"], 10, "physics", SCIENCE),
    "mathematics": (["2701", "2703"], 15, "math", SCIENCE),
    "environmental-science": (["0301", "0302", "0305", "4006"], 20, "env", SCIENCE),
    "nursing": (["5138"], 50, "nursing", HEALTH),
    "public-health": (["5122"], 25, "pubhealth", HEALTH),
    "kinesiology": (["3105", "2609", "5123"], 40, "kines", HEALTH),
    "business": (["5201", "5202", "5207", "5213", "5299", "5203", "5208", "5214", "5210", "5211", "5212"], 60, "mgmt", BUSINESS),
    "finance": (["5208", *GENERAL_BUSINESS], 40, "finance", BUSINESS),
    "accounting": (["5203", *GENERAL_BUSINESS], 25, "accounting", BUSINESS),
    "marketing": (["5214", *GENERAL_BUSINESS], 30, "marketing", BUSINESS),
    "economics": (["4506"], 30, "econ", PEOPLE),
    "psychology": (["4201", "4227", "4228"], 50, "psych", PEOPLE),
    "political-science": (["4510"], 30, "polisci", PEOPLE),
    "international-relations": (["4509", "3020"], 20, "polisci", PEOPLE),
    "history": (["5401"], 15, "history", PEOPLE),
    "english": (["2301", "2313", "2314"], 20, "lit", PEOPLE),
    "communications": (["0901", "0904", "0907", "0909", "0910"], 50, "comm", PEOPLE),
    "languages": (["1601", "1603", "1605", "1609", "1612", "1602", "1604", "1611"], 12, "ling", PEOPLE),
    "education": (["1301", "1312", "1313", "1310"], 40, "educ", PEOPLE),
    "architecture": (["0402", "0409"], 15, "arch", ARCHITECTURE),
    "art-design": (["5004", "5007", "5001"], 40, None, ART),
    "film": (["5006"], 25, None, STAGE),
    "music": (["5009"], 25, None, STAGE),
    "theatre": (["5005"], 15, None, STAGE),
}

# What people call them. Everything else is tidied by rule below.
NAMES = {
    "Massachusetts Institute of Technology": "MIT",
    "California Institute of Technology": "Caltech",
    "Columbia University in the City of New York": "Columbia University",
    "The University of Texas at Austin": "UT Austin",
    "The University of Texas at Dallas": "UT Dallas",
    "The University of Texas at Arlington": "UT Arlington",
    "The University of Texas at San Antonio": "UT San Antonio",
    "Texas A & M University-College Station": "Texas A&M University",
    "Texas A&M University-College Station": "Texas A&M University",
    "University of California-Los Angeles": "UCLA",
    "University of California-Berkeley": "UC Berkeley",
    "University of California-San Diego": "UC San Diego",
    "University of California-Davis": "UC Davis",
    "University of California-Irvine": "UC Irvine",
    "University of California-Santa Barbara": "UC Santa Barbara",
    "University of California-Santa Cruz": "UC Santa Cruz",
    "University of California-Riverside": "UC Riverside",
    "University of California-Merced": "UC Merced",
    "Georgia Institute of Technology-Main Campus": "Georgia Tech",
    "University of Illinois Urbana-Champaign": "University of Illinois",
    "Virginia Polytechnic Institute and State University": "Virginia Tech",
    "Pennsylvania State University-Main Campus": "Penn State",
    "The Pennsylvania State University": "Penn State",
    "Ohio State University-Main Campus": "Ohio State University",
    "North Carolina State University at Raleigh": "NC State",
    "University of North Carolina at Chapel Hill": "UNC Chapel Hill",
    "University of Michigan-Ann Arbor": "University of Michigan",
    "University of Washington-Seattle Campus": "University of Washington",
    "University of Colorado Boulder": "CU Boulder",
    "University of Maryland-College Park": "University of Maryland",
    "University of Minnesota-Twin Cities": "University of Minnesota",
    "University of Wisconsin-Madison": "University of Wisconsin",
    "University of Massachusetts-Amherst": "UMass Amherst",
    "Indiana University-Bloomington": "Indiana University",
    "Louisiana State University and Agricultural & Mechanical College": "Louisiana State University",
    "The University of Tennessee-Knoxville": "University of Tennessee",
    "University of Nebraska-Lincoln": "University of Nebraska",
    "University of Missouri-Columbia": "University of Missouri",
    "University of Oklahoma-Norman Campus": "University of Oklahoma",
    "Oklahoma State University-Main Campus": "Oklahoma State University",
    "University of South Carolina-Columbia": "University of South Carolina",
    "Arizona State University Campus Immersion": "Arizona State University",
    "California Polytechnic State University-San Luis Obispo": "Cal Poly San Luis Obispo",
    "California State Polytechnic University-Pomona": "Cal Poly Pomona",
    "Rutgers University-New Brunswick": "Rutgers University",
    "Washington University in St Louis": "Washington University in St. Louis",
    "University of Alabama at Birmingham": "UAB",
    "Colorado State University-Fort Collins": "Colorado State University",
    "Tulane University of Louisiana": "Tulane University",
    "The University of Alabama": "University of Alabama",
    "Miami University-Oxford": "Miami University (Ohio)",
    "University of Pittsburgh-Pittsburgh Campus": "University of Pittsburgh",
    "Savannah College of Art and Design": "SCAD",
    "The University of Tampa": "University of Tampa",
    "Stony Brook University": "Stony Brook University",
    "University at Buffalo": "University at Buffalo",
    "Brigham Young University": "Brigham Young University",
}

# Two campuses that share one website, where the domain alone would credit the
# wrong one with the research. OpenAlex name -> Scorecard name.
SAME_SITE = {"Arizona State University": "Arizona State University Campus Immersion"}
# Colleges whose web address has changed. OpenAlex still has the old one.
MOVED = {"wustl.edu": "washu.edu", "cua.edu": "catholic.edu", "uaf.edu": "alaska.edu"}


def tidy(name):
    if name in NAMES:
        return NAMES[name]
    name = re.sub(r"-(Main Campus|Main|Ann Arbor)$", "", name)
    m = re.match(r"^(California State University|University of [A-Z][\w ]+|Purdue University|Indiana University|State University of New York|SUNY)-(.+)$", name)
    if m:
        name = f"{m[1]}, {m[2]}"
    return name.replace(" & ", " and ") if "A & M" not in name else name.replace("A & M", "A&M")


def domain(url):
    host = urlparse(url if "//" in (url or "") else "//" + (url or "")).hostname or ""
    return ".".join(host.lower().split(".")[-2:])


def words(name):
    return set(re.findall(r"[a-z]+", name.lower())) - {"the", "of", "at", "and", "in", "main", "campus", "university", "college"}


def rows(name):
    with zipfile.ZipFile(RAW / name) as z:
        inside = next(n for n in z.namelist() if n.endswith(".csv") and not n.startswith("__"))
        with z.open(inside) as f:
            yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))


def number(text):
    """The Scorecard writes NA, NULL or PS (privacy suppressed) where there is no number."""
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def load():
    colleges = {}
    for r in rows("institution.zip"):
        a = lambda k: number(r[k])
        # Open now, not for profit, mostly four year degrees, and not open to everyone.
        if r["CURROPER"] != "1" or r["CONTROL"] == "3" or r["PREDDEG"] != "3" or r["STABBR"] == "PR" or not a("ADM_RATE"):
            continue
        sat = [a("SATVR25"), a("SATMT25"), a("SATVR75"), a("SATMT75")]
        act = [a("ACTCM25"), a("ACTCM75")]
        colleges[r["UNITID"]] = dict(
            id=int(r["UNITID"]), raw=r["INSTNM"], name=tidy(r["INSTNM"]), city=r["CITY"], state=r["STABBR"],
            public=r["CONTROL"] == "1", size=a("UGDS") or 0, site=domain(r["INSTURL"]),
            admit=a("ADM_RATE"), grad=a("C150_4_POOLED_SUPP"), avg=a("SAT_AVG"),
            sat=[int(sat[0] + sat[1]), int(sat[2] + sat[3])] if all(sat) else None,
            act=[int(x) for x in act] if all(act) else None,
            tests={"1": "required", "3": "blind"}.get(r["ADMCON7"], "optional"), progs={})
    for r in rows("field.zip"):
        if r["CREDLEV"] != "3" or r["UNITID"] not in colleges:
            continue
        n = [x for x in (number(r["IPEDSCOUNT1"]), number(r["IPEDSCOUNT2"])) if x is not None]
        colleges[r["UNITID"]]["progs"][r["CIPCODE"].zfill(4)] = dict(
            n=sum(n) / len(n) if n else 0, pay=number(r["EARN_MDN_4YR"]) or number(r["EARN_MDN_5YR"]))
    return {c["id"]: c for c in colleges.values()}


def research(colleges):
    """field -> {college id: top-cited papers}, matching the two sources by website."""
    raw = json.loads((RAW / "openalex.json").read_text())
    by_site = {}
    for c in colleges.values():
        by_site.setdefault(c["site"], []).append(c)
    match = {}
    for oid, (name, url, kind, country) in raw["places"].items():
        if country != "US" or kind != "education":
            continue
        site = domain(url)
        found = by_site.get(MOVED.get(site, site), [])
        if name in SAME_SITE:
            found = [c for c in colleges.values() if c["raw"] == SAME_SITE[name]]
        if found:
            # The campus the name mentions, and the biggest one when it mentions none.
            match[oid] = max(found, key=lambda c: (len(words(name) & words(c["raw"])), c["size"]))["id"]
    out = {}
    for field, rows in raw["counts"].items():
        got = out.setdefault(field, {})
        for oid, n in rows:
            if oid in match:
                got[match[oid]] = got.get(match[oid], 0) + n
    return out


def scale(values):
    """0 to 1 across the colleges that offer the major, None staying None."""
    known = [v for v in values if v is not None]
    if not known:
        return [None] * len(values)
    lo, hi = min(known), max(known)
    return [None if v is None else (v - lo) / ((hi - lo) or 1) for v in values]


def rank(colleges, papers, codes, least, field, weights):
    pool = []
    weights = dict(weights)
    enough = weights.pop("enough")
    codes = dict(k if isinstance(k, tuple) else (k, 1) for k in codes)
    for c in colleges.values():
        n = sum(c["progs"][k]["n"] * share for k, share in codes.items() if k in c["progs"])
        if n < least:
            continue
        paid = [(c["progs"][k]["pay"], c["progs"][k]["n"] * share) for k, share in codes.items() if k in c["progs"] and c["progs"][k]["pay"]]
        pay = sum(p * max(w, 1) for p, w in paid) / sum(max(w, 1) for _, w in paid) if paid else None
        total = sum(p["n"] for p in c["progs"].values()) or 1
        pool.append((c, n, pay, n / total))
    cs = [c for c, *_ in pool]
    grad = scale([c["grad"] for c in cs])
    door = scale([-math.log(c["admit"]) for c in cs])
    tests = scale([c["avg"] for c in cs])
    students = [st.mean([x for x in t if x is not None]) for t in zip(grad, door, tests)]
    part = dict(
        students=scale(students),
        size=scale([math.log(min(n, enough)) for _, n, _, _ in pool]),
        pay=scale([p and math.log(p) for _, _, p, _ in pool]),
        focus=scale([f ** 0.5 for *_, f in pool]),
        research=scale([papers[field].get(c["id"], 0) ** .25 for c in cs]) if field else [0] * len(cs),
    )
    scored = []
    for i, c in enumerate(cs):
        # Pay is hidden for small programs, so score those on the rest.
        have = {k: w for k, w in weights.items() if part[k][i] is not None}
        scored.append((sum(part[k][i] * w for k, w in have.items()) / sum(have.values()), c["id"], {k: round(part[k][i], 2) for k in have}))
    scored.sort(reverse=True)
    return scored[:TOP]


def main(show=None):
    colleges = load()
    papers = research(colleges)
    tops = {m: rank(colleges, papers, *spec) for m, spec in MAJORS.items()}
    if show:
        for m in show:
            print("\n##", m)
            for i, (s, cid, parts) in enumerate(tops[m], 1):
                print(f"{i:2} {s:.2f} {colleges[cid]['name']:<38}", parts)
        return
    used = sorted({cid for rows in tops.values() for _, cid, _ in rows}, key=lambda i: colleges[i]["name"])
    js = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    lines = []
    for cid in used:
        c = colleges[cid]
        lines.append("  " + js([cid, c["name"], c["city"], c["state"], 1 if c["public"] else 0, round(c["admit"], 4), c["sat"], c["act"], c["tests"]]) + ",")
    OUT.write_text(f"""// Generated by scripts/colleges/build.py. Change that and rerun it, not this file.
//
// Acceptance rates and test scores: College Scorecard, US Department of Education,
// fetched December 2026. TOP_COLLEGES is Clearpath's own order, from public data;
// build.py says how.

// id, name, city, state, public, acceptance rate, middle half of SAT scores, of ACT scores, test policy
const ROWS = [
{chr(10).join(lines)}
]

export const COLLEGE_MAP = Object.fromEntries(
  ROWS.map(([id, name, city, state, isPublic, admit, sat, act, tests]) => [
    id,
    {{ id, name, city, state, isPublic: !!isPublic, admit, sat, act, tests }},
  ])
)

/** The top {TOP} for each major in majors.js, best first. */
export const TOP_COLLEGES = {{
{chr(10).join(f"  {js(m)}: {js([cid for _, cid, _ in rows])}," for m, rows in tops.items())}
}}
""")
    print(len(used), "colleges,", {m: len(r) for m, r in tops.items() if len(r) < TOP} or "every list full", f"{OUT.resolve().stat().st_size / 1024:.0f} kB")


if __name__ == "__main__":
    import sys
    main(sys.argv[1:])
