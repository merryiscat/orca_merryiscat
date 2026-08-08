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

Orca는 CLI 코딩 에이전트(Claude Code, Codex, OpenCode, …)를 병렬 git worktree에서 로컬 또는 SSH로 실행하는 Electron IDE이며, 모바일 컴패니언 앱도 있습니다.

## 프로세스 영역 (`src/`)

- **`src/main`** — Electron 메인 프로세스. 앱 라이프사이클, 윈도우 관리, 서비스 레이어: `ipc/` (50개 이상의 핸들러 모듈, `register-core-handlers.ts`에서 연결), `runtime/` (OrcaRuntimeService: worktree/에이전트 오케스트레이션 상태), `pty/` + PTY 프로바이더(로컬 node-pty vs SSH relay), git/GitHub/GitLab/Linear/SSH/계정 서비스, `persistence/`.
- **`src/preload`** — `contextBridge`로 노출되는 타입이 지정된 IPC 계약. 메인과 렌더러 사이의 보안 경계이며, 모든 renderer↔main 호출은 여기 정의된 메서드를 거칩니다.
- **`src/renderer`** — React 19 + Tailwind 4 + shadcn UI. 상태는 `src/renderer/src/store/`의 슬라이스 약 30개로 구성된 단일 Zustand 스토어. 터미널 표시(xterm.js), 페인/분할 관리, 스크롤 인텐트 로직은 `src/renderer/src/lib/`에 있습니다.
- **`src/shared`** — 프로세스 간 공유 타입과 유틸리티 (`types.ts`가 마스터 도메인 모델: Project, Repo, Worktree, Terminal, Agent). Electron import 금지.
- **`src/cli`** — `orca` CLI. 실행 중인 Orca 앱(또는 headless serve)에 RuntimeClient RPC로 연결합니다.
- **`src/relay`** — SSH로 원격 호스트에 배포되는 독립형 데몬(SSH 채널 위의 framed JSON-RPC). 원격 PTY, git, 파일시스템을 처리하고, 재연결 유예 기간 동안 PTY를 살려둡니다. 모바일 컴패니언 페어링의 전송 계층이기도 합니다(`src/main/runtime/relay/`).

## 핵심 설계 분리

- **터미널**: 메인 프로세스가 PTY 라이프사이클과 상태를 소유하고(`docs/terminal-main-owned-state.md` 참고), 렌더러는 xterm.js 렌더링과 스크롤 인텐트를 소유합니다(`docs/terminal-scroll-intent-architecture.md`). PTY가 로컬이라고 가정하지 말 것 — 프로바이더가 로컬/데몬/SSH를 추상화합니다.
- **모든 것이 프로바이더로 추상화됨**: PTY, git 호스트(native/WSL/SSH), git 프로바이더(GitHub/GitLab) 각각 프로바이더 레이어가 있습니다. 새 기능은 이를 우회하지 말고 반드시 통해서 동작해야 합니다.

## 기타 최상위 디렉터리

- **`mobile/`** — React Native 컴패니언 앱 (별도 워크스페이스, 자체 lint 설정).
- **`native/`** — 플랫폼 네이티브 모듈 (computer use, macOS 알림, Windows CLI 런처).
- **`skills/`**, **`skill-guides/`** — 번들된 에이전트 스킬. 가이드는 `pnpm generate:bundled-skill-guides`로 재생성 (CI가 검증함).
- **`config/`** — 모든 빌드 도구: vite/tsconfig/electron-builder 설정, 게이트 스크립트, 의존성 패치.
- **`docs/`** — 기능별 설계 문서. `docs/reference/`에는 AGENTS.md에서 참조하는 핵심 호환성 문서(git, glibc, headless server)가 있습니다.

## AGENTS.md에 없는 컨벤션

- Lint 게이트는 래칫 방식입니다(max-lines, 스타일드 스크롤바, 로컬라이제이션 커버리지) — 게이트 기준을 올리지 말고 코드를 고칠 것.
- 로컬라이제이션: 사용자에게 보이는 문자열은 i18next를 거칩니다. `pnpm verify:localization-catalog`와 `verify:localization-coverage`가 `pnpm lint`에서 실행됩니다.
