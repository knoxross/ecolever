<?php
// 원자료(로데이터) 공용 — 세그먼트 분석(대표님 12/7, 설계: RNK 공유 '관리자-세그먼트-분석-설계-2026-12-07', 세 사이트 같은 형식).
// 받는 곳은 ev.php, 브라우저 쪽은 js/ev.js. 관리 화면(2단계)은 ev_each()·ev_skips()로 읽습니다.
// 한 줄 = 한 이벤트 → data/events-YYYY-MM.jsonl.php (첫 줄 가드). 지금의 합계(pv.php → pv-YYYY-MM)는 그대로 두고 따로 더합니다.
// 칸: t 시각 · v 방문자 키 · sn 세션 번호(30분 쉬면 새로) · ev · p 쪽 · ref · utm · dv · os · br · nv · x
// 남기지 않는 것: IP · 이메일 · 이름 · 회사명 · 전화번호 · UA 원문 · 문의서에 쓴 내용. 방문자 키(v)는 날마다 바뀌는 해시 12자입니다.
declare(strict_types=1);
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) { http_response_code(404); exit; }
require_once __DIR__ . '/_lib.php';

// 이벤트 사전(세 사이트 같은 이름)
const EV_NAMES = ['view', 'scroll', 'read_end', 'tel', 'mail', 'kakao', 'cta', 'form_start', 'form_submit', 'pdf', 'calc', 'share', 'out'];
const EV_REFS = ['naver', 'google', 'instagram', 'youtube', 'kakao', 'direct', 'dm', 'qr', 'other'];
const EV_NV = ['new', 'r1', 'r7', 'r30', 'old'];
const EV_QTY = ['lt50', '50', '51-99', '100', '101-299', '300', '301-499', '500-999', '1000', '1001-2999', '3000-4999', '5000-9999', '10000+'];
const EV_KEEP_MONTHS = 13;
const EV_STAFF_COOKIE = 'eco_staff';   // 관리 화면에 로그인한 브라우저(admin.php 가 붙임) → '직원'으로 빼고 수만 셈

// 9자리 이상 숫자(전화번호 모양)·@·IP 모양은 어느 칸에도 남기지 않습니다.
function ev_clean(string $s): string { return preg_match('/\d{9,}|@|\b\d{1,3}(\.\d{1,3}){3}\b/', $s) ? '' : $s; }

// 세지 않을 요청: 'bot'(봇·자동 브라우저) · 'staff'(직원: 관리 화면 로그인 브라우저) · 'inside'(내부 점검 ?qa=1 브라우저) · ''(사람)
function ev_skip_kind(array $in): string {
  $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
  if (eco_is_bot($ua) || ($in['wd'] ?? '') === '1') return 'bot';
  if (!empty($_COOKIE[EV_STAFF_COOKIE])) return 'staff';
  if (($in['qa'] ?? '') === '1' || !empty($_SERVER['HTTP_X_ECO_QA'])) return 'inside';
  return '';
}
// 제외한 수(숫자 왜곡 금지: "사람 n · 봇 n · 직원 n · 내부 n"). 쪽 열림(view)만 셉니다. → data/evx-YYYY-MM.json.php
function ev_count_skip(string $kind): void {
  $d = date('Y-m-d'); $f = eco_dir() . '/evx-' . substr($d, 0, 7) . '.json.php';
  $fh = fopen($f, 'c+'); if (!$fh) return; flock($fh, LOCK_EX);
  $M = json_decode((string)preg_replace('/^<\?php.*?\?>\n/s', '', (string)stream_get_contents($fh)), true) ?: [];
  $M[$d][$kind] = (int)($M[$d][$kind] ?? 0) + 1;
  ftruncate($fh, 0); rewind($fh); fwrite($fh, ECO_GUARD . json_encode($M, JSON_UNESCAPED_SLASHES)); fflush($fh); flock($fh, LOCK_UN); fclose($fh);
}

// 들어온 곳: utm 이 있으면 utm 으로, 없으면 앞 사이트 주소로. (세션 첫 쪽 기준 — ev.js 가 세션 동안 같은 값을 보냄)
function ev_ref(string $rh, string $utm): string {
  if ($utm !== '') {
    if (preg_match('/(^|[\/_.-])(dm[0-9a-z]*|mail|email|e-mail|newsletter|sms)([\/_.-]|$)/', $utm)) return 'dm';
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
// 기기·운영체제·브라우저 큰 갈래(UA 원문은 남기지 않음). [dv, os, br]
function ev_ua(string $ua): array {
  $dv = preg_match('/ipad|tablet|kindle|silk/i', $ua) || (stripos($ua, 'android') !== false && stripos($ua, 'mobile') === false) ? 't' : (preg_match('/mobi|iphone|ipod|android/i', $ua) ? 'm' : 'd');
  $os = stripos($ua, 'android') !== false ? 'android' : (preg_match('/iphone|ipad|ipod/i', $ua) ? 'ios' : (stripos($ua, 'windows') !== false ? 'win' : (preg_match('/macintosh|mac os x/i', $ua) ? 'mac' : 'other')));
  $br = stripos($ua, 'samsungbrowser') !== false ? 'samsung' : (preg_match('/naver\(|whale/i', $ua) ? 'naver' : (stripos($ua, 'kakaotalk') !== false ? 'kakao'
    : (preg_match('/edg\/|opr\/|firefox|fxios|instagram|fban|fbav/i', $ua) ? 'other' : (preg_match('/crios|chrome\//i', $ua) ? 'chrome' : (stripos($ua, 'safari') !== false && stripos($ua, 'version/') !== false ? 'safari' : 'other')))));
  return [$dv, $os, $br];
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

// 한 줄 쓰기. $in: ev, p, r(앞 사이트 호스트), u(utm source/medium/campaign), sn, nv, x, qa, wd. 돌려주는 값: '' = 기록함, 그 밖 = 뺀 까닭
function ev_write(array $in): string {
  $ev = (string)($in['ev'] ?? ''); if (!in_array($ev, EV_NAMES, true)) return 'form';
  $skip = ev_skip_kind($in); if ($skip !== '') { if ($ev === 'view') ev_count_skip($skip); return $skip; }
  $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
  $host = strtolower((string)preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
  $p = (string)($in['p'] ?? '/'); $p = preg_match('#^/[A-Za-z0-9/_.\-]{0,80}$#', $p) ? ev_clean($p) : '/'; if ($p === '') $p = '/';
  $utm = strtolower((string)($in['u'] ?? '')); $utm = preg_match('#^[a-z0-9_./\-]{1,80}$#', $utm) ? ev_clean($utm) : '';
  $rh = strtolower((string)($in['r'] ?? '')); $rh = preg_match('/^[a-z0-9.-]{1,80}$/', $rh) ? $rh : '';
  if ($rh === $host || $rh === 'www.' . $host || 'www.' . $rh === $host) $rh = '';
  $sn = (int)($in['sn'] ?? $in['s'] ?? 1);   // 's' = 12/7 #139 첫 판(옛 pv.js)이 보내던 이름 if ($sn < 1 || $sn > 9999) $sn = 1;
  $nv = (string)($in['nv'] ?? ''); if (!in_array($nv, EV_NV, true)) $nv = 'new';
  [$dv, $os, $br] = ev_ua($ua);
  $row = [
    't' => date('Y-m-d\TH:i:s'),
    'v' => substr(hash('sha256', eco_visitor_key() . '|' . $ua), 0, 12),
    'sn' => $sn, 'ev' => $ev, 'p' => $p, 'ref' => ev_ref($rh, $utm), 'utm' => $utm,
    'dv' => $dv, 'os' => $os, 'br' => $br, 'nv' => $nv,
    'x' => ev_x($ev, substr((string)($in['x'] ?? ''), 0, 80)),
  ];
  eco_append('events-' . date('Y-m'), $row);
  if (random_int(1, 300) === 1) ev_gc();
  return '';
}

// 원자료 읽기(관리 화면). 기간: 'YYYY-MM-DD' 두 개, 끝 날 포함.
// 한 줄씩 읽어 $fn 에 넘김(메모리에 다 올리지 않음). 줄 앞 {"t":"YYYY-MM-DD 로 날짜를 먼저 걸러 해석을 줄임 → 하루 10만 줄 1초 안(tools/bench_events.php).
function ev_each(string $from, string $to, callable $fn): void {
  $m = substr($from, 0, 7) . '-01';
  while (substr($m, 0, 7) <= substr($to, 0, 7)) {
    $f = eco_dir() . '/events-' . substr($m, 0, 7) . '.jsonl.php'; $h = is_file($f) ? @fopen($f, 'r') : false;
    if ($h) { while (($l = fgets($h)) !== false) { if ($l === '' || $l[0] !== '{') continue; $d = substr($l, 6, 10); if ($d < $from || $d > $to) continue; $r = json_decode($l, true); if (!is_array($r)) continue; if (!isset($r['sn']) && isset($r['s'])) { $r = ev_old_row($r); } $fn($r); } fclose($h); }
    $m = date('Y-m-d', strtotime("$m +1 month"));
  }
}
// 12/7 #139 첫 판(20:47 병합 ~ 이 고침 배포 전)에 쌓인 줄은 세션 칸이 's' → 'sn' 으로 바꿔 같은 칸 순서로 넘김
function ev_old_row(array $r): array {
  $o = []; foreach ($r as $k => $v) { if ($k === 's') $o['sn'] = (int)$v; else $o[$k] = $v; }
  return $o;
}
// 기간 안 제외 수 합계
function ev_skips(string $from, string $to): array {
  $o = ['bot' => 0, 'staff' => 0, 'inside' => 0]; $m = substr($from, 0, 7) . '-01';
  while (substr($m, 0, 7) <= substr($to, 0, 7)) {
    $f = eco_dir() . '/evx-' . substr($m, 0, 7) . '.json.php';
    $M = is_file($f) ? (json_decode((string)preg_replace('/^<\?php.*?\?>\n/s', '', (string)file_get_contents($f)), true) ?: []) : [];
    foreach ($M as $d => $c) if ($d >= $from && $d <= $to) foreach ((array)$c as $k => $n) { $k = $k === 'qa' ? 'inside' : $k; $o[$k] = ($o[$k] ?? 0) + (int)$n; }   // 'qa' = #139 첫 판의 내부 이름
    $m = date('Y-m-d', strtotime("$m +1 month"));
  }
  return $o;
}

// 보관: 원자료 13개월(작년 같은 달 비교용). 그보다 오래된 달은 날짜×이벤트 합계(evsum-YYYY-MM)만 남기고 지움.
function ev_gc(): void {
  $edge = date('Y-m', strtotime(date('Y-m-01') . ' -' . EV_KEEP_MONTHS . ' month'));
  foreach ((array)glob(eco_dir() . '/events-*.jsonl.php') as $f) {
    if (!preg_match('/events-(\d{4}-\d{2})\.jsonl\.php$/', (string)$f, $mm) || $mm[1] >= $edge) continue;
    $sum = []; ev_each($mm[1] . '-01', $mm[1] . '-31', function (array $r) use (&$sum): void { $d = substr((string)$r['t'], 0, 10); $e = (string)$r['ev']; $sum[$d][$e] = ($sum[$d][$e] ?? 0) + 1; });
    if (@file_put_contents(eco_dir() . '/evsum-' . $mm[1] . '.json.php', ECO_GUARD . json_encode($sum, JSON_UNESCAPED_SLASHES), LOCK_EX) !== false) @unlink((string)$f);
  }
  foreach ((array)glob(eco_dir() . '/evx-*.json.php') as $f) if (preg_match('/evx-(\d{4}-\d{2})\.json\.php$/', (string)$f, $mm) && $mm[1] < $edge) @unlink((string)$f);
}
