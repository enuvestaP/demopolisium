import base64, os, sqlite3, time
from datetime import datetime
from pathlib import Path
from typing import Optional, List
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from fastapi.staticfiles import StaticFiles

# ── setup ──────────────────────────────────────────────────────────────────────
APP_ROOT = Path(__file__).parent
DB_PATH = APP_ROOT / "db.sqlite3"
SUBMISSIONS_DIR = APP_ROOT / "static" / "submissions"
SUBMISSIONS_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="DEMOPOLISIUM API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=str(APP_ROOT / "static")), name="static")

def db():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con

def init_db():
    with db() as con:
        con.execute("""
        CREATE TABLE IF NOT EXISTS submissions (
            id TEXT PRIMARY KEY,
            ts TEXT NOT NULL,
            region TEXT NOT NULL,
            c_fw REAL NOT NULL,
            hl_p INTEGER NOT NULL,
            ss_i INTEGER NOT NULL,
            col_div INTEGER NOT NULL,
            image_path TEXT NOT NULL
        )
        """)
init_db()

# ── models ─────────────────────────────────────────────────────────────────────
class SubmitPayload(BaseModel):
    region: str                     # "Europe", "Asia", etc.
    c_fw: float                     # continuous slider [-100..100]
    hl_p: int                       # stepped [-3..3]
    ss_i: int                       # stepped [-3..3]
    col_div: int                    # stepped [-3..3]
    png_base64: str                 # "data:image/png;base64,...." or raw b64

class SubmissionDTO(BaseModel):
    id: str
    ts: str
    region: str
    image_url: str

# ── routes ─────────────────────────────────────────────────────────────────────
@app.get("/api/health")
def health():
    return {"ok": True, "time": datetime.utcnow().isoformat()}

@app.post("/api/submit", response_model=SubmissionDTO)
def submit(payload: SubmitPayload):
    # normalize base64
    b64 = payload.png_base64
    if b64.startswith("data:image"):
        b64 = b64.split(",", 1)[1]
    try:
        img_bytes = base64.b64decode(b64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image")

    # id = unixms + short counter
    _id = f"{int(time.time()*1000)}"
    img_name = f"{_id}.png"
    img_path = SUBMISSIONS_DIR / img_name
    with open(img_path, "wb") as f:
        f.write(img_bytes)

    ts = datetime.utcnow().isoformat()

    with db() as con:
        con.execute("""
            INSERT INTO submissions (id, ts, region, c_fw, hl_p, ss_i, col_div, image_path)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (_id, ts, payload.region, float(payload.c_fw), int(payload.hl_p),
              int(payload.ss_i), int(payload.col_div), str(img_path.relative_to(APP_ROOT))))
        con.commit()

    return SubmissionDTO(
        id=_id, ts=ts, region=payload.region,
        image_url=f"/static/submissions/{img_name}"
    )

@app.get("/api/gallery/latest", response_model=List[SubmissionDTO])
def latest(limit: int = 6):
    with db() as con:
        rows = con.execute("""
            SELECT id, ts, region, image_path
            FROM submissions
            ORDER BY ts DESC
            LIMIT ?
        """, (limit,)).fetchall()

    out = []
    for r in rows:
        # convert stored relative path -> URL
        rel = r["image_path"].replace("\\", "/")
        out.append(SubmissionDTO(
            id=r["id"], ts=r["ts"], region=r["region"],
            image_url=f"/{rel}" if not rel.startswith("/") else rel
        ))
    return out
