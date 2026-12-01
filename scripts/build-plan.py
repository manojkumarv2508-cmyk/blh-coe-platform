"""Converts the Google-Sheets HTML exports in ../45-day into server/data/plan.json."""
import re, html, json, os, sys
SRC = os.path.join(os.path.dirname(__file__), "..", "..", "45-day")
OUT = os.path.join(os.path.dirname(__file__), "..", "server", "data", "plan.json")

def rows(fname):
    s = open(os.path.join(SRC, fname), encoding="utf-8").read()
    s = re.sub(r"<style.*?</style>", "", s, flags=re.S)
    out = []
    for r in re.findall(r"<tr[^>]*>(.*?)</tr>", s, flags=re.S):
        cells = []
        for c in re.findall(r"<td[^>]*>(.*?)</td>", r, flags=re.S):
            m = re.search(r'href="([^"]+)"', c)
            href = html.unescape(m.group(1)) if m else None
            if href and "google.com/url?q=" in href:
                href = re.sub(r"^.*?url\?q=([^&]+).*$", r"\1", href)
                from urllib.parse import unquote; href = unquote(href)
            t = html.unescape(re.sub(r"<[^>]+>", " ", c)).replace("\xa0", " ")
            t = re.sub(r"\s+", " ", t).strip()
            if t or href: cells.append((t, href))
        if cells: out.append(cells)
    return out

days = {}
for cells in rows("Daily Plan.html")[1:]:
    t = [c[0] for c in cells]
    if not t[0].isdigit(): continue
    d = int(t[0]); wk = int(t[1]); block = t[2]
    day = days.setdefault(d, {"day": d, "week": wk, "build": None, "buildMin": 90, "items": [], "kind": "normal"})
    if block.startswith("BUILD TODAY"):
        day["build"] = t[3]
        day["buildMin"] = int(t[4]) if len(t) > 4 and t[4].isdigit() else 90
        day["kind"] = "demo" if "DEMO" in block else "capstone" if "CAPSTONE" in block else "normal"
        continue
    li = next((i for i, c in enumerate(cells) if c[1]), None)
    if li is None or li < 8:
        # no video today (capstone / revision): keep as a day note, drop the status columns
        note = re.sub(r"( - (Not done|Done))+$", "", " - ".join(t[4:]) if len(t) > 4 else t[-1])
        day.setdefault("notes", [])
        if note not in day["notes"]: day["notes"].append(note)
        continue
    mins = t[li-2]; speed = t[li-1]; channel = t[li-3]
    title = " - ".join(t[5:li-3])
    day["items"].append({"block": block, "topic": t[3], "title": title, "channel": channel,
                         "min": int(mins) if mins.isdigit() else 0, "speed": speed, "url": cells[li][1]})

terms = {}
last = None
for cells in rows("System Design Terms.html")[1:]:
    t = [c[0] for c in cells]
    if not t[0].isdigit(): continue
    d = int(t[0])
    url = next((c[1] for c in cells if c[1]), None)
    body = [c[0] for c in cells if not c[1]]
    # body = day, topic, key term, meaning, [example]
    entry = {"topic": body[1], "term": body[2], "meaning": body[3] if len(body) > 3 else "",
             "example": body[4] if len(body) > 4 else ""}
    terms.setdefault(d, {"topic": body[1], "video": None, "terms": []})
    if url and not terms[d]["video"]: terms[d]["video"] = url
    terms[d]["terms"].append({k: v for k, v in entry.items() if k != "topic"})

plan = {"days": [days[k] for k in sorted(days)], "terms": {str(k): v for k, v in terms.items()}}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(plan, open(OUT, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print("days", len(days), "items", sum(len(d["items"]) for d in plan["days"]), "term days", len(terms))
blocks = {}
for d in plan["days"]:
    for i in d["items"]: blocks[i["block"]] = blocks.get(i["block"], 0) + 1
print(blocks)
print("notes:", [(d["day"], d.get("notes")) for d in plan["days"] if d.get("notes")])
print("days w/o build:", [d["day"] for d in plan["days"] if not d["build"]])
