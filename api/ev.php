<?php
// 원자료(로데이터) 기록 — 세그먼트 분석 1단계(대표님 12/7, 설계: RNK 공유 '관리자-세그먼트-분석-설계-2026-12-07').
// 한 줄 = 한 이벤트. data/events-YYYY-MM.jsonl.php (첫 줄 가드). 지금의 합계(pv.php → pv-YYYY-MM)는 그대로 두고 따로 더합니다.
// 남기지 않는 것: IP · 이메일 · 이름 · 회사명 · 전화번호 · 문의서에 쓴 내용. 방문자 키(v)는 날마다 바뀌는 해시 12자입니다.
// 받는 값은 모두 정해 둔 모양만 통과합니다(아래 ev_x). 봇·내부 점검은 기록하지 않고 수만 셉니다(evx-YYYY-MM).
declare(strict_types=1);
require __DIR__ . '/_lib.php';
header('Content-Type: application/json; charset=utf-8'); header('X-Content-Type-Options: nosniff'); header('Cache-Control: no-store');
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { http_response_code(405); exit('{}'); }
$host = strtolower((string)preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
$orig = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
if ($orig !== '' && strtolower((string)parse_url($orig, PHP_URL_HOST)) !== $host) { http_response_code(403); exit('{}'); }

// 이벤트 사전(세 사이트 같은 이름)
const EV_NAMES = ['view', 'scroll', 'read_end', 'tel', 'mail', 'kakao', 'cta', 'form_start', 'form_submit', 'pdf', 'calc', 'share', 'out'];
const EV_REF = ['naver', 'google', 'instagram', 'youtube', 'kakao', 'direct', 'dm', 'qr', 'other'];
const EV_NV = ['new', 'r1', 'r7', 'r30', 'old'];
const EV_QTY = ['lt50', '50', '51-99', '100', '101-299', '300', '301-499', '500-999', '1000', '1001-2999', '3000-4999', '5000-9999', '10000+'];

$ev = (string)($_POST['ev'] ?? '');
if (!in_array($ev, EV_NAMES, true)) exit('{"ok":true}');
$ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
$d = date('Y-m-d');

// 제외한 수(숫자 왜곡 금지: "사람 n · 봇 n · 내부 n"). 쪽 열림(view)만 셉니다.
function ev_excl(string $k, string $d): void {
  $f = eco_dir() . '/evx-' . substr($d, 0, 7) . '.json.php';
  $fh = fopen($f, 'c+'); if (!$fh) return; flock($fh, LOCK_EX);
  $M = json_decode((string)preg_replace('/^<\?php.*?\?>\n/s', '', (string)stream_get_contents($fh)), true) ?: [];
  $M[$d][$k] = (int)($M[$d][$k] ?? 0) + 1;
  ftruncate($fh, 0); rewind($fh); fwrite($fh, ECO_GUARD . json_encode($M, JSON_UNESCAPED_SLASHES)); fflush($fh); flock($fh, LOCK_UN); fclose($fh);
}
if (eco_is_bot($ua)) { if ($ev === 'view') ev_excl('bot', $d); exit('{"ok":true}'); }
if (($_POST['qa'] ?? '') === '1' || !empty($_SERVER['HTTP_X_ECO_QA'])) { if ($ev === 'view') ev_excl('qa', $d); exit('{"ok":true}'); }
if (!eco_rate_ok('ev-' . eco_visitor_key() . '-' . date('YmdH') . intdiv((int)date('i'), 10), 300, 600)) { http_response_code(429); exit('{}'); }

// 9자리 이상 숫자(전화번호 모양)·@·IP 모양은 어느 칸에도 남기지 않습니다.
function ev_clean(string $s): string { return preg_match('/\d{9,}|@|\b\d{1,3}(\.\d{1,3}){3}\b/', $s) ? '' : $s; }

$p = (string)($_POST['p'] ?? '/'); $p = preg_match('#^/[A-Za-z0-9/_.\-]{0,80}$#', $p) ? ev_clean($p) : '/'; if ($p === '') $p = '/';
$utm = strtolower((string)($_POST['u'] ?? '')); $utm = preg_match('#^[a-z0-9_./\-]{1,80}$#', $utm) ? ev_clean($utm) : '';
$rh = strtolower((string)($_POST['r'] ?? '')); $rh = preg_match('/^[a-z0-9.-]{1,80}$/', $rh) ? $rh : '';
if ($rh === $host || $rh === 'www.' . $host || 'www.' . $rh === $host) $rh = '';

// 들어온 곳: utm 이 있으면 utm 으로, 없으면 앞 사이트 주소로. (세션 첫 쪽 기준 — pv.js 가 세션 동안 같은 값을 보냄)
function ev_ref(string $rh, string $utm): string {
  if ($utm !== '') {
    if (preg_match('/(^|[\/_.-])(dm[0-9a-z]*|mail|email|e-mail|newsletter)([\/_.-]|$)/', $utm)) return 'dm';
    if (preg_match('/(^|[\/_.-])qr([\/_.-]|$)/', $utm)) return 'qr';
    if (preg_match('/(^|[\/_.-])(instagram|ig|insta|reels?)([\/_.-]|$)/', $utm)) return 'instagram';
    if (preg_match('/(^|[\/_.-])(youtube|yt|shorts)([\/_.-]|$)/', $utm)) return 'youtube';
    if (preg_match('/(^|[\/_.-])(naver|blog)([\/_.-]|$)/', $utm)) return 'naver';
    if (preg_match('/(^|[\/_.-])google([\/_.-]|$)/', $utm)) return 'google';
    if (preg_match('/(^|[\/_.-])(kakao|kakaotalk)([\/_.-]|$)/', $utm)) return 'kakao';
    return 'other';
  }
  if ($rh === '') return 'direct';
  if (preg_match('/(^|\.)(mail\.naver\.com|mail\.google\.com|outlook\.live\.com|mail\.daum\.net)$/', $rh)) return 'dm';
  if (preg_match('/(^|\.)naver\.com$/', $rh)) return 'naver';
  if (preg_match('/(^|\.)google\.[a-z.]+$/', $rh)) return 'google';
  if (preg_match('/(^|\.)instagram\.com$/', $rh)) return 'instagram';
  if (preg_match('/(^|\.)(youtube\.com|youtu\.be)$/', $rh)) return 'youtube';
  if (preg_match('/(^|\.)(kakao\.com|kakao\.co\.kr)$/', $rh)) return 'kakao';
  return 'other';
}
// 기기·운영체제·브라우저 큰 갈래(UA 원문은 남기지 않음)
function ev_dv(string $ua): string {
  if (preg_match('/ipad|tablet|kindle|silk/i', $ua) || (stripos($ua, 'android') !== false && stripos($ua, 'mobile') === false)) return 't';
  return preg_match('/mobi|iphone|ipod|android/i', $ua) ? 'm' : 'd';
}
function ev_os(string $ua): string {
  if (stripos($ua, 'android') !== false) return 'android';
  if (preg_match('/iphone|ipad|ipod/i', $ua)) return 'ios';
  if (stripos($ua, 'windows') !== false) return 'win';
  if (stripos($ua, 'macintosh') !== false || stripos($ua, 'mac os x') !== false) return 'mac';
  return 'other';
}
function ev_br(string $ua): string {
  if (stripos($ua, 'samsungbrowser') !== false) return 'samsung';
  if (stripos($ua, 'naver(') !== false || stripos($ua, 'whale') !== false) return 'naver';
  if (stripos($ua, 'kakaotalk') !== false) return 'kakao';
  if (preg_match('/edg\/|opr\/|instagram|fban|fbav/i', $ua)) return 'other';
  if (preg_match('/crios|chrome\//i', $ua)) return 'chrome';
  if (stripos($ua, 'safari') !== false && stripos($ua, 'version/') !== false) return 'safari';
  return 'other';
}
// 이벤트 값(x): 이벤트마다 정해 둔 모양만
function ev_x(string $ev, string $x): string {
  switch ($ev) {
    case 'scroll': return in_array($x, ['25', '50', '75', '100'], true) ? $x : '';
    case 'cta': return preg_match('/^[a-z0-9_-]{1,24}$/', $x) ? ev_clean($x) : '';
    case 'form_start': case 'form_submit': return $x === 'inquiry' ? $x : '';
    case 'pdf': $x = strtolower($x); return preg_match('/^[a-z0-9_-]{1,48}\.pdf$/', $x) ? ev_clean($x) : '';
    case 'calc': return in_array($x, EV_QTY, true) ? $x : '';
    case 'share': return in_array($x, ['native', 'link', 'kakao', 'x', 'facebook', 'band'], true) ? $x : '';
    case 'out': $x = strtolower($x); return preg_match('/^[a-z0-9-]+(\.[a-z0-9-]+)+$/', $x) && strlen($x) <= 60 && !preg_match('/^[\d.]+$/', $x) ? $x : '';
    default: return '';   // view · read_end · tel · mail · kakao 는 값 없음(전화번호·주소를 남기지 않음)
  }
}

$s = (int)($_POST['s'] ?? 1); if ($s < 1 || $s > 9999) $s = 1;
$nv = (string)($_POST['nv'] ?? ''); if (!in_array($nv, EV_NV, true)) $nv = 'new';
$row = [
  't' => date('Y-m-d\TH:i:s'),
  'v' => substr(hash('sha256', eco_visitor_key() . '|' . $ua), 0, 12),
  's' => $s, 'ev' => $ev, 'p' => $p, 'ref' => ev_ref($rh, $utm), 'utm' => $utm,
  'dv' => ev_dv($ua), 'os' => ev_os($ua), 'br' => ev_br($ua), 'nv' => $nv,
  'x' => ev_x($ev, substr((string)($_POST['x'] ?? ''), 0, 80)),
];
eco_append('events-' . substr($d, 0, 7), $row);
echo '{"ok":true}';

// 보관: 원자료 13개월(작년 같은 달 비교용). 그보다 오래된 달 파일은 지움 — 월 합계는 pv-YYYY-MM 에 남아 있음.
if (random_int(1, 200) === 1) {
  $keep = date('Y-m', strtotime(date('Y-m-01') . ' -13 month'));
  foreach ((array)glob(eco_dir() . '/events-*.jsonl.php') as $o) if (preg_match('/events-(\d{4}-\d{2})\.jsonl\.php$/', (string)$o, $m) && $m[1] < $keep) @unlink((string)$o);
  foreach ((array)glob(eco_dir() . '/evx-*.json.php') as $o) if (preg_match('/evx-(\d{4}-\d{2})\.json\.php$/', (string)$o, $m) && $m[1] < $keep) @unlink((string)$o);
}
