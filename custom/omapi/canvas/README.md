# 아키텍처 메이커의 캔버스

앱의 아키텍처 메이커 화면이 `index.html`을 틀(iframe)로 띄우고 `postMessage`로 주고받는다. 빌드할 때 `config/build-plugins/custom-canvas-assets.ts`가 화면 자료 옆에 복사한다.

`vendor/`는 npm 배포본의 UMD 파일을 고치지 않고 넣은 것이다. 언어 파일은 한국어만 둔다.

| 파일                                                     | 출처                                      | 라이선스                       |
| -------------------------------------------------------- | ----------------------------------------- | ------------------------------ |
| `excalidraw.production.min.js`, `excalidraw-assets/`     | `@excalidraw/excalidraw` 0.17.6 (`dist/`) | MIT (`LICENSE-excalidraw.txt`) |
| `react.production.min.js`, `react-dom.production.min.js` | `react`·`react-dom` 18.3.1 (`umd/`)       | MIT (`LICENSE-react.txt`)      |
