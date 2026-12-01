# JM(Joint Master) 데이터를 PMS 진행률로 동기화하는 공용 로직 — 웹 요청/CLI 스크립트 공용
import os
import requests
import openpyxl
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from dotenv import load_dotenv

load_dotenv()

SUPA_URL    = os.getenv("SUPABASE_URL")
SUPA_KEY    = os.getenv("SUPABASE_KEY")
BASE        = f"{SUPA_URL}/rest/v1"
MAPPING_XLS = "Raw File/JM_Mapping.xlsx"

PMS_HEADERS = {
    "apikey": SUPA_KEY,
    "Authorization": f"Bearer {SUPA_KEY}",
    "Accept-Profile":  "pms",
    "Content-Profile": "pms",
}
JM_HEADERS = {
    "apikey": SUPA_KEY,
    "Authorization": f"Bearer {SUPA_KEY}",
    "Accept-Profile": "construction",
}


_mapping_cache = (None, [])  # (파일 수정 시각, 매핑) — 일자별 조회마다 엑셀을 다시 읽지 않도록


def load_mapping() -> list:
    """JM_Mapping.xlsx의 Active='Y' 매핑을 반환한다. 파일이 바뀐 경우에만 다시 읽는다."""
    global _mapping_cache
    mtime = os.path.getmtime(MAPPING_XLS)
    if _mapping_cache[0] != mtime:
        _mapping_cache = (mtime, _read_mapping())
    return list(_mapping_cache[1])


def _read_mapping() -> list:
    """JM_Mapping.xlsx 'JM Mapping' 시트에서 헤더명 기준으로 Active='Y' 행 읽기"""
    wb = openpyxl.load_workbook(MAPPING_XLS, data_only=True)
    ws = wb['JM Mapping']

    headers = [str(c.value or '').strip().lower() for c in next(ws.iter_rows(min_row=1, max_row=1))]
    def col(name):
        for n in [name, name.replace(' ', '_'), name.replace(' ', '')]:
            try: return headers.index(n)
            except ValueError: pass
        return None

    i_id, i_sys, i_unit, i_ratio, i_active = col('activity id'), col('jm system'), col('jm unit'), col('ratio'), col('active')

    mapping = []
    for row in ws.iter_rows(min_row=2, values_only=True):
        activity_id = str(row[i_id]   or '').strip() if i_id     is not None else ''
        system      = str(row[i_sys]  or '').strip() if i_sys    is not None else ''
        unit        = str(row[i_unit] or '').strip() if i_unit   is not None else ''
        active      = str(row[i_active] or '').strip().upper() if i_active is not None else ''

        if not activity_id or not system or not unit:
            continue
        if active != 'Y':
            continue

        ratio_val = row[i_ratio] if i_ratio is not None else None
        try:
            ratio = float(ratio_val) if ratio_val not in (None, '') else 1.0
        except (ValueError, TypeError):
            ratio = 1.0

        mapping.append((activity_id, system, unit, ratio))
    wb.close()
    return mapping


def week_bounds_thu_wed(d: date):
    """d가 속한 목~수 주간의 (이번주 목요일, 이번주 수요일, 지난주 수요일) 반환.
    프론트엔드 getWeekWednesday()와 동일한 주 경계를 써야 report_date가 일치해
    주간 이월 로직(app.js buildProgressMap)과 충돌하지 않는다."""
    py_dow = (d.weekday() + 1) % 7  # JS Date.getDay()와 동일 (일=0 ... 토=6)
    offset = (3 - py_dow + 7) % 7
    this_wed = d + timedelta(days=offset)
    this_thu = this_wed - timedelta(days=6)
    prev_wed = this_thu - timedelta(days=1)
    return this_thu, this_wed, prev_wed


_JM_PAGE = 5000  # 서버 Max Rows가 더 작아도 아래 루프가 전체 건수까지 이어서 읽는다


def fetch_jm(system: str, unit: str) -> list:
    """joint_master에서 해당 system+unit 전체 데이터 조회 (복수 system/unit 모두 + 구분자 지원).
    서버 Max Rows 설정에 걸려 일부만 오는 일이 없도록 전체 건수(Content-Range)를 기준으로 끝까지 읽는다."""
    systems = [s.strip() for s in system.strip('()').split('+')]
    units   = [u.strip() for u in unit.strip('()').split('+')]
    params = {"select": "di,date_completed", "order": "id"}
    params["system"] = f"eq.{systems[0]}" if len(systems) == 1 else f"in.({','.join(systems)})"
    params["unit"]   = f"eq.{units[0]}"   if len(units)   == 1 else f"in.({','.join(units)})"

    rows, offset, total = [], 0, None
    while total is None or offset < total:
        headers = {**JM_HEADERS, "Prefer": "count=exact", "Range-Unit": "items",
                   "Range": f"{offset}-{offset + _JM_PAGE - 1}"}
        r = requests.get(f"{BASE}/joint_master", headers=headers, params=params, timeout=30)
        r.raise_for_status()
        page = r.json()
        total = int(r.headers["Content-Range"].rsplit("/", 1)[1])
        rows.extend(page)
        if not page:
            break
        offset += len(page)
    return rows


def _build_records(entry, ref_dates, joints):
    """ref_dates의 각 날짜가 속한 주(목~수)마다 진행 레코드를 만든다. 첫 번째가 이번 주."""
    activity_id, _, _, ratio = entry

    raw_total = sum(float(j.get("di") or 0) for j in joints)
    completed = [j for j in joints if j.get("date_completed")]
    start_date = min((j["date_completed"][:10] for j in completed), default=None)

    prog_records = []
    for d in ref_dates:
        this_thu, this_wed, prev_wed = week_bounds_thu_wed(d)
        raw_prev = sum(float(j.get("di") or 0) for j in completed if j["date_completed"][:10] <= prev_wed.isoformat())
        raw_this = sum(float(j.get("di") or 0) for j in completed
                       if this_thu.isoformat() <= j["date_completed"][:10] <= this_wed.isoformat())
        # PostgREST 배치 upsert는 레코드마다 키 집합이 동일해야 하므로 actual_start도 항상 포함(없으면 null)
        prog_records.append({
            "activity_id":   activity_id,
            "report_date":   this_wed.isoformat(),
            "prev_week_qty": raw_prev * ratio,
            "this_week_qty": raw_this * ratio,
            "actual_start":  start_date,
        })

    total_di = raw_total * ratio
    act_record = {"activity_id": activity_id, "budgeted_units": total_di, "unit_type": "DI"}
    current = prog_records[0]

    return {
        "activity_id": activity_id, "total_di": total_di, "prev_di": current["prev_week_qty"],
        "this_di": current["this_week_qty"], "start_date": start_date,
        "act_record": act_record, "prog_records": prog_records,
    }


def _upsert(table: str, records: list, on_conflict: str):
    h = {**PMS_HEADERS, "Content-Type": "application/json",
         "Prefer": "resolution=merge-duplicates,return=minimal"}
    r = requests.post(f"{BASE}/{table}", headers=h,
                       params={"on_conflict": on_conflict}, json=records, timeout=30)
    r.raise_for_status()


def sync(max_workers: int = 10, ref_dates: Optional[list] = None) -> dict:
    """활성 JM 매핑 전체를 동기화. 결과 레코드 리스트와 실패 목록을 반환한다.
    기본은 이번 주와 지난주를 함께 갱신한다 — JM 입력은 완료일보다 늦게 들어오는 경우가 많고,
    동기화는 페이지를 열 때만 돌기 때문에 이번 주만 갱신하면 지난주 실적이 비거나 덜 집계된 채 남는다."""
    mapping = load_mapping()
    if not mapping:
        return {"synced": 0, "failed": [], "results": []}

    today = date.today()
    ref_dates = ref_dates or [today, today - timedelta(days=7)]
    report_date_str = week_bounds_thu_wed(ref_dates[0])[1].isoformat()

    results, failed = [], []
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        # 같은 (system, unit)을 쓰는 활동(FO·AS 등)은 한 번만 조회해 공유한다
        keys = {(e[1], e[2]) for e in mapping}
        fetches = {k: executor.submit(fetch_jm, *k) for k in keys}
        for entry in mapping:
            try:
                results.append(_build_records(entry, ref_dates, fetches[(entry[1], entry[2])].result()))
            except Exception as e:
                failed.append(f"{entry[0]}: {e}")

    if results:
        _upsert("activities", [r["act_record"] for r in results], on_conflict="activity_id")
        _upsert("weekly_progress", [p for r in results for p in r["prog_records"]], on_conflict="activity_id,report_date")

    return {"synced": len(results), "failed": failed, "results": results, "report_date": report_date_str}


def daily_breakdown_for_activity(activity_id: str) -> Optional[dict]:
    """단일 활동의 이번 주(목~수) 일자별 완료 DI 합계 반환 (Piping 전용, 읽기 전용).
    활성 JM 매핑에 없는 활동이면 None — 자동 동기화 대상이 아니므로 수동 입력 대상이다."""
    mapping = load_mapping()
    entry = next((m for m in mapping if m[0] == activity_id), None)
    if not entry:
        return None

    _, jm_system, jm_unit, ratio = entry
    this_thu, this_wed, _ = week_bounds_thu_wed(date.today())

    joints = fetch_jm(jm_system, jm_unit)
    breakdown = {}
    for j in joints:
        dc = j.get("date_completed")
        if not dc:
            continue
        d = dc[:10]
        if this_thu.isoformat() <= d <= this_wed.isoformat():
            breakdown[d] = breakdown.get(d, 0.0) + float(j.get("di") or 0) * ratio
    return breakdown
