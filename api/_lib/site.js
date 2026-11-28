// 사이트 공식 주소 — 검색 표준 주소(canonical)·사이트맵·메일 링크·출처 검증이 모두 이 값을 쓴다.
// 주소를 바꿀 때는 이 파일과 index.html·public/robots.txt·vercel.json(옛 주소 넘겨주기)만 고치면 된다.
//
// 일부러 환경 변수(SITE_URL)보다 우선한다: 환경 변수에 옛 주소가 남아 있어도
// 검색엔진에 옛 주소가 다시 알려지는 일이 없게 하기 위함.
export const SITE_URL = 'https://pyoseon-ducky.vercel.app';

// 2026-11 주소 변경 전 주소. vercel.json에서 새 주소로 영구 이동(308)시키며,
// 이동 직후 열려 있던 옛 탭의 요청이 막히지 않도록 출처 검증에서만 허용한다.
export const LEGACY_SITE_URL = 'https://campus-voice-green-gamma.vercel.app';
