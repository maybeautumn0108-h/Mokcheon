---
description: 프로젝트 변경 시 CHANGELOG.md 및 버전(package.json) 업데이트를 유지하기 위한 규칙
---

# 업데이트 기록(CHANGELOG) 및 버전 관리 규칙

이 저장소에서 기능 추가, 버그 수정, 밸런스 변경, 리팩토링, 차트(HTML/PDF) 수정 등 코드나 에셋을 변경할 때는 반드시 다음 절차를 따릅니다.

1. **`CHANGELOG.md` 반영 (필수)**
   - 커밋 전에 루트의 `CHANGELOG.md` 내 `## [Unreleased]` 섹션(또는 새 릴리스 버전 섹션)에 변경 사항을 `Added` / `Changed` / `Fixed` / `Removed` 항목으로 간결하게 기록합니다.
2. **버전 번호 정책 (Semantic Versioning)**
   - 기준 버전은 `1.0.0`입니다 (`package.json`, `package-lock.json` 동시 관리).
   - 버그 수정·소규모 조정: `PATCH` 증가 (`1.0.1`)
   - 하위 호환 기능 추가·리팩토링 완료·밸런스 개편: `MINOR` 증가 (`1.1.0`)
   - 데이터 구조/규칙의 대규모 호환 깨짐 변경: `MAJOR` 증가 (`2.0.0`)
   - 버전 승격 시 `CHANGELOG.md`의 `[Unreleased]`를 `[x.y.z] - YYYY-MM-DD`로 옮기고 `package.json`과 `package-lock.json`의 `version`을 일치시킵니다.
