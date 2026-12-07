<?php
// 아침 요약 메일(총괄 12/3): 매일 07시 이후 첫 요청(방문 집계 pv.php 또는 관리 화면) 때 하루 한 번만 knox@ 로 보냅니다.
// cron 이 없어 잠금 파일(data/digest-YYYYMMDD.php)로 하루 한 번을 지킵니다. 첨부 없이 숫자만 본문에 글로 넣습니다.
// 비밀번호·문의자 연락처 같은 개인정보는 넣지 않습니다(회사 이름도 넣지 않음).
declare(strict_types=1);

const ECO_DIGEST_HOUR = 7;

function dg_day(string $d): array {
  static $cache = [];
  $m = substr($d, 0, 7);
  if (!isset($cache[$m])) $cache[$m] = eco_read_json('pv-' . $m);
  return ($cache[$m][$d] ?? []) + ['uv' => 0, 'nv' => 0, 'ev' => [], 'u' => [], 'sig' => []];
}

// 어제까지 n일 묶음 숫자
function dg_range(int $n): array {
  $o = ['days' => 0, 'uv' => 0, 'nv' => 0, 'ck' => 0, 'tel' => 0, 'mail' => 0, 'iq' => 0, 'dn' => 0, 'top' => 0, 'deep' => 0, 'camp' => []];
  $IQ = []; $IQC = [];
  foreach (eco_rows('inquiry') as $r) { $k = substr((string)($r['at'] ?? ''), 0, 10); if ($k === '') continue; $IQ[$k] = ($IQ[$k] ?? 0) + 1;
    $u = strtolower((string)($r['src'] ?? '')); if ($u !== '') { $c = (string)substr((string)strrchr('/' . $u, '/'), 1); $IQC[$k][$c] = ($IQC[$k][$c] ?? 0) + 1; } }
  for ($i = $n; $i >= 1; $i--) {
    $k = date('Y-m-d', strtotime("-$i day")); $x = dg_day($k);
    if ((int)$x['uv'] > 0 || !empty($x['sig'])) $o['days']++;
    $o['uv'] += (int)$x['uv']; $o['nv'] += (int)$x['nv'];
    $o['ck'] += (int)($x['ev']['calc'] ?? 0) + (int)($x['ev']['pdf'] ?? 0); $o['tel'] += (int)($x['ev']['tel'] ?? 0); $o['mail'] += (int)($x['ev']['mail'] ?? 0); $o['iq'] += (int)($IQ[$k] ?? 0);
    $g = (array)$x['sig']; $dp = (array)($g['dp'] ?? []); $o['dn'] += (int)($g['dn'] ?? 0); $o['top'] += (int)($dp['top'] ?? 0);
    foreach (['price', 'fabric', 'why', 'see', 'trust', 'custom', 'videos', 'faq', 'inquiry'] as $z) $o['deep'] += (int)($dp[$z] ?? 0);
    foreach ((array)$x['u'] as $u => $v) { $c = (string)substr((string)strrchr('/' . $u, '/'), 1); if ($c === '') continue;
      $o['camp'][$c] = ($o['camp'][$c] ?? ['v' => 0, 'q' => 0]); $o['camp'][$c]['v'] += (int)$v; }
    foreach ((array)($IQC[$k] ?? []) as $c => $v) { $o['camp'][$c] = ($o['camp'][$c] ?? ['v' => 0, 'q' => 0]); $o['camp'][$c]['q'] += (int)$v; }
  }
  uasort($o['camp'], fn($a, $b) => $b['v'] <=> $a['v']);
  return $o;
}

// 원자료(세그먼트 1단계, 12/7) 하루치: 사람 줄 수 · 쪽 열림 · 세션 수 · 봇 · 직원 · 내부. 한 줄씩 읽고 줄 앞 날짜만 봄(개인정보 없음).
// 옛 줄(#139 첫 판: 세션 칸 s, 제외 이름 qa)도 같이 셈.
function dg_events(string $d): array {
  $o = ['rows' => 0, 'view' => 0, 'sess' => 0, 'bot' => 0, 'staff' => 0, 'inside' => 0, 'on' => false]; $S = [];
  $f = eco_dir() . '/events-' . substr($d, 0, 7) . '.jsonl.php';
  if (is_file($f) && ($h = @fopen($f, 'r'))) { $o['on'] = true;
    while (($l = fgets($h)) !== false) { if ($l === '' || $l[0] !== '{' || substr($l, 6, 10) !== $d) continue; $o['rows']++;
      $r = json_decode($l, true); if (!is_array($r)) continue; if (($r['ev'] ?? '') === 'view') $o['view']++;
      $S[(string)($r['v'] ?? '') . '|' . (string)($r['sn'] ?? $r['s'] ?? '')] = 1; }
    fclose($h); }
  $o['sess'] = count($S);
  $x = eco_read_json('evx-' . substr($d, 0, 7));
  foreach ((array)($x[$d] ?? []) as $k => $n) { $k = $k === 'qa' ? 'inside' : (string)$k; if (isset($o[$k])) $o[$k] += (int)$n; }
  return $o;
}

function dg_text(): string {
  $y = dg_range(1); $w = dg_range(7); $pc = fn(int $a, int $b): string => $b > 0 ? round($a * 100 / $b) . '%' : '-';
  $today = date('Y-m-d'); $due = [];
  foreach (eco_read_json('decisions') as $id => $d) if ((string)($d['cmp'] ?? '9999') <= $today && (string)($d['verdict'] ?? '') === '') $due[] = '  - ' . $id . ' (' . substr((string)($d['cmp'] ?? ''), 5) . ') ' . eco_cut($d['act'] ?? '', 60);
  $L = [];
  $L[] = '에코레버 아침 요약 · ' . date('Y-m-d', strtotime('-1 day')) . ' (' . ['일', '월', '화', '수', '목', '금', '토'][(int)date('w', strtotime('-1 day'))] . ')' . ' 기준 (내부 점검·검색 로봇 제외)';
  $L[] = '';
  $L[] = '[방문]';
  $L[] = '  어제 ' . $y['uv'] . '명 (신규 ' . $y['nv'] . ') · 최근 7일 ' . $w['uv'] . '명 (하루 평균 ' . round($w['uv'] / 7, 1) . ')';
  $e = dg_events(date('Y-m-d', strtotime('-1 day')));
  $L[] = $e['on'] ? '  원자료(세그먼트) 어제 사람 ' . $e['rows'] . '줄 (쪽 열림 ' . $e['view'] . ' · 세션 ' . $e['sess'] . ') · 뺀 쪽 열림: 봇 ' . $e['bot'] . ' · 직원 ' . $e['staff'] . ' · 내부 ' . $e['inside']
    : '  원자료(세그먼트): 이번 달 파일 아직 없음';
  $L[] = '';
  $L[] = '[첫 화면 · 7일]';
  $L[] = $w['dn'] > 0 ? '  첫 화면에서 나간 비율 ' . $pc($w['top'], $w['dn']) . ' (' . $w['top'] . '/' . $w['dn'] . '명) · 가격 칸까지 내려온 비율 ' . $pc($w['deep'], $w['dn']) . ' (' . $w['deep'] . '/' . $w['dn'] . '명)' : '  아직 자료 없음';
  $L[] = '';
  $L[] = '[행동]';
  $L[] = '  가격 확인(계산기·가격표 PDF) 어제 ' . $y['ck'] . ' · 7일 ' . $w['ck'] . ' (방문의 ' . $pc($w['ck'], $w['uv']) . ')';
  $L[] = '  문의서 어제 ' . $y['iq'] . ' · 7일 ' . $w['iq'] . ' / 전화 버튼 어제 ' . $y['tel'] . ' · 7일 ' . $w['tel'] . ' / 메일 버튼 어제 ' . $y['mail'] . ' · 7일 ' . $w['mail'];
  $L[] = '';
  $L[] = '[캠페인별 방문 · 7일 (utm, 많은 순)]';
  if (!$w['camp']) $L[] = '  utm 주소로 온 방문 없음';
  foreach (array_slice($w['camp'], 0, 12, true) as $c => $z) $L[] = '  ' . $c . ': 방문 ' . $z['v'] . ' · 문의 ' . $z['q'];
  if ($w['camp'] && !isset($w['camp']['dm9'])) $L[] = '  (dm9: 아직 0)';
  $L[] = '';
  $L[] = '[결과 볼 결정] ' . count($due) . '건';
  foreach ($due as $x) $L[] = $x;
  $L[] = '';
  $L[] = '자료 ' . $w['days'] . '일치' . ($w['days'] < 7 ? ' — 7일이 안 돼 방향을 정하기엔 이릅니다.' : '') . ' 자세히: https://www.ecolever.co.kr/api/admin.php?f=decide';
  $L[] = '이 메일은 서버가 매일 07시 이후 한 번 자동으로 보냅니다. 개인정보는 넣지 않습니다.';
  return implode("\n", $L);
}

// 오늘 보낸 기록(관리 화면 미리 보기에 씀): '' = 아직, 아니면 마지막 줄
function dg_status(): string {
  $f = eco_dir() . '/digest-' . date('Ymd') . '.php'; if (!is_file($f)) return '';
  $l = array_values(array_filter(explode("\n", (string)file_get_contents($f)), fn($x) => $x !== '' && strncmp($x, '<?php', 5) !== 0));
  return $l ? (string)end($l) : '';
}
// 하루 한 번: 07시 전이면 안 보냄. 잠금 파일을 먼저 잡고 적은 뒤 보냄(동시에 두 번 보내지 않게).
// 보내기가 실패했으면 1시간 뒤 다시(하루 최대 3번). 성공(result ok)한 날은 다시 보내지 않음.
function eco_digest_maybe(): void {
  if ((int)date('G') < ECO_DIGEST_HOUR) return;
  $f = eco_dir() . '/digest-' . date('Ymd') . '.php';
  $done = function (string $b) use ($f): bool { if ($b === '') return false; clearstatcache(true, $f);
    return strpos($b, 'result ok ') !== false || substr_count($b, 'sending ') >= 3 || filemtime($f) > time() - 3600; };
  if (is_file($f) && $done((string)@file_get_contents($f))) return;
  $fh = @fopen($f, 'c+'); if (!$fh) return;
  if (!flock($fh, LOCK_EX | LOCK_NB)) { fclose($fh); return; }
  rewind($fh); if ($done((string)stream_get_contents($fh))) { flock($fh, LOCK_UN); fclose($fh); return; }   // 잠근 뒤에는 같은 핸들로 읽음
  fseek($fh, 0, SEEK_END); if (ftell($fh) === 0) fwrite($fh, ECO_GUARD);
  fwrite($fh, 'sending ' . date('H:i:s') . "\n"); fflush($fh);
  try { $r = eco_mail_send('[에코레버] 아침 요약 ' . date('m/d', strtotime('-1 day')), dg_text(), '', ECO_NOTIFY_TO, '에코레버 아침 요약'); }
  catch (Throwable $e) { $r = 'error'; }
  fwrite($fh, 'result ' . $r . ' ' . date('H:i:s') . "\n"); fflush($fh); flock($fh, LOCK_UN); fclose($fh);
  if (random_int(1, 20) === 1) foreach ((array)glob(eco_dir() . '/digest-*.php') as $o) if (is_file((string)$o) && filemtime((string)$o) < time() - 14 * 86400) @unlink((string)$o);
}
