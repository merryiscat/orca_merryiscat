# CLAUDE.md

이 파일은 Claude Code(claude.ai/code)가 이 저장소에서 작업할 때 참고하는 가이드입니다.

@AGENTS.md

# 명령어

Node 24와 pnpm이 필요합니다 (버전은 `package.json`의 `packageManager`에 고정됨).

```bash
pnpm install          # postinstall이 네이티브 의존성(node-pty 등)을 다시 빌드
pnpm dev              # Electron 앱을 dev 모드로 실행
pnpm lint             # oxlint + 커스텀 게이트 스크립트 (스크롤바, max-lines 래칫, 로컬라이제이션, 스킬 번들)
pnpm format           # oxfmt --write
pnpm typecheck        # tsconfig 3개 전부; 개별 실행은 pnpm tc:node / tc:cli / tc:web
pnpm test             # 단위 테스트 (vitest, config/vitest.config.ts)
pnpm test src/main/foo.test.ts   # 단위 테스트 파일 하나만 실행 (인자는 vitest로 그대로 전달)
pnpm test:e2e         # Playwright e2e, electron-headless 프로젝트
npx playwright test tests/e2e/<file>.spec.ts --config tests/playwright.config.ts --project electron-headless   # e2e 스펙 하나만 실행
pnpm build            # 데스크톱 + 네이티브 전체 빌드 (CI와 동일: lint, typecheck, test, build)
```

단위 테스트는 코드 옆에 같이 두는(colocated) `*.test.ts` 파일이고, e2e 스펙은 `tests/e2e/`에 있습니다.

커밋 시 husky + lint-staged가 스테이징된 파일에 oxlint(react-doctor 포함)와 oxfmt를 자동 실행합니다 — 커밋이 실패하면 훅 출력부터 확인할 것.

# 아키텍처

Orca는 CLI 코딩 에이전트(Claude Code, Codex, OpenCode, …)를 여러 작업공간에서 로컬 또는 원격으로 실행하는 Electron IDE이며, 모바일 앱도 있습니다.
프로세스 구성과 "새 코드를 어디에 둘지"는 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)가 기준입니다. 아래는 요약입니다.

- **런타임이 중심**: `src/main/runtime/orca-runtime.ts`의 `OrcaRuntimeService`가 프로젝트·작업공간·터미널·에이전트를 소유하고, 데스크톱 창·CLI·모바일은 그 클라이언트입니다.
- **`src/main`** — Electron 메인 프로세스. 기본적으로 런타임도 여기서 돕니다. `src/main/orcad`는 Electron 없이 같은 런타임을 돌리는 서버(`orca serve`)입니다.
- **`src/preload`** — 타입이 지정된 `window.api` 다리. 제품 로직은 두지 않습니다.
- **`src/renderer`** — React UI와 Zustand 스토어(`src/renderer/src/store/`).
- **`src/shared`** — 프로세스 간 공유 타입과 유틸리티.
- **`src/cli`** — `orca` CLI. 런타임에 RPC로 연결합니다.
- **`mobile/`**, **`cloud/`** — 모바일 앱과 릴레이 등 클라우드 서비스 (각각 별도 워크스페이스).
- **`native/`** — 플랫폼 네이티브 모듈과 Rust PTY 호스트.
- **`skills/`** — 번들된 에이전트 스킬. **`config/`** — 빌드·검사 도구.

터미널이나 git이 로컬에 있다고 가정하지 말 것 — 원격 호스트에서도 동작해야 합니다.

## AGENTS.md에 없는 컨벤션

- Lint 게이트는 래칫 방식입니다(max-lines, 스타일드 스크롤바, 로컬라이제이션 커버리지) — 게이트 기준을 올리지 말고 코드를 고칠 것.
- 로컬라이제이션: 사용자에게 보이는 문자열은 i18next를 거칩니다. `pnpm verify:localization-catalog`와 `verify:localization-coverage`가 `pnpm lint`에서 실행됩니다.
