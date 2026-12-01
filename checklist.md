# 디자인 최적화 체크리스트 — ipcs-control과 같은 디자인 컨셉

- [x] 폰트: Barlow / Barlow Semi Condensed 로드, 숫자는 tabular-nums
- [x] 색상 토큰: ipcs-control `:root` 값을 그대로 사용 (bg, panel, rail, accent, green, yellow, red, text, border)
- [x] 사이드바: 남색 레일(#12304a), 로고 제목·부제, 섹션 이름 일반 대소문자, 분야별 아이콘 구분
- [x] 상단 헤더: 메인 영역 안 흰색 52px 헤더, 제목·부제 + 오른쪽 Report date
- [x] KPI: 그룹마다 칸을 1px 선으로 나눈 한 줄 띠, 라벨 위·숫자 아래, 색 테두리 제거
- [x] 필터 바: 패널 스타일, 입력칸·버튼 ipcs 규격, 버튼 이모지 제거 (JS 문자열 포함)
- [x] 활동 표: 머리글 #f6f8fa, 숫자 폰트, ID 모노스페이스 제거, 배지·진행 막대 팔레트 정리
- [x] Overview: 차트 카드를 패널로, 제목 일반 대소문자, 차트 색·폰트를 토큰에 맞춤
- [x] 일자별 상세 표·페이지네이션 정리
- [x] 접근성: focus-visible 외곽선, prefers-reduced-motion
- [x] 브라우저로 Overview / MECH / PIPING / Weekly Report 확인 (1920, 1366, 태블릿 폭)
- [x] 커밋
