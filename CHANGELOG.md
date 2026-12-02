# Changelog

이 문서는 **대항해시대 항해 시뮬레이터 (Age of Sail Simulator)** 의 모든 주요 변경 사항을 기록합니다.
형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)와 [Semantic Versioning](https://semver.org/lang/ko/) (`MAJOR.MINOR.PATCH`)을 따릅니다.

> **업데이트 기록 유지 규칙**
> - 향후 기능을 추가·수정·삭제할 때는 반드시 아래 `## [Unreleased]` 항목에 변경 내용을 먼저 기록합니다.
> - 배포 버전이 올라갈 때 `package.json` / `package-lock.json`의 `version`을 함께 올리고 `[Unreleased]` 내용을 새 버전 섹션(`[x.y.z] - YYYY-MM-DD`)으로 승격합니다.

---

## [Unreleased]

- (다음 업데이트 예정 사항 기록)

---

## [1.2.0] - 2026-12-02

리팩토링 Phase 3(대형 모듈 분리)과 Phase 4(공통 지오 유틸 통합·빌드 경고 제거·UI 스모크 테스트)를 완료한 구조 고도화 릴리스입니다.

### Added (추가)
- **항해 엔진 도메인 모듈 분리** (`src/engine/collision.js`, `src/engine/economy.js`, `src/engine/radar.js`)
  - `collision.js`: 육지 판정, 3구간 연안 우회 항해(Method A), 도서 기항지 진입 정지 로직 분리
  - `economy.js`: 기항지 보급·수리·특산품 거래, 최종 정산·등급 계산(`computeVoyageGrade`), 로그 상한(`prependLogs`) 분리
  - `radar.js`: 인접 선단 레이더(`getNearbyFleets`), 기항지 탐색(`findNearbyPort`), 수평선 항구 랜드마크 탐지 분리
- **React 커스텀 훅 3종 분리** (`src/hooks/useRoomSync.js`, `src/hooks/useAiRoomDriver.js`, `src/hooks/useInteractionController.js`)
  - `useRoomSync`: Supabase Realtime / 로컬 BroadcastChannel 이중 동기화, 동시 턴 배리어, 교사 다중 방 관리 로직 분리
  - `useAiRoomDriver`: 교사모드 및 호스트 백업용 자율 AI 선단 드라이버(항해·카드·교류 응답·선제 공격) 분리
  - `useInteractionController`: 선박 간 물자 교환 및 3판 2선승 가위바위보 해전, 솔로 해적 기습 상태머신 분리
- **공통 지오/투영 유틸 모듈** (`src/utils/geo.js`)
  - `formatCoord`, `LAND_SVG_POLYGONS`, 날짜변경선(±180°) 분할 `buildTrailSegments` 통합
- **자동 UI 스모크 테스트 스크립트 & 단위 테스트 보강** (`scripts/smoke-test.mjs`, `package.json`, `src/engine/navigation.test.js`)
  - `npm run smoke`: 헤드리스 Chrome으로 로비 → 혼자 연습하기 → `조타실 / 사분의 / 교역소 / 설정` 4탭 전환 및 런타임 오류 0건 자동 검증
  - 단위 테스트 22번 추가(`geo.js` 날짜변경선 분할 및 `prependLogs` 상한 검증)

### Changed (개선·리팩토링)
- **대형 핵심 파일 경량화** (`src/App.jsx`, `src/engine/navigation.js`)
  - `App.jsx`: 약 2,380줄 → 약 750줄로 축소 (UI 조합 및 단일 턴 흐름 중심)
  - `navigation.js`: 약 1,520줄 → 약 475줄의 턴 실행 파사드 + 기존 심볼 100% re-export 유지
- **교사 관제 지도 날짜변경선 항로 보정 및 빌드 경고 제거** (`src/components/TeacherModeView.jsx`, `src/components/VoyageTrailMap.jsx`, `src/engine/voyageReportCard.js`, `src/App.jsx`)
  - 교사 관제 지도도 `buildTrailSegments`를 공유해 태평양 횡단 시 지도를 가로지르는 직선 왜곡 방지
  - `VoyageTrailMap.jsx` static/dynamic import 혼용을 정적 import로 통일해 Vite 프로덕션 빌드 경고 0건 달성
  - `npm test` 실행 대상을 `node --test src/engine/navigation.test.js`로 명시해 순수 단위 테스트와 브라우저 스모크 테스트(`npm run smoke`) 분리

---

## [1.1.0] - 2026-12-02

리팩토링 Phase 1(안전망·CI·버그 예방)과 Phase 2(레거시 제거·일관성 정리)를 완료한 안정화 릴리스입니다.

### Added (추가)
- **ESLint v9 정적 검사 & CI 연동** (`eslint.config.js`, `package.json`, `.github/workflows/deploy.yml`)
  - `no-undef`, `no-use-before-define`(TDZ 방지), `no-unused-vars`, `react-hooks/rules-of-hooks` 규칙 적용
  - `npm run lint` 스크립트 및 GitHub Actions 배포 워크플로우에 린트 단계 추가
- **전역 React ErrorBoundary 도입** (`src/components/ErrorBoundary.jsx`, `src/main.jsx`)
  - 예기치 않은 런타임 오류 발생 시 흰 화면 대신 복구 UI(새로고침 / 저장 데이터 초기화) 표시
- **공통 상수 모듈 및 A4 항해도 생성 스크립트 보관** (`src/config/constants.js`, `scripts/generate-a4-chart.mjs`)
  - 중복 정의되어 있던 `TEACHER_PIN`을 `src/config/constants.js`로 통합
  - 행사 A4 희망봉 항해도 HTML 재생성 스크립트를 상대 경로 기반의 재현 가능한 스크립트로 저장소에 추가

### Changed (개선·리팩토링)
- **탭 컴포넌트 명칭 및 Props 정리** (`src/components/TradeShopTab.jsx`, `src/components/SettingsTab.jsx`, `src/App.jsx`)
  - 실제 역할에 맞게 `TradeLogTab.jsx` → `TradeShopTab.jsx`, `FleetTab.jsx` → `SettingsTab.jsx`로 개명
  - `SettingsTab`에 전달되던 미사용 props(`allFleets`, `nearbyFleets`, `myClientId`) 및 `App.jsx`의 미사용 핸들러(`handleResetToWaiting`, `handleClearRoom`) 제거
- **사분의 태양 적위표 미션 턴 수 연동** (`src/components/QuadrantTab.jsx`, `src/App.jsx`)
  - 고정 `"30턴 태양 적위(δ) 보정표"` 표기를 현재 미션의 `maxTurns`(15/30/34/40턴)에 맞게 동적으로 표시하도록 개선
- **항해 종료 모달 및 상태 로그 상한 일원화** (`src/App.jsx`, `src/engine/navigation.js`, `src/engine/interactions.js`)
  - `handleHoldPosition`, `handleFinishActivity`도 `openEndGameModal`을 공통 사용하도록 통일
  - `prependLogs` 헬퍼로 `state.logs` 최대 보관 수를 15건(`MAX_LOGS`)으로 제한해 `localStorage`·Supabase 페이로드 비대화 방지

### Fixed (버그 수정)
- **AI 기항지 탐색 시 미션별 입항 반경 누락 수정** (`src/engine/aiPlayer.js`)
  - AI의 `findNearbyPort` 호출 3곳에 `missionId`를 전달해 행사 미션 희망봉 커스텀 입항 반경(`goalDockRadiusDeg`)이 정상 적용되도록 수정

### Removed (제거)
- **폐기된 전속 항해(Full Sail) 및 구 `executeDockTurn` 레거시 코드 완전 제거** (`src/engine/navigation.js`, `src/data/windZones.js`, `src/data/missions.js`, `src/engine/aiPlayer.js`, `src/App.jsx`, `src/engine/navigation.test.js`)
  - `isFullSail`, `FULL_SAIL_FOOD_COST`, `strictWindFullSail`, 미사용 `executeDockTurn` 함수 및 관련 테스트 정리

---

## [1.0.0] - 2026-12-02

첫 번째 공식 완성판(`v1.0.0`) 릴리스입니다. 학급 수업용 B4 세계 항해도 모드와 행사 체험용 A4 희망봉 개척 모드를 모두 지원합니다.

### Added (주요 기능)
- **핵심 항해 엔진 & 조타실** (`src/engine/navigation.js`, `src/components/DeckView.jsx`, `src/components/HelmWheel.jsx`)
  - 360° 타륜 조타, 전역 바람대(무역풍·편서풍·적도 무풍지대·계절풍) 반영 이동 거리 계산
  - 3구간 연안 우회 항해(Method A) 및 섬·곶 우회 후 원래 침로 복귀, 소규모 도서 기항지 진입 정지 및 출항 시 조타실 시야 방해 제거
  - 23개 역사적 기항지, 지역별 항구 스카이라인 실루엣, 극지(북극·남극) 눈발/경고, 미지 해안 원주민 조우(50% 조우 / 우호 30% · 적대 70%)
  - 3단계 턴 진행 구조 (`1. 항해` → `2. 상황 카드 3택 1` → `3. 주변활동: 기항지 입항 · 물자 교환 · 3판 2선승 가위바위보 해전`)
- **4종 미션 & 행사용 밸런스** (`src/data/missions.js`)
  - 미션 1: 향료제도(말루쿠) 왕복 (30턴)
  - 미션 2: 명나라 차 구하기 - 서쪽 아메리카 우회 필수 (34턴)
  - 미션 3: 지구 한 바퀴 세계 일주 (40턴)
  - 행사 미션: 희망봉 개척 15턴 단방향 (`A4 1cm = 5°`, 2턴마다 위치 확인, 턴당 식량 15 소모, `moveScale: 0.42`, 무풍대 강행 불가, 8턴 S / 9턴 A / 10~11턴 B / 12턴+ C / 도착 실패 F)
- **인쇄용 종이 항해도** (`A4_행사용_희망봉_항해도.html/.pdf`, `public/A4_행사용_희망봉_항해도.pdf`, `B4_대항해시대_항해도.html/.pdf`)
  - A4 가로 전용 희망봉 항해도 (`85°W~30°E`, `50°N~40°S`, `1.0 cm = 5°` 실측 눈금 검정자, 15° 단위 방위각 나침반, 빨간 화살표=바람 / 파란 화살표=해류·환류 구분) 및 로비·교사모드 내 PDF 다운로드 버튼 연동
- **천문 항법(사분의) & 기상 시스템** (`src/components/QuadrantTab.jsx`, `src/engine/quadrant.js`, `src/data/weather.js`)
  - 북반구 북극성(북두칠성·카시오페이아) 및 남반구 정오 태양 고도 측정 + 남위 계산기
  - 안개/구름 가림 제거(폭풍우 시에만 측량 불가), 턴당 1회 측정 후 고정(잠금) 및 식량·식수 5 소모 재측정 기능
- **실시간 멀티플레이 & 교사 관제 · 자율 AI 선단** (`src/engine/fleetSync.js`, `src/engine/aiPlayer.js`, `src/components/TeacherModeView.jsx`)
  - Supabase Realtime + 로컬 BroadcastChannel 이중 동기화, 대기실, 동시 턴 배리어, 오프라인 이탈 감지
  - 교사용 다중 방 일괄 생성·관리·세계 지도 관전 대시보드 (PIN 보호)
  - 방당 최대 3척 AI 선단 (탐험형·해적형·상인형 × Lv.1~4 지능), 사람 플레이어 최우선 타겟팅 및 솔로 모드 해적 선제 기습 지원
- **기항지 도착 연출 & 종료 화면 · 성과보고서 공유** (`src/components/PortArrivalModal.jsx`, `src/components/VoyageEndedView.jsx`, `src/components/SettlementModal.jsx`, `src/components/VoyageTrailMap.jsx`, `src/engine/voyageReportCard.js`)
  - 기항지 입항 전용 일러스트 팝업 및 교역소 버튼 강조
  - 타 플레이어 진행 여부와 무관하게 본인 항해 종료 시 전용 완주/실패 일러스트 화면 및 성적표 즉시 표시
  - 확대/축소/드래그 가능한 항로 비교 지도, 성과보고서 PNG 이미지 저장 및 공유 기능
- **UI 다이어트 & 배포 파이프라인** (`.github/workflows/deploy.yml`, `vite.config.js`)
  - 불필요한 항해 일지·선단 피드·전속 항해 UI 제거 및 `조타실 / 사분의 / 교역소 / 설정` 4탭 구성 확정
  - React.lazy 코드 스플리팅, 지도 SVG 메모이제이션, GitHub Actions 자동 테스트(`21/21`) 및 GitHub Pages 배포
  - 로비 및 설정 탭 하단 버전 표기(`v1.0.0`) 추가

### Release History Summary (0.1.0 → 1.0.0)
- `456aa6c` ~ `7eeb2e8`: 초기 대항해시대 항해 시뮬레이터, Supabase 실시간 동기화, 3단계 동시 턴 구조 및 가위바위보 해전 구현
- `3f52f07` ~ `fbacc6d`: 교사 다중 방 관제, 23개 기항지·4종 미션, AI 선단(3성향×4단계), 희망봉 행사 미션 도입
- `c69acf7` ~ `8fb16a2`: 3구간 연안 우회, 확대 가능 항로 지도, 성과보고서 PNG 저장·공유 기능 추가
- `4831ac3` ~ `500151b`: 15턴 행사 미션 밸런스 조정, A4 가로 전용 항해도(15° 나침반·바람/해류 색 구분) 제작
- `d88832e` ~ `72a8eef`: 번들 최적화, AI 선제 공격 개선, 턴당 식량 15·엄격 등급(S/A/B/C/F), 기항지/종료 전용 일러스트, UI 다이어트 및 사분의 안개 제거·잠금(식량 5 재측정) 완성
