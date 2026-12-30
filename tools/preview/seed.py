#
# Date: 2026-12-29
# Author: Spicer Matthews (spicer@skyclerk.com)
# Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
#
# Runs on the sprite. It fills a new sandbox with two sign-ins through the app's own API: one with
# sample books and one with nothing in it. It uses only what Python ships with.
import datetime as dt, fcntl, json, os, pathlib, sqlite3, sys, time, urllib.error, urllib.request, uuid

HERE = pathlib.Path(__file__).resolve().parent
ASSETS = HERE / "assets"
BASE = os.environ.get("SEED_BASE", "http://127.0.0.1:8081")
DB = os.environ.get("SEED_DB", "/data/skyclerk/skyclerk.db")
# deploy.sh wipes a database that has no marker, so a seed that stopped half way starts again from nothing.
MARKER = pathlib.Path(os.environ.get("SEED_MARKER", "/data/skyclerk/seeded"))
# The client id the web app is built with; it must match VITE_CLIENT_ID in frontend/.env.preview.
CLIENT_ID = "XL8TeRGBdsUvvM3"
# The only token the sandbox's sign-up check accepts; it must match TURNSTILE_TEST_TOKEN in deploy.sh.
TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX"
PASSWORD = "foobar123"
SEEDED_EMAIL = "seeded@skyclerk.com"
EMPTY_EMAIL = "empty@skyclerk.com"


# Send one request to the app and decode the JSON reply. Any refusal stops the seed with the reason.
def call(method, path, token=None, body=None, raw=None, ctype="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", ctype)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            text = res.read()
    except urllib.error.HTTPError as err:
        sys.exit(f"{method} {path} -> {err.code} {err.read()[:300]!r}")
    return json.loads(text) if text else None


# Upload one file the way a browser form does, with the file in the "file" field.
def upload(path, token, file, fields=None):
    boundary = uuid.uuid4().hex
    mime = "application/pdf" if file.suffix == ".pdf" else "image/jpeg"
    body = b""
    for key, value in (fields or {}).items():
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
    body += f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{file.name}"\r\nContent-Type: {mime}\r\n\r\n'.encode()
    body += file.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    return call("POST", path, token, raw=body, ctype="multipart/form-data; boundary=" + boundary)


# A timestamp a number of days in the past, so the sample books always look recent.
def days_ago(n):
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=n)).strftime("%Y-%m-%dT%H:%M:%SZ")


# Wait for the app to answer. It makes its database tables on the way up, and the seed needs them.
def wait_for_app():
    for _ in range(90):
        try:
            with urllib.request.urlopen(BASE + "/registration-config", timeout=3) as res:
                if res.status == 200:
                    return
        except OSError:
            pass
        time.sleep(1)
    sys.exit("the app did not answer on " + BASE)


# Tell the server about the web app. A sign-in is refused unless the app's client id is in this table.
def add_web_client():
    db = sqlite3.connect(DB, timeout=30)
    with db:
        db.execute(
            "INSERT INTO applications (created_at, updated_at, name, client_id, secret, grant_type) "
            "SELECT datetime('now'), datetime('now'), 'Preview Web', ?, 'preview', 'password' "
            "WHERE NOT EXISTS (SELECT 1 FROM applications WHERE client_id = ?)",
            (CLIENT_ID, CLIENT_ID),
        )
    db.close()


# Sign up one person. The reply holds their access token and the id of their first account.
def register(email, first, last, company):
    return call("POST", "/register", body={
        "email": email, "password": PASSWORD, "first": first, "last": last, "company": company,
        "client_id": CLIENT_ID, "token": "", "turnstile_token": TURNSTILE_TOKEN})


# Make the contacts of an account first, because a ledger entry points at its contact by id.
def contacts(token, acct, rows):
    return [call("POST", f"/api/v3/{acct}/contacts", token, {"name": name, "first_name": first, "last_name": last, "email": ""})
            for name, first, last in rows]


# Make one ledger entry. The category goes by name and type and never by id, because the server
# rewrites the category row of an id it is sent.
def entry(token, acct, contact, category, income, amount, age, labels=(), note="", files=(), geo=(0, 0)):
    return call("POST", f"/api/v3/{acct}/ledger", token, {
        "date": days_ago(age), "amount": amount if income else -amount, "note": note, "lat": geo[0], "lon": geo[1],
        "contact": {k: contact[k] for k in ("id", "name", "first_name", "last_name", "email")},
        "category": {"name": category, "type": "2" if income else "1"},
        "labels": [{"name": n} for n in labels], "files": [{"id": f["id"]} for f in files]})


# Build the sign-in with sample books: enough entries for two pages, labels, receipts on entries,
# receipts waiting in Snap!Clerk, and a second account for the account switcher.
def seed_books():
    user = register(SEEDED_EMAIL, "Sam", "Sample", "Northwind Studio")
    token, acct = user["access_token"], user["account_id"]
    for name in ("Client A", "Marketing", "Travel", "Tax Deductible"):
        call("POST", f"/api/v3/{acct}/labels", token, {"name": name})

    acme, coffee, hosting, air, depot, north, jane, marcus, priya = contacts(token, acct, [
        ("Acme Design", "", ""), ("Bluebird Coffee", "", ""), ("Cascade Hosting", "", ""), ("Delta Airlines", "", ""),
        ("Office Depot", "", ""), ("Northwind Traders", "", ""), ("", "Jane", "Doe"), ("", "Marcus", "Lee"), ("", "Priya", "Patel")])

    files = [upload(f"/api/v3/{acct}/files", token, ASSETS / name) for name in ("receipt-4.jpg", "receipt-5.jpg", "receipt-6.jpg", "invoice.pdf")]

    portland, seattle = (45.5231, -122.6765), (47.6062, -122.3321)
    entry(token, acct, acme, "Sales", True, 4200.00, 1, ["Client A"], "Website redesign, milestone 1")
    entry(token, acct, coffee, "Meals", False, 14.75, 2, ["Client A", "Tax Deductible"], "Kickoff coffee", geo=portland)
    entry(token, acct, hosting, "Software", False, 79.00, 3, ["Tax Deductible"], files=files[0:1])
    entry(token, acct, jane, "Consulting", True, 850.00, 5, ["Client A"])
    entry(token, acct, air, "Travel Costs", False, 412.60, 6, ["Travel", "Client A"], "Flight to Seattle", files=files[2:3], geo=seattle)
    entry(token, acct, depot, "Office Supplies", False, 63.18, 8, files=files[1:2])
    entry(token, acct, marcus, "Contract Labor", False, 1200.00, 9, ["Marketing"], files=files[3:4])
    entry(token, acct, north, "Sales", True, 2675.50, 11, ["Marketing", "Client A"], "Invoice 1043", files=files[0:3])
    rest = [(priya, "Consulting", True), (coffee, "Meals", False), (hosting, "Software", False), (acme, "Sales", True),
            (depot, "Office Supplies", False), (jane, "Contract Labor", False), (north, "Sales", True), (air, "Travel Costs", False)]
    for i in range(24):
        who, cat, income = rest[i % len(rest)]
        entry(token, acct, who, cat, income, round(35 + i * 47.35, 2), 13 + i * 3, ["Marketing"] if i % 5 == 0 else [],
              "Monthly recurring" if i % 4 == 0 else "")

    for name, cat, labels, note in [
            ("receipt-1.jpg", "Meals", "Client A", "Team coffee"),
            ("receipt-2.jpg", "Office Supplies", "Tax Deductible", ""),
            ("receipt-3.jpg", "Travel Costs", "Travel, Tax Deductible", "Gas for client visit")]:
        upload(f"/api/v3/{acct}/snapclerk", token, ASSETS / name,
               {"category": cat, "labels": labels, "note": note, "lat": str(portland[0]), "lon": str(portland[1])})

    second = call("POST", f"/api/v3/{acct}/account/new", token, {"name": "Side Project LLC"})["id"]
    supply, sam = contacts(token, second, [("Harbor Supply", "", ""), ("", "Sam", "Rivera")])
    entry(token, second, supply, "Office Supplies", False, 92.40, 4)
    entry(token, second, sam, "Sales", True, 1500.00, 12, note="Deposit")
    entry(token, second, supply, "Software", False, 19.00, 20)


# Seed once. The lock makes a second run wait for the first one, and the marker then tells it that
# the work is done.
def main():
    MARKER.parent.mkdir(parents=True, exist_ok=True)
    with open(str(MARKER) + ".lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        wait_for_app()
        add_web_client()
        if not MARKER.exists():
            seed_books()
            register(EMPTY_EMAIL, "Erin", "Empty", "Blank Slate LLC")
            MARKER.write_text(dt.datetime.now(dt.timezone.utc).isoformat() + "\n")
    print("SEED_OK")


main()
