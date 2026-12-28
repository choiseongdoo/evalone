# 심사ONE

**울산대학교 제안서 평가시스템**

울산대학교의 구매·입찰 업무 중 제안서 평가를 전산화하는 웹 기반 시스템이다. 평가위원별 점수 입력, 자동 집계, 순위 산정, 결과보고서 생성을 한곳에서 처리한다.

지금은 설계 문서와, 서버 없이 브라우저에서 돌아가는 프로토타입(`frontend/`)이 있다. 백엔드는 아직 없다.

| 문서 | 내용 |
|---|---|
| [AGENTS.md](AGENTS.md) | 작업 기준: 기술 스택, 역할, 업무 규칙, 개발 단계, 용어, 미결정 사항 |
| [docs/01-menu.md](docs/01-menu.md) | 메뉴 구조와 역할별 권한 |
| [docs/02-process.md](docs/02-process.md) | 업무 프로세스와 점수 집계 규칙 |
| [docs/03-screens.md](docs/03-screens.md) | 화면 구성 |
| [docs/04-erd.md](docs/04-erd.md) | 데이터베이스 설계 |
| [docs/05-price-formula.md](docs/05-price-formula.md) | 가격 산식 |
| [DESIGN.md](DESIGN.md) | 색상, 글자, 부품의 디자인 기준 |
| [frontend/README.md](frontend/README.md) | 프로토타입 실행 방법, 시연 계정과 시나리오, 한계 |

## 프로토타입 실행

Node.js가 필요하다.

```bash
cd frontend
npm install
npm run dev
```

브라우저에서 `http://localhost:5173`을 열고 로그인 화면 아래의 "시연용" 구역에서 계정을 고른다. 자세한 내용은 [frontend/README.md](frontend/README.md)에 있다.
