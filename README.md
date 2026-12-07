# BINDER

HR·과제·급여·보험 금액과 증빙, 매출·매입을 관리하는 웹 애플리케이션입니다.
회사 전달용 별도 저장소이며 기존 저장소의 Git 이력·운영 자료·연결키를 포함하지 않습니다.
버전은 `package.json`과 `app/updates/releases.ts`의 SemVer를 함께 관리합니다.

## 로컬 개발

Node.js 22.13 이상과 `package.json`에 지정한 pnpm 버전을 사용합니다.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm lint
pnpm exec tsc --noEmit
```

`.env.example`을 무시되는 `.env.local`로 복사하고 **로컬 Supabase**의 공개 연결키를 입력합니다.
원격 운영 연결정보를 로컬 검사나 데모에 넣지 마세요. 필수 설정이 없으면 실행을 중단합니다.
회사 연결이 없는 렌더링 검사에서는 `sb_publishable_LOCAL_FIXTURE_ONLY`를 사용할 수 있습니다.
이 값은 인증 가능한 키가 아니며 로컬 DB 연결도 제공하지 않습니다.

```sh
pnpm build
pnpm test:integration
```

## 구조

| 위치 | 책임 |
| --- | --- |
| `app/workspace/model.ts` | 공통 화면 자료형 |
| `app/workspace/useWorkspaceController.ts` | 화면 상태 조합·내비게이션·버전 미리보기 |
| `app/workspace/useWorkspaceConnection.ts` | 인증과 최초 연결 |
| `app/workspace/calculations.ts`, `edits.ts`, `saving.ts` | 파생 계산·입력·저장 및 복원 |
| `app/workspace/views/`, `dialogs/`, `ui/` | 화면·대화상자·공용 입력 |
| `app/hr/`, `app/finance/` | 보험·인건비 및 매출·매입 도메인 |
| `app/styles/` | 디자인 토큰·레이어별 공용 스타일 |
| `app/styles/compatibility/` | 기존 화면의 동작·표 배치를 보존하는 기능별 스타일 |
| `supabase/migrations/` | 버전 관리되는 DB 구조와 정책 |
| `build/`, `scripts/` | 빌드·승격·자료 보존 검증 |
| `tests/` | 예시 자료만 사용하는 회귀·권한·출력 검사 |

CSS는 기존 DOM 클래스 계약을 공유하므로 전역 토큰과 기능별 파일을 명시적 레이어로 관리합니다.
`app/styles/compatibility.css`의 순서는 보존된 화면 계약의 일부입니다. 파일을 임의 재정렬하지 마세요.
구현 및 검사 범위는 `docs/handoff.md`를 참고하세요.

## 회사 환경 연결

`config/environment-targets.json`, `config/company-targets.json`의 호스팅 항목은 비어 있습니다.
데모·운영은 각각 다른 origin, Worker, Supabase 프로젝트를 등록해야 합니다.
공개 연결키 외 서버키·DB 암호·배포키는 Git 밖의 비밀 설정에 보관합니다.
기존 회사 자료를 이 저장소에 복사하지 마세요.

DB 생성·마이그레이션·관리자 지정·백업 설치·외부 배포는 별도 운영 작업입니다.
코드 다운로드·설치·테스트만으로 이 작업들은 실행되지 않습니다.
기존 DB에 초기화 SQL을 재실행하지 마세요. 새 회사 구축 절차는 `docs/company-setup.md`를 따릅니다.
