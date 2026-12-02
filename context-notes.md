# 컨텍스트 노트

## 2026-12-02 디자인 최적화 (ipcs-control과 같은 컨셉)

- 기준: `../ipcs-control/static/css/index.css`의 토큰·컴포넌트 규격(사이드바 레일, top-header, kpi-row 띠, panel, data-table, btn-de)을 따른다. 같은 제품군으로 보이는 것이 목표라 새 스타일을 만들지 않고 그쪽 값을 옮긴다.
- 유지하는 것: 1920px 기준 `#scale-wrap` + JS zoom 맞춤(applyScale), Overview 높이 맞춤(fitOverviewHeight), 모든 id. 동작은 바꾸지 않고 모양만 바꾼다.
- JS 클래스 이름(`nav-item`, `kpi-card`, `overview-table` 등)은 그대로 두고 CSS만 ipcs 규격으로 다시 쓴다 — app.js가 이 이름으로 탭 전환·KPI 선택을 하기 때문.
- ipcs-control의 "스크롤바 전부 숨김"은 옮기지 않는다. PMS 활동 표는 가로로 넘칠 수 있어 스크롤바가 필요하다.
- 대문자+자간 라벨(DASHBOARD, PROJECT WEIGHT 등)은 ipcs처럼 일반 대소문자로 바꾼다.
- 헤더 제목의 "TRUKISTAN"은 ipcs-control 표기("Turkistan")에 맞춰 고친다.
- `.layout`에 `min-height: 100vh`를 두면 안 된다. app.js의 recalcPageSize/applyScale이 `#scale-wrap.scrollHeight`로 행 수·배율을 계산하는데, 높이가 부풀어 PIPING 한 페이지가 17행에서 10행으로 줄었다. 제거 후 17행으로 돌아옴. → 대신 2026-12-02에 JS로 해결: 필터 결과가 적을 때 사이드바가 같이 짧아지는 문제가 있어, applyScale이 `.layout`의 min-height를 (창 높이 ÷ 배율)로 채운다. 이 채움은 측정값에 섞이면 안 되므로 `naturalScrollHeight()`가 읽을 때만 잠시 지운다(scaleWrapContentHeight, fitOverviewHeight가 사용). 태블릿 구간은 CSS `min-height: 100vh`.
- 활동 표 규칙은 `#activity-table > tbody > tr > td`처럼 자식 선택자로 한정했다. 펼친 일자별 상세 표(.daily-table)가 같은 표 안에 들어 있어 후손 선택자를 쓰면 그쪽 칸까지 덮어쓴다.
- Activity KPI 칸(클릭해 필터)은 `div`에서 `button`으로 바꿨다 — 키보드로도 선택할 수 있게. 버튼 안이라 내부 요소는 `span`.
- 사이드바 섹션: Dashboard/Project Mgmt/Report → Monitoring/Disciplines/Report (ipcs-control과 같은 이름 체계). 분야별 아이콘을 따로 둠(MECH 기어, PIPING 엘보, HVAC 팬, FF 불꽃).
- 확인한 화면: 1920x1080 Overview·PIPING(상세 펼침)·Weekly Report, 1024x768 태블릿. 콘솔 오류 없음.

## 2026-12-02 전체 코드 최적화

- 점검 결과: 미사용 JS 함수·CSS 클래스·누락된 id 없음(CSS 검사의 org/w3는 SVG 주소 문자열 오탐, status-*/unit-*는 JS가 이름을 조합해 쓰는 클래스). 디버그 print·TODO·주석 처리 코드 없음.
- jm_sync.fetch_jm: 상한 `limit=5000`이면 넘칠 때 말없이 잘리므로, `Prefer: count=exact`의 전체 건수(Content-Range)까지 이어서 읽도록 바꿨다. 페이지는 5000행 — 1000행으로 하면 3,934행짜리 시스템(CCW B0+B1)을 4번 순서대로 읽어 오히려 느려졌다(7s → 11s). 5000으로 하면 6s대.
- jm_sync.sync: 같은 (system, unit)을 쓰는 활동(FO 4개, AS 2개, HP+LP 등)은 한 번만 조회해 공유한다.
- jm_sync.load_mapping: 엑셀 수정 시각이 바뀔 때만 다시 읽는다(일자별 조회를 누를 때마다 파싱하던 것).
- 동기화 전후 DB 비교: 주간 210행·활동 42개 모두 차이 없음.
- Excel 파일명의 `toISOString()`(UTC)을 로컬 날짜 `todayISO()`로 교체 — 한국 오전 9시 전에는 전날 날짜가 붙었다. 파일 안에 "오늘 날짜를 UTC로 쓰지 말 것"이라는 주석이 이미 있었다.
- 일부러 건드리지 않은 것: requirements.txt의 pandas(gen_sql.py·load_data.py 1회성 스크립트용이라 Render 배포 이미지엔 불필요하지만, 제거하면 로컬 스크립트가 깨질 수 있어 사용자 결정 사항).
- 검증하지 못한 것: Save 버튼(실제 DB에 쓰므로 누르지 않음), Print(브라우저 인쇄 창).

- RWS Piping Work(1CF3520W58A01, 2CF3520W58A6)는 % 단위(Total 100) 그대로 유지하기로 사용자가 결정(2026-12-02). DI로 되돌리지 않는다.
- pandas는 requirements.txt에서 제거. gen_sql.py·load_data.py는 로컬에서 `pip install pandas` 후 실행.

## 2026-12-02 저장/즉시 반영 검증과 수정

- 검증 방법: 실적이 없던 `0CF3010W58A10`을 테스트용으로 골라 변경 전 값을 스냅샷한 뒤 실제 화면(Playwright)에서 입력하고, 끝나고 스냅샷으로 정확히 복구했다(활동·주간 기록 동일 확인, 테스트로 생긴 주간 행 id 9169만 삭제).
- 정상 동작 확인: 일자별 입력 → This Week/Completed/Remaining/Progress/Status와 Actual Start 자동 입력이 즉시 화면과 DB에 반영, Total Q'ty 수정 + Save → DB 저장, 새로고침 후에도 유지, Actual Finish·Unit 변경은 입력 즉시 PATCH 저장.
- 고친 버그 1: 단위를 `%`로 고르면 Total이 비어 있지 않아도 DB에 budgeted_units=100을 썼다(화면은 그대로 → 새로고침 전까지 화면과 DB가 어긋남). 이제 Total이 비어 있어 기본값 100을 화면에 채웠을 때만 저장한다.
- 고친 버그 2: Save 버튼이 `/api/save_batch` 응답을 확인하지 않아 서버가 500을 줘도 "Saved"로 보이고 메모리 값만 갱신됐다. 이제 HTTP 오류와 응답의 `errors`(일부 행 PATCH 실패)를 알림으로 알리고 메모리는 갱신하지 않는다.
- 주의: Actual Start/Finish 날짜 수정은 그 활동의 모든 주간 행에 한꺼번에 적용된다(app.py update_dates, 의도된 동작). 되돌릴 때 주차별 원래 값이 필요하면 변경 전에 스냅샷을 뜬다.

## 2026-12-02 초과 입력 경고 보강

- 기존 `warnIfOverTotal`(a7c456d)은 Completed > Total Q'ty일 때 경고했고 DI·% 모두 동작했다. 빈틈: 단위가 %인데 Total이 비어 있으면(상한 100%) 300을 넣어도 경고가 없었다.
- 변경: % 단위는 Total이 비어 있으면 100을 상한으로 보고, 100% 초과 시 "진행률(120%)이 100%를 초과했습니다." 메시지를 띄운다(Total이 100일 때도 같은 문구). 그 외에는 기존 "Completed Q'ty(…)가 Total Q'ty(…)를 초과했습니다."
- 경고 시점은 그대로: 일자별 입력, Completed에 영향을 주는 Total Q'ty 수정. 입력 자체를 막지는 않는다(경고만).
- 시험할 때 Playwright에서 `dispatchEvent('change')`를 직접 쏘면 실제 blur 때 change가 한 번 더 나가 경고가 두 번 뜬 것처럼 보인다. 실제 사용(값 입력 후 Tab)에서는 한 번만 뜬다.

## 2026-12-02 초과 입력은 저장하지 않음 (경고 → 차단으로 변경)

- 요청: 100% 또는 Total Q'ty를 넘는 입력은 알림만 띄우지 말고 저장 자체를 막는다. 기존 `warnIfOverTotal`은 `qtyLimit`/`overLimitMessage`로 대체했다.
- 일자별 입력: 입력 후 합계(prev+this)가 늘어나면서 상한(Total, 없으면 % 단위만 100)을 넘으면 알림 → 저장 요청을 보내지 않고 입력칸을 이전 값으로 되돌린다. `calcDailyTotals`가 저장 전 검사와 `saveDailyEntry`에서 같이 쓰인다.
- Total Q'ty 수정: 상한이 줄어들면서 현재 실적이 새 Total을 넘으면 알림 → 입력칸을 마지막으로 저장된 Total로 되돌린다(Save 전 임시 입력값이 아니라 DB 저장값). Total을 올리는 수정은 막지 않는다.
- 이미 초과 상태인 행에서 값을 줄이거나 같게 두는 입력은 막지 않는다(기존 데이터를 고칠 수 있게). Save 버튼에는 별도 초과 검사를 두지 않았다 — 입력 단계에서 막으므로 필요 없고, 이미 초과한 기존 데이터 때문에 저장 전체가 막히는 것을 피한다.
- 한계: DI 단위 JM 연동 항목은 일자별 입력칸이 없어(읽기 전용) Total Q'ty 수정만 해당된다. JM 동기화가 쓰는 값은 서버에서 계산하므로 이 검사 대상이 아니다.

## 2026-12-02 최적화 점검(초과 차단 반영 후)

- 미사용 JS 함수·변수 없음, 디버그 코드·TODO 없음. CSS 미사용 목록(org, w3, status-*, unit-*)은 이전과 같은 오탐.
- 서버 응답: `/` 5ms, `/api/activities` 0.8s, `/api/progress` 1.6s, `/api/jm_daily`(매핑됨) 1.6s, 매핑 없음 404, `/api/sync_jm` 캐시 적중 시 5ms.
- 실제 서버에서 확인: 모든 탭 로드, 초과 입력(% 120)은 알림 + 쓰기 요청 0건 + 입력칸 비움, 시험용 활동 DB는 스냅샷과 동일.
- 도구 메모: Playwright MCP에서 `page.on('request', …)` 리스너를 넣으면 연결이 끊긴다. 쓰기 요청을 셀 때는 `page.route(..., r => { 기록; r.continue(); })`를 쓴다.
