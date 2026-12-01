# 컨텍스트 노트

## 2026-12-02 디자인 최적화 (ipcs-control과 같은 컨셉)

- 기준: `../ipcs-control/static/css/index.css`의 토큰·컴포넌트 규격(사이드바 레일, top-header, kpi-row 띠, panel, data-table, btn-de)을 따른다. 같은 제품군으로 보이는 것이 목표라 새 스타일을 만들지 않고 그쪽 값을 옮긴다.
- 유지하는 것: 1920px 기준 `#scale-wrap` + JS zoom 맞춤(applyScale), Overview 높이 맞춤(fitOverviewHeight), 모든 id. 동작은 바꾸지 않고 모양만 바꾼다.
- JS 클래스 이름(`nav-item`, `kpi-card`, `overview-table` 등)은 그대로 두고 CSS만 ipcs 규격으로 다시 쓴다 — app.js가 이 이름으로 탭 전환·KPI 선택을 하기 때문.
- ipcs-control의 "스크롤바 전부 숨김"은 옮기지 않는다. PMS 활동 표는 가로로 넘칠 수 있어 스크롤바가 필요하다.
- 대문자+자간 라벨(DASHBOARD, PROJECT WEIGHT 등)은 ipcs처럼 일반 대소문자로 바꾼다.
- 헤더 제목의 "TRUKISTAN"은 ipcs-control 표기("Turkistan")에 맞춰 고친다.
- `.layout`에 `min-height: 100vh`를 두면 안 된다. app.js의 recalcPageSize/applyScale이 `#scale-wrap.scrollHeight`로 행 수·배율을 계산하는데, 높이가 부풀어 PIPING 한 페이지가 17행에서 10행으로 줄었다. 제거 후 17행으로 돌아옴.
- 활동 표 규칙은 `#activity-table > tbody > tr > td`처럼 자식 선택자로 한정했다. 펼친 일자별 상세 표(.daily-table)가 같은 표 안에 들어 있어 후손 선택자를 쓰면 그쪽 칸까지 덮어쓴다.
- Activity KPI 칸(클릭해 필터)은 `div`에서 `button`으로 바꿨다 — 키보드로도 선택할 수 있게. 버튼 안이라 내부 요소는 `span`.
- 사이드바 섹션: Dashboard/Project Mgmt/Report → Monitoring/Disciplines/Report (ipcs-control과 같은 이름 체계). 분야별 아이콘을 따로 둠(MECH 기어, PIPING 엘보, HVAC 팬, FF 불꽃).
- 확인한 화면: 1920x1080 Overview·PIPING(상세 펼침)·Weekly Report, 1024x768 태블릿. 콘솔 오류 없음.
