<?php
// 에코레버 관리 화면: 오늘 · 문의함(진행 단계·메모·CSV)
// 지마당 admin.php 구조를 따릅니다. 로그인은 지마당 관리 비밀번호를 지마당 허브가 확인·서명하고, 여기서 고정 공개키로 검증합니다.
// 2단계(OTP)는 꺼 두었습니다(ADMIN_2FA, 대표님 지시 2026-11-26 밤).
declare(strict_types=1);
require __DIR__ . '/_lib.php';
require __DIR__ . '/_sec.php';
require __DIR__ . '/_digest.php';
session_name('ECOADM');
session_set_cookie_params(['httponly' => true, 'secure' => !empty($_SERVER['HTTPS']), 'samesite' => 'Strict', 'path' => '/api/']);
session_start();
header('X-Frame-Options: DENY'); header('X-Content-Type-Options: nosniff'); header('Cache-Control: no-store'); header('Referrer-Policy: no-referrer');
// 글꼴은 사이트와 같은 Pretendard(jsdelivr). 스크립트는 여전히 막음 — 그래프는 SVG, 메뉴는 체크박스로 엽니다.
header("Content-Security-Policy: default-src 'self'; style-src 'unsafe-inline' https://cdn.jsdelivr.net; font-src https://cdn.jsdelivr.net; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'");
header('X-Robots-Tag: noindex, nofollow');

$dir = eco_dir();
eco_digest_maybe();   // 아침 요약(07시 이후 하루 한 번)
const STEPS = ['접수', '견적 발송', '주문 확정', '출고', '세금계산서', '종료'];
const TABS = ['dash' => '대시보드', 'today' => '오늘(자세히)', 'inbox' => '문의함', 'quote' => '견적 만들기', 'ledger' => '견적·주문 장부', 'visits' => '방문 리포트', 'decide' => '결정 기록', 'posts' => '영상·게시 기록', 'team' => '역할·계정', 'guide' => '안내', 'mail' => '메일 설정', 'pw' => '비밀번호 바꾸기'];
// 메뉴 5묶음(관리 화면 = 대시보드 기준, 총괄 12/19). 기존 화면 주소(?f=…)는 그대로 두고 묶기만 합니다. 묶음 안 화면은 탭.
const GROUPS = [
  'dash' => ['🏠', '대시보드', ['dash', 'today']],
  'sales' => ['💰', '영업·매출', ['inbox', 'quote', 'ledger']],
  'content' => ['📰', '콘텐츠', ['posts', 'decide']],
  'growth' => ['📈', '독자·성장', ['visits']],
  'set' => ['⚙️', '설정', ['pw', 'mail', 'team', 'guide']],
];
function nav_group(string $f): string { foreach (GROUPS as $g => [, , $fs]) if (in_array($f, $fs, true)) return $g; return 'dash'; }

// ---- 에코레버 자기 비밀번호(12/19 대표님 "비밀번호 변경 기능") ----
// 처음에는 저장된 값이 없고 지금처럼 지마당 관리 비밀번호로 들어갑니다. [설정 → 비밀번호 바꾸기]로 한 번 바꾸면
// 그때부터 에코레버는 여기 저장한 password_hash 로만 확인하고(지마당 비밀번호는 그대로), 버전 값이 올라가 다른 로그인은 모두 끊깁니다.
// 값은 data/admin-pw.json.php(저장소에 없음)에만 있습니다.
function adm_pw(): array { $p = eco_read_json('admin-pw'); return (is_string($p['hash'] ?? null) && $p['hash'] !== '') ? $p : []; }
function adm_pw_len(string $s): int { return (int)preg_match_all('/./su', $s); }
// 틀린 횟수(로그인·비밀번호 바꾸기 같은 규칙): 같은 곳 15분 5번, 전체 15분 30번이면 15분 잠금
function adm_lock_file(string $id): string { return eco_dir() . '/lock-' . substr(hash('sha256', $id), 0, 16) . '.php'; }
function adm_lock_cnt(string $f): int { if (!is_file($f) || filemtime($f) < time() - 900) return 0; return (int)preg_replace('/^<\?php.*?\?>\n/s', '', (string)file_get_contents($f)); }
function adm_lock_mine(): string { return adm_lock_file('ip' . ($_SERVER['REMOTE_ADDR'] ?? '0')); }
function adm_locked(): bool { return adm_lock_cnt(adm_lock_mine()) >= 5 || adm_lock_cnt(adm_lock_file('all')) >= 30; }
function adm_lock_fail(): void { foreach ([adm_lock_mine(), adm_lock_file('all')] as $lf) @file_put_contents($lf, ECO_GUARD . (adm_lock_cnt($lf) + 1), LOCK_EX); sleep(1); }

function tok(): string { if (empty($_SESSION['t'])) $_SESSION['t'] = bin2hex(random_bytes(16)); return $_SESSION['t']; }
function chk(): void { if (!hash_equals($_SESSION['t'] ?? '', (string)($_POST['t'] ?? ''))) { http_response_code(400); exit('잘못된 요청입니다(보안 토큰). 화면을 새로 고친 뒤 다시 해 주세요.'); } }
function hid(): string { return '<input type="hidden" name="t" value="' . tok() . '">'; }
// CSV를 엑셀로 열 때 수식으로 실행되지 않게 = + - @ 탭 CR 로 시작하면 앞에 ' 를 붙입니다.
function csv_safe($v): string { $v = (string)$v; return preg_match('/^[=+\-@\t\r]/', $v) ? "'" . $v : $v; }
// 내려받기 시작: 화면용 경고가 파일 안에 섞이지 않게 표시를 끄고, 엑셀 한글이 깨지지 않게 UTF-8 BOM을 먼저 씁니다(12/12 총괄).
function dl_begin(string $type, string $file, bool $bom): void {
  sec_audit('export', ['file' => substr($file, 0, 80)]);   // 내보내기 기록(C-43 기본 12줄 6번): 파일 이름만 남김
  ini_set('display_errors', '0'); while (ob_get_level() > 0) ob_end_clean();
  header('Content-Type: ' . $type); header('Content-Disposition: attachment; filename="' . $file . '"');
  if ($bom) echo "\xEF\xBB\xBF";
}
// CSV 한 줄. PHP 8.4부터 escape 인자를 빼면 줄마다 Deprecated 경고가 나므로 빈 문자열(RFC 4180 방식)로 적어 둡니다.
function csv_put($o, array $r): void { fputcsv($o, array_map('csv_safe', $r), ',', '"', ''); }
function page(string $title, string $body): void {
  echo '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>' . eco_h($title) . ' · 에코레버 관리</title>'
    . '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css">'
    . '<style>:root{--g:#2f5d3a;--gd:#1f3d27;--l:#d9e1da;--bg:#f4f6f1;--t:#1d2a20;--m:#5b665e;--r:#b3261e;--sh:0 1px 3px rgba(29,42,32,.08)}*{box-sizing:border-box}body{font-family:Pretendard,sans-serif;font-variant-numeric:tabular-nums;margin:0;background:var(--bg);color:var(--t)}'
    . 'main{max-width:1440px;margin:0 0 0 240px;padding:24px 48px 48px}h1{color:var(--g);font-size:22px;margin:0 0 12px}h2{font-size:17px;margin:24px 0 8px}h3{font-size:15px;margin:16px 0 8px}'
    . '.tabs{display:flex;flex-wrap:wrap;gap:8px 16px;margin:0 0 12px}.tabs a{font-weight:700;color:var(--g);text-decoration:none}'
    // 왼쪽 고정 5묶음 · 묶음 안 탭(밑줄 대신 버튼) · 휴대폰 위 메뉴 버튼
    . '.side{position:fixed;left:0;top:0;bottom:0;width:240px;background:var(--gd);padding:24px 12px;display:flex;flex-direction:column;gap:4px;z-index:20;overflow-y:auto}'
    . '.side .brand{color:#fff;font-weight:800;letter-spacing:3px;font-size:18px;padding:0 12px 24px}.side .brand small{display:block;letter-spacing:0;font-weight:400;font-size:12px;opacity:.75;margin-top:4px}'
    . '.side a{display:flex;align-items:center;gap:12px;color:#e8efe9;text-decoration:none;font-weight:600;padding:12px;border-radius:8px}.side a:hover{background:rgba(255,255,255,.08)}.side a.on{background:var(--g);color:#fff}.side .ic{width:24px;text-align:center}'
    . '.side .out{margin-top:auto;opacity:.8}.dot{margin-left:auto;background:var(--r);color:#fff;font-size:12px;font-weight:700;min-width:24px;height:24px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;padding:0 8px}'
    . '.gtabs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}.gtabs a{padding:8px 16px;border-radius:99px;background:#fff;border:1px solid var(--l);color:var(--g);font-weight:700;text-decoration:none;font-size:14px}.gtabs a.on{background:var(--g);border-color:var(--g);color:#fff}'
    . '.mnu-t{position:absolute;opacity:0;pointer-events:none}.topbar{display:none}'
    . '@media(max-width:900px){main{margin:0;padding:16px 16px 48px}.side{display:none;width:auto;right:0;bottom:auto;top:56px;padding:12px;box-shadow:var(--sh)}.mnu-t:checked~.side{display:flex}'
    . '.topbar{display:flex;align-items:center;gap:12px;position:sticky;top:0;z-index:21;background:var(--gd);color:#fff;margin:-16px -16px 16px;padding:12px 16px;height:56px}.mnu-b{background:rgba(255,255,255,.12);padding:8px 12px;border-radius:8px;cursor:pointer;font-weight:700}.topbar .dot{margin-left:0}main:not(.solo)>h1{display:none}}'
    . 'table{width:100%;border-collapse:collapse;background:#fff;font-size:14px}td,th{border:1px solid var(--l);padding:6px 8px;vertical-align:top;text-align:left}th{background:#eef3ec}'
    . '.wrap{overflow-x:auto}input,select,button,textarea{font:inherit;padding:7px 9px;border-radius:8px;border:1px solid #c9d3cb;max-width:100%}button{background:var(--g);color:#fff;border:0;cursor:pointer}'
    . '.note{color:var(--m);font-size:13px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.card{background:#fff;border:1px solid var(--l);border-radius:10px;padding:10px 12px}'
    . '.card .v{font-size:26px;font-weight:800;color:var(--g)}.badge{display:inline-block;padding:1px 8px;border-radius:99px;background:#eef3ec;font-size:12px}.new{background:#fde8d8;color:#9a3d10}'
    . 'form.inl{display:flex;flex-wrap:wrap;gap:4px}.todo{background:#fff;border:2px solid var(--l);border-radius:10px;padding:8px 12px;margin:0 0 10px}.todo.hot{border-color:#b3261e}.todo a{text-decoration:none;color:inherit;white-space:nowrap}.tdr{color:#b3261e}.tdz{color:var(--g)}.warn{background:#fde8d8;border:1px solid #e8a77f;color:#7a2e08;padding:8px 10px;border-radius:8px;margin:8px 0}.deal{background:#fff;border:2px solid var(--g);border-radius:10px;padding:10px 12px;font-weight:700;margin:0 0 10px}'
    . '@media(max-width:600px){.wrap table,.wrap tbody,.wrap tr,.wrap td{display:block;width:100%}.wrap tr:first-child{display:none}.wrap tr{background:#fff;border:1px solid var(--l);border-radius:10px;margin:0 0 8px;padding:4px}.wrap td{border:0;padding:4px 6px}}.msg{background:#fff;border:1px solid var(--g);padding:8px 12px;border-radius:8px}.card{box-shadow:var(--sh)}a.pill{display:inline-block;white-space:nowrap;padding:8px 12px;border:1px solid var(--g);border-radius:99px;color:var(--g);font-weight:700;text-decoration:none;font-size:13px;background:#fff}a.pill:hover{background:var(--g);color:#fff}a.pill.sub{border-color:var(--l);color:var(--m)}.acts{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}main.solo{padding:48px 16px;max-width:560px}</style></head><body><main' . (strpos($body, 'class="side"') === false ? ' class="solo"' : '') . '>' . $body . '</main></body></html>';
  exit;
}

// 처음에는 지마당 관리 비밀번호 하나로 두 곳에 들어갑니다(대표님 지시 2026-11-26 밤). 12/19부터 들어온 뒤
// [설정 → 비밀번호 바꾸기]로 에코레버만 따로 바꿀 수 있습니다. 처음 설정 화면은 없으므로(로그인한 사람만 바꿈),
// 주소가 먼저 알려져도 관리자 자리를 차지할 수 없습니다.

if (isset($_GET['out'])) { sec_audit('logout'); $_SESSION = []; session_destroy(); header('Location: admin.php'); exit; }

// 30분 동안 아무것도 안 하면 자동 로그아웃
if (!empty($_SESSION['ok']) && time() - (int)($_SESSION['seen'] ?? 0) > IDLE_LIMIT) { sec_audit('idle_logout'); $_SESSION = []; session_regenerate_id(true); }
// 비밀번호를 바꾸면 버전 값이 올라가고, 그 전에 들어온 다른 로그인은 여기서 모두 끊깁니다.
if (!empty($_SESSION['ok']) && (int)($_SESSION['pwver'] ?? 0) !== (int)(adm_pw()['ver'] ?? 0)) { sec_audit('pw_ver_logout'); $_SESSION = []; session_regenerate_id(true); }
if (!empty($_SESSION['ok'])) $_SESSION['seen'] = time();

// ---- 로그인: 비밀번호를 지마당 허브가 확인·서명 → 여기서 고정 공개키로 검증 ----
// 틀린 횟수는 이곳 서버에도 셉니다(같은 곳 15분 5번, 전체 15분 30번이면 15분 잠금). 지마당도 자기 관리 화면과 함께 셉니다.
if (empty($_SESSION['ok'])) {
  $lk = fn(string $id): string => $dir . '/lock-' . substr(hash('sha256', $id), 0, 16) . '.php';
  $cnt = function (string $f): int { if (!is_file($f) || filemtime($f) < time() - 900) return 0; return (int)preg_replace('/^<\?php.*?\?>\n/s', '', (string)file_get_contents($f)); };
  $mine = $lk('ip' . ($_SERVER['REMOTE_ADDR'] ?? '0')); $all = $lk('all');
  $fail = function () use ($mine, $all, $cnt): void { foreach ([$mine, $all] as $lf) @file_put_contents($lf, ECO_GUARD . ($cnt($lf) + 1), LOCK_EX); sleep(1); };
  $nonceNew = function (string $k): string { return $_SESSION[$k] = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '='); };
  $own = adm_pw();
  $pwForm = function (string $msg = '') use ($nonceNew, $own): string {
    $nonceNew('pw_nonce');
    return '<h1>에코레버 관리</h1>' . ($msg !== '' ? '<p class="msg">' . eco_h($msg) . '</p>' : '')
      . '<p class="note">' . ($own ? '에코레버 관리 비밀번호로 들어갑니다.' : '지마당 관리 비밀번호로 들어갑니다(두 곳이 같은 비밀번호). 들어간 뒤 [설정 → 비밀번호 바꾸기]에서 에코레버만 따로 바꿀 수 있습니다.') . '</p><form method="post">' . hid()
      . '<input type="hidden" name="act" value="pw"><input type="password" name="p" placeholder="관리 비밀번호" required autofocus autocomplete="current-password"> <button>들어가기</button></form>';
  };
  $otpForm = function (string $msg = '') use ($nonceNew): string {
    $nonceNew('otp_nonce');
    return '<h1>에코레버 관리 — 2단계 확인</h1>' . ($msg !== '' ? '<p class="msg">' . eco_h($msg) . '</p>' : '')
      . '<p>대표님 휴대폰 인증 앱의 <b>(주)알앤케이그린월드</b> 6자리를 넣어 주세요.</p><form method="post">' . hid()
      . '<input type="hidden" name="act" value="otp"><input name="code" inputmode="numeric" pattern="\d{6}" maxlength="6" placeholder="6자리" required autofocus autocomplete="one-time-code" style="width:120px;letter-spacing:4px"> <button>들어가기</button></form><p class="note"><a href="admin.php?out=1">처음부터 다시</a></p>';
  };
  $hubDown = ['no_pub', 'hub_down', 'hub_bad', 'hub_no_key', 'kid', 'hub_unreachable'];
  $enter = function () use ($mine, $own): void { @unlink($mine); session_regenerate_id(true); unset($_SESSION['pw_ok'], $_SESSION['pw_nonce'], $_SESSION['otp_nonce']); $_SESSION['ok'] = 1; $_SESSION['seen'] = time(); $_SESSION['pwver'] = (int)($own['ver'] ?? 0); $_SESSION['t'] = bin2hex(random_bytes(16)); sec_audit('login_ok');
    // 원자료(12/7): 관리 화면에 로그인한 브라우저는 '직원'으로 빼고 수만 셈(_ev.php EV_STAFF_COOKIE). 값은 '1'뿐, 로그인 정보 아님.
    setcookie('eco_staff', '1', ['expires' => time() + 400 * 86400, 'path' => '/', 'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off', 'httponly' => true, 'samesite' => 'Lax']);
    header('Location: admin.php'); exit; };
  if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    chk();
    if ($cnt($mine) >= 5 || $cnt($all) >= 30) { sec_audit('locked'); http_response_code(429); page('잠김', '<h1>에코레버 관리</h1><p>여러 번 틀려 15분 동안 잠겼습니다. 잠시 후 다시 시도해 주세요.</p>'); }
    $act = (string)($_POST['act'] ?? 'pw');
    if ($act === 'pw') {
      $nonce = (string)($_SESSION['pw_nonce'] ?? ''); unset($_SESSION['pw_nonce']);     // 한 번 쓰면 버림
      // 에코레버 비밀번호를 따로 바꾼 뒤에는 여기 저장한 값으로만 확인(지마당 허브에 묻지 않음). 바꾸기 전에는 지금처럼 지마당 허브.
      if ($own) [$ok, $why] = $nonce === '' ? [false, 'no_nonce'] : (password_verify((string)($_POST['p'] ?? ''), (string)$own['hash']) ? [true, ''] : [false, 'local']);
      else [$ok, $why] = $nonce === '' ? [false, 'no_nonce'] : pw_remote_verify((string)($_POST['p'] ?? ''), $nonce);
      if ($ok) {
        sec_audit('pw_ok');
        if (!ADMIN_2FA) $enter();
        session_regenerate_id(true); $_SESSION['t'] = bin2hex(random_bytes(16)); $_SESSION['pw_ok'] = time();
        page('2단계 확인', $otpForm());
      }
      sec_audit('pw_fail', ['why' => $why]);
      if (in_array($why, $hubDown, true)) page('로그인', $pwForm('지금은 비밀번호를 확인할 수 없어 들어갈 수 없습니다(' . $why . '). 잠시 후 다시 해 주세요.'));
      $fail();
      page('로그인', $pwForm('비밀번호가 맞지 않습니다.'));
    }
    if ($act === 'otp' && ADMIN_2FA) {
      if (time() - (int)($_SESSION['pw_ok'] ?? 0) > 300) { unset($_SESSION['pw_ok'], $_SESSION['otp_nonce']); page('로그인', $pwForm('시간이 지났습니다. 비밀번호부터 다시 넣어 주세요.')); }
      $nonce = (string)($_SESSION['otp_nonce'] ?? ''); unset($_SESSION['otp_nonce']);
      [$ok, $why] = $nonce === '' ? [false, 'no_nonce'] : otp_remote_verify((string)($_POST['code'] ?? ''), $nonce);
      if ($ok) $enter();
      sec_audit('otp_fail', ['why' => $why]);
      if (in_array($why, $hubDown, true)) page('2단계 확인', $otpForm('지금은 2단계 확인을 할 수 없어 들어갈 수 없습니다(' . $why . ').'));
      $fail();
      page('2단계 확인', $otpForm('인증 번호가 맞지 않거나 이미 쓴 번호입니다.'));
    }
  }
  if (ADMIN_2FA && !empty($_SESSION['pw_ok']) && time() - (int)$_SESSION['pw_ok'] <= 300) page('2단계 확인', $otpForm());
  page('로그인', $pwForm());
}

// ---- 여기부터 로그인한 사람만 ----
$S = eco_read_json('inq-status');                 // {문의 id: {st, note, at, log:[...]}}
// 자동 파기(C-43 기본 12줄 7번 · 처리방침 '상담(처리) 완료 후 1년이 지나면 삭제'): 문의함 단계 '종료'로 바뀐 지 365일 지난 문의를 지움.
// 하루 한 번, 로그인한 관리 화면을 처음 열 때. 감사 로그에는 지운 건수만(내용·연락처 0). 장부(세금 관련 보존)는 지우지 않음.
function inq_purge(array &$S): int {
  $ids = array_flip(inq_purge_due($S, time(), PURGE_DAYS)); if (!$ids) return 0;
  $pf = eco_dir() . '/inquiry.jsonl.php'; $fh = @fopen($pf, 'c+'); if (!$fh) return 0;
  flock($fh, LOCK_EX); $keep = []; $n = 0;
  foreach (explode("\n", (string)stream_get_contents($fh)) as $l) { if ($l === '' || strncmp($l, '<?php', 5) === 0) continue; $j = json_decode($l, true); if (is_array($j) && isset($ids[(string)($j['id'] ?? '')])) { $n++; continue; } $keep[] = $l; }
  if ($n) { ftruncate($fh, 0); rewind($fh); fwrite($fh, ECO_GUARD . ($keep ? implode("\n", $keep) . "\n" : '')); fflush($fh); }
  flock($fh, LOCK_UN); fclose($fh);
  foreach (array_keys($ids) as $id) unset($S[$id]);
  eco_write_json('inq-status', $S); sec_audit('inq_purge', ['n' => $n, 'days' => PURGE_DAYS]);
  return $n;
}
if ((string)(eco_read_json('purge-last')['day'] ?? '') !== date('Y-m-d')) { $purged = inq_purge($S); eco_write_json('purge-last', ['day' => date('Y-m-d'), 'n' => $purged]); }
$DM =eco_read_json('dm') + ['sent' => 0, 'form' => 0, 'reply' => 0, 'quote' => 0, 'order' => 0, 'at' => ''];
// 문의가 어디서 왔는지 다섯 갈래로 묶습니다(메일 utm · 유튜브 · 지마당 카드 · 검색 · 직접/기타)
function inq_src(array $r): string {
  $u = strtolower((string)($r['src'] ?? '')); $ref = strtolower((string)($r['ref'] ?? ''));
  if (strpos($u, 'gmadang') !== false || preg_match('/(^|\.)gmadang\.com$/', $ref)) return '지마당 카드';
  if (strpos($u, 'youtube') !== false || preg_match('/(^|\.)(youtube\.com|youtu\.be)$/', $ref)) return '유튜브';
  if ($u !== '') return '메일·캠페인(utm)';
  if (preg_match('/(^|\.)(google\.[a-z.]+|naver\.com|daum\.net|bing\.com|zum\.com|nate\.com)$/', $ref)) return '검색';
  return '직접·기타';
}
// 시험·내부 문의: 접수 때 관리 화면 로그인 브라우저(staff)·?qa=1 브라우저(inside)로 표시된 것, 또는 회사 이름에 '시험'·'테스트'·test
function inq_is_test(array $r): bool {
  return (string)($r['x'] ?? '') !== '' || (bool)preg_match('/시험|테스트|test/iu', (string)($r['company'] ?? ''));
}
// 지마당에서 온 문의 수(월별). utm_source=gmadang 또는 처음 들어온 사이트 gmadang.com. 숫자만 — 회사·연락처는 내보내지 않음(G-19 성과 측정, 총괄 12/18)
function gm_inq_monthly(array $rows): array {
  $M = []; $skip = 0;
  foreach ($rows as $r) {
    if (inq_src($r) !== '지마당 카드') continue;
    if (inq_is_test($r)) { $skip++; continue; }
    $m = substr((string)($r['at'] ?? ''), 0, 7); if (!preg_match('/^\d{4}-\d{2}$/', $m)) continue;
    $M[$m] = ($M[$m] ?? 0) + 1;
  }
  krsort($M);
  return ['m' => $M, 'skip' => $skip, 'n' => array_sum($M)];
}
function gm_inq_box(array $rows): string {
  $g = gm_inq_monthly($rows); $tr = '';
  foreach ($g['m'] as $m => $n) $tr .= '<tr><td class="dk">' . eco_h($m) . '</td><td data-l="지마당에서 온 문의" style="text-align:right"><b>' . (int)$n . '건</b></td></tr>';
  if ($tr === '') $tr = '<tr><td class="dk">' . eco_h(date('Y-m')) . '</td><td data-l="지마당에서 온 문의" style="text-align:right"><b>0건</b></td></tr>';
  return '<h3 id="gm-inq">지마당에서 온 문의</h3><div class="wrap lab"><table><tr><th>월</th><th>지마당에서 온 문의</th></tr>' . $tr . '</table></div>'
    . '<p class="note">지마당에서 온 문의 = 문의서 utm_source=gmadang 이거나 처음 들어온 사이트가 gmadang.com 인 문의. 시험·내부 문의(관리 화면 로그인 브라우저·?qa=1 브라우저·회사 이름에 \'시험\'·\'테스트\')는 뺌' . ($g['skip'] ? ' — 이번에 뺀 것 ' . (int)$g['skip'] . '건' : '') . '. 숫자만 보여 줍니다.</p>';
}
$L = eco_read_json('ledger');                     // {장부 id: {...}} 견적·주문 장부
$f = in_array($_GET['f'] ?? 'dash', array_keys(TABS), true) ? (string)($_GET['f'] ?? 'dash') : 'dash';
// 열람 기록(C-43 기본 12줄 6번): 손님 연락처가 보이는 화면(문의함·장부)을 연 때를 감사 로그에 남김. 무엇을 봤는지는 화면 이름만(내용·연락처는 안 남김)
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET' && in_array($f, ['inbox', 'ledger'], true)) sec_audit('view', ['f' => $f]);
const COLORS = ['1칼라', '2칼라'];
// 정해진 색상 단가는 없습니다(대표님 12/15 "단가는 수량에 따라 결정"). 장부에 주문마다 수량에 맞는 단가를 입력합니다. 코드에 가격 숫자 0.
// 방문 집계 읽기(api/pv.php 가 쌓은 것)
function pv_day(string $d): array { $m = eco_read_json('pv-' . substr($d, 0, 7)); return ($m[$d] ?? []) + ['pv' => 0, 'uv' => 0, 'nv' => 0, 'p' => [], 'r' => [], 'u' => [], 'sc' => [], 'dv' => [], 'h' => [], 'ev' => [], 'sd' => []]; }
// 집계를 시작한 날부터 오늘까지 모두 더한 값(누적). 달마다 파일 하나(pv-YYYY-MM)라 파일 수가 적습니다.
function pv_total(): array {
  static $T = null; if ($T !== null) return $T;
  $T = ['uv' => 0, 'nv' => 0, 'pv' => 0, 'days' => 0, 'from' => '', 'dv' => [], 'sc' => []];
  $fs = (array)glob(eco_dir() . '/pv-*.json.php'); sort($fs);
  foreach ($fs as $fp) { if (!preg_match('/pv-(\d{4}-\d{2})\.json\.php$/', (string)$fp, $mm)) continue; $m = eco_read_json('pv-' . $mm[1]); ksort($m);
    foreach ($m as $d => $x) { if (!is_array($x)) continue; if ($T['from'] === '' && (int)($x['uv'] ?? 0) > 0) $T['from'] = (string)$d;
      $T['uv'] += (int)($x['uv'] ?? 0); $T['nv'] += (int)($x['nv'] ?? 0); $T['pv'] += (int)($x['pv'] ?? 0); $T['days']++;
      foreach ((array)($x['dv'] ?? []) as $k => $v) $T['dv'][$k] = ($T['dv'][$k] ?? 0) + (int)$v;
      foreach ((array)($x['sc'] ?? []) as $k => $v) $T['sc'][$k] = ($T['sc'][$k] ?? 0) + (int)$v; } }
  return $T;
}
// 여러 날 합계(오늘 포함 최근 n일)
function pv_sum(int $n): array {
  $T = ['uv' => 0, 'nv' => 0, 'pv' => 0, 'dv' => [], 'sc' => []];
  for ($i = 0; $i < $n; $i++) { $x = pv_day(date('Y-m-d', strtotime("-$i day"))); $T['uv'] += (int)$x['uv']; $T['nv'] += (int)$x['nv']; $T['pv'] += (int)$x['pv'];
    foreach ($x['dv'] as $k => $v) $T['dv'][$k] = ($T['dv'][$k] ?? 0) + (int)$v; foreach ($x['sc'] as $k => $v) $T['sc'][$k] = ($T['sc'][$k] ?? 0) + (int)$v; }
  return $T;
}
// 쉽게 보기 엑셀 3장(한눈에 · 날마다 · 주마다). 총괄 정리본(RNK\공유\에코레버-방문리포트\쉽게보기-만들기.js)과 같은 칸·순서입니다.
// $today 줄은 하루가 안 끝나 '(진행 중)'으로 흐리게 두고, 모든 합계·평균에서 뺍니다.
function visits_easy(array $AD, string $today, ?array $UB = null): array {
  // 날마다 칸: [제목, 값 꺼내기]
  $C = [['방문한 사람', fn($x) => (int)$x['uv']], ['처음 온 사람', fn($x) => (int)$x['nv']], ['다시 온 사람', fn($x) => max(0, (int)$x['uv'] - (int)$x['nv'])],
    ['휴대폰', fn($x) => (int)($x['dv']['mobile'] ?? 0)], ['컴퓨터', fn($x) => (int)($x['dv']['pc'] ?? 0)],
    ['우리 메일 보고', fn($x) => (int)($x['sc']['utm'] ?? 0)], ['검색으로', fn($x) => (int)($x['sc']['search'] ?? 0)], ['SNS·블로그', fn($x) => (int)($x['sc']['sns'] ?? 0)],
    ['지마당에서', fn($x) => (int)($x['sc']['gmadang'] ?? 0)], ['유튜브에서', fn($x) => (int)($x['sc']['youtube'] ?? 0)], ['주소 직접', fn($x) => (int)($x['sc']['direct'] ?? 0)],
    ['가격 계산', fn($x) => (int)($x['ev']['calc'] ?? 0)], ['가격표 받기', fn($x) => (int)($x['ev']['pdf'] ?? 0)], ['전화 누름', fn($x) => (int)($x['ev']['tel'] ?? 0)], ['메일 누름', fn($x) => (int)($x['ev']['mail'] ?? 0)],
    ['견적 1분(메일)', fn($x) => (int)($x['ev']['q1'] ?? 0)], ['기안서 양식(메일)', fn($x) => (int)($x['ev']['form'] ?? 0)]];
  $WD = ['일', '월', '화', '수', '목', '금', '토'];
  $days = []; foreach ($AD as $ds) foreach ($ds as $d => $x) $days[$d] = array_map(fn($c) => $c[1]($x), $C);
  $full = array_filter($days, fn($d) => $d < $today, ARRAY_FILTER_USE_KEY);
  $sum = function (array $set, int $i): int { $n = 0; foreach ($set as $v) $n += $v[$i]; return $n; };
  $md = fn(string $d): string => substr($d, 5, 2) . '/' . substr($d, 8, 2);
  $wd = fn(string $d): int => (int)date('w', strtotime($d));
  $pct = fn(int $a, int $b): string => $b > 0 ? round($a * 100 / $b) . '%' : '';

  // ── 1. 한눈에
  $R = []; $M = []; $H = [];
  $R[] = [['v' => '에코레버 사이트 방문 — 한눈에 보기', 's' => XS_TITLE]];
  $fk = array_keys($full); $total = $sum($full, 0); $nd = count($full);
  $R[] = [['v' => $nd ? $fk[0] . ' ~ ' . end($fk) . " (오늘 $today 은 하루가 안 끝나 뺌)" : '아직 다 끝난 날이 없습니다.', 's' => XS_SUB]]; $R[] = [];
  $sec = function (string $t) use (&$R, &$M) { $R[] = ['cells' => [$t, '', ''], 's' => XS_SEC]; $n = count($R); $M[] = "A$n:C$n"; };
  $kv = function (string $k, string $v, string $note = '') use (&$R) { $R[] = [['v' => $k, 's' => XS_BASE], ['v' => $v, 's' => XS_VAL], ['v' => $note, 's' => XS_NOTE]]; };
  $sec('얼마나 왔나');
  $kv('지금까지 방문한 사람', $total . '명');
  $kv('하루 평균', $nd ? number_format($total / $nd, 1) . '명' : '-', $nd . '일 기준');
  if ($nd) { $bd = $fk[0]; foreach ($full as $d => $v) if ($v[0] > $full[$bd][0]) $bd = $d; $kv('가장 많이 온 날', $full[$bd][0] . '명', $bd . ' (' . $WD[$wd($bd)] . ')'); }
  $l7 = $sum(array_slice($full, -7, null, true), 0); $p7 = $sum(array_slice($full, -14, 7, true), 0);
  if ($nd < 14) $p7 = 0;
  $kv('최근 7일', $l7 . '명', $p7 ? '그 전 7일 ' . $p7 . '명 → ' . ($l7 >= $p7 ? '+' : '') . ($l7 - $p7) . '명' : '');
  $R[] = [];
  $sec('어디서 왔나 (많은 순)');
  $src = [['주소를 직접 쳐서·즐겨찾기', 10], ['우리가 보낸 메일을 보고', 5], ['검색으로', 6], ['SNS·블로그에서', 7], ['지마당에서', 8], ['유튜브에서', 9]];
  $src = array_map(fn($s) => [$s[0], $sum($full, $s[1])], $src); usort($src, fn($a, $b) => $b[1] <=> $a[1]);
  foreach ($src as [$k, $n]) $kv($k, $n . '명', $pct($n, $total));
  $R[] = [];
  $sec('와서 무엇을 했나');
  $kv('가격 계산해 봄', $sum($full, 11) . '번'); $kv('가격표 받아 감', $sum($full, 12) . '번'); $kv('전화 버튼 누름', $sum($full, 13) . '번'); $kv('메일 버튼 누름', $sum($full, 14) . '번');
  $kv('견적 1분 누름(메일로 온 분)', $sum($full, 15) . '번'); $kv('기안서 양식 받기 누름(메일로 온 분)', $sum($full, 16) . '번');
  $R[] = [];
  $sec('무엇으로 봤나');
  $kv('휴대폰', $sum($full, 3) . '명', $pct($sum($full, 3), $total)); $kv('컴퓨터', $sum($full, 4) . '명', $pct($sum($full, 4), $total));
  $R[] = [];
  $R[] = [['v' => '읽는 법: 방문한 사람 = 그날 들어온 사람 수(같은 사람이 여러 번 봐도 1명). 내부 점검·로봇은 관리 화면에서 이미 뺀 숫자입니다.', 's' => XS_WRAP]];
  $n = count($R); $M[] = "A$n:C$n"; $H[$n] = 30;
  $s1 = ['name' => '한눈에', 'cols' => [26, 14, 46], 'rows' => $R, 'merge' => $M, 'heights' => $H, 'nogrid' => true];

  // ── 2. 날마다
  $nc = count($C); $R = [array_merge([['v' => '날짜', 's' => XS_HEAD], ['v' => '요일', 's' => XS_HEAD]], array_map(fn($c) => ['v' => $c[0], 's' => XS_HEAD], $C))];
  $num = fn(int $v): array => ['v' => $v, 's' => $v === 0 ? XS_ZERO : XS_C];
  $tot = function (string $label, array $set, int $ls, int $cs) use ($sum, $nc): array { $r = [['v' => $label, 's' => $ls], ['v' => '', 's' => $ls]]; for ($i = 0; $i < $nc; $i++) $r[] = ['v' => $sum($set, $i), 's' => $cs]; return $r; };
  $month = null; $mset = [];
  foreach ($days as $d => $v) {
    $m = substr($d, 0, 7);
    if ($month !== null && $m !== $month) { $R[] = $tot((int)substr($month, 5) . '월 합계', array_filter($mset, fn($k) => $k < $today, ARRAY_FILTER_USE_KEY), XS_MTOTL, XS_MTOT); $mset = []; }
    $month = $m; $mset[$d] = $v; $w = $wd($d);
    if ($d >= $today) $R[] = array_merge([['v' => $md($d) . ' (진행 중)', 's' => XS_LIVE], ['v' => $WD[$w], 's' => XS_LIVEC]], array_map(fn($x) => ['v' => $x, 's' => XS_LIVEC], $v));
    else $R[] = array_merge([['v' => $md($d), 's' => XS_L], ['v' => $WD[$w], 's' => ($w === 0 || $w === 6) ? XS_RED : XS_C]], array_map($num, $v));
  }
  if ($month !== null) $R[] = $tot((int)substr($month, 5) . '월 합계', array_filter($mset, fn($k) => $k < $today, ARRAY_FILTER_USE_KEY), XS_MTOTL, XS_MTOT);
  $R[] = $tot('전체 합계', $full, XS_GTOTL, XS_GTOT);
  $R[] = [];
  $R[] = [['v' => '칸 묶음: 방문(C~E) · 무엇으로(F~G) · 어디서 왔나(H~M) · 와서 한 일(N~S). 0은 흐리게, 토·일은 빨강, 오늘은 (진행 중)으로 합계에서 뺍니다.', 's' => XS_NOTE]];
  $s2 = ['name' => '날마다', 'cols' => array_merge([16, 6], array_map(fn($c) => max(9, (int)preg_match_all('/./u', $c[0]) * 2 + 2), $C)), 'rows' => $R, 'freeze' => [2, 1], 'heights' => [1 => 30]];

  // ── 3. 주마다(월~일, 다 끝난 날만)
  $R = [[['v' => '주(월~일)', 's' => XS_HEAD], ['v' => '방문한 사람', 's' => XS_HEAD], ['v' => '하루 평균', 's' => XS_HEAD], ['v' => '메일 보고', 's' => XS_HEAD], ['v' => '전화·메일·가격표', 's' => XS_HEAD]]];
  $W = []; foreach ($full as $d => $v) { $mon = date('Y-m-d', strtotime($d . ' -' . (($wd($d) + 6) % 7) . ' days')); $W[$mon][$d] = $v; }
  foreach ($W as $mon => $set) { $u = $sum($set, 0);
    $R[] = [['v' => $md($mon) . ' ~ ' . $md(date('Y-m-d', strtotime($mon . ' +6 days'))), 's' => XS_L], ['v' => $u, 's' => XS_C], ['v' => round($u / count($set), 1), 's' => XS_C], ['v' => $sum($set, 5), 's' => XS_C], ['v' => $sum($set, 12) + $sum($set, 13) + $sum($set, 14), 's' => XS_C]]; }
  $s3 = ['name' => '주마다', 'cols' => [18, 12, 10, 10, 16], 'rows' => $R, 'freeze' => [0, 1]];
  // ── 4. 메일·영상 묶음(12/12 총괄): 지난주·전체, 묶음마다 방문 → 행동 → 견적
  $s4 = null;
  if ($UB !== null) {
    $R = [[['v' => '메일·영상 묶음별 방문 → 행동 → 견적', 's' => XS_TITLE]], [['v' => '방문 = 그 링크로 들어온 사람(하루 1명). 두 버튼 = 견적 1분 + 구매 기안서 양식. 견적 = 같은 링크로 들어와 문의서를 보낸 건수.', 's' => XS_SUB]], []];
    $hd = ['묶음', '원래 이름', '방문', '두 버튼', '견적 1분', '기안서 양식', '전화 누름', '메일 누름', '견적 들어옴'];
    foreach ([['지난주 ' . $md($UB['wk'][0]) . ' ~ ' . $md($UB['wk'][1]), 'wk'], ['전체 ' . $md($UB['all'][0]) . ' ~ ' . $md($UB['all'][1]), 'all']] as [$t, $k]) {
      $R[] = [['v' => $t, 's' => XS_SEC]];
      $R[] = array_map(fn($h) => ['v' => $h, 's' => XS_HEAD], $hd);
      foreach ($UB['rows'][$k] as $r) $R[] = array_merge([['v' => $r['name'], 's' => XS_L], ['v' => $r['key'], 's' => XS_NOTE]], array_map($num, [$r['v'], $r['q1'] + $r['form'], $r['q1'], $r['form'], $r['tel'], $r['mail'], $r['iq']]));
      if (!$UB['rows'][$k]) $R[] = [['v' => '이 기간에 utm 링크로 들어온 방문이 없습니다.', 's' => XS_NOTE]];
      $R[] = [];
    }
    $s4 = ['name' => '메일·영상 묶음', 'cols' => [26, 16, 8, 9, 9, 11, 10, 10, 11], 'rows' => $R, 'heights' => [1 => 24]];
  }
  return $s4 ? [$s1, $s2, $s3, $s4] : [$s1, $s2, $s3];
}

// utm 묶음(utm_campaign) 쉬운 이름(12/12 총괄: dm1212c → '12/12 메일·수업 지도안')
function utm_name(string $k, string $src): string {
  $SL = ['youtube' => '유튜브', 'yt' => '유튜브', 'instagram' => '인스타', 'ig' => '인스타', 'tiktok' => '틱톡', 'email' => '메일', 'mail' => '메일', 'naver' => '블로그', 'blog' => '블로그', 'gmadang' => '지마당'];
  $sl = $SL[$src] ?? $src;
  if (preg_match('/^dm(1[0-2]|0?[1-9])([0-3]\d)([a-z]?)$/', $k, $m)) {
    $T = ['b' => '구매 기안서', 'c' => '수업 지도안', 'r' => '재발송'];
    return (int)$m[1] . '/' . (int)$m[2] . ' 메일' . ($m[3] === '' ? '' : '·' . ($T[$m[3]] ?? strtoupper($m[3]) . ' 묶음'));
  }
  if (preg_match('/^dm(\d{1,2})([a-z]?)$/', $k, $m)) return '메일 ' . (int)$m[1] . '차' . ($m[2] !== '' ? ' ' . strtoupper($m[2]) . ' 묶음' : '');
  if ($k === 'video') return $sl . ' 영상(설명·고정 댓글)';
  if ($k === 'profile') return $sl . ' 프로필 링크';
  if ($src === 'gmadang') return '지마당 광고';
  if (preg_match('/^2w(\d+)/', $k, $m)) return $sl . ' 2주 기획 ' . (int)$m[1] . '편';
  if (preg_match('/^ai0*(\d+)/', $k, $m)) return $sl . ' AI 영상 ' . (int)$m[1] . '편';
  if (preg_match('/(1[0-2]|0[1-9])([0-3]\d)/', $k, $m)) return $sl . ' ' . (int)$m[1] . '/' . (int)$m[2];
  return $sl;
}
// 원자료(_ev.php)에서 utm 묶음별 숫자: 지난주(월~일)와 최근 60일. 방문 = 방문자 키(날마다 바뀜) 수, 견적 = 문의서 src 의 캠페인
function utm_batches(string $today): array {
  require_once __DIR__ . '/_ev.php';
  $from = date('Y-m-d', strtotime($today . ' -59 day'));
  $wkTo = date('Y-m-d', strtotime($today . ' -' . (((int)date('w', strtotime($today)) + 6) % 7 + 1) . ' day')); $wkFrom = date('Y-m-d', strtotime($wkTo . ' -6 day'));
  $D = [];   // [묶음][날짜] = [v => [키 => 1], q1, form, tel, mail, iq]
  $SRC = [];
  $key = function (string $u) use (&$SRC): string { $p = explode('/', $u); $k = $p[2] ?? implode('/', $p); if (!isset($SRC[$k])) $SRC[$k] = $p[0]; return $k; };
  ev_each($from, $today, function (array $r) use (&$D, $key): void {
    $u = (string)($r['utm'] ?? ''); if ($u === '') return; $k = $key($u); $d = substr((string)$r['t'], 0, 10);
    $z = &$D[$k][$d]; $z = $z ?? ['v' => [], 'q1' => 0, 'form' => 0, 'tel' => 0, 'mail' => 0, 'iq' => 0];
    $e = (string)$r['ev']; $x = (string)($r['x'] ?? '');
    if ($e === 'view') $z['v'][(string)$r['v']] = 1;
    elseif ($e === 'cta' && $x === 'quote1') $z['q1']++;
    elseif ($e === 'cta' && $x === 'form') $z['form']++;
    elseif ($e === 'tel' || $e === 'mail') $z[$e]++;
  });
  foreach (eco_rows('inquiry') as $r) { $u = strtolower((string)($r['src'] ?? '')); $d = substr((string)($r['at'] ?? ''), 0, 10); if ($u === '' || $d < $from || $d > $today) continue;
    $k = $key($u); $z = &$D[$k][$d]; $z = $z ?? ['v' => [], 'q1' => 0, 'form' => 0, 'tel' => 0, 'mail' => 0, 'iq' => 0]; $z['iq']++; unset($z); }
  $sumUp = function (string $a, string $b) use ($D, $SRC): array { $o = [];
    foreach ($D as $k => $days) { $t = ['key' => (string)$k, 'name' => utm_name((string)$k, (string)($SRC[$k] ?? '')), 'v' => 0, 'q1' => 0, 'form' => 0, 'tel' => 0, 'mail' => 0, 'iq' => 0];
      foreach ($days as $d => $z) { if ($d < $a || $d > $b) continue; $t['v'] += count($z['v']); foreach (['q1', 'form', 'tel', 'mail', 'iq'] as $f) $t[$f] += $z[$f]; }
      if ($t['v'] + $t['q1'] + $t['form'] + $t['tel'] + $t['mail'] + $t['iq'] > 0) $o[] = $t; }
    usort($o, fn($x, $y) => [$y['iq'], $y['q1'] + $y['form'], $y['v']] <=> [$x['iq'], $x['q1'] + $x['form'], $x['v']]);
    return $o; };
  return ['wk' => [$wkFrom, $wkTo], 'all' => [$from, $today], 'rows' => ['wk' => $sumUp($wkFrom, $wkTo), 'all' => $sumUp($from, $today)]];
}
// "모바일 5 · PC 3 · 태블릿 0" 처럼 기기 한 줄, 경로 한 줄
function pv_dvline(array $dv): string { return '모바일 ' . (int)($dv['mobile'] ?? 0) . ' · PC ' . (int)($dv['pc'] ?? 0) . ' · 태블릿 ' . (int)($dv['tablet'] ?? 0); }
function pv_scline(array $sc): string { arsort($sc); $o = []; foreach ($sc as $k => $v) if ((int)$v > 0) $o[] = (SRC[$k] ?? $k) . ' ' . (int)$v; return $o ? implode(' · ', $o) : '기록 없음'; }
function pv_pct(int $a, int $b): string { return $b > 0 ? round($a * 100 / $b) . '%' : '-'; }
// 집계 시작일부터 오늘까지 날짜별 값. ['YYYY-MM' => ['YYYY-MM-DD' => 그날 값, ...], ...] (오래된 달·날짜 먼저)
function pv_all_days(): array {
  $from = pv_total()['from']; $today = date('Y-m-d'); if ($from === '' || $from > $today) $from = $today;
  $out = []; $t = strtotime($from); $end = strtotime($today);
  for ($n = 0; $t <= $end && $n < 3700; $n++, $t = strtotime('+1 day', $t)) { $k = date('Y-m-d', $t); $out[substr($k, 0, 7)][$k] = pv_day($k); }
  return $out;
}
// 여러 날 값을 더함(방문자·신규·페이지·기기·경로)
function pv_add(array $T, array $x): array {
  $T += ['uv' => 0, 'nv' => 0, 'pv' => 0, 'dv' => [], 'sc' => [], 'ev' => [], 'days' => 0];
  foreach ((array)($x['ev'] ?? []) as $k => $v) $T['ev'][$k] = ($T['ev'][$k] ?? 0) + (int)$v;
  $T['uv'] += (int)($x['uv'] ?? 0); $T['nv'] += (int)($x['nv'] ?? 0); $T['pv'] += (int)($x['pv'] ?? 0); $T['days']++;
  foreach ((array)($x['dv'] ?? []) as $k => $v) $T['dv'][$k] = ($T['dv'][$k] ?? 0) + (int)$v;
  foreach ((array)($x['sc'] ?? []) as $k => $v) $T['sc'][$k] = ($T['sc'][$k] ?? 0) + (int)$v;
  return $T;
}
const SRC = ['youtube' => '유튜브', 'gmadang' => '지마당', 'utm' => '메일·캠페인(utm)', 'search' => '검색', 'sns' => 'SNS·블로그', 'mail' => '웹메일', 'site' => '다른 사이트', 'direct' => '직접'];
const EVN = ['calc' => '가격 계산', 'pdf' => '가격표 PDF', 'tel' => '전화 버튼', 'mail' => '메일 버튼', 'q1' => '견적 1분(메일)', 'form' => '기안서 양식(메일)'];
function led_date($v): string { $v = (string)$v; return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : ''; }
// 관리 화면 탭(12/3): 한 곳에서만 정함. 탭을 더할 때 여기만 고칩니다.
// 역할(운영체계 12/3): 사람이 늘면 이 표대로 보이는 화면·바꿀 수 있는 것을 나눕니다. 지금은 로그인이 하나라 모두 '대표' 권한입니다.
const ROLES = [
  '대표' => ['모든 화면', '모두(설정·메일 설정·지우기 포함)'],
  '총괄' => ['모든 화면', '결정 기록·장부·문의 단계·방문 리포트 (메일 설정·지우기 제외)'],
  '영업' => ['오늘·문의함·견적·주문 장부', '문의 단계·메모, 견적 쓰기, 견적 보낸 날'],
  '제작' => ['방문 리포트·결정 기록·안내', '결정 기록의 결과 칸(영상·사진·글 결과)'],
  '보기' => ['오늘·방문 리포트', '바꿀 수 없음'],
];
const TEAM_STATE = ['예정', '일함', '쉼', '끝남'];
// 왼쪽 고정 메뉴(5묶음) + 묶음 안 화면 탭. 휴대폰에서는 맨 위 [☰ 메뉴] 버튼으로 엽니다(CSP가 스크립트를 막으므로 체크박스로 열고 닫음).
function nav_tabs(string $on): string {
  $g = nav_group($on); $todo = todo_count();
  $side = '';
  foreach (GROUPS as $k => [$ic, $name, $fs]) $side .= '<a href="?f=' . $fs[0] . '"' . ($k === $g ? ' class="on"' : '') . '><span class="ic">' . $ic . '</span>' . $name
    . ($k === 'dash' && $todo > 0 ? '<span class="dot" title="처리할 일">' . $todo . '</span>' : '') . '</a>';
  $tabs = ''; foreach (GROUPS[$g][2] as $k) $tabs .= '<a href="?f=' . $k . '"' . ($k === $on ? ' class="on"' : '') . '>' . TABS[$k] . '</a>';
  return '<input type="checkbox" id="mnu" class="mnu-t"><div class="topbar"><label for="mnu" class="mnu-b">☰ 메뉴</label><b>' . GROUPS[$g][1] . '</b>' . ($todo > 0 ? '<span class="dot">' . $todo . '</span>' : '') . '</div>'
    . '<nav class="side"><div class="brand">ECOLEVER<small>관리 화면</small></div>' . $side . '<a href="?out=1" class="out"><span class="ic">↩</span>나가기</a></nav>'
    . (count(GROUPS[$g][2]) > 1 ? '<div class="gtabs">' . $tabs . '</div>' : '') . mail_alert();
}
// ---- 영상·게시 기록(콘텐츠 묶음, 총괄 12/19) ----
const POST_CH = ['유튜브', '인스타그램', '틱톡', '블로그', '지마당', '메일', '기타'];
// 영상 세 곳(대표님 12/19 "틱톡이 유튜브·인스타와 다르다"): 한 편은 이 세 곳에 같은 판으로
const POST_V3 = ['유튜브', '인스타그램', '틱톡'];
const POST_KIND = ['쇼츠·릴스', '긴 영상', '글', '사진', '기타'];
const POST_ST = ['공개', '예약', '비공개', '내림'];
// utm_campaign 한 개의 방문(사람, 게시일부터 오늘까지)과 문의(유입 주소에 그 캠페인) 수
function post_reach(string $camp, string $from): array {
  if ($camp === '') return [null, null];
  $v = 0; $today = date('Y-m-d'); $t = strtotime(max($from, pv_total()['from'] ?: $from));
  for ($n = 0; $t <= strtotime($today) && $n < 400; $n++, $t = strtotime('+1 day', $t))
    foreach ((array)(pv_day(date('Y-m-d', $t))['u'] ?? []) as $u => $c) if (strtolower((string)substr((string)strrchr('/' . $u, '/'), 1)) === $camp) $v += (int)$c;
  $q = 0; foreach (eco_rows('inquiry') as $r) { if (inq_is_test($r)) continue; $s = strtolower((string)($r['src'] ?? '')); if ($s !== '' && strtolower((string)substr((string)strrchr('/' . $s, '/'), 1)) === $camp) $q++; }
  return [$v, $q];
}
// 견적 입력 정리(화면·저장 둘 다 같은 함수): 수량·가방 1|2·인쇄 면·색 수·납품지 수·납품 묶음
function quote_in(array $g): array {
  return ['qty' => max(0, min(1000000, (int)($g['qty'] ?? 0))), 'color' => (int)($g['color'] ?? 1) === 2 ? 2 : 1, 'sides' => max(0, min(2, (int)($g['sides'] ?? 0))),
    'inks' => max(0, min(2, (int)($g['inks'] ?? 0))), 'places' => max(1, min(1000, (int)($g['places'] ?? 1))), 'pack' => eco_cut($g['pack'] ?? '', 30)];
}
// ---- 회신 장부 · 처리 시간(SLA) (총괄 12/19 매출 분석: 병목은 유입이 아니라 '관심 뒤 처리') ----
const REP_KIND = ['관심', '보류', '거절'];
const REP_IND = ['판매·유통·플랫폼', '공방·클래스·키트', '판촉물·인쇄', '복지관·공공·청소년', '협회·단체·재단', '기업', '학교·교육', '기타'];
// 'YYYY-MM-DDTHH:MM' 또는 'YYYY-MM-DD HH:MM' → 'YYYY-MM-DD HH:MM' (아니면 '')
function rep_dt($s): string { $s = str_replace('T', ' ', trim((string)$s)); return preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/', $s) && strtotime($s) ? $s : ''; }
// 회신 = 답한 시각이 비어 있고 회신 온 뒤 24시간이 지나면 빨강(거절도 한 줄로 닫습니다).
// 견적 후속 = 장부 단계 '견적' + 견적 보낸 날이 있고 입금 전인 것. 보낸 날 +3일 · +7일이 지났는데 후속 기록(quote-fu: 장부 번호 → f3·f7 날짜)이 없으면 빨강.
function sla_state(array $L): array {
  $now = time(); $today = date('Y-m-d'); $o = ['rLate' => 0, 'rWait' => 0, 'f3' => 0, 'f7' => 0];
  foreach (eco_read_json('dm-replies') as $r) { if ((string)($r['ans'] ?? '') !== '') continue; $t = strtotime((string)($r['at'] ?? '')) ?: $now; if ($now - $t > 86400) $o['rLate']++; else $o['rWait']++; }
  $FU = eco_read_json('quote-fu');
  foreach ($L as $id => $x) { if (($x['stage'] ?? '') !== '견적' || (string)($x['sentq'] ?? '') === '' || (string)($x['paid'] ?? '') !== '') continue;
    $s = (string)$x['sentq']; $fu = (array)($FU[$id] ?? []);
    if ((string)($fu['f3'] ?? '') === '' && $today >= date('Y-m-d', strtotime($s . ' +3 day'))) $o['f3']++;
    if ((string)($fu['f7'] ?? '') === '' && $today >= date('Y-m-d', strtotime($s . ' +7 day'))) $o['f7']++; }
  return $o;
}
// 처리할 일 수(대시보드 빨간 점): 답 안 한 문의 + 보낼 견적 + 결과 볼 결정
function todo_count(): int { static $n = null; if ($n === null) { $t = todo_items(eco_read_json('inq-status'), eco_read_json('ledger')); $n = array_sum(array_column($t, 1)); } return $n; }
// 처리할 일 목록 [이름, 수, 주소, 버튼 글자, 설명] — 0건은 화면에서 숨김
function todo_items(array $S, array $L): array {
  $linked = []; $b = 0; $unpaid = 0; $ship = 0;
  foreach ($L as $x) { if (($x['stage'] ?? '') === '취소') continue; $i = (string)($x['inq'] ?? ''); if ($i !== '') $linked[$i] = 1;
    if (($x['stage'] ?? '') === '견적' && (string)($x['sentq'] ?? '') === '') $b++;
    if (($x['stage'] ?? '') === '주문 확정' && (string)($x['paid'] ?? '') === '') $unpaid++;
    if (($x['stage'] ?? '') === '주문 확정' && (string)($x['paid'] ?? '') !== '' && (string)($x['shipped'] ?? '') === '') $ship++; }
  $ans = 0; $a = 0; $old = 0; $cut = date('Y-m-d H:i:s', time() - 86400);
  foreach (eco_rows('inquiry') as $r) { $id = (string)($r['id'] ?? ''); $cur = $S[$id] ?? [];
    if ((string)($cur['st'] ?? '접수') !== '접수') continue;
    $ans++; if ((string)($r['at'] ?? '') < $cut) $old++;
    $sentLog = false; foreach ((array)($cur['log'] ?? []) as $l) if (($l['st'] ?? '') === '견적 발송') $sentLog = true;
    if (!$sentLog && !isset($linked[$id])) $a++; }
  $sl = sla_state($L);
  return [
    ['회신 답 24시간 넘음', $sl['rLate'], '?f=ledger#rep', '답 적기', '메일 회신이 온 뒤 24시간 안에 답하지 않은 곳' . ($sl['rWait'] > 0 ? ' · 24시간 안 대기 ' . $sl['rWait'] : '')],
    ['견적 3일 후속', $sl['f3'], '?f=ledger#fu', '후속 적기', '견적 보낸 뒤 3일이 지났는데 후속 기록이 없음'],
    ['견적 7일 후속', $sl['f7'], '?f=ledger#fu', '후속 적기', '견적 보낸 뒤 7일이 지났는데 두 번째 후속 기록이 없음'],
    ['답 안 한 문의', $ans, '?f=inbox&st=' . rawurlencode('접수'), '답하기', $old > 0 ? '24시간 넘음 ' . $old . '건' : '24시간 안'],
    ['보낼 견적', $a + $b, '?f=ledger', '견적 보내기', '문의에 견적 안 보냄 ' . $a . ' · 장부 \'보냄\' 표시 없음 ' . $b],
    ['입금 확인 대기', $unpaid, '?f=ledger', '입금 확인', '주문 확정했지만 입금일이 비어 있음'],
    ['출고할 주문', $ship, '?f=ledger', '출고 적기', '입금됐지만 출고일이 비어 있음'],
    ['결과 볼 결정', dec_due(), '?f=decide', '결과 적기', '결과 볼 날이 지난 결정'],
  ];
}
// 메일 설정이 꺼져 있을 때 대시보드 '처리할 일' 안 회색 한 줄(빨간 경고 아님). 켜져 있으면 빈 문자열.
function mail_note(): string {
  $c = eco_mail_conf(); if ($c['host'] !== '' && $c['user'] !== '' && $c['pass'] !== '') return '';
  $last = eco_read_json('mail-last');
  return '<p class="note mnote">문의 알림 메일(SMTP)은 런칭 뒤에 켭니다 — 그전에는 문의함을 직접 확인합니다.'
    . ($last ? ' 마지막 서버 기본 메일: ' . ((string)($last['res'] ?? '') === 'ok' ? '보냄(도착 확인 못 함)' : '실패') . ' ' . eco_h(substr((string)($last['at'] ?? ''), 5, 11)) . '.' : '')
    . ' <a href="?f=mail">메일 설정</a></p>';
}
// ---- 메일 경고(12/3 총괄 "들어가자마자 놓친 문의가 보여야"): 메일 설정 꺼짐 / 마지막 메일 실패 / 확인 안 한 문의 ----
function mail_alert(): string {
  $c = eco_mail_conf(); $on = $c['host'] !== '' && $c['user'] !== '' && $c['pass'] !== ''; $last = eco_read_json('mail-last');
  $seen = (string)(eco_read_json('admin-seen')['inbox'] ?? ''); $St = eco_read_json('inq-status'); $new = 0; $failIds = [];
  foreach (eco_rows('inquiry') as $r) { $at = (string)($r['at'] ?? ''); $id = (string)($r['id'] ?? '');
    if ($seen !== '' ? $at > $seen : (string)($St[$id]['st'] ?? '접수') === '접수') $new++; }
  $lp = eco_dir() . '/mail-log.php';
  if (is_file($lp)) foreach (explode("\n", (string)file_get_contents($lp)) as $l) if (preg_match('/^(\S+ \S+) (\S+) fail/', $l, $m)) { if ((string)($St[$m[2]]['st'] ?? '접수') === '접수') $failIds[$m[2]] = $m[1]; }   // 아직 처리 안 한(접수) 문의만
  $L = [];
  // 문의 알림 메일(SMTP)은 런칭 뒤에 켜기로 대표님 결정(총괄 12/19). 꺼져 있는 동안은 빨간 경고로 요청하지 않고,
  // 메일 설정 꺼짐·서버 기본 메일 결과는 대시보드 '처리할 일' 안 회색 한 줄(mail_note)로만 알립니다.
  if ($on && $last && (string)($last['res'] ?? '') !== 'ok') $L[] = '마지막 메일 실패: ' . eco_h((string)$last['res']) . ' (' . eco_h(substr((string)$last['at'], 5, 11)) . ', ' . eco_h((string)($last['kind'] ?? '')) . ')';
  elseif ($on && $last && ($last['via'] ?? '') === 'mail()') $L[] = '마지막 메일(' . eco_h(substr((string)$last['at'], 5, 11)) . ', ' . eco_h((string)($last['kind'] ?? '')) . ')은 서버 기본 메일로 나가 도착을 확인할 수 없습니다.';
  if ($failIds) $L[] = '알림 메일이 실패했고 아직 접수 단계인 문의 ' . count($failIds) . '건: ' . implode(', ', array_map(fn($i) => '<a href="?f=inbox#' . eco_h(rawurlencode((string)$i)) . '">' . eco_h((string)$i) . '</a>', array_slice(array_keys($failIds), -5)));
  if ($new > 0) $L[] = '<b>확인 안 한 문의 ' . $new . '건</b> — ' . ($seen !== '' ? '문의함을 마지막으로 연 ' . eco_h(substr($seen, 5, 11)) . ' 뒤에 들어온 문의' : '아직 처리하지 않은(접수 단계) 문의') . '. <a href="?f=inbox">문의함 열기</a>' . (!$on ? ' (메일 알림이 가지 않았을 수 있습니다)' : '');
  if (!$L) return '';
  return '<div class="malert"><b>⚠ 메일·문의 확인</b><ul><li>' . implode('</li><li>', $L) . '</li></ul></div><style>.malert{background:#fdecea;border:2px solid #b3261e;color:#7a1410;border-radius:10px;padding:12px;margin:0 0 12px}.malert ul{margin:6px 0 0;padding-left:18px}.malert li{margin:0 0 6px}.malert a{color:#7a1410;font-weight:700}</style>';
}

// ---- 결정 기록(운영체계 4·5층, 12/3): 근거 숫자 → 가설 → 한 가지 바꿈 → 비교일에 결과 ----
const DEC_METRIC = ['uv' => '방문(하루 평균)', 'ck' => '가격 확인(하루 평균)', 'iq' => '문의서+전화(하루 평균)', 'top' => '첫 화면에서 나간 비율(%)', 'deep' => '가격 칸까지 내려온 비율(%)', 'utm' => 'utm 캠페인 방문(하루 평균)'];
const DEC_VERDICT = ['', '기대대로', '반대로', '차이 없음', '모름'];
// 지표의 하루 평균(또는 비율) — a~b 날짜(포함), 집계 시작 전 날은 뺌. 자료가 없으면 null. [값, 센 날 수]
function dec_metric(string $m, string $a, string $b, string $camp = ''): array {
  $from = pv_total()['from']; if ($from === '' || $b < $from) return [null, 0]; if ($a < $from) $a = $from;
  $IQ = []; if ($m === 'iq') foreach (eco_rows('inquiry') as $r) { $k = substr((string)($r['at'] ?? ''), 0, 10); if ($k !== '') $IQ[$k] = ($IQ[$k] ?? 0) + 1; }
  $sum = 0; $n = 0; $num = 0; $den = 0;
  for ($t = strtotime($a); $t <= strtotime($b); $t += 86400) { $k = date('Y-m-d', $t); $x = pv_day($k); $n++;
    if ($m === 'uv') $sum += (int)$x['uv'];
    if ($m === 'ck') $sum += (int)($x['ev']['calc'] ?? 0) + (int)($x['ev']['pdf'] ?? 0);
    if ($m === 'iq') $sum += (int)($IQ[$k] ?? 0) + (int)($x['ev']['tel'] ?? 0) + (int)($x['ev']['mail'] ?? 0);
    if ($m === 'utm' && $camp !== '') foreach ((array)($x['u'] ?? []) as $u => $v) if (strtolower((string)substr((string)strrchr('/' . $u, '/'), 1)) === strtolower($camp)) $sum += (int)$v;
    if ($m === 'top' || $m === 'deep') { $g = (array)($x['sig'] ?? []); $dp = (array)($g['dp'] ?? []); $den += (int)($g['dn'] ?? 0);
      if ($m === 'top') $num += (int)($dp['top'] ?? 0); else foreach (['price', 'fabric', 'why', 'see', 'trust', 'custom', 'videos', 'faq', 'inquiry'] as $z) $num += (int)($dp[$z] ?? 0); } }
  if ($m === 'top' || $m === 'deep') return [$den > 0 ? round($num * 100 / $den, 1) : null, $n];
  return [$n > 0 ? round($sum / $n, 2) : null, $n];
}
// 결정 전 7일 vs 비교일까지 7일(어제까지 끝난 날만). [전, 후, 후 센 날 수]
function dec_compare(array $d): array {
  $dd = (string)($d['date'] ?? ''); $cmp = (string)($d['cmp'] ?? ''); $yd = date('Y-m-d', strtotime('-1 day'));
  [$b0] = dec_metric((string)$d['metric'], date('Y-m-d', strtotime($dd . ' -7 day')), date('Y-m-d', strtotime($dd . ' -1 day')), (string)($d['camp'] ?? ''));
  $end = min($cmp, $yd); $st = max($dd, date('Y-m-d', strtotime($end . ' -6 day')));
  [$a0, $an] = $end >= $dd ? dec_metric((string)$d['metric'], $st, $end, (string)($d['camp'] ?? '')) : [null, 0];
  return [$b0, $a0, $an];
}
// 이번 주 시사점(12/3): 어제까지 7일 묶음 숫자. 자료가 짧으면 n이 작게 나오고 화면에 '자료 n일치'로 밝힘
function week_stats(): array {
  $from = pv_total()['from']; $yd = date('Y-m-d', strtotime('-1 day')); $a = date('Y-m-d', strtotime('-7 day'));
  $o = ['n' => 0, 'uv' => 0, 'ck' => 0, 'iq' => 0, 'tel' => 0, 'dn' => 0, 'top' => 0, 'deep' => 0, 'q' => [], 'fa' => [], 'fs' => 0, 'camp' => [], 'from' => $from];
  if ($from === '' || $yd < $from) return $o; if ($a < $from) $a = $from;
  $IQ = []; $IQU = []; foreach (eco_rows('inquiry') as $r) { $k = substr((string)($r['at'] ?? ''), 0, 10); if ($k >= $a && $k <= $yd) { $IQ[$k] = ($IQ[$k] ?? 0) + 1; $u = strtolower((string)($r['src'] ?? '')); if ($u !== '') { $c = (string)substr((string)strrchr('/' . $u, '/'), 1); $IQU[$c] = ($IQU[$c] ?? 0) + 1; } } }
  for ($t = strtotime($a); $t <= strtotime($yd); $t += 86400) { $k = date('Y-m-d', $t); $x = pv_day($k); $o['n']++;
    $o['uv'] += (int)$x['uv']; $o['ck'] += (int)($x['ev']['calc'] ?? 0) + (int)($x['ev']['pdf'] ?? 0); $o['tel'] += (int)($x['ev']['tel'] ?? 0) + (int)($x['ev']['mail'] ?? 0); $o['iq'] += (int)($IQ[$k] ?? 0);
    $g = (array)($x['sig'] ?? []); $dp = (array)($g['dp'] ?? []); $o['dn'] += (int)($g['dn'] ?? 0); $o['top'] += (int)($dp['top'] ?? 0); $o['fs'] += (int)($g['fs'] ?? 0);
    foreach (['price', 'fabric', 'why', 'see', 'trust', 'custom', 'videos', 'faq', 'inquiry'] as $z) $o['deep'] += (int)($dp[$z] ?? 0);
    foreach ((array)($g['q'] ?? []) as $b => $v) $o['q'][$b] = ($o['q'][$b] ?? 0) + (int)$v;
    foreach ((array)($g['fa'] ?? []) as $b => $v) $o['fa'][$b] = ($o['fa'][$b] ?? 0) + (int)$v;
    foreach ((array)($x['u'] ?? []) as $u => $v) { $c = (string)substr((string)strrchr('/' . $u, '/'), 1); if ($c === '') continue; $o['camp'][$c] = ($o['camp'][$c] ?? ['v' => 0, 'q' => 0]); $o['camp'][$c]['v'] += (int)$v; } }
  foreach ($o['camp'] as $c => $_) $o['camp'][$c]['q'] = (int)($IQU[$c] ?? 0);
  uasort($o['camp'], fn($x, $y) => $y['v'] <=> $x['v']); arsort($o['q']); arsort($o['fa']);
  return $o;
}
function dec_due(): int { $n = 0; $t = date('Y-m-d'); foreach (eco_read_json('decisions') as $d) if ((string)($d['cmp'] ?? '9999') <= $t && (string)($d['verdict'] ?? '') === '') $n++; return $n; }

// 맨 위 '오늘 할 일'(12/2 대표님·총괄 정의)
// 답 안 한 문의 = 문의함 단계가 아직 '접수'인 문의.
// 보낼 견적 = ① 접수 단계 문의 중 견적 발송 기록이 없는 것(장부에 이어진 견적도 없음) + ② 장부의 견적 중 '견적 보낸 날'이 비어 있는 것. ①과 ②는 겹치지 않게 셉니다.
function todo_box(array $S, array $L): string {
  $linked = []; $b = 0;
  foreach ($L as $x) { if (($x['stage'] ?? '') === '취소') continue; $i = (string)($x['inq'] ?? ''); if ($i !== '') $linked[$i] = 1;
    if (($x['stage'] ?? '') === '견적' && (string)($x['sentq'] ?? '') === '') $b++; }
  $ans = 0; $a = 0; $old = 0; $cut = date('Y-m-d H:i:s', time() - 86400);
  foreach (eco_rows('inquiry') as $r) { $id = (string)($r['id'] ?? ''); $cur = $S[$id] ?? [];
    if ((string)($cur['st'] ?? '접수') !== '접수') continue;
    $ans++; if ((string)($r['at'] ?? '') < $cut) $old++;
    $sentLog = false; foreach ((array)($cur['log'] ?? []) as $l) if (($l['st'] ?? '') === '견적 발송') $sentLog = true;
    if (!$sentLog && !isset($linked[$id])) $a++; }
  $send = $a + $b; $sl = sla_state($L); $late = $sl['rLate'] + $sl['f3'] + $sl['f7'];
  $n = fn(int $v, string $u): string => '<b class="' . ($v > 0 ? 'tdr' : 'tdz') . '">' . $v . $u . '</b>';
  $due = 0;
  return '<div class="todo' . ($ans + $send + dec_due() + $late > 0 ? ' hot' : '') . '"><b>오늘 할 일</b> '
    . ($late > 0 ? '<a href="?f=ledger#rep">처리 시간 넘음 ' . $n($late, '건') . '</a> <span class="note">(회신 24시간 ' . $sl['rLate'] . ' · 견적 3일 ' . $sl['f3'] . ' · 7일 ' . $sl['f7'] . ')</span> · ' : '')
    . '<a href="?f=inbox&st=' . rawurlencode('접수') . '">답 안 한 문의 ' . $n($ans, '건') . '</a>' . ($old > 0 ? ' <span class="tdr">(24시간 넘음 ' . $old . ')</span>' : '')
    . ' · <a href="?f=ledger">보낼 견적 ' . $n($send, '건') . '</a> <span class="note">(① 문의에 견적 안 보냄 ' . $a . ' · ② 장부 견적 \'보냄\' 표시 없음 ' . $b . ')</span>'
    . (($due = dec_due()) > 0 ? ' · <a href="?f=decide">결과 볼 결정 ' . $n($due, '건') . '</a>' : '')
    . ($ans + $send + $due + $late === 0 ? ' <span class="note">— 지금은 밀린 일이 없습니다.</span>' : '')
    . '<div class="note">답 안 한 문의 = 문의함 단계 \'접수\'. 보낼 견적 = ① 접수된 문의 중 견적 발송 기록도, 장부 견적도 없는 것 + ② 장부에 적은 견적 중 \'견적 보낸 날\'이 비어 있는 것. 견적을 보내면 장부에 보낸 날을 적고 문의 단계를 \'견적 발송\'으로 바꿔 주세요.</div></div>';
}
$M = isset($_SESSION['msg']) ? '<p class="msg">' . eco_h($_SESSION['msg']) . '</p>' : ''; unset($_SESSION['msg']);

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
  chk(); $act = (string)($_POST['act'] ?? '');
  // 비밀번호 바꾸기: 지금 비밀번호 확인 → 새 비밀번호 두 번(12자 이상) → password_hash 저장 · 버전 +1(다른 로그인 모두 끊김)
  if ($act === 'pw_change') {
    $back = function (string $m): void { $_SESSION['msg'] = $m; header('Location: admin.php?f=pw'); exit; };
    if (adm_locked()) { sec_audit('locked', ['where' => 'pw_change']); $back('여러 번 틀려 15분 동안 잠겼습니다. 잠시 후 다시 해 주세요.'); }
    $cur = (string)($_POST['cur'] ?? ''); $n1 = (string)($_POST['n1'] ?? ''); $n2 = (string)($_POST['n2'] ?? '');
    $own = adm_pw(); $nonce = (string)($_SESSION['pwc_nonce'] ?? ''); unset($_SESSION['pwc_nonce']);
    if ($own) [$ok, $why] = password_verify($cur, (string)$own['hash']) ? [true, ''] : [false, 'local'];
    else [$ok, $why] = $nonce === '' ? [false, 'no_nonce'] : pw_remote_verify($cur, $nonce);
    if (!$ok) {
      sec_audit('pw_change_fail', ['why' => $why]);
      if (in_array($why, ['no_pub', 'hub_down', 'hub_bad', 'hub_no_key', 'kid', 'hub_unreachable'], true)) $back('지금은 지금 비밀번호를 확인할 수 없습니다(' . $why . '). 잠시 후 다시 해 주세요.');
      adm_lock_fail(); $back('지금 비밀번호가 맞지 않습니다.');
    }
    if (adm_pw_len($n1) < 12) $back('새 비밀번호는 12자 이상이어야 합니다.');
    if (strlen($n1) > 200) $back('새 비밀번호가 너무 깁니다(200바이트까지).');
    if (!hash_equals($n1, $n2)) $back('새 비밀번호 두 칸이 서로 다릅니다.');
    if (hash_equals($cur, $n1)) $back('지금 비밀번호와 다른 비밀번호를 넣어 주세요.');
    $ver = (int)($own['ver'] ?? 0) + 1;
    eco_write_json('admin-pw', ['hash' => password_hash($n1, PASSWORD_DEFAULT), 'ver' => $ver, 'at' => date('Y-m-d H:i:s')]);
    @unlink(adm_lock_mine()); session_regenerate_id(true); $_SESSION['pwver'] = $ver; $_SESSION['t'] = bin2hex(random_bytes(16));
    sec_audit('pw_change', ['ver' => $ver, 'from' => $own ? 'local' : 'gmadang']);
    $back('비밀번호를 바꿨습니다. 다른 곳에 열려 있던 로그인은 모두 끊겼습니다. 다음부터 에코레버는 새 비밀번호로 들어갑니다(지마당 비밀번호는 그대로).');
  }
  // 견적 만들기 → 장부에 '견적'으로 넣기(공통 엔진 E-44 eco_deal_quote 로 다시 계산해서 저장, 화면 값은 믿지 않음)
  if ($act === 'quote_save') {
    require_once __DIR__ . '/_deal_eco.php';
    $in = quote_in($_POST); $q = eco_deal_quote($in);
    $co = eco_cut($_POST['company'] ?? '', 80); $inq = eco_cut($_POST['inq'] ?? '', 24);
    if (!($q['ok'] ?? false)) { $_SESSION['msg'] = '견적을 내지 못했습니다: ' . (string)($q['err'] ?? ''); header('Location: admin.php?f=quote&' . http_build_query($in + ['inq' => $inq, 'co' => $co])); exit; }
    if ($co === '') { $_SESSION['msg'] = '업체 이름을 넣어 주세요.'; header('Location: admin.php?f=quote&' . http_build_query($in + ['inq' => $inq])); exit; }
    $id = 'L' . date('ymd-His') . '-' . bin2hex(random_bytes(2)); $qty = (int)$in['qty'];
    $L[$id] = ['made' => date('Y-m-d'), 'company' => $co, 'inq' => $inq, 'color' => $in['color'] === 2 ? '2칼라' : '1칼라', 'qty' => $qty,
      'unit' => $qty > 0 ? intdiv((int)$q['supply'], $qty) : 0, 'supply' => (int)$q['supply'], 'ship' => 0, 'vat' => (int)$q['vat'], 'total' => (int)$q['total'],
      'stage' => '견적', 'sentq' => '', 'paid' => '', 'shipped' => '', 'tax' => false, 'note' => '견적 만들기(유효 ' . $q['until'] . '까지 · ' . substr((string)$q['hash'], 0, 8) . ')', 'at' => date('Y-m-d H:i')];
    eco_write_json('ledger', $L); sec_audit('quote_save', ['id' => $id, 'inq' => $inq]);
    $_SESSION['msg'] = "장부에 견적 $id 를 넣었습니다. 보낸 뒤 '견적 보낸 날'을 적어 주세요.";
    header('Location: admin.php?f=ledger&e=' . rawurlencode($id)); exit;
  }
  if ($act === 'stage') {
    $id = (string)($_POST['id'] ?? '');
    if (preg_match('/^Q\d{6}-\d{6}-[0-9a-f]{4}$/', $id)) {
      $st = in_array($_POST['st'] ?? '', STEPS, true) ? (string)$_POST['st'] : '접수';
      $note = eco_cut($_POST['note'] ?? '', 300);
      $cur = $S[$id] ?? ['log' => []];
      $cur['log'][] = ['at' => date('Y-m-d H:i'), 'st' => $st, 'note' => $note];
      $cur['log'] = array_slice($cur['log'], -30);
      $S[$id] = ['st' => $st, 'note' => $note, 'at' => date('Y-m-d H:i'), 'log' => $cur['log']];
      eco_write_json('inq-status', $S); $_SESSION['msg'] = "$id — '$st'(으)로 저장했습니다.";
    }
    header('Location: admin.php?f=inbox#' . rawurlencode($id)); exit;
  }
  if ($act === 'dm') {
    foreach (['sent', 'form', 'reply', 'quote', 'order'] as $k) $DM[$k] = max(0, min(100000, (int)($_POST[$k] ?? 0)));
    $DM['at'] = date('Y-m-d H:i'); eco_write_json('dm', $DM); $_SESSION['msg'] = '이메일 DM 숫자를 저장했습니다.';
    header('Location: admin.php'); exit;
  }
  if ($act === 'mail_save') {
    // 메일 설정: 앱 비밀번호는 바꿀 때만 받고, 화면에는 다시 보여 주지 않습니다.
    $c = eco_mail_conf();
    $c['host'] = (string)preg_replace('/[^a-z0-9.-]/i', '', (string)($_POST['host'] ?? ''));
    $c['port'] = (int)($_POST['port'] ?? 465) === 587 ? 587 : 465;
    $u = trim((string)($_POST['user'] ?? '')); $c['user'] = filter_var($u, FILTER_VALIDATE_EMAIL) ? $u : '';
    $fr = trim((string)($_POST['from'] ?? '')); $c['from'] = filter_var($fr, FILTER_VALIDATE_EMAIL) ? $fr : '';
    if (!empty($_POST['clearpass'])) $c['pass'] = '';
    elseif ((string)($_POST['pass'] ?? '') !== '') $c['pass'] = str_replace(' ', '', (string)$_POST['pass']);   // Google 앱 비밀번호의 띄어쓰기는 빼고 저장
    eco_mail_save($c); sec_audit('mail_conf_save', ['smtp' => $c['host'] !== '' && $c['pass'] !== '' ? 'on' : 'off']);
    $_SESSION['msg'] = '메일 설정을 저장했습니다.';
    header('Location: admin.php?f=mail'); exit;
  }
  if ($act === 'mail_test') {
    $r = eco_mail_send('[에코레버 관리] 시험 메일', "에코레버 관리 화면에서 보낸 시험 메일입니다.\n" . date('Y-m-d H:i') . "\n\n이 메일이 받은편지함에 오면 문의 알림 메일도 같은 길로 옵니다.");
    $c = eco_mail_conf(); $c['last'] = date('Y-m-d H:i') . ' ' . $r; eco_mail_save($c); sec_audit('mail_test', ['res' => $r === 'ok' ? 'ok' : 'fail']);
    $_SESSION['msg'] = $r === 'ok' ? '시험 메일을 보냈습니다. ' . ECO_NOTIFY_TO . ' 받은편지함(스팸함 포함)을 확인하세요.' : '보내지 못했습니다: ' . $r;
    header('Location: admin.php?f=mail'); exit;
  }
  if ($act === 'led_save') {
    $id = (string)($_POST['id'] ?? '');
    if ($id === '') $id = 'L' . date('ymd-His') . '-' . bin2hex(random_bytes(2));
    if (preg_match('/^L\d{6}-\d{6}-[0-9a-f]{4}$/', $id)) {
      $color = in_array($_POST['color'] ?? '', COLORS, true) ? (string)$_POST['color'] : '1칼라';
      $qty = max(0, min(10000000, (int)($_POST['qty'] ?? 0)));
      $unit = max(0, (int)($_POST['unit'] ?? 0));                                             // 주문마다 수량에 맞는 단가를 직접 입력(대표님 12/15 "단가는 수량에 따라 결정")
      $supply = (int)($_POST['supply'] ?? 0); if ($supply <= 0) $supply = $qty * $unit;      // 비우면 수량×단가
      $ship = max(0, (int)($_POST['ship'] ?? 0));                                             // 배송비(공급가에 더함)
      $base = $supply + $ship; $vat = (int)round($base * 0.1);
      $L[$id] = [
        'made' => led_date($_POST['made'] ?? '') ?: date('Y-m-d'), 'company' => eco_cut($_POST['company'] ?? '', 80), 'inq' => eco_cut($_POST['inq'] ?? '', 24),
        'color' => $color, 'qty' => $qty, 'unit' => $unit, 'supply' => $supply, 'ship' => $ship, 'vat' => $vat, 'total' => $base + $vat,
        'stage' => in_array($_POST['stage'] ?? '', ['견적', '주문 확정', '취소'], true) ? (string)$_POST['stage'] : '견적',
        'sentq' => led_date($_POST['sentq'] ?? ''),                                                  // 견적 보낸 날(12/2 '보낼 견적' 셈에 씀)
        'paid' => led_date($_POST['paid'] ?? ''), 'shipped' => led_date($_POST['shipped'] ?? ''), 'tax' => !empty($_POST['tax']), 'note' => eco_cut($_POST['note'] ?? '', 200), 'at' => date('Y-m-d H:i'),
      ];
      if ($L[$id]['company'] === '') { unset($L[$id]); $_SESSION['msg'] = '업체 이름을 넣어 주세요.'; }
      elseif ($qty > 0 && $unit <= 0) { unset($L[$id]); $_SESSION['msg'] = '단가를 넣어 주세요: 주문마다 수량에 맞는 단가 입력.'; }
      else { eco_write_json('ledger', $L); $_SESSION['msg'] = "장부 $id 를 저장했습니다."; }
    }
    header('Location: admin.php?f=ledger'); exit;
  }
  // 영상·게시 기록 저장 / 지우기
  if ($act === 'post_save') {
    $P = eco_read_json('posts'); $id = (string)($_POST['id'] ?? '');
    if ($id === '') $id = 'P' . date('ymd-His') . '-' . bin2hex(random_bytes(2));
    if (preg_match('/^P\d{6}-\d{6}-[0-9a-f]{4}$/', $id)) {
      $url = eco_cut($_POST['url'] ?? '', 300); if ($url !== '' && !preg_match('~^https://[^\s<>"\']+$~', $url)) $url = '';
      $P[$id] = ['date' => led_date($_POST['date'] ?? '') ?: date('Y-m-d'), 'ch' => in_array($_POST['ch'] ?? '', POST_CH, true) ? (string)$_POST['ch'] : POST_CH[0],
        'kind' => in_array($_POST['kind'] ?? '', POST_KIND, true) ? (string)$_POST['kind'] : POST_KIND[0], 'title' => eco_cut($_POST['title'] ?? '', 120), 'url' => $url,
        'camp' => strtolower(preg_replace('/[^A-Za-z0-9_.-]/', '', (string)($_POST['camp'] ?? ''))), 'st' => in_array($_POST['st'] ?? '', POST_ST, true) ? (string)$_POST['st'] : POST_ST[0],
        'ai' => in_array($_POST['ai'] ?? '', ['예', '아니오'], true) ? (string)$_POST['ai'] : '아니오', 'news' => max(0, min(99, (int)($_POST['news'] ?? 0))), 'cuts' => max(0, min(99, (int)($_POST['cuts'] ?? 0))),
        'who' => eco_cut($_POST['who'] ?? '', 30), 'note' => eco_cut($_POST['note'] ?? '', 200), 'at' => date('Y-m-d H:i')];
      if ($P[$id]['title'] === '') { unset($P[$id]); $_SESSION['msg'] = '제목을 넣어 주세요.'; }
      elseif ($P[$id]['news'] > $P[$id]['cuts'] && $P[$id]['cuts'] > 0) { unset($P[$id]); $_SESSION['msg'] = '새 장면 수가 전체 장면 수보다 많습니다.'; }
      else { eco_write_json('posts', $P); sec_audit('post_save', ['id' => $id]); $_SESSION['msg'] = "기록 $id 를 저장했습니다."; }
    }
    header('Location: admin.php?f=posts'); exit;
  }
  if ($act === 'post_del') {
    $P = eco_read_json('posts'); $id = (string)($_POST['id'] ?? '');
    if (isset($P[$id]) && ($_POST['yes'] ?? '') === '1') { unset($P[$id]); eco_write_json('posts', $P); sec_audit('post_del', ['id' => $id]); $_SESSION['msg'] = "기록 $id 를 지웠습니다."; }
    header('Location: admin.php?f=posts'); exit;
  }
  if ($act === 'dec_save') {
    $D = eco_read_json('decisions'); $id = (string)($_POST['id'] ?? '');
    if ($id === '' || !isset($D[$id])) { $id = 'D' . date('ymd') . '-' . substr(bin2hex(random_bytes(3)), 0, 4); }
    $dd = led_date($_POST['date'] ?? '') ?: date('Y-m-d'); $cmp = led_date($_POST['cmp'] ?? '') ?: date('Y-m-d', strtotime($dd . ' +14 day'));
    $m = array_key_exists($_POST['metric'] ?? '', DEC_METRIC) ? (string)$_POST['metric'] : 'uv';
    $D[$id] = ['date' => $dd, 'why' => eco_cut($_POST['why'] ?? '', 300), 'hyp' => eco_cut($_POST['hyp'] ?? '', 300), 'act' => eco_cut($_POST['act_do'] ?? '', 300),
      'metric' => $m, 'camp' => preg_replace('/[^a-z0-9_.-]/', '', strtolower((string)($_POST['camp'] ?? ''))), 'dir' => ($_POST['dir'] ?? '') === 'down' ? 'down' : 'up',
      'target' => eco_cut($_POST['target'] ?? '', 60), 'owner' => eco_cut($_POST['owner'] ?? '', 30), 'cmp' => $cmp,
      'res' => eco_cut($_POST['res'] ?? ($D[$id]['res'] ?? ''), 300), 'verdict' => in_array($_POST['verdict'] ?? '', DEC_VERDICT, true) ? (string)$_POST['verdict'] : (string)($D[$id]['verdict'] ?? ''),
      'at' => date('Y-m-d H:i'), 'made' => (string)($D[$id]['made'] ?? date('Y-m-d H:i'))];
    eco_write_json('decisions', $D); sec_audit('dec_save', ['id' => $id]); $_SESSION['msg'] = "결정 $id 를 저장했습니다.";
    header('Location: admin.php?f=decide'); exit;
  }
  if ($act === 'team_save') {
    $T = eco_read_json('team'); $id = (string)($_POST['id'] ?? '');
    if ($id === '' || !isset($T[$id])) $id = 'P' . date('ymd') . '-' . substr(bin2hex(random_bytes(3)), 0, 4);
    $mail = trim((string)($_POST['mail'] ?? ''));
    $T[$id] = ['name' => eco_cut($_POST['name'] ?? '', 30), 'role' => array_key_exists($_POST['role'] ?? '', ROLES) ? (string)$_POST['role'] : '보기',
      'mail' => filter_var($mail, FILTER_VALIDATE_EMAIL) ? $mail : '', 'state' => in_array($_POST['state'] ?? '', TEAM_STATE, true) ? (string)$_POST['state'] : '예정',
      'start' => led_date($_POST['start'] ?? ''), 'note' => eco_cut($_POST['note'] ?? '', 120), 'at' => date('Y-m-d H:i')];
    if ($T[$id]['name'] === '') { $_SESSION['msg'] = '이름을 적어 주세요.'; header('Location: admin.php?f=team'); exit; }
    eco_write_json('team', $T); sec_audit('team_save', ['id' => $id, 'role' => $T[$id]['role'], 'state' => $T[$id]['state']]); $_SESSION['msg'] = "$id 를 저장했습니다.";
    header('Location: admin.php?f=team'); exit;
  }
  if ($act === 'dec_result') {
    $D = eco_read_json('decisions'); $id = (string)($_POST['id'] ?? '');
    if (isset($D[$id])) { $D[$id]['res'] = eco_cut($_POST['res'] ?? '', 300); $D[$id]['verdict'] = in_array($_POST['verdict'] ?? '', DEC_VERDICT, true) ? (string)$_POST['verdict'] : '';
      $D[$id]['at'] = date('Y-m-d H:i'); eco_write_json('decisions', $D); sec_audit('dec_result', ['id' => $id, 'verdict' => $D[$id]['verdict']]); $_SESSION['msg'] = "결정 $id 결과를 저장했습니다."; }
    header('Location: admin.php?f=decide'); exit;
  }
  // 회신 장부(총괄 12/19): 업체·업종·DM 보낸 날·회신 시각·종류·우리가 답한 시각
  if ($act === 'rep_save') {
    $R = eco_read_json('dm-replies'); $id = (string)($_POST['id'] ?? '');
    if ($id === '' || !isset($R[$id])) $id = 'R' . date('ymd-His') . '-' . bin2hex(random_bytes(2));
    if (preg_match('/^R\d{6}-\d{6}-[0-9a-f]{4}$/', $id)) {
      $R[$id] = ['co' => eco_cut($_POST['co'] ?? '', 80), 'ind' => in_array($_POST['ind'] ?? '', REP_IND, true) ? (string)$_POST['ind'] : '기타',
        'sent' => led_date($_POST['sent'] ?? ''), 'at' => rep_dt($_POST['at'] ?? '') ?: date('Y-m-d H:i'), 'kind' => in_array($_POST['kind'] ?? '', REP_KIND, true) ? (string)$_POST['kind'] : '관심',
        'ans' => rep_dt($_POST['ans'] ?? ''), 'lid' => preg_match('/^L\d{6}-\d{6}-[0-9a-f]{4}$/', (string)($_POST['lid'] ?? '')) ? (string)$_POST['lid'] : '', 'note' => eco_cut($_POST['note'] ?? '', 200), 'saved' => date('Y-m-d H:i')];
      if ($R[$id]['co'] === '') { $_SESSION['msg'] = '업체 이름을 넣어 주세요.'; }
      else { eco_write_json('dm-replies', $R); sec_audit('rep_save', ['id' => $id, 'kind' => $R[$id]['kind']]); $_SESSION['msg'] = "회신 $id 를 저장했습니다."; }
    }
    header('Location: admin.php?f=ledger#rep'); exit;
  }
  if ($act === 'rep_ans') {
    $R = eco_read_json('dm-replies'); $id = (string)($_POST['id'] ?? '');
    if (isset($R[$id])) { $R[$id]['ans'] = date('Y-m-d H:i'); eco_write_json('dm-replies', $R); sec_audit('rep_ans', ['id' => $id]); $_SESSION['msg'] = "회신 $id — 지금 답했다고 적었습니다."; }
    header('Location: admin.php?f=ledger#rep'); exit;
  }
  if ($act === 'rep_del') {
    $R = eco_read_json('dm-replies'); $id = (string)($_POST['id'] ?? '');
    if (isset($R[$id]) && ($_POST['yes'] ?? '') === '1') { unset($R[$id]); eco_write_json('dm-replies', $R); sec_audit('rep_del', ['id' => $id]); $_SESSION['msg'] = "회신 $id 를 지웠습니다."; }
    header('Location: admin.php?f=ledger#rep'); exit;
  }
  // 견적 후속 했음(3일·7일). 되돌리기는 같은 단추로(했음 → 비움)
  if ($act === 'fu_done') {
    $id = (string)($_POST['id'] ?? ''); $k = ($_POST['k'] ?? '') === 'f7' ? 'f7' : 'f3';
    if (isset($L[$id])) { $FU = eco_read_json('quote-fu'); $cur = (string)($FU[$id][$k] ?? ''); $FU[$id][$k] = $cur === '' ? date('Y-m-d') : '';
      eco_write_json('quote-fu', $FU); sec_audit('fu_done', ['id' => $id, 'k' => $k, 'on' => $cur === '' ? 1 : 0]); $_SESSION['msg'] = "장부 $id — " . ($k === 'f3' ? '3일' : '7일') . ' 후속을 ' . ($cur === '' ? '했음으로 적었습니다.' : '비웠습니다.'); }
    header('Location: admin.php?f=ledger#fu'); exit;
  }
  if ($act === 'led_del') {
    $id = (string)($_POST['id'] ?? '');
    if (isset($L[$id]) && ($_POST['yes'] ?? '') === '1') { unset($L[$id]); eco_write_json('ledger', $L); $_SESSION['msg'] = "장부 $id 를 지웠습니다."; }
    header('Location: admin.php?f=ledger'); exit;
  }
  if ($act === 'inq_del') {
    // 문의 지우기(처리 완료 후 1년이 지난 것, 시험 접수 등). 확인 체크가 있어야 지웁니다.
    $id = (string)($_POST['id'] ?? '');
    if (preg_match('/^Q\d{6}-\d{6}-[0-9a-f]{4}$/', $id) && ($_POST['yes'] ?? '') === '1') {
      $pf = eco_dir() . '/inquiry.jsonl.php'; $fh = @fopen($pf, 'c+');
      if ($fh) { flock($fh, LOCK_EX); $keep = []; $hit = false;
        foreach (explode("\n", (string)stream_get_contents($fh)) as $l) { if ($l === '' || strncmp($l, '<?php', 5) === 0) continue; $j = json_decode($l, true); if (is_array($j) && ($j['id'] ?? '') === $id) { $hit = true; continue; } $keep[] = $l; }
        ftruncate($fh, 0); rewind($fh); fwrite($fh, ECO_GUARD . ($keep ? implode("\n", $keep) . "\n" : '')); fflush($fh); flock($fh, LOCK_UN); fclose($fh);
        if ($hit) { unset($S[$id]); eco_write_json('inq-status', $S); sec_audit('inq_delete', ['id' => $id]); $_SESSION['msg'] = "$id 문의를 지웠습니다."; } }
    }
    header('Location: admin.php?f=inbox'); exit;
  }
  if ($act === 'inq_del') {
    // 문의 지우기(처리 완료 후 1년이 지난 것, 시험 접수 등). 확인 체크가 있어야 지웁니다.
    $id = (string)($_POST['id'] ?? '');
    if (preg_match('/^Q\d{6}-\d{6}-[0-9a-f]{4}$/', $id) && ($_POST['yes'] ?? '') === '1') {
      $pf = eco_dir() . '/inquiry.jsonl.php'; $fh = @fopen($pf, 'c+');
      if ($fh) { flock($fh, LOCK_EX); $keep = []; $hit = false;
        foreach (explode("\n", (string)stream_get_contents($fh)) as $l) { if ($l === '' || strncmp($l, '<?php', 5) === 0) continue; $j = json_decode($l, true); if (is_array($j) && ($j['id'] ?? '') === $id) { $hit = true; continue; } $keep[] = $l; }
        ftruncate($fh, 0); rewind($fh); fwrite($fh, ECO_GUARD . ($keep ? implode("\n", $keep) . "\n" : '')); fflush($fh); flock($fh, LOCK_UN); fclose($fh);
        if ($hit) { unset($S[$id]); eco_write_json('inq-status', $S); sec_audit('inq_delete', ['id' => $id]); $_SESSION['msg'] = "$id 문의를 지웠습니다."; } }
    }
    header('Location: admin.php?f=inbox'); exit;
  }
  header('Location: admin.php'); exit;
}

// ---- 방문 리포트 (11/29 대표님 "쇼핑몰 통계처럼": 카드 4개 → 흐름 → 14일 막대 → 경로 → 많이 본 화면 → 날짜별) ----
if ($f === 'visits') {
  $td = fn($v, bool $b = false): string => '<td style="text-align:right">' . ($b ? '<b>' . $v . '</b>' : $v) . '</td>';
  $AD = pv_all_days(); $MT = []; $GT = [];
  foreach ($AD as $mk => $ds) { $MT[$mk] = []; foreach ($ds as $x) { $MT[$mk] = pv_add($MT[$mk], $x); $GT = pv_add($GT, $x); } }
  $GT += ['uv' => 0, 'nv' => 0, 'pv' => 0, 'dv' => [], 'sc' => [], 'ev' => [], 'days' => 0];
  $csvRow = function (string $k, array $x): array { $r = [$k, (int)$x['uv'], (int)$x['nv'], max(0, (int)$x['uv'] - (int)$x['nv']), (int)$x['pv'], (int)($x['dv']['mobile'] ?? 0), (int)($x['dv']['pc'] ?? 0), (int)($x['dv']['tablet'] ?? 0)]; foreach (array_keys(SRC) as $z) $r[] = (int)($x['sc'][$z] ?? 0); foreach (array_keys(EVN) as $z) $r[] = (int)($x['ev'][$z] ?? 0); return $r; };
  // ---- 12/19 대표님 "방문자 누계(일별·월별)를 쉽게 볼 수 있나? 값만 보여 주면 분석을 할 수 있겠어?" ----
  // 일별 표·CSV가 함께 쓰는 날짜별 값. 시험 문의·시험 장부·취소는 대시보드와 같이 뺍니다(내부 점검 기기·로봇은 방문 집계에서 이미 빠짐).
  $SD = ['mail' => '메일(DM)', 'instagram' => '인스타그램', 'youtube' => '유튜브', 'naver' => '검색 · 네이버', 'google' => '검색 · 구글', 'search_etc' => '검색 · 기타', 'direct' => '직접(주소 입력·즐겨찾기·앱 안 링크)', 'gmadang' => '지마당', 'etc' => '기타(블로그·다른 사이트 등)'];
  $old2sd = ['utm' => 'mail', 'youtube' => 'youtube', 'gmadang' => 'gmadang', 'search' => 'search_etc', 'sns' => 'etc', 'mail' => 'mail', 'site' => 'etc', 'direct' => 'direct'];
  $IQ = []; foreach (eco_rows('inquiry') as $r) { if (inq_is_test($r)) continue; $k = substr((string)($r['at'] ?? ''), 0, 10); if ($k !== '') $IQ[$k] = ($IQ[$k] ?? 0) + 1; }
  $QD = []; $OD = []; $PD = []; $PS = [];
  foreach ($L as $x) { if (($x['stage'] ?? '') === '취소' || preg_match('/시험|테스트|test/iu', (string)($x['company'] ?? ''))) continue;
    $k = (string)($x['made'] ?? ''); if ($k !== '') { $QD[$k] = ($QD[$k] ?? 0) + 1; if (($x['stage'] ?? '') === '주문 확정') $OD[$k] = ($OD[$k] ?? 0) + 1; }
    $p = substr((string)($x['paid'] ?? ''), 0, 10); if ($p !== '') { $PD[$p] = ($PD[$p] ?? 0) + 1; $PS[$p] = ($PS[$p] ?? 0) + (int)($x['supply'] ?? 0) + (int)($x['ship'] ?? 0); } }
  // 그날 들어온 경로(첫 방문 기준). 11/29부터는 자세한 경로(sd), 그 전 날은 옛 분류(sc)를 바꿔 셉니다.
  $srcOf = function (array $x) use ($old2sd): array { $s = [];
    if (!empty($x['sd'])) { foreach ((array)$x['sd'] as $a => $b) $s[$a] = ($s[$a] ?? 0) + (int)$b; }
    else foreach ((array)($x['sc'] ?? []) as $a => $b) { $z = $old2sd[$a] ?? 'etc'; $s[$z] = ($s[$z] ?? 0) + (int)$b; }
    return $s; };
  $topOf = function (array $s) use ($SD): string { arsort($s); foreach ($s as $k => $v) if ((int)$v > 0) return preg_replace('/\(.*\)$/u', '', (string)($SD[$k] ?? $k)) . ' ' . (int)$v; return '-'; };
  $dVal = function (string $k, array $x) use ($IQ, $QD, $OD, $PD, $PS, $srcOf, $topOf): array { $uv = (int)($x['uv'] ?? 0); $nv = (int)($x['nv'] ?? 0); $s = $srcOf($x);
    return ['uv' => $uv, 'nv' => $nv, 'rv' => max(0, $uv - $nv), 'iq' => (int)($IQ[$k] ?? 0), 'q' => (int)($QD[$k] ?? 0), 'o' => (int)($OD[$k] ?? 0), 'p' => (int)($PD[$k] ?? 0), 'ps' => (int)($PS[$k] ?? 0), 'src' => $s, 'top' => $topOf($s)]; };
  $agg = function (array $days) use ($dVal, $topOf): array { $T = ['uv' => 0, 'nv' => 0, 'rv' => 0, 'iq' => 0, 'q' => 0, 'o' => 0, 'p' => 0, 'ps' => 0, 'n' => 0, 'src' => []]; $P = [];
    foreach ($days as $k => $x) { $d = $dVal((string)$k, $x); foreach (['uv', 'nv', 'rv', 'iq', 'q', 'o', 'p', 'ps'] as $z) $T[$z] += $d[$z];
      foreach ($d['src'] as $a => $b) $T['src'][$a] = ($T['src'][$a] ?? 0) + $b; $T['n']++; $P = pv_add($P, $x); }
    $T['top'] = $topOf($T['src']); $T['raw'] = $P + ['uv' => 0, 'nv' => 0, 'pv' => 0, 'dv' => [], 'sc' => [], 'ev' => [], 'days' => 0]; return $T; };
  // 기간 골라 보기(a~b). 없으면 집계 시작일부터 오늘까지. 잘못된 날짜는 무시하고, 집계 범위 밖은 범위 안으로 당깁니다.
  $from0 = $AD ? (string)array_key_first(reset($AD)) : date('Y-m-d'); $today0 = date('Y-m-d');
  $okd = fn($s): string => is_string($s) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $s) && checkdate((int)substr($s, 5, 2), (int)substr($s, 8, 2), (int)substr($s, 0, 4)) ? $s : '';
  $rA = $okd($_GET['a'] ?? '') ?: $from0; $rB = $okd($_GET['b'] ?? '') ?: $today0;
  if ($rA > $rB) [$rA, $rB] = [$rB, $rA]; $rA = max($rA, $from0); $rB = min($rB, $today0); if ($rA > $rB) $rA = $rB;
  $isAll = $rA === $from0 && $rB === $today0;
  $RD = []; foreach ($AD as $mk => $ds) foreach ($ds as $k => $x) if ($k >= $rA && $k <= $rB) $RD[$mk][$k] = $x;
  $rq = $isAll ? '' : '&a=' . $rA . '&b=' . $rB;
  if (in_array($_GET['csv'] ?? '', ['days', 'months'], true)) { $cm = (string)$_GET['csv'];
    dl_begin('text/csv; charset=utf-8', 'ecolever-visits-' . ($cm === 'days' ? 'daily' : 'monthly') . '-' . ($isAll ? '' : str_replace('-', '', $rA) . '-' . str_replace('-', '', $rB) . '-') . date('Ymd') . '.csv', true); $o = fopen('php://output', 'w');
    csv_put($o, array_merge([$cm === 'days' ? '날짜' : '월', '날 수', '방문', '새 방문', '다시 온 방문', '문의', '견적', '주문 확정', '입금 건', '입금 금액(공급가)', '유입 상위 1곳', '페이지 보기', '모바일', 'PC', '태블릿'], array_values(SRC), array_values(EVN)));
    $line = function (string $lab, array $T) use ($csvRow): array { return array_merge([$lab, $T['n'], $T['uv'], $T['nv'], $T['rv'], $T['iq'], $T['q'], $T['o'], $T['p'], $T['ps'], $T['top']], array_slice($csvRow($lab, $T['raw']), 4)); };
    $all = [];
    foreach ($RD as $mk => $ds) { $all += $ds;
      if ($cm === 'days') { foreach ($ds as $k => $x) csv_put($o, $line((string)$k, $agg([$k => $x]))); csv_put($o, $line($mk . ' 누계', $agg($ds))); }
      else csv_put($o, $line($mk, $agg($ds))); }
    $TT = $agg($all); csv_put($o, $line(($isAll ? '전체 누계 ' : '기간 누계 ') . $rA . '~' . $rB, $TT));
    $avg = $TT; $nn = max(1, $TT['n']); foreach (['uv', 'nv', 'rv', 'iq', 'q', 'o', 'p', 'ps'] as $z) $avg[$z] = round($TT[$z] / $nn, 2); $avg['n'] = $TT['n'];
    csv_put($o, array_slice($line('하루 평균', $avg), 0, 10));
    exit; }
  // 쉽게 보기(엑셀): 한눈에 · 날마다 · 주마다 (12/12 대표님 "알아보기 어렵다, 더 쉽게"). 오늘은 '(진행 중)'으로 두고 합계에서 뺍니다.
  if (($_GET['xlsx'] ?? '') === 'easy') {
    require_once __DIR__ . '/_xlsx.php';
    $bin = xlsx_build(visits_easy($AD, date('Y-m-d'), utm_batches(date('Y-m-d'))));
    dl_begin('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'ecolever-visits-easy-' . date('Ymd') . '.xlsx', false);
    header('Content-Length: ' . strlen($bin)); echo $bin; exit; }

  $sumRange = function (array $byDay, string $from, string $to): int { $n = 0; foreach ($byDay as $k => $v) if ($k >= $from && $k <= $to) $n += (int)$v; return $n; };
  $today = date('Y-m-d'); $yday = date('Y-m-d', strtotime('-1 day'));
  $wk = date('Y-m-d', strtotime('monday this week'));                    // 이번 주 = 월요일부터 오늘까지
  $from = $GT['days'] > 0 ? (string)array_key_first(reset($AD) ?: []) : $today;
  $days = (int)$GT['days'];
  $evSum = function (string $a, string $b, string $e) use ($AD): int { $n = 0; foreach ($AD as $ds) foreach ($ds as $k => $x) if ($k >= $a && $k <= $b) $n += (int)($x['ev'][$e] ?? 0); return $n; };
  $uvSum = function (string $a, string $b) use ($AD): int { $n = 0; foreach ($AD as $ds) foreach ($ds as $k => $x) if ($k >= $a && $k <= $b) $n += (int)$x['uv']; return $n; };
  $evOn = false; foreach ($AD as $ds) foreach ($ds as $x) if (!empty($x['ev'])) $evOn = true;

  $tD = pv_day($today); $yD = pv_day($yday); $tU = (int)$tD['uv']; $yU = (int)$yD['uv'];
  $diff = $tU - $yU; $arrow = $diff > 0 ? '▲ ' . $diff : ($diff < 0 ? '▼ ' . abs($diff) : '어제와 같음');
  $big = fn(string $label, string $v, string $sub, string $help): string => '<div class="card"><div class="lbl">' . eco_h($label) . '</div><div class="v">' . eco_h($v) . '</div><div class="sub">' . eco_h($sub) . '</div><div class="note">' . eco_h($help) . '</div></div>';
  $calcW = $evSum($wk, $today, 'calc'); $pdfW = $evSum($wk, $today, 'pdf'); $telW = $evSum($wk, $today, 'tel'); $iqW = $sumRange($IQ, $wk, $today);
  $evNote = $evOn ? '' : ' · 11/29부터 기록';
  $cards = '<div class="cards">'
    . $big('오늘 방문', $tU . '명', '어제 ' . $yU . '명 · ' . $arrow, '오늘 사이트에 들어온 사람 수(같은 기기는 하루 1명)')
    . $big('이번 주 문의', $iqW . '건', '월요일(' . substr($wk, 5) . ')부터 오늘까지', '홈페이지 문의서로 들어온 견적 문의')
    . $big('가격 계산 · 가격표', ($calcW + $pdfW) . '명', '가격 계산 ' . $calcW . ' · 가격표 PDF ' . $pdfW . $evNote, '이번 주 가격을 직접 확인한 사람 수')
    . $big('전화 버튼', $telW . '명', '이번 주' . $evNote, '휴대폰에서 전화 버튼을 누른 사람 수')
    . '</div>';

  // 흐름(깔때기): 집계 시작일부터 오늘까지(데이터가 30일보다 길면 최근 30일)
  $fFrom = $days > 30 ? date('Y-m-d', strtotime('-29 day')) : $from; $fLab = $days > 30 ? '최근 30일' : substr($from, 5) . '부터 오늘까지';
  $st = [
    ['방문', $uvSum($fFrom, $today), '사이트에 들어온 사람'],
    ['가격 확인', $evSum($fFrom, $today, 'calc') + $evSum($fFrom, $today, 'pdf'), '가격 계산 · 가격표 PDF' . ($evOn ? '' : ' (11/29부터 기록)')],
    ['문의', $sumRange($IQ, $fFrom, $today) + $evSum($fFrom, $today, 'tel') + $evSum($fFrom, $today, 'mail'), '문의서 ' . $sumRange($IQ, $fFrom, $today) . ' · 전화 버튼 ' . $evSum($fFrom, $today, 'tel') . ' · 메일 버튼 ' . $evSum($fFrom, $today, 'mail')],
    ['견적', $sumRange($QD, $fFrom, $today), '장부에 적은 견적'],
    ['주문', $sumRange($OD, $fFrom, $today), "장부 '주문 확정'"],
  ];
  // 단계별 전환율(12/2 대표님): 방문 대비 % 와 앞 단계 대비 % 를 함께. 1% 아래는 소수 한 자리.
  $pc = function (int $a, int $b): string { if ($b <= 0) return '-'; $p = $a * 100 / $b; return ($p > 0 && $p < 10 ? rtrim(rtrim(number_format($p, 1), '0'), '.') : (string)round($p)) . '%'; };
  $mx = max(1, $st[0][1]); $funnel = '<div class="funnel">'; $prev = null;
  foreach ($st as $i => [$n, $v, $d]) { $w = max(2, (int)round($v * 100 / $mx));
    $rate = $prev === null ? '' : ' · 방문의 ' . $pc($v, (int)$st[0][1]) . ' · 앞 단계의 ' . $pc($v, (int)$prev);
    $funnel .= '<div class="fs"><div class="fl"><b>' . ($i + 1) . '. ' . eco_h($n) . '</b> <span class="fv">' . (int)$v . '</span><span class="note">' . eco_h($rate) . '</span></div><div class="fb"><i style="width:' . $w . '%"></i></div><div class="note">' . eco_h($d) . '</div></div>';
    $prev = $v; }
  $funnel .= '</div>';

  // 최근 14일 막대: 방문 · 문의
  $bars = '<div class="bars">'; $bv = []; for ($i = 13; $i >= 0; $i--) { $k = date('Y-m-d', strtotime("-$i day")); $bv[$k] = [(int)pv_day($k)['uv'], (int)($IQ[$k] ?? 0)]; }
  $bm = max(1, max(array_map(fn($a) => $a[0], $bv)));
  foreach ($bv as $k => [$v, $q]) { $bars .= '<div class="bc" title="' . eco_h($k . ' 방문 ' . $v . ' · 문의 ' . $q) . '"><div class="bn">' . ($v ?: '') . '</div><div class="bw"><i class="b1" style="height:' . (int)round($v * 100 / $bm) . '%"></i><i class="b2" style="height:' . ($q > 0 ? max(6, (int)round($q * 100 / $bm)) : 0) . '%"></i></div><div class="bd">' . eco_h(substr($k, 8)) . '</div></div>'; }
  $bars .= '</div><p class="note"><span class="dot d1"></span>방문 <span class="dot d2"></span>문의 · 막대 위 숫자 = 방문 · 아래 = 날짜(일)</p>';

  // 들어온 경로(첫 방문 기준, 14일). 11/29부터는 자세한 경로(sd), 그 전 날은 옛 분류(sc)로 셉니다.
  $src = []; $tp = []; $dv = [];
  for ($i = 0; $i < 14; $i++) { $x = pv_day(date('Y-m-d', strtotime("-$i day")));
    if (!empty($x['sd'])) { foreach ($x['sd'] as $a => $b) $src[$a] = ($src[$a] ?? 0) + (int)$b; } else { foreach ($x['sc'] as $a => $b) { $z = $old2sd[$a] ?? 'etc'; $src[$z] = ($src[$z] ?? 0) + (int)$b; } }
    foreach ($x['p'] as $a => $b) $tp[$a] = ($tp[$a] ?? 0) + (int)$b; foreach ($x['dv'] as $a => $b) $dv[$a] = ($dv[$a] ?? 0) + (int)$b; }
  $sT = max(1, array_sum($src)); arsort($src); $srcT = '<div class="wrap2"><table><tr><th>들어온 경로</th><th style="text-align:right;white-space:nowrap">사람</th><th style="text-align:right">비율</th></tr>';
  foreach ($SD as $k => $nm) if (!isset($src[$k])) $src[$k] = 0;
  foreach ($src as $k => $v) $srcT .= '<tr><td>' . eco_h($SD[$k] ?? $k) . '</td><td style="text-align:right">' . (int)$v . '</td><td style="text-align:right">' . round($v * 100 / $sT) . '%</td></tr>';
  $srcT .= '</table></div><p class="note">최근 14일, 그날 첫 방문 기준. 메일(DM) = 메일 링크(utm)나 웹메일에서 온 사람. 11/28 이전 날은 검색 엔진을 나누지 못해 \'검색 · 기타\'로 셉니다.</p>';
  $PN = ['/' => '첫 화면(홈)', '/guide/' => '구매 가이드 목록', '/guide/faq.html' => '자주 묻는 질문'];
  arsort($tp); $pgT = '<div class="wrap2"><table><tr><th>많이 본 화면</th><th style="text-align:right">보기</th></tr>'; $n = 0;
  foreach ($tp as $k => $v) { if ($n++ >= 5) break; $pgT .= '<tr><td>' . eco_h($PN[$k] ?? $k) . '</td><td style="text-align:right">' . (int)$v . '</td></tr>'; }
  $pgT .= ($tp ? '' : '<tr><td colspan="2">기록 없음</td></tr>') . '</table></div>';
  $dvT = max(1, array_sum($dv));
  $dvLine = '<p class="note">기기(14일): 모바일 ' . (int)($dv['mobile'] ?? 0) . '명(' . round((int)($dv['mobile'] ?? 0) * 100 / $dvT) . '%) · PC ' . (int)($dv['pc'] ?? 0) . '명 · 태블릿 ' . (int)($dv['tablet'] ?? 0) . '명</p>';

  // ---- 11/29 추가(대표님 "일일·월·신규·기존 개념"): [오늘 | 일별 | 월별] 탭, 전일·전월 대비, 용어 정의, 신규·기존 고객 ----
  $vw = in_array($_GET['v'] ?? 'today', ['today', 'trend', 'day', 'month', 'src'], true) ? (string)($_GET['v'] ?? 'today') : 'today';
  $arw = function (int $cur, ?int $prev): string { if ($prev === null) return '<span class="note">-</span>'; $d = $cur - $prev; return $d > 0 ? '<span class="up">▲ ' . $d . '</span>' : ($d < 0 ? '<span class="dn">▼ ' . abs($d) . '</span>' : '<span class="note">같음</span>'); };
  $c = fn(string $l, $v, bool $b = false): string => '<td data-l="' . $l . '" style="text-align:right">' . ($b ? '<b>' . $v . '</b>' : $v) . '</td>';

  // 고객: 문의서·장부의 회사 이름으로 같은 곳을 묶습니다((주)·주식회사·띄어쓰기 무시).
  $ck = fn($s): string => strtolower((string)preg_replace('/\s+|\(주\)|㈜|주식회사|\(유\)|\(사\)|사단법인|재단법인/u', '', (string)$s));
  $EV = [];   // [회사키, 날짜, 종류(inq|quote|order)]
  foreach (eco_rows('inquiry') as $r) { $k = $ck($r['company'] ?? ''); $d = substr((string)($r['at'] ?? ''), 0, 10); if ($k !== '' && $d !== '') $EV[] = [$k, $d, 'inq']; }
  foreach ($L as $x) { if (($x['stage'] ?? '') === '취소') continue; $k = $ck($x['company'] ?? ''); $d = (string)($x['made'] ?? ''); if ($k !== '' && $d !== '') $EV[] = [$k, $d, ($x['stage'] ?? '') === '주문 확정' ? 'order' : 'quote']; }
  usort($EV, fn($a, $b) => strcmp($a[1], $b[1]));
  // 기간(a~b)의 신규 고객 = 그 기간에 처음 연락(문의·견적·주문)한 곳 / 기존 고객 = 그 기간 전에 주문한 적이 있는 곳의 재문의·재주문
  $cust = function (string $a, string $b) use ($EV): array { $first = []; $ordered = []; $new = []; $old = [];
    foreach ($EV as [$k, $d, $t]) {
      if ($d > $b) break;
      if ($d >= $a) { if (!isset($first[$k]) || $first[$k] >= $a) $new[$k] = 1; elseif (isset($ordered[$k]) && $ordered[$k] < $a) $old[$k] = 1; }
      if (!isset($first[$k])) $first[$k] = $d;
      if ($t === 'order' && !isset($ordered[$k])) $ordered[$k] = $d; }
    foreach ($old as $k => $_) unset($new[$k]);
    return [count($new), count($old)]; };
  $mFrom = date('Y-m-01'); [$cn, $co] = $cust($mFrom, $today);
  $custCards = '<div class="cards">'
    . $big('신규 고객 (이번 달)', $cn . '곳', '처음 문의하거나 처음 견적·주문한 곳', '문의함·견적·주문 장부의 회사 이름 기준. 아직 0이면 첫 손님을 기다리는 중입니다.')
    . $big('기존 고객 (이번 달)', $co . '곳', '전에 주문한 곳이 다시 문의·주문', "재주문이 생기면 여기에 잡힙니다. 장부에 '주문 확정'으로 적어야 셉니다.")
    . '</div>';
  $terms = '<details class="terms"' . ($vw === 'today' ? ' open' : '') . '><summary>이 화면의 말 뜻</summary><ul>'
    . '<li><b>방문</b> = 그날 사이트에 들어온 사람 수. 같은 기기는 하루 1명으로 셉니다(IP 저장 안 함).</li>'
    . '<li><b>신규 방문자</b> = 이 기기로 처음 온 사람. <b>재방문(기존) 방문자</b> = 전에 온 적 있는 사람.</li>'
    . '<li><b>신규 방문자와 신규 고객의 차이</b>: 신규 방문자 = 처음 온 브라우저(사이트를 처음 연 기기·브라우저), 신규 고객 = 문의·견적·주문 장부에 처음 오른 사람(회사). 방문만 하고 연락이 없으면 고객으로 세지 않습니다.</li>'
    . '<li><b>신규 고객</b> = 처음 문의하거나 처음 견적·주문한 곳(회사). <b>기존 고객</b> = 전에 주문한 곳이 다시 문의·주문한 경우.</li>'
    . '<li><b>가격 확인</b> = 가격 계산을 쓰거나 가격표 PDF를 연 사람. <b>전화</b> = 휴대폰에서 전화 버튼을 누른 사람. 둘 다 같은 사람 하루 1번.</li>'
    . '<li><b>▲▼</b> = 일별은 전날보다, 월별은 전달보다 늘었는지 줄었는지.</li></ul></details>';

  // 일별(12/19 대표님): 집계 시작일부터 전부(또는 고른 기간), 달마다 접기(끝 달 = 보통 이번 달은 펼침), 그 달 누계·하루 평균 줄.
  // ?m=uv|iq|q|o 로 들어오면(대시보드 숫자·30일 추이에서) 그 칸을 색칠합니다.
  $hm = in_array($_GET['m'] ?? '', ['uv', 'iq', 'q', 'o'], true) ? (string)$_GET['m'] : '';
  $f1d = fn(float $v): string => rtrim(rtrim(number_format($v, 1), '0'), '.');
  $DC = [['uv', '방문'], ['nv', '새 방문'], ['rv', '다시 온 방문'], ['iq', '문의'], ['q', '견적'], ['o', '주문·입금'], ['top', '유입 상위 1곳']];
  $hd = '<tr><th>날짜</th>'; foreach ($DC as [$z, $l]) $hd .= '<th' . ($z === $hm ? ' class="hl"' : '') . '>' . $l . '</th>'; $hd .= '</tr>';
  $cells = function (array $d, bool $avg = false) use ($DC, $hm, $f1d): string { $o = '';
    foreach ($DC as [$z, $l]) { $cl = $z === $hm ? ' class="hl"' : '';
      if ($z === 'top') { $o .= '<td data-l="' . $l . '"' . $cl . '>' . eco_h($avg ? '' : (string)$d['top']) . '</td>'; continue; }
      if ($z === 'o') { $v = $avg ? '주문 ' . $f1d($d['o']) . ' · 입금 ' . $f1d($d['p']) : '주문 ' . (int)$d['o'] . ' · 입금 ' . (int)$d['p'] . ((int)$d['ps'] > 0 ? '<div class="note">' . number_format((int)$d['ps']) . '원</div>' : '');
        $o .= '<td data-l="' . $l . '"' . $cl . ' style="text-align:right">' . $v . '</td>'; continue; }
      $v = $avg ? $f1d($d[$z]) : (string)(int)$d[$z]; $o .= '<td data-l="' . $l . '"' . $cl . ' style="text-align:right">' . ($z === 'uv' ? '<b>' . $v . '</b>' : $v) . '</td>'; }
    return $o; };
  $avgOf = function (array $T): array { $n = max(1, (int)$T['n']); $a = $T; foreach (['uv', 'nv', 'rv', 'iq', 'q', 'o', 'p', 'ps'] as $z) $a[$z] = $T[$z] / $n; return $a; };
  $secs = ''; $lastMk = $RD ? (string)array_key_last($RD) : ''; $ALL = [];
  foreach (array_reverse($RD, true) as $mk => $ds) { $ALL += $ds; $T = $agg($ds); $rows = '';
    foreach (array_reverse($ds, true) as $k => $x) { $k = (string)$k; $d = $dVal($k, $x);
      $pk = date('Y-m-d', strtotime($k . ' -1 day')); $pu = $pk >= $from0 ? (int)pv_day($pk)['uv'] : null;
      $rows .= '<tr><td class="dk">' . eco_h(substr($k, 5)) . ' <span class="note">' . ['일', '월', '화', '수', '목', '금', '토'][(int)date('w', strtotime($k))] . ($k === $today0 ? ' · 오늘(진행 중)' : '') . '</span> <span class="ar">' . $arw($d['uv'], $pu) . '</span></td>' . $cells($d) . '</tr>'; }
    $rows .= '<tr class="sum"><td class="dk">그 달 누계 (' . $T['n'] . '일)</td>' . $cells($T) . '</tr><tr class="avg"><td class="dk">하루 평균</td>' . $cells($avgOf($T), true) . '</tr>';
    $secs .= '<details class="mon"' . ($mk === $lastMk ? ' open id="now"' : '') . '><summary><b>' . eco_h($mk) . '</b> <span class="note">' . $T['n'] . '일</span> · 방문 <b>' . $T['uv'] . '</b> · 하루 평균 ' . $f1d($T['uv'] / max(1, $T['n'])) . ' · 문의 ' . $T['iq'] . ' · 견적 ' . $T['q'] . ' · 주문 ' . $T['o'] . ' · 입금 ' . $T['p'] . '</summary>'
      . '<div class="wrap lab"><table>' . $hd . $rows . '</table></div></details>'; }
  $TA = $agg($ALL);
  $tot = '<div class="wrap lab"><table>' . $hd . '<tr class="sum"><td class="dk">' . ($isAll ? '전체 누계' : '기간 누계') . ' (' . $TA['n'] . '일)</td>' . $cells($TA) . '</tr><tr class="avg"><td class="dk">하루 평균</td>' . $cells($avgOf($TA), true) . '</tr></table></div>';
  $rng = '<form class="rng" method="get" action=""><input type="hidden" name="f" value="visits"><input type="hidden" name="v" value="day">' . ($hm !== '' ? '<input type="hidden" name="m" value="' . $hm . '">' : '')
    . '<label>시작일 <input type="date" name="a" value="' . $rA . '" min="' . $from0 . '" max="' . $today0 . '"></label><label>끝일 <input type="date" name="b" value="' . $rB . '" min="' . $from0 . '" max="' . $today0 . '"></label><button>기간 보기</button>'
    . ($isAll ? '' : ' <a class="pill sub" href="?f=visits&v=day' . ($hm !== '' ? '&m=' . $hm : '') . '">전체 기간</a>') . '</form>';
  $daily = $rng . '<p class="since">' . ($isAll ? '집계 시작일부터 오늘까지 전부' : '고른 기간') . ': <b>' . eco_h($rA) . ' ~ ' . eco_h($rB) . '</b> (' . $TA['n'] . '일). 달 이름을 누르면 펼치고 접습니다.</p>'
    . '<h2>' . ($isAll ? '전체 누계' : '기간 누계') . '</h2>' . $tot . '<h2>달마다 (새 달이 위)</h2>' . ($secs ?: '<p class="note">이 기간에 자료가 없습니다.</p>')
    . '<p class="note">한 줄 = 하루. 방문 = 그날 들어온 사람 수(같은 기기는 하루 1명), 새 방문 + 다시 온 방문 = 방문. 날짜 옆 ▲▼ = 전날보다 방문이 늘고 준 수. 문의 = 그날 들어온 문의서(시험 문의 뺌). 견적 = 장부 작성일, 주문 = 장부 \'주문 확정\'(작성일 기준), 입금 = 장부 입금일(금액은 공급가). 유입 상위 1곳 = 그날 첫 방문이 가장 많이 들어온 경로. 오늘은 아직 끝나지 않은 날입니다.</p>';

  // 월별: 달마다 한 줄 + 누계, 전월 대비
  // 전월 대비(12/2 대표님): 달마다 센 날 수가 달라(예: 11월 30일치 · 12월 2일치) 합계 대신 '하루 평균'으로 비교합니다.
  $avgArw = function (float $cur, ?float $prev): string { if ($prev === null) return '<span class="note">-</span>'; $d = round($cur - $prev, 1); $s = rtrim(rtrim(number_format(abs($d), 1), '0'), '.');
    return $d > 0 ? '<span class="up">▲ ' . $s . '</span>' : ($d < 0 ? '<span class="dn">▼ ' . $s . '</span>' : '<span class="note">같음</span>'); };
  $f1 = fn(float $v): string => rtrim(rtrim(number_format($v, 1), '0'), '.');
  // 월별 단계 전환율 표: 숫자(방문의 %) 한 칸씩
  $cvRows = ''; $cvRow = function (string $lab, int $uv, int $ck, int $iq, int $q, int $o, bool $sum = false) use (&$cvRows, $c, $pc): void {
    $cell = fn(string $l, int $v): string => $c($l, $v . ' <span class="note">(' . $pc($v, $uv) . ')</span>');
    $cvRows .= '<tr' . ($sum ? ' class="sum"' : '') . '><td class="dk">' . eco_h($lab) . '</td>' . $c('방문', $uv, true) . $cell('가격 확인', $ck) . $cell('문의', $iq) . $cell('견적', $q) . $cell('주문', $o) . $c('문의→주문', $pc($o, $iq)) . '</tr>'; };
  $mrows = ''; $prevU = null; $prevA = null; $prevD = 0; $prevK = ''; $T = ['uv' => 0, 'nv' => 0, 'iq' => 0, 'ck' => 0, 'tel' => 0, 'q' => 0, 'o' => 0, 'cn' => 0, 'co' => 0];
  foreach ($MT as $mk => $x) { $uv = (int)($x['uv'] ?? 0); $nv = (int)($x['nv'] ?? 0); $a = $mk . '-01'; $b = date('Y-m-t', strtotime($a));
    $iq = $sumRange($IQ, $a, $b); $q = $sumRange($QD, $a, $b); $o = $sumRange($OD, $a, $b); [$mn, $mo] = $cust($a, $b);
    $chk = (int)($x['ev']['calc'] ?? 0) + (int)($x['ev']['pdf'] ?? 0); $tel = (int)($x['ev']['tel'] ?? 0) + (int)($x['ev']['mail'] ?? 0);
    $md = max(1, (int)($x['days'] ?? 0)); $avg = $uv / $md;
    $cmp = $avgArw($avg, $prevA) . ($prevA !== null && $prevD !== $md ? '<div class="note">' . (int)substr((string)$prevK, 5) . '월 ' . $prevD . '일치 · ' . (int)substr($mk, 5) . '월 ' . $md . '일치라 하루 평균으로 비교</div>' : '');
    $mrows .= '<tr><td class="dk">' . eco_h($mk) . ' (' . (int)($x['days'] ?? 0) . '일)</td>' . $c('방문', $uv, true) . $c('하루 평균', $f1($avg) . '명') . '<td data-l="전월 대비(하루 평균)" style="text-align:right">' . $cmp . '</td>' . $c('합계 차이', '<span class="note">' . ($prevU === null ? '-' : ($uv - $prevU >= 0 ? '+' : '') . ($uv - $prevU)) . '</span>') . $c('신규 방문자', $nv) . $c('재방문', max(0, $uv - $nv)) . $c('문의', $iq) . $c('가격 확인', $chk) . $c('전화', $tel) . $c('견적', $q) . $c('주문', $o) . $c('신규 고객', $mn) . $c('기존 고객', $mo) . '</tr>';
    $cvRow($mk . ' (' . $md . '일)', $uv, $chk, $iq + $tel, $q, $o);
    $prevU = $uv; $prevA = $avg; $prevD = $md; $prevK = $mk; foreach (['uv' => $uv, 'nv' => $nv, 'iq' => $iq, 'ck' => $chk, 'tel' => $tel, 'q' => $q, 'o' => $o, 'cn' => $mn, 'co' => $mo] as $kk => $vv) $T[$kk] += $vv; }
  $mrows .= '<tr class="sum"><td class="dk">누계 (' . (int)$GT['days'] . '일)</td>' . $c('방문', $T['uv'], true) . $c('하루 평균', $f1($T['uv'] / max(1, (int)$GT['days'])) . '명') . '<td data-l="전월 대비(하루 평균)"></td><td data-l="합계 차이"></td>' .$c('신규 방문자', $T['nv']) . $c('재방문', max(0, $T['uv'] - $T['nv'])) . $c('문의', $T['iq']) . $c('가격 확인', $T['ck']) . $c('전화', $T['tel']) . $c('견적', $T['q']) . $c('주문', $T['o']) . $c('신규 고객', $T['cn']) . $c('기존 고객', $T['co']) . '</tr>';
  $monthly = '<div class="wrap lab"><table><tr><th>월</th><th>방문</th><th>하루 평균</th><th>전월 대비(하루 평균)</th><th>합계 차이</th><th>신규 방문자</th><th>재방문</th><th>문의</th><th>가격 확인</th><th>전화</th><th>견적</th><th>주문</th><th>신규 고객</th><th>기존 고객</th></tr>' . $mrows . '</table></div>'
    . "<p class=\"note\">한 줄 = 한 달. 월 방문 = 그달 날짜별 방문을 더한 값(같은 사람이 다른 날 오면 따로 셉니다). 하루 평균 = 월 방문 ÷ 그달 센 날 수(괄호 안 날 수, 이번 달은 오늘까지). 전월 대비 ▲▼ = 하루 평균의 차이, 합계 차이 = 참고용(날 수가 다르면 크게 틀어집니다). 견적·주문·고객은 '견적·주문 장부'와 문의함 기준. 누계 = 집계 시작일부터 지금까지.</p>";
  $monthly .= gm_inq_box(eco_rows('inquiry'));

  $since ='<p class="since">' . eco_h(substr($from, 5)) . '부터 집계 (' . $days . '일째)' . ($days < 7 ? ' · 7일이 지나면 7일·30일 합계가 나타납니다' : '') . ' · 내부 점검 기기(?qa=1)와 검색 로봇은 세지 않음</p>';
  $range = '';
  if ($days >= 7) { $s7 = pv_sum(7); $range .= $big('최근 7일 방문', (int)$s7['uv'] . '명', '신규 ' . (int)$s7['nv'] . ' · 재방문 ' . max(0, (int)$s7['uv'] - (int)$s7['nv']), '날짜별 방문을 더한 값'); }
  if ($days >= 30) { $s30 = pv_sum(30); $range .= $big('최근 30일 방문', (int)$s30['uv'] . '명', '신규 ' . (int)$s30['nv'] . ' · 재방문 ' . max(0, (int)$s30['uv'] - (int)$s30['nv']), '날짜별 방문을 더한 값'); }

  $css = '<style>.cards .lbl{font-weight:700;font-size:14px}.cards .v{font-size:26px;line-height:1.2}.cards .sub{font-size:13px;font-weight:700;color:#7a4b12;margin:2px 0}.cards{grid-template-columns:repeat(auto-fit,minmax(132px,1fr))}.cards .card{min-width:0;overflow-wrap:anywhere}'
    . '.since{background:#fff;border:1px dashed var(--l);border-radius:8px;padding:6px 10px;font-size:13px;color:var(--m)}'
    . '.vtabs{display:flex;margin:6px 0 10px;border:1px solid var(--g);border-radius:10px;overflow:hidden;max-width:420px}.vtabs a{flex:1;text-align:center;padding:9px 2px;white-space:nowrap;font-weight:700;text-decoration:none;color:var(--g);background:#fff}.vtabs a.on{background:var(--g);color:#fff}@media(max-width:360px){.vtabs a{font-size:13.5px}}'
    . '.terms{background:#fff;border:1px solid var(--l);border-radius:10px;padding:8px 12px;margin:0 0 10px;font-size:13.5px}.terms summary{font-weight:700;cursor:pointer}.terms ul{margin:6px 0 0;padding-left:18px}.terms li{margin:3px 0}'
    . '.up{color:#2f6b3d;font-weight:700}.dn{color:#b3261e;font-weight:700}tr.sum td{background:#eef3ec;font-weight:700}tr.avg td{background:#f7f9f6;color:#44513f}th.hl,td.hl{background:#fff3cf!important}.mon{background:#fff;border:1px solid var(--l);border-radius:10px;margin:0 0 8px;padding:8px 12px}.mon summary{cursor:pointer;line-height:1.6}.mon[open] summary{margin-bottom:6px}.ar{font-size:12px}.rng{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:end;margin:0 0 8px}.rng label{display:flex;flex-direction:column;font-size:13px;color:var(--m)}.rng input{max-width:160px}'
    . '.funnel{background:#fff;border:1px solid var(--l);border-radius:10px;padding:10px 12px}.fs{margin:0 0 10px}.fl{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px}.fv{font-size:20px;font-weight:800;color:var(--g)}.fb{height:12px;background:#eef3ec;border-radius:6px;overflow:hidden;margin:3px 0}.fb i{display:block;height:100%;background:var(--g);border-radius:6px}'
    . '.bars{display:flex;gap:3px;align-items:flex-end;height:170px;background:#fff;border:1px solid var(--l);border-radius:10px;padding:8px 6px 4px}.bc{flex:1;display:flex;flex-direction:column;align-items:center;height:100%;min-width:0}.bn{font-size:11px;color:var(--m);height:14px}.bw{flex:1;width:100%;display:flex;gap:1px;align-items:flex-end;justify-content:center}.bw i{display:block;width:45%;min-height:0;border-radius:3px 3px 0 0}.b1{background:#2f6b3d}.b2{background:#e08a3c}.bd{font-size:11px;color:var(--m);margin-top:2px}'
    . '.dot{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 3px 0 8px;vertical-align:-1px}.d1{background:#2f6b3d}.d2{background:#e08a3c}'
    . '.hrs{background:#fff;border:1px solid var(--l);border-radius:10px;padding:6px 10px;margin-top:8px}.hr{display:flex;align-items:center;gap:8px;font-size:12.5px;padding:1px 4px;border-radius:4px}.hr.hp{background:#fdf1e4}.hh{width:34px;color:var(--m)}.hb{flex:1;height:10px;background:#eef3ec;border-radius:5px;overflow:hidden}.hb i{display:block;height:100%;background:var(--g)}.hr.hp .hb i{background:#e08a3c}.hv{width:28px;text-align:right;font-weight:700}'
    . '.trw{background:#fff;border:1px solid var(--l);border-radius:10px;padding:8px}.tr{display:block;width:100%;height:auto}'
    . '.wrap2{overflow-x:auto}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:700px){.two{grid-template-columns:1fr}}'
    . '@media(max-width:600px){.lab td[data-l]{display:inline-block;width:auto;text-align:left!important;padding:2px 8px 2px 0}.lab td[data-l]::before{content:attr(data-l) " ";color:var(--m);font-size:12px}.lab td.dk{font-weight:700;border-bottom:1px solid var(--l)!important}.lab td[data-l]:empty{display:none}}</style>';
  $tabsV = nav_tabs('visits');
  $vt = '<nav class="vtabs" aria-label="기간"><a href="?f=visits&v=today"' . ($vw === 'today' ? ' class="on"' : '') . '>오늘</a><a href="?f=visits&v=trend"' . ($vw === 'trend' ? ' class="on"' : '') . '>흐름</a><a href="?f=visits&v=day"' . ($vw === 'day' ? ' class="on"' : '') . '>일별</a><a href="?f=visits&v=month"' . ($vw === 'month' ? ' class="on"' : '') . '>월별</a><a href="?f=visits&v=src"' . ($vw === 'src' ? ' class="on"' : '') . '>경로·시간</a></nav>';
  $dl = '<p class="note">내려받기: <a href="?f=visits&xlsx=easy" style="display:inline-block;background:var(--g);color:#fff;border-radius:8px;padding:5px 12px;text-decoration:none;font-weight:700">쉽게 보기 내려받기(엑셀)</a> · <a href="?f=visits&csv=days' . $rq . '">일별 CSV' . ($isAll ? '(전체)' : '(고른 기간)') . '</a> · <a href="?f=visits&csv=months' . $rq . '">월별 CSV' . ($isAll ? '(전체)' : '(고른 기간)') . '</a></p>';
  $head = $css . '<h1>에코레버 관리</h1>' . $tabsV . todo_box($S, $L) . $vt . $since . $terms;
  // ---- 12/2 추가(대표님 "트렌드·방향을 정하는 구조"): 흐름 탭 — 7·30일 평균, 지난주·지난달 대비, 급변 알림, 오르는 것·내리는 것 ----
  if ($vw === 'trend') {
    $yd = date('Y-m-d', strtotime('-1 day'));                       // 비교는 다 끝난 날(어제)까지
    $nd = $from <= $yd ? (int)round((strtotime($yd) - strtotime($from)) / 86400) + 1 : 0;   // 다 끝난 날 수 = 자료 n일치
    $dayv = function (string $k) use ($IQ): array { $x = pv_day($k); $g = (array)($x['sig'] ?? []); $dp = (array)($g['dp'] ?? []); $dn = (int)($g['dn'] ?? 0);
      $deep = 0; foreach (['price', 'fabric', 'why', 'see', 'trust', 'custom', 'videos', 'faq', 'inquiry'] as $z) $deep += (int)($dp[$z] ?? 0);
      return ['uv' => (int)$x['uv'], 'nv' => (int)$x['nv'], 'ck' => (int)($x['ev']['calc'] ?? 0) + (int)($x['ev']['pdf'] ?? 0), 'iq' => (int)($IQ[$k] ?? 0) + (int)($x['ev']['tel'] ?? 0) + (int)($x['ev']['mail'] ?? 0), 'dn' => $dn, 'top' => (int)($dp['top'] ?? 0), 'deep' => $deep]; };
    // a일 전부터 b일 전까지(어제 기준) 합계와 그 안에 자료가 있는 날 수
    $win = function (int $a, int $b) use ($dayv, $from, $yd): array { $s = ['uv' => 0, 'nv' => 0, 'ck' => 0, 'iq' => 0, 'dn' => 0, 'top' => 0, 'deep' => 0, 'n' => 0];
      for ($i = $a; $i <= $b; $i++) { $k = date('Y-m-d', strtotime($yd . " -$i day")); if ($k < $from) break; foreach ($dayv($k) as $kk => $vv) $s[$kk] += $vv; $s['n']++; } return $s; };
    $MET = ['uv' => ['방문', '명'], 'nv' => ['신규 방문자', '명'], 'ck' => ['가격 확인', '명'], 'iq' => ['문의(문의서+전화)', '건']];
    $f1t = fn(float $v): string => rtrim(rtrim(number_format($v, 1), '0'), '.');
    $chg = function (float $cur, float $prev) use ($f1t): string { if ($prev <= 0) return $cur > 0 ? '<span class="up">새로 생김</span>' : '<span class="note">-</span>';
      $p = ($cur - $prev) * 100 / $prev; return $p > 0.5 ? '<span class="up">▲ ' . $f1t($p) . '%</span>' : ($p < -0.5 ? '<span class="dn">▼ ' . $f1t(abs($p)) . '%</span>' : '<span class="note">같음</span>'); };
    $cmpT = function (int $len, string $lab) use ($win, $nd, $MET, $chg, $f1t, $c): string {
      if ($nd < $len * 2) return '<p class="since">' . $lab . ': 자료 ' . $nd . '일치 — 비교하려면 ' . ($len * 2) . '일치가 필요합니다(' . ($len * 2 - $nd) . '일 뒤부터). 그 전 숫자로 결론을 내리지 않습니다.</p>';
      $A = $win(0, $len - 1); $B = $win($len, $len * 2 - 1);
      $o = '<div class="wrap lab"><table><tr><th>지표</th><th>최근 ' . $len . '일 하루 평균</th><th>그 전 ' . $len . '일</th><th>변화</th></tr>';
      foreach ($MET as $k => [$nm, $u]) { $a = $A[$k] / max(1, $A['n']); $b = $B[$k] / max(1, $B['n']);
        $o .= '<tr><td class="dk">' . $nm . '</td>' . $c('최근 ' . $len . '일', $f1t($a) . $u, true) . $c('그 전 ' . $len . '일', $f1t($b) . $u) . '<td data-l="변화" style="text-align:right">' . $chg($a, $b) . '</td></tr>'; }
      return $o . '</table></div>'; };
    // 급변 알림: 어제 값이 그 전 7일 평균의 2배 이상 또는 절반 이하(차이가 작으면 빼고)
    $alerts = [];
    if ($nd >= 8) { $Y = $win(0, 0); $P = $win(1, 7);
      foreach ($MET as $k => [$nm, $u]) { $y = $Y[$k]; $p = $P[$k] / max(1, $P['n']); $min = $k === 'uv' || $k === 'nv' ? 3 : 2;
        if (abs($y - $p) < $min) continue;
        if ($p > 0 && $y >= 2 * $p) $alerts[] = ['up', $nm . ' 급증: 어제 ' . $y . $u . ' — 평소(그 전 7일 평균 ' . $f1t($p) . $u . ')의 ' . $f1t($y / $p) . '배'];
        elseif ($p == 0 && $y >= $min) $alerts[] = ['up', $nm . ' 새로 생김: 어제 ' . $y . $u . ' (그 전 7일 0)'];
        elseif ($y <= $p / 2) $alerts[] = ['dn', $nm . ' 급감: 어제 ' . $y . $u . ' — 평소(그 전 7일 평균 ' . $f1t($p) . $u . ')의 절반 이하']; } }
    $alT = $nd < 8 ? '<p class="since">급변 알림: 자료 ' . $nd . '일치 — 8일치부터 켜집니다.</p>'
      : ($alerts ? implode('', array_map(fn($a) => '<div class="' . ($a[0] === 'up' ? 'msg' : 'warn') . '">' . ($a[0] === 'up' ? '▲ ' : '▼ ') . eco_h($a[1]) . ' → 원인(영상·메일·게시)을 적어 두세요.</div>', $alerts)) : '<p class="note">어제는 평소와 크게 다른 숫자가 없습니다.</p>');
    // 오르는 것 · 내리는 것(최근 7일 대 그 전 7일)
    $ud = '';
    if ($nd >= 14) { $A = $win(0, 6); $B = $win(7, 13); $up = []; $dn = [];
      foreach ($MET as $k => [$nm, $u]) { $a = $A[$k] / max(1, $A['n']); $b = $B[$k] / max(1, $B['n']); if ($a > $b) $up[] = $nm . ' ' . $f1t($b) . '→' . $f1t($a); elseif ($a < $b) $dn[] = $nm . ' ' . $f1t($b) . '→' . $f1t($a); }
      $ud = '<div class="two"><div class="card"><b class="up">오르는 것</b><div class="note">' . eco_h($up ? implode(' · ', $up) : '없음') . '</div></div><div class="card"><b class="dn">내리는 것</b><div class="note">' . eco_h($dn ? implode(' · ', $dn) : '없음') . '</div></div></div>'; }
    // 랜딩 첫 화면(도달 깊이, 12/3부터 수집): 첫 화면에서 나간 비율 · 가격 칸까지 내려온 비율
    $R7 = $win(0, 6); $Rn = 0; for ($i = 0; $i < 7; $i++) { $k = date('Y-m-d', strtotime($yd . " -$i day")); if ($k >= $from && (int)($dayv($k)['dn']) > 0) $Rn++; }
    $land = $R7['dn'] > 0
      ? '<div class="cards">' . $big('첫 화면에서 나간 비율', $pc($R7['top'], $R7['dn']), $R7['top'] . ' / ' . $R7['dn'] . '명 · 자료 ' . $Rn . '일치', '홈에서 첫 화면만 보고 나간 사람')
        . $big('가격 칸까지 내려온 비율', $pc($R7['deep'], $R7['dn']), $R7['deep'] . ' / ' . $R7['dn'] . '명 · 자료 ' . $Rn . '일치', '가격 구역이나 그 아래까지 본 사람') . '</div>'
      : '<p class="since">첫 화면 지표: 아직 자료가 없습니다(12/3 배포 뒤부터 쌓임).</p>';
    // 30일 그래프: 막대 = 하루 방문, 선 = 7일 이동평균(7일이 다 차기 전은 점선)
    $pts = []; for ($i = 29; $i >= 0; $i--) { $k = date('Y-m-d', strtotime("-$i day")); $pts[] = [$k, $k < $from ? null : (int)pv_day($k)['uv']]; }
    $mxv = max(1, max(array_map(fn($p) => (int)$p[1], $pts))); $W = 600; $Hh = 160; $bw = $W / 30;
    $svg = '<svg viewBox="0 0 ' . $W . ' ' . ($Hh + 26) . '" class="tr" role="img" aria-label="최근 30일 방문과 7일 평균">';
    $line = []; $dash = [];
    foreach ($pts as $i => [$k, $v]) { $x = $i * $bw;
      if ($v !== null) $svg .= '<rect x="' . round($x + 2, 1) . '" y="' . round($Hh - $v * $Hh / $mxv, 1) . '" width="' . round($bw - 4, 1) . '" height="' . round($v * $Hh / $mxv, 1) . '" fill="#cfe0d2"/>';
      $vals = []; for ($j = 0; $j < 7; $j++) { $kj = date('Y-m-d', strtotime($k . " -$j day")); if ($kj >= $from) $vals[] = (int)pv_day($kj)['uv']; }   // 창 밖 앞날도 씀
      if ($v !== null && $vals) { $ma = array_sum($vals) / count($vals); $pt = round($x + $bw / 2, 1) . ',' . round($Hh - $ma * $Hh / $mxv, 1); if (count($vals) >= 7) $line[] = $pt; else $dash[] = $pt; }
      if ($i % 5 === 4 || $i === 29) $svg .= '<text x="' . round($x + $bw / 2, 1) . '" y="' . ($Hh + 22) . '" font-size="18" text-anchor="middle" fill="#6b6b6b">' . substr($k, 8) . '</text>'; }
    if ($dash) { if ($line) $dash[] = $line[0]; $svg .= '<polyline points="' . implode(' ', $dash) . '" fill="none" stroke="#2f6b3d" stroke-width="2" stroke-dasharray="4 4"/>'; }
    if ($line) $svg .= '<polyline points="' . implode(' ', $line) . '" fill="none" stroke="#2f6b3d" stroke-width="2.5"/>';
    $svg .= '</svg>';
    page('방문 리포트 · 흐름', $head
      . '<p class="since"><b>자료 ' . $nd . '일치</b>(어제까지 다 끝난 날, ' . eco_h(substr($from, 5)) . '부터). 7일 비교는 14일치, 30일 비교는 60일치부터 나옵니다. 짧은 자료로는 방향을 정하지 않습니다.</p>'
      . '<h2>급변 알림 (어제)</h2>' . $alT
      . '<h2>오르는 것 · 내리는 것 (지난주 대비)</h2>' . ($ud ?: '<p class="since">자료 ' . $nd . '일치 — 14일치부터 나옵니다.</p>')
      . '<h2>최근 30일 방문 · 7일 평균선</h2><div class="trw">' . $svg . '</div><p class="note">막대 = 하루 방문, 진한 선 = 7일 이동평균(점선은 7일이 다 차기 전). 오늘은 아직 끝나지 않은 날입니다.</p>'
      . '<h2>지난주 대비 (최근 7일 하루 평균)</h2>' . $cmpT(7, '지난주 대비')
      . '<h2>지난달 대비 (최근 30일 하루 평균)</h2>' . $cmpT(30, '지난달 대비')
      . '<h2>랜딩 첫 화면 (최근 7일)</h2>' . $land
      . '<p class="note">흐름 → 가설 한 줄 → 한 가지만 바꿈 → 7일 뒤 비교 → 결정 기록장. 하루 평균으로 비교하므로 날 수가 달라도 공정합니다.</p>' . $dl);
  }
  // ---- 12/2 추가(대표님): 경로·시간 탭 — utm 캠페인별 방문·문의, 시간대별 방문 ----
  if ($vw === 'src') {
    $srcLab = function (string $s): string { $s = strtolower($s);
      if (preg_match('/^(youtube|yt|shorts)/', $s)) return '유튜브'; if (preg_match('/^(instagram|ig|insta)/', $s)) return '인스타그램';
      if (preg_match('/^(mail|email|e-mail|dm|newsletter|knox|gmail|naver_mail)/', $s)) return '메일'; if (strpos($s, 'naver') === 0) return '네이버';
      if (strpos($s, 'gmadang') === 0) return '지마당'; return $s; };
    // 문의서에 남은 utm(같은 'source/medium/campaign' 꼴)
    $IQU = []; foreach (eco_rows('inquiry') as $r) { $u = strtolower((string)($r['src'] ?? '')); if ($u !== '') $IQU[$u] = ($IQU[$u] ?? 0) + 1; }
    $CU = []; foreach ($AD as $ds) foreach ($ds as $k => $x) foreach ((array)($x['u'] ?? []) as $u => $v) { $u = (string)$u;
      $CU[$u] = ($CU[$u] ?? ['n' => 0, 'a' => $k, 'b' => $k]); $CU[$u]['n'] += (int)$v; $CU[$u]['b'] = $k; }
    uasort($CU, fn($a, $b) => $b['n'] <=> $a['n']);
    // 지마당 광고(12/2 총괄): 새 형식 gmadang/ad/<광고 칸>(기사 키는 utm_content라 여기엔 안 옴)과
    // 예전 형식 gmadang/card/<기사 키>·esg_ad·house_ad 를 모두 '지마당 광고'로 묶고, 광고 칸별로 다시 셉니다.
    $gmSlot = function (string $u): ?string { $p = explode('/', $u); if (($p[0] ?? '') !== 'gmadang') return null; $m = $p[1] ?? ''; $cp = $p[2] ?? '';
      if ($m === 'ad') return $cp !== '' ? $cp : '(칸 없음)';
      if ($m === 'card') return 'article_card';                                   // 예전 기사 카드(캠페인 = 기사 키)
      if ($m === 'esg_ad') return 'esg_adzone';
      if ($m === 'house_ad') return $cp === 'flyer' ? 'flyer' : '예전 house_ad' . ($cp !== '' ? '/' . $cp : '');
      return null; };                                                              // company·site 등은 광고가 아님
    $lab = fn(string $u): string => $gmSlot($u) !== null ? '지마당 광고' : $srcLab((string)strtok($u, '/'));
    $BY = []; foreach ($CU as $u => $z) { $l = $lab((string)$u); $BY[$l] = ($BY[$l] ?? 0) + $z['n']; } arsort($BY);
    $GS = []; foreach ($CU as $u => $z) { $s = $gmSlot((string)$u); if ($s === null) continue; $GS[$s] = ($GS[$s] ?? ['n' => 0, 'q' => 0, 'old' => 0]); $GS[$s]['n'] += $z['n']; $GS[$s]['q'] += (int)($IQU[$u] ?? 0); if (strpos((string)$u, 'gmadang/ad/') !== 0) $GS[$s]['old'] += $z['n']; }
    uasort($GS, fn($a, $b) => $b['n'] <=> $a['n']);
    $gmT = '';
    if ($GS) { $gmT = '<h2>지마당 광고 칸별 (새·예전 형식 합침)</h2><div class="wrap lab"><table><tr><th>광고 칸</th><th>방문</th><th>그중 예전 형식</th><th>문의</th></tr>';
      foreach ($GS as $s => $g) $gmT .= '<tr><td class="dk">' . eco_h($s) . '</td>' . $c('방문', $g['n'], true) . $c('그중 예전 형식', $g['old']) . $c('문의', $g['q']) . '</tr>';
      $gmT .= '</table></div><p class="note">새 형식 utm_source=gmadang&amp;utm_medium=ad&amp;utm_campaign=광고 칸(front_card·feed·brand_box·flyer·class_card·esg_adzone·article_card). 예전 기사 카드(utm_medium=card)는 article_card, esg_ad는 esg_adzone으로 셉니다. 기사별 키(utm_content)는 방문 집계에 남지 않습니다.</p>'; }
    $cuT = '<div class="wrap lab"><table><tr><th>출처(utm_source)</th><th>캠페인·매체</th><th>방문</th><th>문의</th><th>기간</th></tr>'; $nn = 0;
    foreach ($CU as $u => $z) { if ($nn++ >= 60) break; $p = explode('/', $u); $s0 = array_shift($p);
      $cuT .= '<tr><td class="dk">' . eco_h($lab((string)$u)) . ($lab((string)$u) !== $s0 ? ' <span class="note">' . eco_h($s0) . '</span>' : '') . '</td><td data-l="캠페인">' . eco_h($p ? implode(' / ', array_reverse($p)) : '(없음)') . '</td>'
        . $c('방문', $z['n'], true) . $c('문의', (int)($IQU[$u] ?? 0)) . '<td data-l="기간">' . eco_h(substr($z['a'], 5) . ($z['b'] !== $z['a'] ? '~' . substr($z['b'], 5) : '')) . '</td></tr>'; }
    $cuT .= ($CU ? '' : '<tr><td colspan="5">아직 utm 주소로 들어온 방문이 없습니다.</td></tr>') . '</table></div>';
    $byT = ''; foreach ($BY as $l => $v) $byT .= '<span class="badge">' . eco_h($l) . ' ' . (int)$v . '</span> ';
    // 시간대(그날 첫 방문 시각, 한국 시간). 게시 시각 07:50 · 12:30 · 18:30 은 그 시와 다음 시를 묶어 봅니다.
    $hr = fn(int $n): array => (function () use ($n) { $H = array_fill(0, 24, 0); for ($i = 0; $i < $n; $i++) foreach ((array)(pv_day(date('Y-m-d', strtotime("-$i day")))['h'] ?? []) as $h => $v) $H[(int)$h] += (int)$v; return $H; })();
    $H14 = $hr(14); $H7 = $hr(7); $hT = max(1, array_sum($H14)); $hM = max(1, max($H14));
    $POST = [7 => '07:50 게시', 8 => '07:50 게시', 12 => '12:30 게시', 13 => '12:30 게시', 18 => '18:30 게시', 19 => '18:30 게시'];
    $hrs = '<div class="hrs">'; foreach ($H14 as $h => $v) $hrs .= '<div class="hr' . (isset($POST[$h]) ? ' hp' : '') . '"><span class="hh">' . sprintf('%02d', $h) . '시</span><span class="hb"><i style="width:' . ($v > 0 ? max(2, (int)round($v * 100 / $hM)) : 0) . '%"></i></span><span class="hv">' . $v . '</span></div>'; $hrs .= '</div>';
    $slot = '<div class="wrap lab"><table><tr><th>게시 시각</th><th>그 뒤 2시간 방문 (14일)</th><th>비율</th><th>최근 7일</th></tr>';
    foreach (['07:50' => [7, 8], '12:30' => [12, 13], '18:30' => [18, 19]] as $lb => [$h1, $h2]) { $v = $H14[$h1] + $H14[$h2];
      $slot .= '<tr><td class="dk">' . $lb . ' <span class="note">(' . sprintf('%02d~%02d', $h1, $h2 + 1) . '시)</span></td>' . $c('방문', $v, true) . $c('비율', $pc($v, $hT)) . $c('최근 7일', $H7[$h1] + $H7[$h2]) . '</tr>'; }
    $slot .= '</table></div>';
    // 12/12 총괄: 메일·영상 묶음별 방문 → 행동 → 견적(원자료). 월요일 보고는 '지난주' 표를 그대로 옮깁니다.
    $UB = utm_batches(date('Y-m-d')); $ubT = '';
    foreach ([['지난주 (' . substr($UB['wk'][0], 5) . ' ~ ' . substr($UB['wk'][1], 5) . ', 월~일)', 'wk'], ['전체 (최근 60일, 오늘 포함)', 'all']] as [$t, $k]) {
      $ubT .= '<h3>' . eco_h($t) . '</h3><div class="wrap lab"><table><tr><th>묶음</th><th>방문</th><th>두 버튼</th><th>견적 1분</th><th>기안서 양식</th><th>전화</th><th>메일</th><th>견적 들어옴</th></tr>';
      foreach ($UB['rows'][$k] as $r) $ubT .= '<tr><td class="dk">' . eco_h($r['name']) . ' <span class="note">' . eco_h($r['key']) . '</span></td>' . $c('방문', $r['v'], true) . $c('두 버튼', $r['q1'] + $r['form'], true)
        . $c('견적 1분', $r['q1']) . $c('기안서 양식', $r['form']) . $c('전화', $r['tel']) . $c('메일', $r['mail']) . $c('견적 들어옴', $r['iq'], true) . '</tr>';
      $ubT .= ($UB['rows'][$k] ? '' : '<tr><td colspan="8">이 기간에 utm 링크로 들어온 방문이 없습니다.</td></tr>') . '</table></div>'; }
    page('방문 리포트 · 경로·시간', $head
      . '<h2>메일·영상 묶음별 방문 → 행동 → 견적</h2>' . $ubT
      . '<p class="note">방문 = 그 링크로 들어온 사람(같은 사람은 하루 1명). 두 버튼 = 메일로 온 분 첫 화면의 \'견적 1분\' + \'구매 기안서 양식 받기\'. 전화·메일 = 그 사람들이 누른 수. 견적 들어옴 = 같은 링크로 들어와 문의서를 보낸 건수. 원자료(12/7부터)로 세고, 직원·내부 점검·로봇은 뺐습니다. 견적 많은 순.</p>'
      . '<h2>캠페인별 방문 (utm 주소)</h2><p>' . ($byT ?: '<span class="note">기록 없음</span>') . '</p>' . $cuT
      . '<p class="note">영상 설명·메일 링크에 붙인 utm(예: utm_source=youtube&amp;utm_campaign=1207roll, 메일 dm7)로 들어온 사람을 셉니다. 방문 = 그날 첫 방문 기준(같은 사람이 다른 날 오면 따로 셈), 문의 = 같은 utm으로 들어와 문의서를 보낸 건수. 집계 시작일부터 전체, 많은 순 60줄까지.</p>' . $gmT
      . '<h2>들어온 경로 (utm 없는 방문 포함, 최근 14일)</h2>' . $srcT
      . '<h2>시간대별 방문 (최근 14일)</h2>' . $slot . $hrs
      . '<p class="note">한국 시간, 그날 처음 들어온 시각 기준. 색칠한 줄 = 게시 시각(07:50 · 12:30 · 18:30)과 그다음 시간. 7시 50분에 올리면 7시·8시 방문을 함께 봅니다.</p>' . $dl);
  }
  if ($vw === 'day') page('방문 리포트 · 일별', $head . '<h2>일별 · 누계</h2>' . $daily . $dl . '<h2>최근 14일 막대 (방문 · 문의)</h2>' . $bars);
  $cvRow('누계 (' . (int)$GT['days'] . '일)', (int)$T['uv'], (int)$T['ck'], (int)$T['iq'] + (int)$T['tel'], (int)$T['q'], (int)$T['o'], true);
  $conv = '<div class="wrap lab"><table><tr><th>월</th><th>방문</th><th>가격 확인</th><th>문의</th><th>견적</th><th>주문</th><th>문의→주문</th></tr>' . $cvRows . '</table></div>'
    . '<p class="note">괄호 안 % = 그달 방문한 사람 중 그 단계까지 온 비율. 문의 = 문의서 + 전화 버튼 + 메일 버튼. 가격 확인·전화는 11/29부터 기록합니다.</p>';
  if ($vw === 'month') page('방문 리포트 · 월별', $head . '<h2>월별 · 누계</h2>' . $monthly . '<h2>월별 단계 전환율 (방문 → 가격 확인 → 문의 → 견적 → 주문)</h2>' . $conv . $dl);
  page('방문 리포트', $head
    . '<h2>오늘 한눈에</h2>' . $cards . ($range !== '' ? '<div class="cards" style="margin-top:8px">' . $range . '</div>' : '')
    . '<h2>고객 (이번 달)</h2>' . $custCards
    . '<h2>손님이 주문까지 가는 흐름 <span class="note">(' . eco_h($fLab) . ')</span></h2>' . $funnel
    . '<p class="note">쇼핑몰의 "방문 → 장바구니 → 결제"와 같은 흐름입니다. 각 단계 숫자 = 그 단계까지 온 사람·건수. 방문의 % = 방문한 사람 중 그 단계까지 온 비율, 앞 단계의 % = 바로 앞 단계 중 몇 %가 다음으로 왔는지. 문의 = 문의서 + 전화 버튼 + 메일 버튼. 달마다 전환율은 <a href="?f=visits&v=month">월별</a> 탭.</p>'
    . '<h2>최근 14일 방문 · 문의</h2>' . $bars
    . '<div class="two"><div><h2>들어온 경로</h2>' . $srcT . '</div><div><h2>많이 본 화면 5개</h2>' . $pgT . $dvLine . '</div></div>'
    . '<p class="note">날짜마다 숫자는 <a href="?f=visits&v=day">일별</a>, 달마다 숫자는 <a href="?f=visits&v=month">월별</a> 탭에서 봅니다. <b>내부 접속 제외:</b> 대표님·총괄 휴대폰과 PC에서 <a href="https://www.ecolever.co.kr/?qa=1" target="_blank" rel="noopener">ecolever.co.kr/?qa=1</a> 을 한 번 열어 두면 그 기기는 숫자에서 빠집니다(기기마다 한 번).</p>' . $dl);
}

// ---- 견적·주문 장부 ----
// ---- 안내(새 사람이 이 탭만 읽고 첫날 일할 수 있게, 12/3) ----
if ($f === 'guide') {
  page('안내', '<style>.gd{background:#fff;border:1px solid var(--l);border-radius:10px;padding:12px;margin:0 0 12px}.gd summary{font-weight:700;cursor:pointer}.gd ul{margin:12px 0 0;padding-left:18px}.gd li{margin:0 0 6px;line-height:1.55}</style>'
    . '<h1>에코레버 관리</h1>' . nav_tabs('guide') . $M
    . '<p class="note">일마다 \'하는 법\' 한 쪽입니다. 기준이 바뀌면 이 탭을 같이 고칩니다(마지막 고침 2026-12-03).</p>'
    . '<details class="gd" open><summary>첫날 읽을 것 — 제품 사실(이 숫자만 씁니다)</summary><ul><li>가격: 단가는 수량에 따라 정합니다(대표님 12/15). 정해진 색상 단가는 없고, 견적·주문 장부에 주문마다 수량에 맞는 단가를 입력합니다(부가세 별도). 로고 인쇄 없는 주문은 50개부터, 1칼라·2칼라를 합쳐 50개면 됩니다(11/27 결정).</li><li>로고 인쇄도 100장부터 문의(시안 확인 뒤 견적, 금액은 어디에도 쓰지 않음 — 12/17 E-41). \'인쇄 50개부터\'처럼 두 숫자를 섞어 쓰지 않습니다.</li><li>크기 40×37cm, 손잡이 40cm, 옆면 없는 납작한 가방. 무게 1칼라 약 35g · 2칼라 약 41g(고무줄 감은 채 실측 35.49g · 41.41g).</li><li>원단 면 85.2% · 황마 10.9% · 레이온 3.9%(FITI 시험성적서). 1칼라는 앞면 기본 ECO 디자인, 2칼라(그레이·크림 투톤)는 글자 인쇄 없음.</li><li>새 샘플(앞주머니·길쭉한·넓적한 모양)은 "가격은 미팅 시 협의 가능"으로만 씁니다. 크기·값 숫자는 쓰지 않습니다.</li><li>서류: 견적서·세금계산서, 여성기업 확인서, FITI 시험성적서, 통신판매업 신고증 사본.</li></ul></details>'
    . '<details class="gd"><summary>문의가 오면</summary><ul><li>\'오늘\' 탭 맨 위 \'오늘 할 일\'부터 봅니다. 답 안 한 문의는 24시간 안에 연락합니다.</li><li>문의함에서 단계를 바꾸고 메모를 남깁니다(접수 → 견적 발송 → 주문 확정 → 출고 → 세금계산서 → 종료).</li><li>견적은 \'견적·주문 장부\'에 씁니다. 문의 번호를 같이 적고, 보내면 \'견적 보낸 날\'을 적은 뒤 문의 단계를 \'견적 발송\'으로 바꿉니다.</li><li>계좌번호·비밀번호는 장부와 메모에 적지 않습니다.</li></ul></details>'
    . '<details class="gd"><summary>메일(DM) 보내기</summary><ul><li>받을 곳은 판매 세션이 만든 발송 표의 \'새 draftId\'만 씁니다. 같은 주소의 옛 초안은 지우지 않되 보내지 않습니다.</li><li>보내기 전 보낸편지함에서 같은 주소가 이미 나갔는지 확인합니다.</li><li>본문·서명의 모든 사이트 주소에 차수 utm을 붙입니다: utm_source=email&utm_medium=dm&utm_campaign=dm9(다음 dm10…, 연말은 ny1…). 방문 리포트 \'경로·시간\' 탭에 차수마다 한 줄로 나옵니다.</li><li>제목 앞에 (광고), 끝에 수신 거부 안내를 넣습니다. 답장은 그날 총괄에게 알립니다.</li></ul></details>'
    . '<details class="gd"><summary>영상 올리기</summary><ul><li>첫 1초에 12자 안팎 질문 → 돌돌 말면 손바닥만 → 장바구니·책가방·갑자기 짐 → 무게 순서. 마지막 장면은 첫 장면과 같게(이어지는 끝).</li><li>소리는 CM송 여자 목소리 조각(문장 중간에서 자르지 않음). 설명에 "노래는 AI로 만들었습니다", 유튜브 AI 사용 \'예\'.</li><li>설명 첫 줄 = 사이트 주소+utm(utm_source=youtube&utm_medium=social&utm_campaign=편 이름). 공개 뒤 고정 댓글은 utm_medium=comment.</li><li>만든 뒤 자동 검사(눈: 글·가림·금지어, 귀: 크기·무음·갑자기 커짐·가사 받아쓰기)가 실패 0이어야 올립니다.</li><li>예약한 파일은 덮어쓰지 않습니다. 고치면 -v2, -v3처럼 새 번호를 붙입니다.</li></ul></details>'
    . '<details class="gd"><summary>글·말 기준</summary><ul><li>환경 이야기는 "일회용 봉투 대신 다시 쓰는 가방"처럼 쓰임과 사실로 씁니다. 근거 없는 단정과 수치는 쓰지 않습니다(공유 폴더 \'환경표현 기준\').</li><li>공개 글·메일·SNS에는 운송비 이야기를 쓰지 않고, 다른 회사 이름과 겹칠 수 있는 말 대신 \'로고 없는 에코백\'이라고 씁니다.</li><li>숫자는 사진·실측·서류로 확인한 것만 씁니다. 확인 못 한 것은 "확인 못 함"이라고 적습니다.</li><li>이미 올라간 글·영상은 지우지 않고, 기준은 새로 올리는 것부터 적용합니다.</li></ul></details>'
    . '<details class="gd"><summary>결정 기록 쓰는 법</summary><ul><li>\'방문 리포트 → 흐름\'에서 크게 바뀐 숫자를 찾습니다(자료가 14일치 안 되면 결론 내지 않음).</li><li>\'결정 기록\'에 근거 숫자 → 가설 한 줄 → 바꿀 것 한 가지 → 볼 숫자와 기대 → 결과 볼 날(보통 2주)을 적습니다.</li><li>결과 볼 날이 되면 \'오늘 할 일\'에 뜹니다. 전·후 숫자를 보고 결과 칸을 채웁니다. 기대대로면 기본값으로 삼고, 아니면 되돌립니다.</li></ul></details>'
    . '<details class="gd"><summary>일의 규칙 16가지 (대표님 12/2)</summary><ul><li>정확성 · 신속성 · 기억 · 응용 · 벤치마킹 · 루틴 · 적극성 · 목표달성 · 공부 및 코칭 · 분석 및 활용 · 결정력 · 긍정성 · 목적성 · 윤리성 · 획일성(일관성) · 협업력</li><li>보고는 [보고] 요약 · 한 일 · 숫자 · 다음 일정 · 결정 필요 순서로, 끝에 이 16가지로 스스로 점검해 어긴 것을 밝힙니다.</li></ul></details>'
    . '<details class="gd"><summary>하지 않는 것</summary><ul><li>비밀번호·인증 번호를 받거나 남에게 보내지 않습니다. 광고비는 쓰지 않습니다(0원).</li><li>세션 사이 메시지는 대표님 승인이 아닙니다. 거절된 일을 다른 방법으로 다시 하지 않습니다.</li><li>문의·장부의 개인정보는 관리 화면 밖으로 옮기지 않습니다. 처리 완료 후 1년이 지나면 지웁니다.</li></ul></details>'
    . '<p class="note">더 자세한 기준: 공유 폴더 \'환경표현 기준\' · \'일의 규칙 16가지\' · \'관리자 운영체계 설계\'.</p>');
}

// ---- 역할·계정 ----
if ($f === 'team') {
  $T = eco_read_json('team'); $e = (string)($_GET['e'] ?? ''); $x = $T[$e] ?? [];
  $v = fn(string $k, string $d = ''): string => eco_h((string)($x[$k] ?? $d));
  $ro = ''; foreach (ROLES as $k => $_) $ro .= '<option' . (($x['role'] ?? '영업') === $k ? ' selected' : '') . '>' . $k . '</option>';
  $so = ''; foreach (TEAM_STATE as $k) $so .= '<option' . (($x['state'] ?? '예정') === $k ? ' selected' : '') . '>' . $k . '</option>';
  $rt = ''; foreach (ROLES as $k => [$see, $can]) $rt .= '<tr><td class="dk">' . $k . '</td><td data-l="보는 화면">' . eco_h($see) . '</td><td data-l="바꿀 수 있는 것">' . eco_h($can) . '</td></tr>';
  $pt = ''; foreach ($T as $id => $t) $pt .= '<tr><td class="dk">' . eco_h((string)$t['name']) . ' <span class="badge">' . eco_h((string)$t['role']) . '</span></td>'
    . '<td data-l="회사 메일">' . ((string)$t['mail'] !== '' ? eco_h((string)$t['mail']) : '<span class="note">아직 없음(만들 때 적기)</span>') . '</td>'
    . '<td data-l="상태">' . eco_h((string)$t['state']) . ((string)($t['start'] ?? '') !== '' ? ' · ' . eco_h((string)$t['start']) . '부터' : '') . '</td>'
    . '<td data-l="메모">' . eco_h((string)($t['note'] ?? '')) . ' <a class="note" href="?f=team&e=' . eco_h(rawurlencode($id)) . '">고치기</a></td></tr>';
  $form = '<form method="post" class="dec">' . hid() . '<input type="hidden" name="act" value="team_save"><input type="hidden" name="id" value="' . eco_h($e) . '">'
    . '<label>이름 <input name="name" maxlength="30" required value="' . $v('name') . '"></label><label>역할 <select name="role">' . $ro . '</select></label>'
    . '<label>회사 메일 <input type="email" name="mail" maxlength="80" value="' . $v('mail') . '" placeholder="이름@ecolever.co.kr (만든 뒤)"></label>'
    . '<label>상태 <select name="state">' . $so . '</select></label><label>시작일 <input type="date" name="start" value="' . $v('start') . '"></label>'
    . '<label class="w">메모 <input name="note" maxlength="120" value="' . $v('note') . '" placeholder="맡은 일, 담당 고객 등(비밀번호·주민번호는 적지 않음)"></label>'
    . '<button>' . ($e !== '' && isset($T[$e]) ? '고쳐 저장' : '사람 더하기') . '</button>' . ($e !== '' ? ' <a href="?f=team">새로 쓰기</a>' : '') . '</form>';
  $au = array_slice(eco_rows('audit'), 0, 40); $at = '';
  $EVN = ['view' => '연락처 화면 열람', 'inq_purge' => '문의 자동 파기', 'export' => '내보내기', 'login_ok' => '로그인','logout' => '나가기', 'idle_logout' => '자동 나가기', 'pw_fail' => '비밀번호 틀림', 'locked' => '잠김', 'dec_save' => '결정 저장', 'dec_result' => '결정 결과', 'team_save' => '사람 저장', 'inq_delete' => '문의 지움', 'mail_conf_save' => '메일 설정 저장', 'mail_test' => '메일 시험', 'pw_change' => '비밀번호 바꿈', 'pw_change_fail' => '비밀번호 바꾸기 실패', 'pw_ver_logout' => '비밀번호 바뀌어 나가짐', 'quote_save' => '견적 만들기 저장', 'post_save' => '게시 기록 저장', 'post_del' => '게시 기록 지움', 'rep_save' => '회신 저장', 'rep_ans' => '회신 답함', 'rep_del' => '회신 지움', 'fu_done' => '견적 후속'];
  foreach ($au as $a) { $ex = $a; unset($ex['at'], $ex['ev'], $ex['ip']); $at .= '<tr><td class="dk">' . eco_h(substr((string)($a['at'] ?? ''), 5, 11)) . '</td><td data-l="한 일">' . eco_h($EVN[$a['ev'] ?? ''] ?? (string)($a['ev'] ?? '')) . '</td><td data-l="자세히">' . eco_h(implode(' · ', array_map(fn($k, $v) => $k . ' ' . (is_scalar($v) ? $v : json_encode($v, JSON_UNESCAPED_UNICODE)), array_keys($ex), $ex))) . '</td></tr>'; }
  $css = '<style>form.dec{display:flex;flex-wrap:wrap;gap:12px;background:#fff;border:1px solid var(--l);border-radius:10px;padding:12px}form.dec label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--m)}form.dec label.w{flex:1 1 100%}form.dec label.w input{width:100%}form.dec button{align-self:flex-end}'
    . '.steps{background:#fff;border:1px solid var(--l);border-radius:10px;padding:12px 12px 12px 30px;margin:0}.steps li{margin:0 0 6px}@media(max-width:600px){.lab td[data-l]{display:block;padding:6px}.lab td[data-l]::before{content:attr(data-l);display:block;color:var(--m);font-size:12px;margin:0 0 6px}.lab td.dk{font-weight:700;border-bottom:1px solid var(--l)!important}}</style>';
  page('역할·계정', $css . '<h1>에코레버 관리</h1>' . nav_tabs('team') . $M
    . '<p class="warn">지금은 로그인이 하나(지마당 관리 비밀번호)라 들어온 사람은 모두 \'대표\' 권한입니다. 아래 역할표는 사람이 생길 때 켤 기준이고, 역할별 로그인은 그때 따로 만듭니다.</p>'
    . '<h2>역할표</h2><div class="wrap lab"><table><tr><th>역할</th><th>보는 화면</th><th>바꿀 수 있는 것</th></tr>' . $rt . '</table></div>'
    . '<h2>사람 <span class="note">(' . count($T) . '명)</span></h2><div class="wrap lab"><table><tr><th>이름·역할</th><th>회사 메일</th><th>상태</th><th>메모</th></tr>' . ($pt ?: '<tr><td colspan="4">아직 없음 — 직원이 생기면 여기에 더합니다.</td></tr>') . '</table></div>'
    . '<h2>' . ($e !== '' && isset($T[$e]) ? '사람 고치기' : '사람 더하기') . '</h2>' . $form
    . '<h2>직원이 생기면 (순서)</h2><ol class="steps"><li>대표님이 회사 메일을 만들지 정합니다(Google Workspace, 사람마다 월 요금).</li><li>만들면 이름@ecolever.co.kr 계정을 열고 2단계 인증을 켭니다. 비밀번호는 본인이 정하고 이 화면에 적지 않습니다.</li>'
    . '<li>위 \'사람\'에 역할·회사 메일·시작일을 적습니다. 문의 받는 주소(knox@)는 공용으로 두고 담당만 정합니다.</li><li>첫날은 \'안내\' 탭만 읽으면 일을 시작할 수 있게 합니다.</li><li>그만두면 상태를 \'끝남\'으로 바꾸고, 메일 계정은 멈춘 뒤 받은 메일을 넘깁니다(지우지 않음).</li></ol>'
    . '<h2>바꾼 기록 <span class="note">(최근 40건)</span></h2><div class="wrap lab"><table><tr><th>때</th><th>한 일</th><th>자세히</th></tr>' . ($at ?: '<tr><td colspan="3">기록 없음</td></tr>') . '</table></div>'
    . '<p class="note">누가 무엇을 바꿨는지는 로그인 하나라 아직 사람별로 나뉘지 않습니다. 접속 주소는 원래 값 대신 알아볼 수 없는 짧은 값으로만 남깁니다.</p>');
}

// ---- 이번 주 시사점 3줄 + 다음 행동 3개(자동 초안) + 첫 랜딩 실험 제안 ----
function week_box(): string {
  $w = week_stats(); $n = $w['n']; $pc = fn(int $a, int $b): string => $b > 0 ? round($a * 100 / $b) . '%' : '-';
  $FA = ['company' => '회사명', 'name' => '담당자', 'phone' => '전화번호', 'email' => '이메일', 'lineup' => '라인업', 'size' => '사이즈', 'qty' => '수량', 'due' => '납기', 'use' => '용도', 'reason' => '문의하신 까닭', 'print' => '로고 인쇄', 'msg' => '문의 내용', 'sample' => '샘플 요청', 'contact' => '연락처(전화·메일)', 'docs' => '서류 필요', 'agree' => '개인정보 동의', 'submit' => '보내기 버튼'];
  $iqt = $w['iq'] + $w['tel']; $steps = [['방문 → 가격 확인', $w['ck'], $w['uv']], ['가격 확인 → 문의', $iqt, max(1, $w['ck'])]];
  usort($steps, fn($a, $b) => ($a[1] / max(1, $a[2])) <=> ($b[1] / max(1, $b[2]))); $low = $steps[0];
  $L1 = '흐름: 방문 ' . $w['uv'] . '명 → 가격 확인 ' . $w['ck'] . '명(' . $pc($w['ck'], $w['uv']) . ') → 문의 ' . $iqt . '건(방문의 ' . $pc($iqt, $w['uv']) . '). 가장 크게 빠지는 곳: ' . $low[0] . '.';
  $c3 = array_slice($w['camp'], 0, 3, true); $cs = []; foreach ($c3 as $c => $z) $cs[] = $c . ' ' . $z['v'] . '명·문의 ' . $z['q'];
  $L2 = '유입: ' . ($cs ? implode(' / ', $cs) : 'utm 주소로 온 방문 없음') . (isset($w['camp']['dm9']) ? '' : ' · dm9(12/3 메일)는 아직 0명');
  $qt = array_key_first($w['q']); $ft = array_key_first($w['fa']);
  $L3 = '심리: ' . ($w['dn'] > 0 ? '첫 화면에서 나간 비율 ' . $pc($w['top'], $w['dn']) . ' · 가격 칸까지 내려온 비율 ' . $pc($w['deep'], $w['dn']) : '첫 화면 지표 아직 없음')
    . ($qt !== null ? ' · 계산기에 가장 많이 넣은 수량 ' . $qt . '개' : '') . ($ft !== null ? ' · 문의서를 가장 많이 멈춘 칸 \'' . ($FA[$ft] ?? $ft) . '\'' : '');
  $A = [];
  if ($w['dn'] > 0 && $w['top'] * 2 > $w['dn']) $A[] = '첫 화면 시험 1개(아래 제안) — 첫 화면에서 나가는 사람이 절반이 넘음';
  foreach ($w['camp'] as $c => $z) if ($z['v'] >= 5 && $z['q'] === 0) { $A[] = $c . ': ' . $z['v'] . '명이 왔지만 문의 0 → 그 링크가 닿는 첫 화면·첫 줄을 다시 봄'; break; }
  if ($qt !== null) $A[] = '메일·영상의 수량 예시를 사람들이 실제로 넣은 ' . $qt . '개에 맞춤';
  if ($ft !== null) $A[] = '문의서 \'' . ($FA[$ft] ?? $ft) . '\' 칸 설명을 짧게 하거나 선택으로 바꿀지 검토';
  if (count($A) < 3) $A[] = '숫자가 더 쌓일 때까지 한 가지만 바꾸고 기다림(자료 ' . $n . '일치)';
  $A = array_slice($A, 0, 3);
  $warn = $n < 7 ? '<p class="warn">자료 ' . $n . '일치 — 7일이 안 돼 방향을 정하기엔 이릅니다. 초안으로만 보세요.</p>' : '';
  // 첫 랜딩 실험 제안(총괄 12/2 가설). 한 가지만 바꾸고 7일 뒤 비교. 기준 숫자는 지금 7일.
  $base = $w['dn'] > 0 ? round($w['top'] * 100 / $w['dn']) : null;
  $q = http_build_query(['f' => 'decide', 'why' => '최근 ' . $n . '일 첫 화면에서 나간 비율 ' . ($base === null ? '자료 없음' : $base . '%') . ' · 가격 칸까지 내려온 비율 ' . $pc($w['deep'], $w['dn']) . ' (자료 ' . $n . '일치)',
    'hyp' => '첫 화면에서 장점(돌돌 말면 손바닥만 · 약 35g · 50개부터 그날 견적)이 바로 안 보인다', 'act' => '첫 화면 제목 아래에 장점 세 가지를 한 줄로(다른 것은 바꾸지 않음)',
    'metric' => 'top', 'dir' => 'down', 'target' => $base === null ? '기준 숫자 쌓인 뒤 정함' : max(0, $base - 10) . '% 이하', 'cmp' => date('Y-m-d', strtotime('+7 day'))]);
  return '<h2>이번 주 시사점 <span class="note">(자동 초안 · 어제까지 ' . $n . '일 · 월요일에 총괄이 확정)</span></h2>' . $warn
    . '<ol class="wk"><li>' . eco_h($L1) . '</li><li>' . eco_h($L2) . '</li><li>' . eco_h($L3) . '</li></ol>'
    . '<h2>다음 행동 3개 <span class="note">(초안)</span></h2><ol class="wk">' . implode('', array_map(fn($x) => '<li>' . eco_h($x) . '</li>', $A)) . '</ol>'
    . '<h2>첫 랜딩 실험 제안</h2><div class="xp"><p><b>가설</b> 첫 화면에서 장점(돌돌 말면 손바닥만 · 약 35g · 50개부터 그날 견적)이 바로 안 보인다.</p>'
    . '<p><b>바꿀 것(하나만)</b> 첫 화면 제목 아래에 장점 세 가지 한 줄. <b>기간</b> 7일. <b>볼 숫자</b> 첫 화면에서 나간 비율(주) · 가격 칸까지 내려온 비율(보조).</p>'
    . '<p><b>기준(지금 7일)</b> 나간 비율 ' . ($base === null ? '아직 없음' : $base . '%') . ' · 가격 칸 도달 ' . $pc($w['deep'], $w['dn']) . ' · 깊이를 남긴 사람 ' . $w['dn'] . '명. 사람이 30명 넘게 쌓인 뒤 바꿉니다.</p>'
    . '<p><a class="btn" href="?' . eco_h($q) . '#new">이 제안을 결정 기록에 옮기기</a> <span class="note">(옮긴 뒤 저장해야 기록됩니다. 화면은 이 결정 전에는 바꾸지 않습니다.)</span></p></div>'
    . '<style>.wk{background:#fff;border:1px solid var(--l);border-radius:10px;padding:12px 12px 12px 30px;margin:0}.wk li{margin:0 0 6px;line-height:1.55}.xp{background:#fff;border:1px solid var(--l);border-radius:10px;padding:12px}.xp p{margin:0 0 6px}a.btn{display:inline-block;background:var(--g);color:#fff;padding:6px 12px;border-radius:8px;text-decoration:none;font-weight:700}</style>';
}

// ---- 영상·게시 기록 ----
if ($f === 'posts') {
  $P = eco_read_json('posts'); uasort($P, fn($a, $b) => strcmp((string)$b['date'] . $b['at'], (string)$a['date'] . $a['at']));
  $e = (string)($_GET['e'] ?? ''); $x = $P[$e] ?? ['date' => date('Y-m-d'), 'ch' => '유튜브', 'kind' => '쇼츠·릴스', 'st' => '공개', 'ai' => '아니오'];
  $v = fn(string $k): string => eco_h((string)($x[$k] ?? ''));
  $op = fn(array $o, string $k): string => implode('', array_map(fn($s) => '<option' . ((string)($x[$k] ?? '') === $s ? ' selected' : '') . '>' . eco_h($s) . '</option>', $o));
  $form = '<form method="post" class="pf">' . hid() . '<input type="hidden" name="act" value="post_save"><input type="hidden" name="id" value="' . eco_h(isset($P[$e]) ? $e : '') . '">'
    . '<label>올린 날 <input type="date" name="date" value="' . $v('date') . '"></label><label>채널 <select name="ch">' . $op(POST_CH, 'ch') . '</select></label><label>종류 <select name="kind">' . $op(POST_KIND, 'kind') . '</select></label>'
    . '<label>상태 <select name="st">' . $op(POST_ST, 'st') . '</select></label><label class="w">제목 <input name="title" maxlength="120" required value="' . $v('title') . '" placeholder="예: 송년회 기념품, 올해도 고민 중?"></label>'
    . '<label class="w">주소(https) <input name="url" maxlength="300" value="' . $v('url') . '" placeholder="https://youtube.com/shorts/…"></label>'
    . '<label>utm_campaign <input name="camp" maxlength="40" value="' . $v('camp') . '" placeholder="예: daily1219" style="width:140px"></label>'
    . '<label>새 장면 <input type="number" name="news" min="0" max="99" value="' . (int)($x['news'] ?? 0) . '" style="width:80px"></label><label>전체 장면 <input type="number" name="cuts" min="0" max="99" value="' . (int)($x['cuts'] ?? 0) . '" style="width:80px"></label>'
    . '<label>AI 사용 표시 <select name="ai">' . $op(['예', '아니오'], 'ai') . '</select></label><label>올린 사람 <input name="who" maxlength="30" value="' . $v('who') . '" placeholder="예: 총괄" style="width:100px"></label>'
    . '<label class="w">메모 <input name="note" maxlength="200" value="' . $v('note') . '" placeholder="예: AI 배경 · 제품은 실제 사진"></label>'
    . '<div class="w acts"><button>' . (isset($P[$e]) ? '고쳐 저장' : '기록하기') . '</button>' . (isset($P[$e]) ? '<a class="pill sub" href="?f=posts">새로 쓰기</a>' : '') . '</div></form>';
  // 이번 달 요약
  $m = date('Y-m'); $PM = array_filter($P, fn($p) => substr((string)$p['date'], 0, 7) === $m && ($p['st'] ?? '') !== '내림');
  $byCh = []; $nw = 0; $ct = 0; $ai = 0; foreach ($PM as $p) { $byCh[$p['ch']] = ($byCh[$p['ch']] ?? 0) + 1; if ((int)$p['cuts'] > 0) { $nw += (int)$p['news']; $ct += (int)$p['cuts']; } if ($p['ai'] === '예') $ai++; }
  $chs = ''; foreach ($byCh as $c => $n) $chs .= '<span class="badge">' . eco_h($c) . ' ' . $n . '</span> ';
  $ratio = $ct > 0 ? (int)round($nw * 100 / $ct) : null;
  // 세 곳(유튜브·인스타·틱톡) 대조: 같은 편 = 같은 utm_campaign(없으면 같은 제목). 쇼츠·릴스·긴 영상만, 비공개·내림은 안 셈
  $EP = [];
  foreach ($PM as $p) {
    if (!in_array($p['ch'], POST_V3, true) || !in_array($p['kind'], ['쇼츠·릴스', '긴 영상'], true) || ($p['st'] ?? '') === '비공개') continue;
    $k = trim((string)$p['camp']) !== '' ? 'c:' . strtolower(trim((string)$p['camp'])) : 't:' . trim((string)$p['title']);
    $EP[$k]['t'] = $EP[$k]['t'] ?? (string)$p['title']; $EP[$k]['d'] = max($EP[$k]['d'] ?? '', (string)$p['date']); $EP[$k]['ch'][$p['ch']] = true;
  }
  uasort($EP, fn($a, $b) => strcmp($b['d'], $a['d']));
  $full = 0; $miss = '';
  foreach ($EP as $e3) { $no = array_values(array_diff(POST_V3, array_keys($e3['ch'])));
    if (!$no) { $full++; continue; }
    $miss .= '<tr><td class="dk">' . eco_h(substr($e3['d'], 5)) . '</td><td data-l="편">' . eco_h($e3['t']) . '</td><td data-l="빠진 곳" class="tdr"><b>' . eco_h(implode(' · ', $no)) . '</b></td></tr>'; }
  $nMiss = count($EP) - $full;
  $sum = '<div class="cards"><div class="card"><div class="note">이번 달 게시(' . eco_h($m) . ')</div><div class="v">' . count($PM) . '건</div><div class="note">' . ($chs ?: '아직 없음') . '</div></div>'
    . '<div class="card"><div class="note">새 장면 비율(영상)</div><div class="v' . ($ratio !== null && $ratio < 50 ? ' tdr' : '') . '">' . ($ratio === null ? '-' : $ratio . '%') . '</div><div class="note">새 ' . $nw . ' / 전체 ' . $ct . '컷 · 기준 절반 이상</div></div>'
    . '<div class="card"><div class="note">AI 사용 표시</div><div class="v">' . $ai . '건</div><div class="note">AI 그림·목소리를 쓴 편은 \'예\'</div></div>'
    . '<div class="card"><div class="note">세 곳(유튜브·인스타·틱톡) 다 올라간 편</div><div class="v">' . $full . '편</div><div class="note">영상 ' . count($EP) . '편 중</div></div>'
    . '<div class="card"><div class="note">빠진 편</div><div class="v' . ($nMiss > 0 ? ' tdr' : '') . '">' . $nMiss . '편</div><div class="note">' . ($nMiss > 0 ? '아래 \'빠진 곳\' 표' : '모두 세 곳에 있음') . '</div></div></div>'
    . ($miss !== '' ? '<h2 id="miss">빠진 편 <span class="note">(이번 달, 세 곳 중 없는 곳)</span></h2><div class="wrap lab"><table><tr><th>올린 날</th><th>편</th><th>빠진 곳</th></tr>' . $miss . '</table></div>' : '')
    . '<p class="note">세 곳 대조: 같은 편 = utm_campaign이 같은 기록(비어 있으면 제목이 같은 기록). 쇼츠·릴스·긴 영상만 세고, 비공개·내림은 뺍니다. 예약은 셉니다.</p>';
  // 목록(최근 60건)
  $rows = '';
  foreach (array_slice($P, 0, 60, true) as $id => $p) {
    [$rv, $rq] = post_reach((string)$p['camp'], (string)$p['date']); $low = (int)$p['cuts'] > 0 && (int)$p['news'] * 2 < (int)$p['cuts'];
    $rows .= '<tr><td class="dk">' . eco_h(substr((string)$p['date'], 5)) . ' <span class="badge">' . eco_h((string)$p['ch']) . '</span><div class="note">' . eco_h((string)$p['kind']) . ' · ' . eco_h((string)$p['st']) . ($p['who'] !== '' ? ' · ' . eco_h((string)$p['who']) : '') . '</div></td>'
      . '<td data-l="제목"><b>' . eco_h((string)$p['title']) . '</b>' . ($p['note'] !== '' ? '<div class="note">' . eco_h((string)$p['note']) . '</div>' : '') . '</td>'
      . '<td data-l="새 장면">' . ((int)$p['cuts'] > 0 ? '<span class="' . ($low ? 'tdr' : '') . '">새 ' . (int)$p['news'] . ' / 전체 ' . (int)$p['cuts'] . '</span>' : '-') . '<div class="note">AI ' . eco_h((string)$p['ai']) . '</div></td>'
      . '<td data-l="반응(utm)">' . ($rv === null ? '<span class="note">utm 없음</span>' : '방문 ' . $rv . '명 · 문의 ' . $rq . '건<div class="note">' . eco_h((string)$p['camp']) . '</div>') . '</td>'
      . '<td data-l=""><div class="acts">' . ($p['url'] !== '' ? '<a class="pill" href="' . eco_h((string)$p['url']) . '" target="_blank" rel="noopener noreferrer">열기</a>' : '') . '<a class="pill sub" href="?f=posts&e=' . eco_h(rawurlencode($id)) . '#new">고치기</a></div>'
      . '<details><summary class="note">지우기</summary><form method="post" class="inl">' . hid() . '<input type="hidden" name="act" value="post_del"><input type="hidden" name="id" value="' . eco_h($id) . '"><label class="note"><input type="checkbox" name="yes" value="1" required> 지우기 확인</label><button style="background:#9a3d10">지우기</button></form></details></td></tr>';
  }
  $css = '<style>.pf{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;background:#fff;border:1px solid var(--l);border-radius:12px;padding:16px;box-shadow:var(--sh)}.pf label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--m)}.pf .w{flex:1 1 100%}.pf .w input{width:100%}'
    . '@media(max-width:600px){.lab td[data-l]{display:block;padding:8px}.lab td[data-l]::before{content:attr(data-l);display:block;color:var(--m);font-size:12px;margin:0 0 4px}.lab td.dk{font-weight:700;border-bottom:1px solid var(--l)!important}}</style>';
  page('영상·게시 기록', $css . '<h1>에코레버 관리</h1>' . nav_tabs('posts') . $M . $sum
    . '<h2>기록 <span class="note">(' . count($P) . '건, 최근 60건)</span></h2><div class="wrap lab"><table><tr><th>올린 날·채널</th><th>제목</th><th>새 장면</th><th>반응(utm)</th><th></th></tr>'
    . ($rows ?: '<tr><td colspan="5">아직 없음 — 영상·글을 올리면 아래에 한 줄 적어 주세요.</td></tr>') . '</table></div>'
    . '<h2 id="new">' . (isset($P[$e]) ? '기록 고치기' : '새 기록') . '</h2>' . $form
    . '<p class="note">반응 = 그 utm_campaign 주소로 들어온 방문(사람, 올린 날부터 오늘까지)과 그 주소로 들어와 남긴 문의 수. 시험 문의·내부 점검·로봇은 뺍니다. 새 장면 = 처음 쓰는 장면(AI 그림·새 b-roll·새 실사); 절반 아래면 빨간 글씨. 비밀번호·개인정보는 적지 않습니다.</p>');
}

// ---- 결정 기록 ----
if ($f === 'decide') {
  $D = eco_read_json('decisions'); uasort($D, fn($a, $b) => strcmp((string)$b['date'] . $b['made'], (string)$a['date'] . $a['made']));
  $e = (string)($_GET['e'] ?? ''); $x = $D[$e] ?? []; $g = fn(string $k, string $d = ''): string => eco_h((string)($x[$k] ?? ($_GET[$k] ?? $d)));
  $today = date('Y-m-d'); $f1 = fn($v): string => $v === null ? '-' : rtrim(rtrim(number_format((float)$v, 2), '0'), '.');
  $mo = ''; foreach (DEC_METRIC as $k => $v) $mo .= '<option value="' . $k . '"' . (($x['metric'] ?? ($_GET['metric'] ?? 'uv')) === $k ? ' selected' : '') . '>' . $v . '</option>';
  $dir = (string)($x['dir'] ?? ($_GET['dir'] ?? 'up'));
  $form = '<form method="post" class="dec">' . hid() . '<input type="hidden" name="act" value="dec_save"><input type="hidden" name="id" value="' . eco_h($e) . '">'
    . '<label>정한 날 <input type="date" name="date" value="' . $g('date', $today) . '"></label>'
    . '<label class="w">근거 숫자 (무엇을 봤나) <textarea name="why" rows="2" maxlength="300" required placeholder="예: 최근 7일 첫 화면에서 나간 비율 55% (자료 7일치)">' . $g('why') . '</textarea></label>'
    . '<label class="w">가설 (왜 그런가, 한 줄) <input name="hyp" maxlength="300" value="' . $g('hyp') . '" placeholder="예: 첫 화면에서 장점(손바닥만·약 35g·50개부터)이 바로 안 보인다"></label>'
    . '<label class="w">결정 (한 가지만 바꿈) <input name="act_do" maxlength="300" required value="' . $g('act') . '" placeholder="예: 첫 화면 제목 아래에 장점 세 가지 한 줄"></label>'
    . '<label>볼 숫자 <select name="metric">' . $mo . '</select></label><label>캠페인(utm일 때) <input name="camp" maxlength="40" value="' . $g('camp') . '" placeholder="예: dm9" style="width:110px"></label>'
    . '<label>기대 <select name="dir"><option value="up"' . ($dir === 'up' ? ' selected' : '') . '>늘어남</option><option value="down"' . ($dir === 'down' ? ' selected' : '') . '>줄어듦</option></select></label>'
    . '<label>기대 숫자 <input name="target" maxlength="60" value="' . $g('target') . '" placeholder="예: 45% 아래" style="width:120px"></label>'
    . '<label>담당 <input name="owner" maxlength="30" value="' . $g('owner', '총괄') . '" style="width:90px"></label>'
    . '<label>결과 볼 날 <input type="date" name="cmp" value="' . $g('cmp', date('Y-m-d', strtotime('+14 day'))) . '"></label>'
    . '<button>' . ($e !== '' && isset($D[$e]) ? '고쳐 저장' : '결정 기록하기') . '</button>' . ($e !== '' ? ' <a href="?f=decide">새로 쓰기</a>' : '') . '</form>'
    . '<p class="note">한 번에 한 가지만 바꿉니다. 결과 볼 날(기본 2주 뒤)이 되면 \'오늘 할 일\'에 뜨고, 아래 표에 결정 전 7일과 결과 볼 날까지 7일의 숫자가 자동으로 나옵니다.</p>';
  $rows = '';
  foreach ($D as $id => $d) { [$b0, $a0, $an] = dec_compare($d); $due = (string)$d['cmp'] <= $today && (string)($d['verdict'] ?? '') === '';
    $auto = '-'; if ($b0 !== null && $a0 !== null) { $up = $a0 > $b0; $same = abs($a0 - $b0) < 0.01; $auto = $same ? '차이 없음' : ((($d['dir'] ?? 'up') === 'up') === $up ? '기대대로' : '반대로'); }
    $vo = ''; foreach (DEC_VERDICT as $v) $vo .= '<option' . ((string)($d['verdict'] ?? '') === $v ? ' selected' : '') . '>' . eco_h($v) . '</option>';
    $rows .= '<tr' . ($due ? ' class="due"' : '') . '><td class="dk">' . eco_h(substr((string)$d['date'], 5)) . ($due ? ' <span class="badge new">결과 볼 때</span>' : '') . '<br><span class="note">' . eco_h($id) . ' · ' . eco_h((string)($d['owner'] ?? '')) . '</span></td>'
      . '<td data-l="근거·가설·결정"><b>' . eco_h((string)$d['act']) . '</b><div class="note">근거: ' . eco_h((string)$d['why']) . (($d['hyp'] ?? '') !== '' ? '<br>가설: ' . eco_h((string)$d['hyp']) : '') . '</div></td>'
      . '<td data-l="볼 숫자">' . eco_h(DEC_METRIC[$d['metric']] ?? '') . (($d['camp'] ?? '') !== '' ? ' (' . eco_h((string)$d['camp']) . ')' : '') . '<div class="note">기대 ' . (($d['dir'] ?? 'up') === 'up' ? '늘어남' : '줄어듦') . (($d['target'] ?? '') !== '' ? ' · ' . eco_h((string)$d['target']) : '') . '</div></td>'
      . '<td data-l="전 → 후">' . $f1($b0) . ' → ' . $f1($a0) . '<div class="note">' . ($a0 === null ? '결과 볼 날 ' . substr((string)$d['cmp'], 5) : '후 ' . $an . '일치' . ($an < 7 ? ' (아직 7일 안 됨)' : '') . ' · 자동: ' . $auto) . '</div></td>'
      . '<td data-l="결과"><form method="post" class="inl">' . hid() . '<input type="hidden" name="act" value="dec_result"><input type="hidden" name="id" value="' . eco_h($id) . '">'
      . '<select name="verdict">' . $vo . '</select><input name="res" maxlength="300" value="' . eco_h((string)($d['res'] ?? '')) . '" placeholder="결과 한 줄"><button>저장</button></form>'
      . '<a class="note" href="?f=decide&e=' . eco_h(rawurlencode($id)) . '">고치기</a></td></tr>'; }
  $css = '<style>form.dec{display:flex;flex-wrap:wrap;gap:12px;background:#fff;border:1px solid var(--l);border-radius:10px;padding:12px}form.dec label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--m)}form.dec label.w{flex:1 1 100%}form.dec textarea,form.dec label.w input{width:100%}form.dec button{align-self:flex-end}'
    . 'tr.due td{background:#fff7ef}pre.dg{background:#fff;border:1px solid var(--l);border-radius:10px;padding:12px;white-space:pre-wrap;font-size:13px;margin:0 0 12px}@media(max-width:600px){.lab td[data-l]{display:block;padding:6px}.lab td[data-l]::before{content:attr(data-l);display:block;color:var(--m);font-size:12px;margin:0 0 6px}.lab td.dk{font-weight:700;border-bottom:1px solid var(--l)!important}}</style>';
  page('결정 기록', $css . '<h1>에코레버 관리</h1>' . nav_tabs('decide') . todo_box($S, $L) . $M
    . (isset($_GET['digest']) ? '<h2>아침 요약 메일 미리 보기</h2><pre class="dg">' . eco_h(dg_text()) . '</pre><p class="note">매일 07시 이후 첫 요청 때 knox@ 로 한 번 갑니다. 오늘 기록: ' . eco_h(dg_status() ?: '아직 안 보냄') . ' (실패하면 1시간 뒤 다시, 하루 최대 3번)</p>' : '<p class="note"><a href="?f=decide&digest=1">아침 요약 메일 미리 보기</a></p>')
    . week_box()
    . '<h2 id="new">' . ($e !== '' && isset($D[$e]) ? '결정 고치기' : '새 결정') . '</h2>' . $form
    . '<h2>결정 기록 <span class="note">(' . count($D) . '건)</span></h2><div class="wrap lab"><table><tr><th>날짜</th><th>근거·가설·결정</th><th>볼 숫자</th><th>전 → 후</th><th>결과</th></tr>'
    . ($rows ?: '<tr><td colspan="5">아직 없음 — 첫 결정을 위에 적어 주세요. (흐름 탭의 숫자를 근거로)</td></tr>') . '</table></div>'
    . '<p class="note">전 = 결정 전 7일, 후 = 결과 볼 날까지 마지막 7일(어제까지 끝난 날만). 비율 지표는 그 기간 사람 수로 나눈 값. \'자동\'은 기대 방향과 숫자 방향만 비교한 것이고, 결과 칸은 사람이 정합니다. 바꾼 기록은 접속 기록(audit)에 남습니다.</p>');
}

if ($f === 'ledger') {
  uasort($L, fn($a, $b) => strcmp((string)($b['made'] ?? ''), (string)($a['made'] ?? '')));
  if (isset($_GET['csv'])) {
    dl_begin('text/csv; charset=utf-8', 'ecolever-ledger-' . date('Ymd') . '.csv', true); $o = fopen('php://output', 'w');
    csv_put($o, ['번호', '작성일', '업체', '문의 번호', '단계', '색상', '수량', '단가', '공급가', '배송비', '부가세', '합계', '견적 보낸 날', '입금일', '출고일', '세금계산서', '메모']);
    foreach ($L as $id => $x) csv_put($o, [$id, $x['made'] ?? '', $x['company'] ?? '', $x['inq'] ?? '', $x['stage'] ?? '', $x['color'] ?? '', $x['qty'] ?? 0, $x['unit'] ?? 0, $x['supply'] ?? 0, $x['ship'] ?? 0, $x['vat'] ?? 0, $x['total'] ?? 0, $x['sentq'] ?? '', $x['paid'] ?? '', $x['shipped'] ?? '', !empty($x['tax']) ? '발행' : '', $x['note'] ?? '']);
    exit;
  }
  // 월 합계: 매출은 입금일 기준(입금된 것만), 견적은 작성일 기준
  $mon = [];
  foreach ($L as $x) {
    if (($x['stage'] ?? '') === '취소') continue;
    $mq = substr((string)($x['made'] ?? ''), 0, 7); if ($mq !== '') { $mon[$mq]['q'] = ($mon[$mq]['q'] ?? 0) + 1; $mon[$mq]['qa'] = ($mon[$mq]['qa'] ?? 0) + (int)($x['total'] ?? 0); }
    $mp = substr((string)($x['paid'] ?? ''), 0, 7); if ($mp !== '') { $mon[$mp]['n'] = ($mon[$mp]['n'] ?? 0) + 1; $mon[$mp]['s'] = ($mon[$mp]['s'] ?? 0) + (int)($x['supply'] ?? 0) + (int)($x['ship'] ?? 0); $mon[$mp]['v'] = ($mon[$mp]['v'] ?? 0) + (int)($x['vat'] ?? 0); }
  }
  krsort($mon);
  $mrows = ''; foreach ($mon as $m => $v) $mrows .= '<tr><td>' . eco_h($m) . '</td><td style="text-align:right">' . (int)($v['q'] ?? 0) . '건 · ' . number_format((int)($v['qa'] ?? 0)) . '원</td><td style="text-align:right">' . (int)($v['n'] ?? 0) . '건</td><td style="text-align:right"><b>' . number_format((int)($v['s'] ?? 0)) . '원</b></td><td style="text-align:right">' . number_format((int)($v['v'] ?? 0)) . '원</td></tr>';
  $edit = isset($_GET['e'], $L[$_GET['e']]) ? (string)$_GET['e'] : ''; $x = $edit !== '' ? $L[$edit] : ['made' => date('Y-m-d'), 'color' => '1칼라', 'stage' => '견적', 'inq' => eco_cut($_GET['inq'] ?? '', 24), 'company' => eco_cut($_GET['co'] ?? '', 80)];
  $co = ''; foreach (COLORS as $c) $co .= '<option value="' . eco_h($c) . '"' . (($x['color'] ?? '') === $c ? ' selected' : '') . '>' . eco_h($c) . '</option>';
  $sg = ''; foreach (['견적', '주문 확정', '취소'] as $s) $sg .= '<option' . (($x['stage'] ?? '') === $s ? ' selected' : '') . '>' . eco_h($s) . '</option>';
  $v = fn(string $k) => eco_h($x[$k] ?? '');
  $form = '<form method="post" class="inl" style="background:#fff;border:1px solid var(--l);border-radius:10px;padding:10px">' . hid() . '<input type="hidden" name="act" value="led_save"><input type="hidden" name="id" value="' . eco_h($edit) . '">'
    . '<label>작성일 <input type="date" name="made" value="' . $v('made') . '"></label><label>업체 <input name="company" value="' . $v('company') . '" required maxlength="80"></label><label>문의 번호 <input name="inq" value="' . $v('inq') . '" placeholder="Q…(선택)" maxlength="24" style="width:170px"></label>'
    . '<label>단계 <select name="stage">' . $sg . '</select></label><label>색상 <select name="color">' . $co . '</select></label><label>수량 <input type="number" name="qty" min="0" value="' . (int)($x['qty'] ?? 0) . '" style="width:100px"></label>'
    . '<label>단가 <input type="number" name="unit" min="0" value="' . (((int)($x['unit'] ?? 0)) ?: '') . '" placeholder="수량에 맞게" style="width:100px"></label><label>공급가 <input type="number" name="supply" min="0" value="' . (((int)($x['supply'] ?? 0)) ?: '') . '" placeholder="비우면 수량×단가" style="width:120px"></label>'
    . '<label>배송비 <input type="number" name="ship" min="0" value="' . (int)($x['ship'] ?? 0) . '" style="width:100px"></label><label>견적 보낸 날 <input type="date" name="sentq" value="' . $v('sentq') . '"></label><label>입금일 <input type="date" name="paid" value="' . $v('paid') . '"></label><label>출고일 <input type="date" name="shipped" value="' . $v('shipped') . '"></label>'
    . '<label><input type="checkbox" name="tax" value="1"' . (!empty($x['tax']) ? ' checked' : '') . '> 세금계산서 발행</label><label>메모 <input name="note" value="' . $v('note') . '" maxlength="200"></label>'
    . '<button>' . ($edit !== '' ? '고쳐 저장' : '장부에 넣기') . '</button>' . ($edit !== '' ? ' <a href="?f=ledger">새로 쓰기</a>' : '') . '</form><p class="note">주문마다 수량에 맞는 단가 입력(수량이 있으면 단가는 꼭 넣습니다). 공급가를 비우면 수량×단가. 부가세는 (공급가+배송비)의 10%로 계산합니다. 계좌번호는 여기에 적지 않습니다.</p>';
  $rows = '';
  foreach ($L as $id => $y) {
    $rows .= '<tr><td>' . eco_h($id) . '<br><span class="note">' . eco_h($y['made'] ?? '') . '</span></td><td><b>' . eco_h($y['company'] ?? '') . '</b>' . (($y['inq'] ?? '') !== '' ? '<br><span class="note">' . eco_h($y['inq']) . '</span>' : '') . '</td>'
      . '<td>' . eco_h($y['stage'] ?? '') . '</td><td>' . eco_h($y['color'] ?? '') . ' ' . number_format((int)($y['qty'] ?? 0)) . '개 × ' . number_format((int)($y['unit'] ?? 0)) . '</td>'
      . '<td style="text-align:right">' . number_format((int)($y['supply'] ?? 0) + (int)($y['ship'] ?? 0)) . '<br><span class="note">부가세 ' . number_format((int)($y['vat'] ?? 0)) . '</span></td><td style="text-align:right"><b>' . number_format((int)($y['total'] ?? 0)) . '</b></td>'
      . '<td class="note">견적 ' . ((string)($y['sentq'] ?? '') !== '' ? '보냄 ' . eco_h(substr((string)$y['sentq'], 5)) : (($y['stage'] ?? '') === '견적' ? '<b class="tdr">안 보냄</b>' : '-')) . '<br>입금 ' . eco_h(($y['paid'] ?? '') ?: '-') . '<br>출고 ' . eco_h(($y['shipped'] ?? '') ?: '-') . '<br>계산서 ' . (!empty($y['tax']) ? '발행' : '-') . '</td>'
      . '<td><a href="?f=ledger&e=' . eco_h(rawurlencode($id)) . '">고치기</a><form method="post" class="inl" style="margin-top:4px">' . hid() . '<input type="hidden" name="act" value="led_del"><input type="hidden" name="id" value="' . eco_h($id) . '"><label class="note"><input type="checkbox" name="yes" value="1" required> 지우기 확인</label><button style="background:#9a3d10">지우기</button></form></td></tr>';
  }
  // ---- 견적 후속(3일·7일) · 회신 장부 (총괄 12/19) ----
  $now = time(); $today = date('Y-m-d'); $FU = eco_read_json('quote-fu');
  $fuBtn = function (string $id, string $k, string $due, string $done) use ($today): string {
    $st = $done !== '' ? '<span class="up">했음 ' . eco_h(substr($done, 5)) . '</span>' : ($today >= $due ? '<b class="tdr">넘음 (' . eco_h(substr($due, 5)) . ')</b>' : '<span class="note">' . eco_h(substr($due, 5)) . ' 예정</span>');
    return $st . '<form method="post" class="inl" style="margin-top:4px">' . hid() . '<input type="hidden" name="act" value="fu_done"><input type="hidden" name="id" value="' . eco_h($id) . '"><input type="hidden" name="k" value="' . $k . '"><button class="sub">' . ($done !== '' ? '비우기' : '후속 했음') . '</button></form>'; };
  $fuRows = '';
  foreach ($L as $id => $y) { if (($y['stage'] ?? '') !== '견적' || (string)($y['sentq'] ?? '') === '' || (string)($y['paid'] ?? '') !== '') continue; $s = (string)$y['sentq']; $fu = (array)($FU[$id] ?? []);
    $fuRows .= '<tr><td class="dk"><b>' . eco_h($y['company'] ?? '') . '</b> <span class="note">' . eco_h($id) . '</span></td><td data-l="견적 보낸 날">' . eco_h($s) . ' <span class="note">(' . (int)floor(($now - strtotime($s)) / 86400) . '일 전)</span></td>'
      . '<td data-l="3일 후속">' . $fuBtn((string)$id, 'f3', date('Y-m-d', strtotime($s . ' +3 day')), (string)($fu['f3'] ?? '')) . '</td><td data-l="7일 후속">' . $fuBtn((string)$id, 'f7', date('Y-m-d', strtotime($s . ' +7 day')), (string)($fu['f7'] ?? '')) . '</td></tr>'; }
  $fuSec = '<h2 id="fu">견적 후속 (보낸 뒤 3일 · 7일)</h2><div class="wrap lab"><table><tr><th>업체</th><th>견적 보낸 날</th><th>3일 후속</th><th>7일 후속</th></tr>' . ($fuRows ?: '<tr><td colspan="4">후속할 견적이 없습니다(단계 \'견적\' + 견적 보낸 날 있음 + 입금 전인 것만 나옵니다).</td></tr>') . '</table></div>'
    . '<p class="note">견적 보낸 날을 장부에 적어야 여기에 나옵니다. 날이 지나도 후속 기록이 없으면 대시보드 \'처리할 일\'에 빨갛게 뜹니다. 주문 확정·입금·취소가 되면 빠집니다.</p>';
  $R = eco_read_json('dm-replies'); uasort($R, fn($a, $b) => strcmp((string)($b['at'] ?? ''), (string)($a['at'] ?? '')));
  $re = isset($_GET['r'], $R[$_GET['r']]) ? (string)$_GET['r'] : ''; $z = $re !== '' ? $R[$re] : ['kind' => '관심', 'ind' => '기타', 'at' => date('Y-m-d H:i')];
  $opt = fn(array $all, string $cur): string => implode('', array_map(fn($o) => '<option' . ($o === $cur ? ' selected' : '') . '>' . eco_h($o) . '</option>', $all));
  $repForm = '<form method="post" class="inl" style="background:#fff;border:1px solid var(--l);border-radius:10px;padding:10px">' . hid() . '<input type="hidden" name="act" value="rep_save"><input type="hidden" name="id" value="' . eco_h($re) . '">'
    . '<label>업체 <input name="co" value="' . eco_h($z['co'] ?? '') . '" required maxlength="80"></label><label>업종 <select name="ind">' . $opt(REP_IND, (string)($z['ind'] ?? '기타')) . '</select></label>'
    . '<label>DM 보낸 날 <input type="date" name="sent" value="' . eco_h($z['sent'] ?? '') . '"></label><label>회신 온 시각 <input type="datetime-local" name="at" value="' . eco_h(str_replace(' ', 'T', (string)($z['at'] ?? ''))) . '"></label>'
    . '<label>회신 종류 <select name="kind">' . $opt(REP_KIND, (string)($z['kind'] ?? '관심')) . '</select></label><label>우리가 답한 시각 <input type="datetime-local" name="ans" value="' . eco_h(str_replace(' ', 'T', (string)($z['ans'] ?? ''))) . '"></label>'
    . '<label>장부 번호 <input name="lid" value="' . eco_h($z['lid'] ?? '') . '" placeholder="L…(견적 했으면)" maxlength="24" style="width:170px"></label><label>메모(거절 사유는 그대로) <input name="note" value="' . eco_h($z['note'] ?? '') . '" maxlength="200"></label>'
    . '<button>' . ($re !== '' ? '고쳐 저장' : '회신 넣기') . '</button>' . ($re !== '' ? ' <a href="?f=ledger#rep">새로 쓰기</a>' : '') . '</form>';
  $repRows = ''; $byK = array_fill_keys(REP_KIND, 0); $byI = [];
  foreach ($R as $id => $r) { $byK[(string)($r['kind'] ?? '관심')] = ($byK[(string)($r['kind'] ?? '관심')] ?? 0) + 1; $byI[(string)($r['ind'] ?? '기타')] = ($byI[(string)($r['ind'] ?? '기타')] ?? 0) + 1;
    $t = strtotime((string)($r['at'] ?? '')) ?: $now; $ans = (string)($r['ans'] ?? '');
    if ($ans !== '') { $h = max(0, (int)round(((strtotime($ans) ?: $t) - $t) / 3600)); $st = '<span class="' . ($h <= 24 ? 'up' : 'tdr') . '">답함 ' . eco_h(substr($ans, 5)) . ' · ' . $h . '시간 만에</span>'; }
    else { $h = (int)floor(($now - $t) / 3600); $st = $h >= 24 ? '<b class="tdr">답 안 함 · ' . $h . '시간 지남</b>' : '<span class="note">답 대기 · ' . $h . '시간 지남(' . (24 - $h) . '시간 남음)</span>'; }
    $repRows .= '<tr><td class="dk"><b>' . eco_h($r['co'] ?? '') . '</b> <span class="note">' . eco_h($r['ind'] ?? '') . '</span></td><td data-l="종류"><span class="badge">' . eco_h($r['kind'] ?? '') . '</span></td>'
      . '<td data-l="DM 보낸 날">' . eco_h(($r['sent'] ?? '') ?: '-') . '</td><td data-l="회신 온 시각">' . eco_h($r['at'] ?? '') . '</td><td data-l="답">' . $st . '</td><td data-l="메모">' . eco_h($r['note'] ?? '') . (($r['lid'] ?? '') !== '' ? ' <a href="?f=ledger&e=' . eco_h(rawurlencode((string)$r['lid'])) . '">' . eco_h($r['lid']) . '</a>' : '') . '</td>'
      . '<td>' . ($ans === '' ? '<form method="post" class="inl">' . hid() . '<input type="hidden" name="act" value="rep_ans"><input type="hidden" name="id" value="' . eco_h($id) . '"><button>지금 답함</button></form> ' : '') . '<a href="?f=ledger&r=' . eco_h(rawurlencode((string)$id)) . '#rep">고치기</a>'
      . '<form method="post" class="inl" style="margin-top:4px">' . hid() . '<input type="hidden" name="act" value="rep_del"><input type="hidden" name="id" value="' . eco_h($id) . '"><label class="note"><input type="checkbox" name="yes" value="1" required> 지우기 확인</label><button style="background:#9a3d10">지우기</button></form></td></tr>'; }
  arsort($byI); $sum = '';
  foreach ($byK as $k => $n) $sum .= '<span class="badge">' . eco_h($k) . ' ' . $n . '</span> '; $sum .= '<span class="note">· 업종: </span>';
  foreach ($byI as $k => $n) $sum .= '<span class="badge">' . eco_h($k) . ' ' . $n . '</span> ';
  $repSec = '<h2 id="rep">회신 장부 (메일 DM에 온 답)</h2>' . $repForm . '<p>' . ($R ? $sum : '') . '</p><div class="wrap lab"><table><tr><th>업체 · 업종</th><th>종류</th><th>DM 보낸 날</th><th>회신 온 시각</th><th>우리 답</th><th>메모 · 장부</th><th></th></tr>' . ($repRows ?: '<tr><td colspan="7">아직 없음 — 메일로 온 답을 여기에 적으면 24시간 안 답을 셉니다.</td></tr>') . '</table></div>'
    . '<p class="note">처리 시간 기준(SLA): 회신 온 뒤 24시간 안에 답(거절도 고맙다는 한 줄로 닫음) · 견적 보낸 뒤 3일·7일 후속. 넘으면 대시보드 \'처리할 일\'에 빨강. 거절은 메모에 그 문장을 그대로 적어 두면 같은 반론이 쌓이는지 볼 수 있습니다.</p>';
  $tabsL = nav_tabs('ledger');
  $cssL = '<style>.up{color:#2f6b3d;font-weight:700}button.sub{background:#fff;color:var(--g);border:1px solid var(--g);padding:4px 10px;font-size:13px}'
    . '@media(max-width:600px){.lab td[data-l]{display:block;padding:6px}.lab td[data-l]::before{content:attr(data-l);display:block;color:var(--m);font-size:12px;margin:0 0 6px}.lab td.dk{font-weight:700;border-bottom:1px solid var(--l)!important}}</style>';
  page('장부', $cssL . '<h1>에코레버 관리</h1>' . $tabsL . $M . $fuSec . $repSec . '<h2>' . ($edit !== '' ? '장부 고치기' : '새 견적·주문') . '</h2>' . $form
    . '<h2>월 합계</h2><div class="wrap"><table><tr><th>월</th><th>견적(작성일 기준, 취소 제외)</th><th>입금 건수</th><th>매출 공급가(입금일 기준)</th><th>부가세</th></tr>' . ($mrows ?: '<tr><td colspan="5">아직 없음</td></tr>') . '</table></div>'
    . '<h2>장부 <a class="note" href="?f=ledger&csv=1">CSV 내려받기</a></h2><div class="wrap"><table><tr><th>번호</th><th>업체</th><th>단계</th><th>품목</th><th>공급가(배송 포함)</th><th>합계</th><th>입금·출고·계산서</th><th></th></tr>' . ($rows ?: '<tr><td colspan="8">아직 없음 — 첫 매출 기록이 여기에 남습니다.</td></tr>') . '</table></div>');
}

// ---- 메일 설정 ----
if ($f === 'mail') {
  $c = eco_mail_conf(); $smtp = $c['host'] !== '' && $c['user'] !== '' && $c['pass'] !== '';
  $mtabs = nav_tabs('mail');
  page('메일 설정', '<h1>에코레버 관리</h1>' . $mtabs . $M
    . '<p>새 문의가 들어오면 <b>' . eco_h(ECO_NOTIFY_TO) . '</b> 로 알림 메일을 보냅니다. 지금 방식: <b>' . ($smtp ? 'Google SMTP' : '서버 기본 메일(가비아) — Google 메일함에 도착하지 않을 수 있음') . '</b></p>'
    . '<p class="note">Google(Workspace)로 보내려면: 서버 smtp.gmail.com · 포트 465 · 계정 ' . eco_h(ECO_NOTIFY_TO) . ' · <b>앱 비밀번호 16자리</b>(Google 계정 → 보안 → 2단계 인증 → 앱 비밀번호). 평소 로그인 비밀번호는 넣지 마세요. 앱 비밀번호는 이 화면에만 넣고 채팅·메일에 붙여 넣지 마세요.</p>'
    . '<form method="post">' . hid() . '<input type="hidden" name="act" value="mail_save">'
    . '<p>SMTP 서버<br><input name="host" value="' . eco_h($c['host'] ?: 'smtp.gmail.com') . '" size="28"> 포트 <select name="port"><option' . ((int)$c['port'] !== 587 ? ' selected' : '') . '>465</option><option' . ((int)$c['port'] === 587 ? ' selected' : '') . '>587</option></select></p>'
    . '<p>계정 이메일<br><input name="user" type="email" value="' . eco_h($c['user'] ?: ECO_NOTIFY_TO) . '" size="32"></p>'
    . '<p>보내는 주소(비우면 계정 이메일)<br><input name="from" type="email" value="' . eco_h($c['from']) . '" size="32"></p>'
    . '<p>앱 비밀번호 ' . ($c['pass'] !== '' ? '<b>(저장되어 있음 — 바꿀 때만 입력)</b>' : '(없음)') . '<br><input name="pass" type="password" autocomplete="new-password" size="32"> <label class="note"><input type="checkbox" name="clearpass" value="1"> 지우기</label></p>'
    . '<button>저장</button></form>'
    . '<form method="post" style="margin-top:10px">' . hid() . '<input type="hidden" name="act" value="mail_test"><button>시험 메일 보내기</button></form>'
    . ($c['last'] !== '' ? '<p class="note">최근 시험: ' . eco_h($c['last']) . '</p>' : ''));
}

$R = eco_rows('inquiry');
$stOf = fn(array $r): string => (string)($S[$r['id'] ?? '']['st'] ?? '접수');

// ---- 견적 만들기(문의 줄의 [견적 만들기] → 공통 엔진 E-44). 값은 data/eco-quote-rates 에서만 읽고, 코드에 숫자 0 ----
if ($f === 'quote') {
  require_once __DIR__ . '/_deal_eco.php';
  $inq = eco_cut($_GET['inq'] ?? '', 24); $r0 = []; foreach ($R as $r) if ((string)($r['id'] ?? '') === $inq) $r0 = $r;
  $g = $_GET; if ($r0 && !isset($g['qty'])) { $g['qty'] = (string)(int)($r0['qty'] ?? 0); $g['color'] = strpos((string)($r0['lineup'] ?? ''), '2') !== false ? '2' : '1'; }
  $in = quote_in($g); $co = eco_cut($_GET['co'] ?? ($r0['company'] ?? ''), 80); $go = isset($_GET['qty']) || $r0;
  $sel = fn(string $k, array $o): string => implode('', array_map(fn($v, $l) => '<option value="' . eco_h((string)$v) . '"' . ((string)$in[$k] === (string)$v ? ' selected' : '') . '>' . eco_h($l) . '</option>', array_keys($o), $o));
  $packs = ['' => '없음']; foreach ((array)(eco_quote_rates()['pack'] ?? []) as $k => $_) $packs[(string)$k] = (string)$k;
  $form = '<form method="get" class="qf"><input type="hidden" name="f" value="quote"><input type="hidden" name="inq" value="' . eco_h($inq) . '">'
    . '<label>업체 <input name="co" maxlength="80" value="' . eco_h($co) . '" required></label><label>수량 <input type="number" name="qty" min="1" value="' . ((int)$in['qty'] ?: '') . '" required></label>'
    . '<label>가방 <select name="color">' . $sel('color', [1 => '1칼라', 2 => '2칼라']) . '</select></label><label>인쇄 면 <select name="sides">' . $sel('sides', [0 => '인쇄 없음', 1 => '한 면', 2 => '양면']) . '</select></label>'
    . '<label>인쇄 색 수 <select name="inks">' . $sel('inks', [0 => '0', 1 => '1도', 2 => '2도']) . '</select></label><label>납품지 수 <input type="number" name="places" min="1" value="' . (int)$in['places'] . '"></label>'
    . '<label>납품 묶음 <select name="pack">' . $sel('pack', $packs) . '</select></label><button>계산</button></form>';
  $out = '';
  if ($go) {
    $q = eco_deal_quote($in);
    if (!($q['ok'] ?? false)) $out = '<p class="warn">견적을 내지 않습니다: ' . eco_h((string)($q['err'] ?? '')) . '</p>';
    else {
      $rows = ''; foreach ($q['lines'] as $l) $rows .= '<tr><td>' . eco_h((string)$l[0]) . '</td><td data-l="수량" style="text-align:right">' . number_format((int)$l[1]) . '</td><td data-l="단가" style="text-align:right">' . number_format((int)$l[2]) . '</td><td data-l="금액" style="text-align:right">' . number_format((int)$l[3]) . '</td></tr>';
      $out = '<div class="wrap"><table><tr><th>품목</th><th>수량</th><th>단가</th><th>금액</th></tr>' . $rows
        . '<tr><td colspan="3">공급가</td><td style="text-align:right"><b>' . number_format((int)$q['supply']) . '</b></td></tr><tr><td colspan="3">부가세</td><td style="text-align:right">' . number_format((int)$q['vat']) . '</td></tr>'
        . '<tr><td colspan="3"><b>합계</b></td><td style="text-align:right"><b>' . number_format((int)$q['total']) . '원</b></td></tr></table></div>'
        . '<p class="note">' . eco_h((string)($q['note'] ?? '')) . ' · 유효 ' . eco_h((string)$q['until']) . '까지 · 엔진 ' . eco_h((string)$q['ver']) . ' · 지문 ' . eco_h(substr((string)$q['hash'], 0, 12)) . '</p>'
        . '<details class="more"><summary>계산 근거(관리 화면 전용, 밖으로 보내지 않음)</summary><ul>' . implode('', array_map(fn($b) => '<li>' . eco_h((string)$b) . '</li>', (array)$q['basis'])) . '</ul></details>'
        . '<form method="post" class="inl" style="margin-top:12px">' . hid() . '<input type="hidden" name="act" value="quote_save"><input type="hidden" name="inq" value="' . eco_h($inq) . '"><input type="hidden" name="company" value="' . eco_h($co) . '">'
        . implode('', array_map(fn($k) => '<input type="hidden" name="' . $k . '" value="' . eco_h((string)$in[$k]) . '">', array_keys($in))) . '<button>장부에 견적으로 넣기</button></form>';
    }
  }
  page('견적 만들기', '<style>.qf{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;background:#fff;border:1px solid var(--l);border-radius:12px;padding:16px;box-shadow:var(--sh);margin:0 0 16px}.qf label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--m)}.qf input[type=number]{width:110px}.more{background:#fff;border:1px solid var(--l);border-radius:12px;padding:12px 16px;margin:12px 0}.more summary{cursor:pointer;font-weight:700}</style>'
    . '<h1>에코레버 관리</h1>' . nav_tabs('quote') . $M
    . ($r0 ? '<p class="note">문의 ' . eco_h($inq) . ' · ' . eco_h((string)($r0['company'] ?? '')) . ' · ' . eco_h((string)($r0['lineup'] ?? '')) . ' ' . eco_h((string)($r0['qty'] ?? '')) . '개 · ' . eco_h((string)($r0['print'] ?? '')) . '</p>' : '<p class="note">문의함의 [견적 만들기]를 누르면 수량·가방이 채워집니다. 여기서 바로 써도 됩니다.</p>')
    . $form . $out . '<p class="note">계산은 공통 견적 엔진(E-44)이 합니다: 원가 하한 아래·줄 합계가 공급가와 다르면 견적을 내지 않습니다. 값 표는 서버의 비공개 파일에서만 읽습니다.</p>');
}

// ---- 비밀번호 바꾸기 ----
if ($f === 'pw') {
  $own = adm_pw(); $_SESSION['pwc_nonce'] = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
  page('비밀번호 바꾸기', '<style>.pwf{display:flex;flex-direction:column;gap:12px;max-width:420px;background:#fff;border:1px solid var(--l);border-radius:12px;padding:16px;box-shadow:var(--sh)}.pwf label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--m)}.pwf button{align-self:flex-start}</style>'
    . '<h1>에코레버 관리</h1>' . nav_tabs('pw') . $M
    . '<p>' . ($own ? '지금은 <b>에코레버 비밀번호</b>로 들어옵니다(마지막으로 바꾼 때 ' . eco_h(substr((string)($own['at'] ?? ''), 0, 16)) . ').' : '지금은 <b>지마당 관리 비밀번호</b>로 들어옵니다(두 곳이 같은 비밀번호). 여기서 바꾸면 그때부터 에코레버만 새 비밀번호를 쓰고, 지마당 비밀번호는 그대로입니다.') . '</p>'
    . '<form method="post" class="pwf" autocomplete="off">' . hid() . '<input type="hidden" name="act" value="pw_change">'
    . '<label>지금 비밀번호 <input type="password" name="cur" required autocomplete="current-password"></label>'
    . '<label>새 비밀번호 (12자 이상) <input type="password" name="n1" required minlength="12" autocomplete="new-password"></label>'
    . '<label>새 비밀번호 한 번 더 <input type="password" name="n2" required minlength="12" autocomplete="new-password"></label><button>바꾸기</button></form>'
    . '<p class="note">바꾸면 이 브라우저만 로그인이 남고, 다른 휴대폰·PC에 열려 있던 로그인은 모두 끊깁니다. 틀린 횟수는 로그인과 같은 규칙으로 셉니다(15분 5번이면 잠금). 비밀번호는 채팅·메일·메모에 적지 마세요.</p>');
}

// ---- CSV (문의함) ----
if ($f === 'inbox' && isset($_GET['csv'])) {
  dl_begin('text/csv; charset=utf-8', 'ecolever-inquiries-' . date('Ymd') . '.csv', true); $o = fopen('php://output', 'w');
  csv_put($o, ['번호', '접수 시각', '진행 단계', '메모', '회사·기관', '담당자', '연락처', '이메일', '라인업', '수량', '희망 납기', '용도', '문의하신 까닭', '로고 인쇄', '자료 요청', '문의내용', '유입']);
  foreach ($R as $r) { $s = $S[$r['id'] ?? ''] ?? [];
    csv_put($o, [$r['id'] ?? '', $r['at'] ?? '', $s['st'] ?? '접수', $s['note'] ?? '', $r['company'] ?? '', $r['name'] ?? '', $r['phone'] ?? '', $r['email'] ?? '', $r['lineup'] ?? '', $r['qty'] ?? '', $r['due'] ?? '', $r['use'] ?? '', $r['reason'] ?? '', $r['print'] ?? '', !empty($r['sample']) ? '예' : '', $r['msg'] ?? '', $r['src'] ?? '']); }
  exit;
}

$tabs = nav_tabs($f);
$H = '<h1>에코레버 관리</h1>' . $tabs . $M;

// ---- 대시보드(첫 화면, 12/19): 큰 숫자 4개 → 처리할 일 → 거래 흐름 → 30일 흐름 → 자세히(접어 둠) ----
if ($f === 'dash') {
  $Rx = array_values(array_filter($R, fn($r) => !inq_is_test($r)));                 // 시험·내부 문의 뺌
  $Lx = array_filter($L, fn($x) => ($x['stage'] ?? '') !== '취소' && !preg_match('/시험|테스트|test/iu', (string)($x['company'] ?? '')));
  $m0 = date('Y-m'); $m1 = date('Y-m', strtotime(date('Y-m-01') . ' -1 month')); $today = date('Y-m-d');
  $paidSum = function (string $m) use ($Lx): int { $s = 0; foreach ($Lx as $x) if (substr((string)($x['paid'] ?? ''), 0, 7) === $m) $s += (int)($x['supply'] ?? 0) + (int)($x['ship'] ?? 0); return $s; };
  $won = fn(int $v): string => number_format($v) . '원';
  $cmp = function (float $now, float $was, string $what) { if ($was <= 0) return ['', $now > 0 ? '지난달 ' . $what . ' 없음' : '지난달과 같음(0)'];
    $p = (int)round(($now - $was) * 100 / $was); return [$p >= 0 ? 'up' : 'dn', ($p >= 0 ? '▲ ' : '▼ ') . abs($p) . '% ' . $what . '보다']; };
  // ① 이번 달 매출(입금, 공급가)
  $s0 = $paidSum($m0); $s1 = $paidSum($m1); [$c1, $t1] = $cmp($s0, $s1, '지난달');
  // ② 진행 중 거래 = 견적·주문 확정 중 아직 입금 전(취소 제외). 비교는 이번 달 새로 만든 견적 금액 vs 지난달
  $open = 0; $openN = 0; $mk = [$m0 => 0, $m1 => 0];
  foreach ($Lx as $x) { if ((string)($x['paid'] ?? '') === '') { $open += (int)($x['total'] ?? 0); $openN++; } $mm = substr((string)($x['made'] ?? ''), 0, 7); if (isset($mk[$mm])) $mk[$mm] += (int)($x['total'] ?? 0); }
  [$c2, $t2] = $cmp($mk[$m0], $mk[$m1], '새 견적 금액 지난달');
  // ③ 오늘 방문(사람) vs 지난달 하루 평균
  $tv = (int)pv_day($today)['uv']; $lastDays = (int)date('t', strtotime($m1 . '-01')); $lv = 0; for ($i = 1; $i <= $lastDays; $i++) $lv += (int)pv_day($m1 . '-' . sprintf('%02d', $i))['uv'];
  [$c3, $t3] = $cmp($tv, $lv / max(1, $lastDays), '지난달 하루 평균');
  // ④ 처리할 일
  $TD = todo_items($S, $L); $todoN = array_sum(array_column($TD, 1));
  // 12/19 대표님: 숫자 4개를 누르면 그 숫자의 일별 표(방문 리포트 일별, 해당 칸 색칠)로 갑니다.
  $big = function (string $l, string $v, string $cls, string $sub, bool $red = false, string $m = ''): string {
    return '<a class="kpi" href="?f=visits&amp;v=day&amp;m=' . $m . '#now"><div class="kl">' . eco_h($l) . '</div><div class="kv' . ($red ? ' red' : '') . '">' . eco_h($v) . '</div><div class="ks ' . $cls . '">' . eco_h($sub) . '</div><div class="kgo">일별 표 보기 ›</div></a>'; };
  $kpi = '<div class="kpis">' . $big('이번 달 매출(입금)', $won($s0), $c1, $t1, false, 'o') . $big('진행 중 거래 금액', $won($open), $c2, $openN . '건 · ' . $t2, false, 'q')
    . $big('오늘 방문(사람)', $tv . '명', $c3, $t3, false, 'uv') . $big('처리할 일', $todoN . '건', $todoN > 0 ? 'dn' : '', $todoN > 0 ? '아래 버튼에서 바로 처리' : '밀린 일 없음', $todoN > 0, 'iq') . '</div>';
  // 처리할 일 버튼(0건은 숨김)
  $tl = ''; foreach ($TD as [$n, $c, $u, $b, $d]) if ($c > 0) $tl .= '<div class="ti"><span class="rd"></span><div class="tt">' . eco_h($n) . ' <b>' . $c . '건</b><div class="note">' . eco_h($d) . '</div></div><a class="pill" href="' . eco_h($u) . '">' . eco_h($b) . '</a></div>';
  $todoBox = '<section class="panel"><h2>처리할 일</h2>' . ($tl ?: '<p class="note">지금은 밀린 일이 없습니다.</p>') . '<p class="note">0건인 항목은 숨깁니다.</p>' . mail_note() . '</section>';
  // 거래 흐름(최근 90일): 문의 → 견적 → 계약 → 입금·제작·납품 → 연장
  $from = date('Y-m-d', strtotime('-89 day'));
  $q90 = array_filter($Rx, fn($r) => substr((string)($r['at'] ?? ''), 0, 10) >= $from);
  $L90 = array_filter($Lx, fn($x) => (string)($x['made'] ?? '') >= $from);
  $sumT = fn(array $a): int => array_sum(array_map(fn($x) => (int)($x['total'] ?? 0), $a));
  $qt = array_filter($L90, fn($x) => (string)($x['sentq'] ?? '') !== '' || in_array($x['stage'] ?? '', ['견적', '주문 확정'], true));
  $ct = array_filter($L90, fn($x) => ($x['stage'] ?? '') === '주문 확정');
  $pd = array_filter($ct, fn($x) => (string)($x['paid'] ?? '') !== ''); $dl = array_filter($pd, fn($x) => (string)($x['shipped'] ?? '') !== '');
  $byCo = []; foreach ($Lx as $x) if (($x['stage'] ?? '') === '주문 확정') $byCo[(string)($x['company'] ?? '')][] = $x;
  $rn = []; foreach ($byCo as $xs) if (count($xs) > 1) { usort($xs, fn($a, $b) => strcmp((string)$a['made'], (string)$b['made'])); foreach (array_slice($xs, 1) as $x) if ((string)$x['made'] >= $from) $rn[] = $x; }
  $FN = [['문의', count($q90), null, '건'], ['견적', count($qt), $sumT($qt), '건'], ['계약', count($ct), $sumT($ct), '건'], ['입금·제작·납품', count($pd), $sumT($pd), '건 · 납품 ' . count($dl)], ['연장(다시 주문)', count($rn), $sumT($rn), '건']];
  $drop = -1; $worst = 2.0; for ($i = 1; $i < count($FN); $i++) { $r = $FN[$i - 1][1] > 0 ? $FN[$i][1] / $FN[$i - 1][1] : 1.0; if ($FN[$i - 1][1] > 0 && $r < $worst) { $worst = $r; $drop = $i; } }
  $top = max(1, $FN[0][1]); $fl = '';
  foreach ($FN as $i => [$n, $c, $a, $u]) { $w = max(2, (int)round($c * 100 / $top)); $pc = $i > 0 && $FN[$i - 1][1] > 0 ? round($c * 100 / $FN[$i - 1][1]) . '%' : '';
    $fl .= '<div class="fr' . ($i === $drop ? ' drop' : '') . '"><div class="fn">' . eco_h($n) . '</div><div class="fb"><i style="width:' . $w . '%"></i></div><div class="fv"><b>' . $c . $u . '</b>'
      . '<span class="note">' . ($a !== null ? $won($a) : '금액 없음') . ($pc !== '' ? ' · 앞 단계의 ' . $pc . ($i === $drop ? ' ▼' : '') : '') . '</span></div></div>'; }
  $funnel = '<section class="panel"><h2>거래 흐름 · 최근 90일</h2>' . $fl . '<p class="note">빨간 줄 = 가장 많이 빠지는 단계' . ($drop > 0 ? '(' . $FN[$drop - 1][0] . ' → ' . $FN[$drop][0] . ')' : '') . '. 금액은 장부 합계(부가세 포함), 연장 = 같은 업체가 다시 주문한 것.</p></section>';
  // 30일 흐름(SVG 선 그래프 3개)
  $days = []; for ($i = 29; $i >= 0; $i--) $days[] = date('Y-m-d', strtotime("-$i day"));
  $V = []; $Q = array_fill_keys($days, 0); $SL = array_fill_keys($days, 0);
  foreach ($days as $d) $V[$d] = (int)pv_day($d)['uv'];
  foreach ($Rx as $r) { $k = substr((string)($r['at'] ?? ''), 0, 10); if (isset($Q[$k])) $Q[$k]++; }
  foreach ($Lx as $x) { $k = (string)($x['paid'] ?? ''); if (isset($SL[$k])) $SL[$k] += (int)($x['supply'] ?? 0) + (int)($x['ship'] ?? 0); }
  $spark = function (array $v, string $col): string { $mx = max(1, max($v)); $n = count($v) - 1; $p = [];
    foreach (array_values($v) as $i => $y) $p[] = round($i * 300 / max(1, $n), 1) . ',' . round(60 - $y * 54 / $mx, 1);
    return '<svg viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="30일 흐름"><polyline fill="none" stroke="' . $col . '" stroke-width="2" vector-effect="non-scaling-stroke" points="' . implode(' ', $p) . '"/></svg>'; };
  $tc = function (string $l, string $avg, string $tot, array $v, string $col, string $m) use ($spark): string { return '<div class="tr"><div class="kl">' . eco_h($l) . ' · 30일</div><div class="tv">' . eco_h($avg) . '</div><div class="note">' . eco_h($tot) . '</div>' . $spark($v, $col) . '<p class="tgo"><a class="pill" href="?f=visits&amp;v=day&amp;m=' . $m . '#now">일별·월별 표 보기</a></p></div>'; };
  $trend = '<div class="trends">' . $tc('방문', '하루 평균 ' . round(array_sum($V) / 30, 1) . '명', '합계 ' . array_sum($V) . '명', $V, '#2f5d3a', 'uv')
    . $tc('문의', '하루 평균 ' . round(array_sum($Q) / 30, 2) . '건', '합계 ' . array_sum($Q) . '건', $Q, '#b8892b', 'iq')
    . $tc('매출(입금)', '하루 평균 ' . $won((int)round(array_sum($SL) / 30)), '합계 ' . $won(array_sum($SL)), $SL, '#8a5a3c', 'o') . '</div>';
  // 자세히(접어 둠)
  $src = array_fill_keys(['메일·캠페인(utm)', '유튜브', '지마당 카드', '검색', '직접·기타'], 0); foreach ($Rx as $r) $src[inq_src($r)]++;
  $sl = ''; foreach ($src as $k => $v) $sl .= '<span class="badge">' . eco_h($k) . ' ' . $v . '</span> ';
  $recent = ''; foreach (array_slice($Rx, 0, 5) as $r) $recent .= '<div class="ri"><div><b>' . eco_h((string)($r['company'] ?? '')) . '</b> <span class="note">' . eco_h(substr((string)($r['at'] ?? ''), 0, 16)) . ' · ' . eco_h(($r['qty'] ?? '') !== '' ? number_format((int)$r['qty']) . '개' : '수량 없음') . ' · ' . eco_h((string)($S[$r['id'] ?? '']['st'] ?? '접수')) . '</span></div>'
    . '<a class="pill" href="?f=quote&inq=' . eco_h(rawurlencode((string)($r['id'] ?? ''))) . '">견적 만들기</a></div>';
  $more = '<details class="more"><summary>자세히 — 최근 문의 · 문의 출처 · 오늘 화면</summary><h3>최근 문의 5건</h3>' . ($recent ?: '<p class="note">아직 없음</p>')
    . '<h3>문의 출처(전체)</h3><p>' . $sl . '</p><p><a class="pill" href="?f=today">오늘(자세히) 화면</a> <a class="pill" href="?f=visits">방문 리포트</a> <a class="pill" href="?f=ledger">장부</a></p></details>';
  $css = '<style>.hd{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin:0 0 16px}.hd h2{margin:0;font-size:22px}'
    . '.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:0 0 16px}.kpi,.panel,.tr,.more{background:#fff;border:1px solid var(--l);border-radius:12px;padding:16px;box-shadow:var(--sh)}'
    . 'a.kpi{display:block;color:inherit;text-decoration:none}a.kpi:hover{border-color:var(--g)}.kgo{font-size:12px;color:var(--g);font-weight:700;margin-top:6px}.tgo{margin:8px 0 0}.kl{color:var(--m);font-size:13px}.kv{font-size:28px;font-weight:800;margin:4px 0;line-height:1.2;word-break:keep-all}.kv.red{color:var(--r)}.ks{font-size:13px;color:var(--m)}.ks.up{color:var(--g)}.ks.dn{color:var(--r)}'
    . '.two{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:0 0 16px}.panel h2{margin:0 0 12px;font-size:16px}.mnote{border-top:1px solid var(--l);padding-top:8px;margin:8px 0 0}.mnote a{color:var(--m)}'
    . '.ti{display:flex;align-items:center;gap:12px;border:1px solid var(--l);border-radius:8px;padding:12px;margin:0 0 8px}.ti .tt{flex:1;min-width:0}.rd{width:8px;height:8px;border-radius:4px;background:var(--r);flex:none}'
    . '.fr{display:grid;grid-template-columns:112px 1fr 220px;gap:12px;align-items:center;margin:0 0 12px}.fb{background:#e7ece6;border-radius:6px;height:24px;overflow:hidden}.fb i{display:block;height:100%;background:var(--g);border-radius:6px}'
    . '.fr.drop .fb i{background:var(--r)}.fr.drop .fn{color:var(--r);font-weight:700}.fv{text-align:right}.fv .note{display:block}'
    . '.trends{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:0 0 16px}.tv{font-size:20px;font-weight:800;margin:4px 0}.tr svg{display:block;width:100%;height:64px;margin-top:8px}'
    . '.more summary{cursor:pointer;font-weight:700}.ri{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--l)}'
    . '@media(max-width:1100px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.two{grid-template-columns:1fr}}'
    . '@media(max-width:600px){.kpis{gap:8px}.kpi{padding:12px}.kv{font-size:22px}.trends{grid-template-columns:1fr}.fr{grid-template-columns:88px 1fr;gap:8px}.fv{grid-column:1/-1;text-align:left;display:flex;gap:8px;align-items:baseline}.fv .note{display:inline}.ri{flex-wrap:wrap}}</style>';
  page('대시보드', $css . '<h1>에코레버 관리</h1>' . nav_tabs('dash') . $M
    . '<div class="hd"><h2>오늘</h2><span class="note">' . eco_h($today) . ' · 지난달과 비교</span></div>'
    . $kpi . '<div class="two">' . $todoBox . $funnel . '</div>' . $trend . $more
    . '<p class="note">숫자 출처: 장부(매출 = 입금일 기준 공급가, 진행 중 = 입금 전 견적·주문의 합계) · 문의서 · 방문 기록(사람 수). 내부 점검(?qa=1·관리 화면 로그인 브라우저)·검색 로봇·\'시험\' 문의와 장부는 뺍니다. 지금 ' . eco_h(date('H:i')) . ' 기준.</p>');
}

if ($f === 'today') {
  $cut = date('Y-m-d H:i:s', time() - 86400);
  $new24 = array_filter($R, fn($r) => ($r['at'] ?? '') >= $cut);
  $open = array_filter($R, fn($r) => $stOf($r) === '접수');
  $stale = array_filter($open, fn($r) => ($r['at'] ?? '') < $cut);            // 24시간 넘게 처리 안 한 문의
  $byStep = array_fill_keys(STEPS, 0); foreach ($R as $r) $byStep[$stOf($r)] = ($byStep[$stOf($r)] ?? 0) + 1;
  $src = array_fill_keys(['메일·캠페인(utm)', '유튜브', '지마당 카드', '검색', '직접·기타'], 0); foreach ($R as $r) $src[inq_src($r)]++;
  $card = fn(string $l, string $v, string $s = ''): string => '<div class="card"><div class="note">' . eco_h($l) . '</div><div class="v">' . eco_h($v) . '</div>' . ($s !== '' ? '<div class="note">' . eco_h($s) . '</div>' : '') . '</div>';
  $list = ''; foreach (array_slice($open, 0, 10) as $r) $list .= '<tr><td><a href="?f=inbox#' . eco_h(rawurlencode((string)$r['id'])) . '">' . eco_h($r['id']) . '</a> <span class="note">' . eco_h(substr((string)$r['at'], 0, 16)) . '</span>' . (($r['at'] ?? '') < $cut ? ' <span class="badge new">24시간 넘음</span>' : '') . '</td><td>' . eco_h($r['company'] ?? '') . ' · ' . eco_h($r['name'] ?? '') . '</td><td>' . eco_h(($r['qty'] ?? '') !== '' ? number_format((int)$r['qty']) . '개' : '-') . '</td></tr>';
  $sl = ''; foreach ($src as $k => $v) $sl .= $card($k, $v . '건');
  $steps = ''; foreach ($byStep as $k => $v) $steps .= '<span class="badge">' . eco_h($k) . ' ' . (int)$v . '</span> ';
  $deal = '첫 거래 진행: 이메일 ' . number_format((int)$DM['sent']) . ' / 양식 ' . (int)$DM['form'] . ' · 답장 ' . (int)$DM['reply'] . ' / 견적 ' . (int)$DM['quote'] . ' / 주문 ' . (int)$DM['order'];
  page('오늘', $H . todo_box($S, $L)
    . '<div class="deal">' . eco_h($deal) . '<div class="note" style="font-weight:400">' . ($DM['at'] !== '' ? '숫자 고친 때 ' . eco_h($DM['at']) : '아래 「이메일 DM 숫자」에서 입력') . '</div></div>'
    . ($stale ? '<div class="warn">⚠ 24시간 넘게 처리하지 않은 문의가 <b>' . count($stale) . '건</b> 있습니다. <a href="?f=inbox&st=접수">문의함에서 보기</a></div>' : '')
    . (function () use ($L, $card) { $m = date('Y-m'); $q = 0; $qa = 0; $n = 0; $sa = 0; foreach ($L as $x) { if (($x['stage'] ?? '') === '취소') continue; if (substr((string)($x['made'] ?? ''), 0, 7) === $m) { $q++; $qa += (int)($x['total'] ?? 0); } if (substr((string)($x['paid'] ?? ''), 0, 7) === $m) { $n++; $sa += (int)($x['supply'] ?? 0) + (int)($x['ship'] ?? 0); } }
      return '<h2>이번 달 장부 (' . eco_h($m) . ')</h2><div class="cards">' . $card('견적', $q . '건', number_format($qa) . '원(부가세 포함)') . $card('입금된 매출', number_format($sa) . '원', $n . '건 · 공급가 기준') . '</div><p class="note"><a href="?f=ledger">장부 자세히</a></p>'; })()
    . '<div class="cards">' . $card('새 문의 (24시간)', count($new24) . '건') . $card('미처리 (접수 단계)', count($open) . '건') . $card('전체 문의', count($R) . '건') . '</div>'
    . '<p>' . $steps . '</p>'
    . '<h2>문의 출처</h2><div class="cards">' . $sl . '</div><p class="note">메일 utm·유튜브·지마당 카드는 주소의 utm이나 들어온 사이트로 나눕니다. 리퍼러가 없으면 직접·기타입니다.</p>'
    . '<h2>미처리 문의</h2><div class="wrap"><table><tr><th>번호</th><th>회사 · 담당자</th><th>수량</th></tr>' . ($list ?: '<tr><td colspan="3">없음</td></tr>') . '</table></div>'
    . '<h2>이메일 DM 숫자</h2><p class="note">메일은 knox@ 계정에서 보내므로 이 숫자는 손으로 고칩니다(누적).</p><form method="post" class="inl">' . hid() . '<input type="hidden" name="act" value="dm">'
    . '<label>이메일 <input name="sent" type="number" min="0" value="' . (int)$DM['sent'] . '" style="width:90px"></label><label>양식 <input name="form" type="number" min="0" value="' . (int)$DM['form'] . '" style="width:70px"></label><label>답장 <input name="reply" type="number" min="0" value="' . (int)$DM['reply'] . '" style="width:70px"></label>'
    . '<label>견적 <input name="quote" type="number" min="0" value="' . (int)$DM['quote'] . '" style="width:70px"></label><label>주문 <input name="order" type="number" min="0" value="' . (int)$DM['order'] . '" style="width:70px"></label><button>저장</button></form>'
    . (function () use ($card) { $y = pv_day(date('Y-m-d', strtotime('-1 day'))); $t = pv_day(date('Y-m-d')); $TT = pv_total(); $s7 = pv_sum(7);
      return '<h2>방문자</h2><div class="cards">'
        . $card('오늘 지금까지', (int)$t['uv'] . '명', '신규 ' . (int)$t['nv'] . ' · 재방문 ' . max(0, (int)$t['uv'] - (int)$t['nv']) . ' · 페이지 ' . (int)$t['pv'])
        . $card('어제 외부 방문자', (int)$y['uv'] . '명', '신규 ' . (int)$y['nv'] . ' · 재방문 ' . max(0, (int)$y['uv'] - (int)$y['nv']) . ' · 페이지 ' . (int)$y['pv'])
        . $card('최근 7일', (int)$s7['uv'] . '명', '신규 ' . (int)$s7['nv'] . ' · 재방문 ' . max(0, (int)$s7['uv'] - (int)$s7['nv']))
        . $card('누적 방문자', number_format($TT['uv']) . '명', '신규 ' . number_format($TT['nv']) . ' · ' . ($TT['from'] !== '' ? $TT['from'] . '부터' : '기록 없음')) . '</div>'
        . '<div class="wrap"><table><tr><th></th><th>접속 형태(기기)</th><th>들어온 경로</th></tr>'
        . '<tr><td>오늘</td><td>' . eco_h(pv_dvline($t['dv'])) . '</td><td>' . eco_h(pv_scline($t['sc'])) . '</td></tr>'
        . '<tr><td>어제</td><td>' . eco_h(pv_dvline($y['dv'])) . '</td><td>' . eco_h(pv_scline($y['sc'])) . '</td></tr>'
        . '<tr><td>7일</td><td>' . eco_h(pv_dvline($s7['dv'])) . '</td><td>' . eco_h(pv_scline($s7['sc'])) . '</td></tr></table></div>'
        . '<p class="note">내부 점검(?qa=1 브라우저)·검색 로봇 제외. 신규 = 이 기기로 처음 온 사람. <a href="?f=visits">방문 리포트 자세히</a></p>'; })());
}


// ---- 문의함 ----
eco_write_json('admin-seen', ['inbox' => date('Y-m-d H:i:s')] + eco_read_json('admin-seen'));   // 여기서 연 뒤 들어온 문의만 '확인 안 한 문의'로 셈
$q = eco_cut($_GET['q'] ?? '', 40); $only = in_array($_GET['st'] ?? '', STEPS, true) ? (string)$_GET['st'] : '';
$rows = '';
foreach ($R as $r) {
  $id = (string)($r['id'] ?? ''); $cur = $S[$id] ?? ['st' => '접수', 'note' => '', 'log' => []];
  if ($only !== '' && ($cur['st'] ?? '접수') !== $only) continue;
  if ($q !== '' && stripos(($r['company'] ?? '') . ' ' . ($r['name'] ?? '') . ' ' . ($r['email'] ?? '') . ' ' . ($r['phone'] ?? ''), $q) === false) continue;
  $info = '<b>' . eco_h($r['company'] ?? '') . '</b> · ' . eco_h($r['name'] ?? '') . '<br>' . eco_h($r['phone'] ?? '') . ($r['email'] ?? '' ? ' · ' . eco_h($r['email']) : '')
    . '<br><span class="note">' . eco_h(trim(($r['lineup'] ?? '') . ' ' . (($r['qty'] ?? '') !== '' ? number_format((int)$r['qty']) . '개' : '') . ' ' . ($r['print'] ?? '') . (($r['due'] ?? '') !== '' ? ' · 희망 ' . $r['due'] : '') . (($r['use'] ?? '') !== '' ? ' · 용도 ' . $r['use'] : '') . (($r['reason'] ?? '') !== '' ? ' · 까닭 ' . $r['reason'] : '') .(!empty($r['sample']) ? ' · 자료 요청' : '') . (($r['src'] ?? '') !== '' ? ' · 유입 ' . $r['src'] : ''))) . '</span>'
    . (($r['msg'] ?? '') !== '' ? '<br>' . nl2br(eco_h($r['msg'])) : '');
  $opts = ''; foreach (STEPS as $s) $opts .= '<option' . (($cur['st'] ?? '접수') === $s ? ' selected' : '') . '>' . eco_h($s) . '</option>';
  $log = ''; foreach (array_reverse((array)($cur['log'] ?? [])) as $l) $log .= eco_h(($l['at'] ?? '') . ' ' . ($l['st'] ?? '') . (($l['note'] ?? '') !== '' ? ' — ' . $l['note'] : '')) . '<br>';
  $rows .= '<tr id="' . eco_h($id) . '"><td>' . eco_h($id) . '<br><span class="note">' . eco_h(substr((string)($r['at'] ?? ''), 0, 16)) . '</span>' . (($cur['st'] ?? '접수') === '접수' ? '<br><span class="badge new">미처리</span>' : '') . '</td><td>' . $info . '</td>'
    . '<td><form method="post" class="inl">' . hid() . '<input type="hidden" name="act" value="stage"><input type="hidden" name="id" value="' . eco_h($id) . '"><select name="st">' . $opts . '</select>'
    . '<input name="note" value="' . eco_h($cur['note'] ?? '') . '" placeholder="메모 (예: 견적서 ECO-20261127-01 보냄)" maxlength="300"><button>저장</button></form>'
    . ($log !== '' ? '<details><summary class="note">기록</summary><div class="note">' . $log . '</div></details>' : '')
    . '<div class="acts"><a class="pill" href="?f=quote&inq=' . eco_h(rawurlencode($id)) . '">견적 만들기</a><a class="pill sub" href="?f=ledger&inq=' . eco_h(rawurlencode($id)) . '&co=' . eco_h(rawurlencode((string)($r['company'] ?? ''))) . '">장부에 직접 쓰기</a></div>'
    . '<details><summary class="note">지우기</summary><form method="post" class="inl">' . hid() . '<input type="hidden" name="act" value="inq_del"><input type="hidden" name="id" value="' . eco_h($id) . '"><label class="note"><input type="checkbox" name="yes" value="1" required> 이 문의를 지웁니다(되돌릴 수 없음)</label><button style="background:#9a3d10">지우기</button></form></details></td></tr>';
}
$filt = '<form method="get" class="inl"><input type="hidden" name="f" value="inbox"><input name="q" value="' . eco_h($q) . '" placeholder="회사·담당자·연락처 검색"><select name="st"><option value="">모든 단계</option>';
foreach (STEPS as $s) $filt .= '<option' . ($only === $s ? ' selected' : '') . '>' . eco_h($s) . '</option>';
$filt .= '</select><button>찾기</button> <a class="pill sub" href="?f=inbox&csv=1">CSV 내려받기</a></form>';
page('문의함', $H . $filt . '<p class="note">' . count($R) . '건 · 개인정보: 처리 완료(종료 단계) 후 1년이 지나면 자동으로 지웁니다' . (($w = count(inq_purge_due($S, time() + PURGE_WARN * 86400, PURGE_DAYS))) ? ' · <b class="tdr">7일 안에 지울 문의 ' . $w . '건</b>' : '') . '. 단계: ' . eco_h(implode(' → ', STEPS)) . '</p>'
  . '<div class="wrap"><table><tr><th style="width:140px">번호</th><th>문의</th><th style="width:330px">진행 단계 · 메모</th></tr>' . ($rows ?: '<tr><td colspan="3">해당하는 문의가 없습니다.</td></tr>') . '</table></div>');
