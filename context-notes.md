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
