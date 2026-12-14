#!/usr/bin/env python3
"""Downloads the public data behind src/data/colleges.js into scripts/colleges/raw/.

  College Scorecard (US Department of Education): acceptance rates, test scores,
  graduation rates, degrees awarded and what graduates earn, by college and major.
  Two zip files, about 60 MB, from https://collegescorecard.ed.gov/data/
  OpenAlex (CC0): how much top-cited research each college does in each field.

Run it, then build.py. Neither source needs an account. Files already in raw/
are kept, so delete them first to refresh.
"""
import json, pathlib, re, shutil, time, urllib.request

RAW = pathlib.Path(__file__).parent / "raw"
RAW.mkdir(exist_ok=True)

DATA_PAGE = "https://collegescorecard.ed.gov/data/"
FILES = {"institution.zip": "Most-Recent-Cohorts-Institution", "field.zip": "Most-Recent-Cohorts-Field-of-Study"}


def get(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        return json.load(r)


def scorecard():
    todo = {name: start for name, start in FILES.items() if not (RAW / name).exists()}
    if not todo:
        return
    # The links have the release date in them, so read them off the page.
    page = urllib.request.urlopen(DATA_PAGE, timeout=60).read().decode()
    for name, start in todo.items():
        url = re.search(r'https://ed-public-download\.scorecard\.network/downloads/' + start + r'_\d+\.zip', page)[0]
        part = RAW / (name + ".part")
        with urllib.request.urlopen(url, timeout=600) as r, part.open("wb") as f:
            shutil.copyfileobj(r, f)
        part.rename(RAW / name)
        print(name, url)


# OpenAlex fields and subfields, as its topic filters name them.
RESEARCH = {
    "cs": "field.id:17", "stats": "subfield.id:2613|1702", "mech": "subfield.id:2210|2211", "aero": "subfield.id:2202",
    "ee": "subfield.id:2208|2207", "civil": "subfield.id:2205|2215", "cheme": "field.id:15", "bme": "subfield.id:2204",
    "bio": "field.id:13", "neuro": "field.id:28", "chem": "field.id:16", "physics": "field.id:31", "math": "field.id:26",
    "env": "field.id:23", "nursing": "field.id:29", "pubhealth": "subfield.id:2739", "kines": "subfield.id:2732|3612",
    "mgmt": "subfield.id:1408|1407|1403", "finance": "subfield.id:2003", "accounting": "subfield.id:1402",
    "marketing": "subfield.id:1406", "econ": "subfield.id:2002", "psych": "field.id:32", "polisci": "subfield.id:3320",
    "history": "subfield.id:1202", "lit": "subfield.id:1208", "comm": "subfield.id:3315", "ling": "subfield.id:1203",
    "educ": "subfield.id:3304", "arch": "subfield.id:2216",
}


def openalex():
    out = RAW / "openalex.json"
    if out.exists():
        return
    counts = {}
    for field, topic in RESEARCH.items():
        counts[field] = [(g["key"].split("/")[-1], g["count"]) for g in get(
            "https://api.openalex.org/works?filter=authorships.institutions.country_code:US,primary_topic." + topic +
            ",from_publication_date:2019-01-01,citation_normalized_percentile.is_in_top_10_percent:true"
            "&group_by=authorships.institutions.id")["group_by"]]
        time.sleep(0.3)
    ids = sorted({i for rows in counts.values() for i, _ in rows if i.startswith("I")})
    places = {}
    for i in range(0, len(ids), 50):
        for r in get("https://api.openalex.org/institutions?filter=openalex:" + "|".join(ids[i:i + 50]) +
                     "&per-page=50&select=id,display_name,homepage_url,type,country_code")["results"]:
            places[r["id"].split("/")[-1]] = [r["display_name"], r["homepage_url"], r["type"], r["country_code"]]
        time.sleep(0.3)
    out.write_text(json.dumps({"counts": counts, "places": places}))
    print(out.name, len(places))


if __name__ == "__main__":
    openalex()
    scorecard()
