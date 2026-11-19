# 세계를 알리다

표선고등학교 학생 언론사 홈페이지 — https://campus-voice-green-gamma.vercel.app

## 기술 스택

- React 18 · Vite · Tailwind CSS · lucide-react
- Supabase (데이터베이스·저장소)
- Vercel (배포·서버 함수 `api/`)

## 로컬 실행

```bash
npm install
cp .env.example .env   # 값 채우기
npm run dev
```

## 구성

- `src/` — 화면(React)
- `api/` — 서버 함수. 홈(`api/home.js`)과 기사(`api/article/[id].js`)는 검색엔진용 본문을 서버에서 넣어 응답한다.
- `scripts/` — 빌드 후처리, DB 백업·복구, 직원 계정·2단계 인증 설정, 보안 점검
- `supabase/migrations/` — DB 변경 기록(대시보드 SQL Editor에서 직접 적용)

직원 계정은 `.env`의 비밀번호로 `node --env-file=.env scripts/seed-staff.mjs`를 실행해 만든다.
