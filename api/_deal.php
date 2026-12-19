<?php
// 공통 계약 엔진(정본 E-44, 2026-12-18) — 브랜드와 상관없는 부분만. 지마당(G-20)·에코레버가 같은 파일을 씀
//   거래처 저장·이력 · 서명 방식 판정 · 국세청 사업자 상태 조회 · 받지 않는 업종 대조 틀 · 값 계산 틀(원가 → 값 → 기간 할인 → 묶음)
// 브랜드별로 다른 것(상품표·입력값·받지 않는 업종 표·칸 이름·저장 이름)은 브랜드 파일이 넘겨 줌(지마당: _adv.php)
// 바꿀 때: 두 저장소의 이 파일을 똑같이 유지(맨 아래 DEAL_VER 올림). 필요한 공용 함수: gm_dir·gm_read_json·gm_write_json·gm_brn_ok(_lib.php)
declare(strict_types=1);
if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) { http_response_code(404); exit; }
const DEAL_VER = '2026-12-19.5';   // .2: 견적(deal_quote·deal_days·deal_next_no) · .3: 달 수 = 달력 달(deal_months, 총괄 12/18) · .4: 발주서·계약서(deal_contract·서명 기록, PR3) · .5: 입금·게재·만료 안내·연장 견적·내림(PR4)

/* ── 1. 값 계산 틀 ── $C = ['H'=>시간당 인건비, 'I'=>간접비율, 'M'=>목표 이익률, 'S'=>재계약 1번 원가, 'R'=>[3=>,6=>,12=>] 선납 현금 가치, 'periods'=>[...]]
   상품 한 줄: n 이름 · cost 원가(1달 또는 1편) · t 근거 · per 기간 선납 · once 1회 값('1달'|원가|null) · oneshot 1회만 · sum [합칠 상품] · bundle [[상품,'once'|'m'], …] */
function deal_unit(int $cost, array $C): int { return (int)(ceil($cost / (1 - $C['M']) / 5000) * 5000); }   // 값 = 원가 ÷ (1 − M), 5천 원 올림
function deal_disc(int $p, string $per, array $C): int {   // (n−1) × S ÷ (1달 값 × n) × ½ + R, % 아래 버림 · 구독 = 3달에서 R 뺀 것
  $n = ['3달' => 3, '6달' => 6, '1년' => 12, '구독' => 3][$per] ?? 0; if (!$n || $p <= 0) return 0;
  $r = $per === '구독' ? 0.0 : (float)$C['R'][$n];
  return (int)floor((($n - 1) * $C['S'] / ($p * $n) * 0.5 + $r) * 100 + 1e-9);
}
function deal_rates(array $P, array $C): array {
  $o = []; $PER = $C['periods'];
  $m = function (string $k) use ($P, $C, &$m): int { $x = $P[$k]; if (isset($x['sum'])) return array_sum(array_map($m, $x['sum'])); return deal_unit((int)$x['cost'], $C); };
  foreach ($P as $k => $x) {
    $row = array_fill_keys($PER, null); $disc = array_fill_keys($PER, null);
    if (isset($x['bundle'])) { $s = 0; foreach ($x['bundle'] as [$bk, $how]) $s += $how === 'once' ? deal_unit((int)$P[$bk]['once'], $C) : $m($bk);
      $row['1달'] = (int)(floor(($s - $C['S'] * 0.5) / 1000) * 1000); $o[$k] = ['n' => $x['n'], 't' => $x['t'], 'v' => $row, 'd' => $disc, 'cost' => null]; continue; }   // 묶음 = 합 − S × ½, 천 원 아래 버림
    $p = $m($k);
    if (!empty($x['oneshot'])) { $row['1회'] = $p; $o[$k] = ['n' => $x['n'], 't' => $x['t'], 'v' => $row, 'd' => $disc, 'cost' => (int)$x['cost']]; continue; }
    $row['1달'] = $p;
    if (array_key_exists('once', $x)) $row['1회'] = $x['once'] === '1달' ? $p : ($x['once'] === null ? null : deal_unit((int)$x['once'], $C));
    if (!empty($x['per'])) foreach (['3달' => 3, '6달' => 6, '1년' => 12, '구독' => 1] as $per => $n) {
      $d = deal_disc($p, $per, $C); $disc[$per] = $d; $row[$per] = (int)(floor($p * $n * (100 - $d) / 100 / 1000) * 1000); }
    $cost = isset($x['sum']) ? array_sum(array_map(fn($q) => (int)$P[$q]['cost'], $x['sum'])) : (int)$x['cost'];
    $o[$k] = ['n' => $x['n'], 't' => $x['t'], 'v' => $row, 'd' => $disc, 'cost' => $cost];
  }
  return $o;
}
function deal_rate_faults(array $rates): array {   // 모든 값 ≥ 원가 × 기간 달수(가장 큰 할인 뒤에도). 걸린 칸 목록(비면 통과)
  $bad = []; $mon = ['1달' => 1, '3달' => 3, '6달' => 6, '1년' => 12, '구독' => 1];
  foreach ($rates as $k => $r) { if ($r['cost'] === null) continue;
    foreach ($r['v'] as $per => $v) { if ($v === null || !isset($mon[$per])) continue; if ($v < $r['cost'] * $mon[$per]) $bad[] = "$k $per"; } }
  return $bad;
}
function deal_won(?int $v): string { return $v === null ? '—' : number_format($v) . '원'; }

/* ── 2. 받지 않는 업종 대조 틀 ── $table = ['묶음' => [낱말, …], …]. 걸리면 '받지 않음 후보'(사람이 확인) */
function deal_refuse_hits(string $text, array $table): array {
  $t = mb_strtolower(preg_replace('/\s+/u', ' ', $text) ?? ''); $o = [];
  foreach ($table as $g => $ws) foreach ($ws as $w) if ($w !== '' && mb_strpos($t, mb_strtolower($w)) !== false) $o[] = "$g: $w";
  return array_values(array_unique($o));
}

/* ── 3. 거래처 저장(키 = 사업자등록번호 10자리) · 이력(덧붙이기만) ── $ns = 저장 이름(지마당 'adv', 에코레버는 자기 이름) */
function deal_path(string $ns): string { return gm_dir() . '/' . preg_replace('/[^a-z0-9_-]/', '', $ns) . '.json.php'; }
function deal_all(string $ns): array { return gm_read_json(deal_path($ns)); }
function deal_save(string $ns, array $A): void { gm_write_json(deal_path($ns), $A); @chmod(deal_path($ns), 0640); }
function deal_log(string $ns, string $brn, string $ev, array $x = []): void {
  $p = gm_dir() . '/' . preg_replace('/[^a-z0-9_-]/', '', $ns) . '-log.jsonl.php'; $new = !is_file($p);
  file_put_contents($p, ($new ? "<?php http_response_code(404); exit; ?>\n" : '') . json_encode(['at' => date('Y-m-d H:i:s'), 'brn' => $brn, 'ev' => $ev] + $x, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND | LOCK_EX);
}
function deal_logs(string $ns, string $brn = ''): array {
  $p = gm_dir() . '/' . preg_replace('/[^a-z0-9_-]/', '', $ns) . '-log.jsonl.php'; if (!is_file($p)) return []; $o = [];
  foreach (file($p, FILE_IGNORE_NEW_LINES) as $l) { if (strncmp($l, '<?php', 5) === 0) continue; $r = json_decode($l, true); if ($r && ($brn === '' || ($r['brn'] ?? '') === $brn)) $o[] = $r; }
  return array_reverse($o);
}
function deal_brn_fmt(string $b): string { return strlen($b) === 10 ? substr($b, 0, 3) . '-' . substr($b, 3, 2) . '-' . substr($b, 5) : $b; }

/* ── 4. 국세청 사업자 상태 조회(공공데이터포털 '국세청_사업자등록정보 진위확인 및 상태조회 서비스', 무료 키, POST · 1회 100건) ──
   인증키: 서버 환경변수 NTS_API_KEY, 없으면 관리 화면에서 넣은 data/nts-key.php(웹에서 못 엶). 저장소에는 넣지 않음 */
const DEAL_NTS_URL = 'https://api.odcloud.kr/api/nts-businessman/v1/status';
function deal_nts_key(): string { $e = trim((string)getenv('NTS_API_KEY')); if ($e !== '') return $e; $f = gm_dir() . '/nts-key.php'; return is_file($f) ? trim((string)(require $f)) : ''; }
function deal_nts_key_save(string $k): void { $f = gm_dir() . '/nts-key.php'; file_put_contents($f, '<?php return ' . var_export($k, true) . ';', LOCK_EX); @chmod($f, 0640); }
function deal_nts_status(string $brn, ?callable $post = null): array {   // ['ok'=>bool,'cd'=>'01 계속|02 휴업|03 폐업','stt','tax','end','err']
  if (!gm_brn_ok($brn)) return ['ok' => false, 'err' => '사업자등록번호 형식이 맞지 않습니다'];
  $key = deal_nts_key(); if ($key === '' && $post === null) return ['ok' => false, 'err' => '인증키가 없습니다(공공데이터포털 무료 키 — 대표님 발급 뒤 등록)'];
  $post = $post ?? function (string $url, string $body): ?string {
    $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => "Content-Type: application/json\r\nAccept: application/json\r\n", 'content' => $body, 'timeout' => 8, 'ignore_errors' => true]]);
    $r = @file_get_contents($url, false, $ctx); return $r === false ? null : $r; };
  $raw = $post(DEAL_NTS_URL . '?serviceKey=' . rawurlencode($key) . '&returnType=JSON', (string)json_encode(['b_no' => [$brn]]));
  if ($raw === null) return ['ok' => false, 'err' => '국세청 조회에 연결하지 못했습니다(잠시 뒤 다시)'];
  $j = json_decode($raw, true); $d = is_array($j) ? ($j['data'][0] ?? null) : null;
  if (!is_array($d)) return ['ok' => false, 'err' => '응답을 읽지 못했습니다' . (is_array($j) && isset($j['msg']) ? ': ' . mb_substr((string)$j['msg'], 0, 60) : '')];
  $cd = preg_replace('/\D/', '', (string)($d['b_stt_cd'] ?? '')) ?? '';
  return ['ok' => true, 'cd' => $cd, 'stt' => mb_substr((string)($d['b_stt'] ?? ''), 0, 20) ?: ($cd === '' ? '국세청에 등록되지 않은 번호' : ''), 'tax' => mb_substr((string)($d['tax_type'] ?? ''), 0, 60), 'end' => preg_replace('/\D/', '', (string)($d['end_dt'] ?? '')) ?? ''];
}

/* ── 5. 서명 방식 — 사업자번호 가운데 두 자리(4~5번째, 국세청 부여 기준) + 국세청 과세 유형(설계 ⑦, 대표님 12/18) ──
   유료 모듈(범용 공동인증서 서명·PASS 본인확인·문자 발송)은 대표님 결정 뒤 → 그전엔 'now' 방식으로 계약 */
const DEAL_SIGN_WAYS = ['cert' => '범용 공동인증서', 'phone' => '휴대폰 본인확인(PASS 등)', 'paper' => '지류 계약', 'org' => '기관 공문·지류'];
function deal_sign(string $brn, ?array $nts = null, string $pick = ''): array {
  $mid = strlen($brn) === 10 ? (int)substr($brn, 3, 2) : -1;
  if ($mid < 0) $r = ['kind' => '개인(사업자번호 없음)', 'way' => 'phone', 'now' => '이메일 확인 번호 + 동의 기록'];
  elseif (in_array($mid, [81, 86, 87, 88], true)) $r = ['kind' => '영리법인 본점', 'way' => 'cert', 'now' => '지류 계약'];
  elseif ($mid === 85) $r = ['kind' => '영리법인 지점', 'way' => 'cert', 'now' => '지류 계약'];
  elseif ($mid === 82) $r = ['kind' => '비영리법인', 'way' => 'cert', 'now' => '지류 계약'];
  elseif ($mid === 84) $r = ['kind' => '외국법인', 'way' => 'paper', 'now' => '지류 계약'];
  elseif ($mid === 83) $r = ['kind' => '국가·지자체', 'way' => 'org', 'now' => '지류 계약'];
  elseif ($mid === 89) $r = ['kind' => '법인 아닌 단체', 'way' => 'phone', 'now' => '이메일 확인 번호 + 지류'];
  elseif (($mid >= 1 && $mid <= 79) || $mid >= 90) $r = ['kind' => $mid >= 90 ? '개인사업자(면세)' : '개인사업자(과세)', 'way' => 'phone', 'now' => '이메일 확인 번호 + 동의 기록 + 계약서 지문값'];
  else $r = ['kind' => '판정 못 함(가운데 ' . sprintf('%02d', $mid) . ')', 'way' => '', 'now' => '관리자가 고름'];
  $r['clash'] = '';
  if ($nts && !empty($nts['ok'])) { $tax = (string)($nts['tax'] ?? ''); $corp = $r['way'] === 'cert';
    if (!$corp && $mid >= 0 && $mid !== 89 && $mid !== 83 && preg_match('/법인|고유번호|단체/u', $tax)) $r['clash'] = '번호는 개인사업자인데 국세청 과세 유형은 "' . $tax . '"';
    elseif ($corp && preg_match('/고유번호|단체/u', $tax) && $mid !== 82) $r['clash'] = '번호는 법인인데 국세청 과세 유형은 "' . $tax . '"';
    if (($nts['cd'] ?? '') === '03') $r['clash'] = trim($r['clash'] . ' · 폐업 사업자 — 계약하지 않음'); elseif (($nts['cd'] ?? '') === '02') $r['clash'] = trim($r['clash'] . ' · 휴업 중'); }
  $r['pick'] = isset(DEAL_SIGN_WAYS[$pick]) ? $pick : '';
  $r['final'] = $r['pick'] !== '' ? $r['pick'] : $r['way'];
  if ($r['pick'] !== '') $r['now'] = ['cert' => '지류 계약', 'phone' => '이메일 확인 번호 + 동의 기록 + 계약서 지문값', 'paper' => '지류 계약', 'org' => '지류 계약'][$r['pick']];
  $r['need'] = $r['final'] === '' || ($r['clash'] !== '' && $r['pick'] === '');   // 관리자가 골라야 함
  return $r;
}
function deal_sign_txt(array $s): string { return ($s['final'] !== '' ? DEAL_SIGN_WAYS[$s['final']] : '관리자가 고름') . ' — ' . $s['kind'] . ($s['pick'] !== '' ? ' · 관리자가 고름' : '') . ' · 지금(0원): ' . $s['now']; }

/* ── 6. 견적(설계 ⑥) ── 브랜드 계산기를 꽂음: $calc($input) → ['lines'=>[[칸, 수량, 단가, 금액], …], 'supply'=>공급가, 'cost'=>원가, 'basis'=>[근거 줄], 'rows'=>[[칸, 값], …](선택)]
   또는 ['error'=>사유](최소 수량·1칼라 양면 등 → 견적 안 냄). 엔진이 하는 일: 줄 합 = 공급가 검사 · 원가 하한(공급가 < 원가면 견적 안 냄) · 부가세 10%(원 아래 버림) · 합계 · 유효 7일 · 지문값
   이미 낸 견적서는 그때 값 그대로 저장(값표가 바뀌어도 안 바뀜) */
function deal_days(string $from, string $to): ?int {   // 끝날 − 시작날 + 1 (날짜 형식이 틀리거나 끝이 앞이면 null)
  $a = DateTimeImmutable::createFromFormat('!Y-m-d', $from); $b = DateTimeImmutable::createFromFormat('!Y-m-d', $to);
  if (!$a || !$b || $a->format('Y-m-d') !== $from || $b->format('Y-m-d') !== $to || $b < $a) return null;
  return (int)$a->diff($b)->days + 1;
}
// 달 수 = 달력 달(총괄 12/18 설계 ⑥ 고침): 시작날부터 다음 달 같은 날짜 전날까지가 1달, 남는 날이 있으면 1달 더함
//   1/1~3/31 = 3달 · 1/1~12/31 = 12달 · 2/1~2/28 = 1달 · 28일 이하 = 1달. 같은 날짜가 없는 달(1/31 → 2월)은 그달 마지막 날로 봄
function deal_add_months(DateTimeImmutable $d, int $m): DateTimeImmutable {
  $y = (int)$d->format('Y'); $mo = (int)$d->format('n') + $m; $y += intdiv($mo - 1, 12); $mo = ($mo - 1) % 12 + 1;
  $last = (int)(new DateTimeImmutable(sprintf('%04d-%02d-01', $y, $mo)))->format('t');
  return new DateTimeImmutable(sprintf('%04d-%02d-%02d', $y, $mo, min((int)$d->format('j'), $last)));
}
function deal_months(string $from, string $to): ?int {
  if (deal_days($from, $to) === null) return null; $a = new DateTimeImmutable($from); $b = new DateTimeImmutable($to);
  $m = 1; while (deal_add_months($a, $m)->modify('-1 day') < $b) $m++;
  return $m;
}
function deal_quote(callable $calc, array $in, array $opt = []): array {
  $r = $calc($in);
  if (!is_array($r)) return ['ok' => false, 'err' => '계산기가 값을 돌려주지 않았습니다'];
  if (isset($r['error'])) return ['ok' => false, 'err' => (string)$r['error']];
  $lines = array_values((array)($r['lines'] ?? [])); $sup = (int)($r['supply'] ?? -1); $cost = (int)($r['cost'] ?? 0);
  if (!$lines) return ['ok' => false, 'err' => '견적 줄이 없습니다'];
  $sum = 0; foreach ($lines as $l) $sum += (int)($l[3] ?? 0);
  if ($sum !== $sup) return ['ok' => false, 'err' => "줄 합계(" . number_format($sum) . "원)와 공급가(" . number_format($sup) . "원)가 다릅니다 — 견적을 내지 않음"];
  if ($sup < $cost) return ['ok' => false, 'err' => '원가 하한에 걸렸습니다(공급가 ' . number_format($sup) . '원 < 원가 ' . number_format($cost) . '원) — 견적을 내지 않음'];
  $vat = intdiv($sup, 10); $days = (int)($opt['valid'] ?? 7); $now = new DateTimeImmutable((string)($opt['now'] ?? 'now'));
  $q = ['ok' => true, 'lines' => $lines, 'rows' => array_values((array)($r['rows'] ?? [])), 'supply' => $sup, 'vat' => $vat, 'total' => $sup + $vat, 'cost' => $cost, 'basis' => array_values((array)($r['basis'] ?? [])),
    'in' => $in, 'at' => $now->format('Y-m-d H:i'), 'until' => $now->modify('+' . ($days - 1) . ' days')->format('Y-m-d'), 'ver' => DEAL_VER];
  $q['hash'] = hash('sha256', (string)json_encode($q, JSON_UNESCAPED_UNICODE));
  return $q;
}
function deal_next_no(array $list, string $pre, string $brn): string {   // 번호 = 머리-사업자번호-순번(3자리). 계약은 머리 없이 사업자번호-순번(PR3)
  $n = 0; foreach ($list as $x) if (preg_match('/-(\d{3})$/', (string)($x['no'] ?? ''), $m)) $n = max($n, (int)$m[1]);
  return ($pre !== '' ? $pre . '-' : '') . $brn . '-' . sprintf('%03d', $n + 1);
}
// ── 발주서·계약서(PR3, 12/19) — 견적서 값을 그대로 옮김(다시 입력 0). 브랜드는 조항(clauses)·회사 이름만 넘김 ──
// 계약 번호 = 사업자번호-순번(설계 ①), 발주서 번호 = P-사업자번호-순번. 지문값 = 계약서에 찍히는 칸 전부의 SHA-256
function deal_contract(array $q, string $brn, array $party, string $from, string $to, string $sign, array $prev, array $clauses, string $cver, string $now = 'now'): array {
  if (empty($q['ok']) && !isset($q['supply'])) return ['ok' => false, 'err' => '견적서가 없습니다'];
  if (deal_days($from, $to) === null) return ['ok' => false, 'err' => '게재 시작일·끝날을 바르게 넣으세요(끝날이 시작일보다 앞일 수 없음)'];
  $t = new DateTimeImmutable($now); if ((string)($q['until'] ?? '') < $t->format('Y-m-d')) return ['ok' => false, 'err' => '견적서 유효 기한(' . ($q['until'] ?? '') . ')이 지났습니다 — 새 견적서를 만드세요'];
  foreach ($prev as $c) if (($c['q'] ?? '') === ($q['no'] ?? '-') && ($c['st'] ?? '') !== '취소') return ['ok' => false, 'err' => '이 견적서로 만든 계약(' . $c['no'] . ')이 이미 있습니다'];
  $no = deal_next_no($prev, '', $brn); $c = ['no' => $no, 'po' => 'P-' . $no, 'q' => (string)($q['no'] ?? ''), 'qhash' => (string)($q['hash'] ?? ''), 'at' => $t->format('Y-m-d H:i'),
    'from' => $from, 'to' => $to, 'days' => deal_days($from, $to), 'lines' => $q['lines'], 'rows' => $q['rows'] ?? [], 'supply' => (int)$q['supply'], 'vat' => (int)$q['vat'], 'total' => (int)$q['total'],
    'party' => $party, 'sign' => $sign, 'clauses' => $clauses, 'cver' => $cver, 'ver' => DEAL_VER, 'st' => '서명 대기', 'hist' => [['at' => $t->format('Y-m-d H:i'), 'ev' => '발주서·계약서 만듦']]];
  $c['hash'] = deal_contract_hash($c); return ['ok' => true] + $c;
}
function deal_contract_hash(array $c): string { $k = []; foreach (['no', 'po', 'q', 'qhash', 'from', 'to', 'days', 'lines', 'supply', 'vat', 'total', 'party', 'sign', 'clauses', 'cver'] as $x) $k[$x] = $c[$x] ?? null; return hash('sha256', (string)json_encode($k, JSON_UNESCAPED_UNICODE)); }
// 서명 기록(0원 방식): 이메일 확인 번호 + 동의 기록 + 지문값 / 지류 서명본. 서명 뒤에는 계약 칸을 바꾸지 않음(지문값 다시 셈이 같아야 함)
const DEAL_SIGNED_HOW = ['email' => '이메일 확인 번호 + 동의 기록', 'paper' => '지류 서명·도장(서명본 보관)'];
function deal_contract_sign(array $c, string $how, string $who, string $proof, string $now = 'now'): array {
  if (($c['st'] ?? '') !== '서명 대기') return ['ok' => false, 'err' => '서명 대기인 계약만 서명을 기록할 수 있습니다(지금: ' . ($c['st'] ?? '') . ')'];
  if (!isset(DEAL_SIGNED_HOW[$how])) return ['ok' => false, 'err' => '서명 방법을 고르세요'];
  if (mb_strlen(trim($who)) < 2 || mb_strlen(trim($proof)) < 2) return ['ok' => false, 'err' => '서명한 사람(직함·이름)과 확인 근거(확인 번호 끝 4자리·서명본 보관 위치)를 적으세요'];
  if (!hash_equals((string)$c['hash'], deal_contract_hash($c))) return ['ok' => false, 'err' => '계약서 지문값이 맞지 않습니다(만든 뒤 칸이 바뀜) — 서명을 기록하지 않음'];
  $t = (new DateTimeImmutable($now))->format('Y-m-d H:i'); $c['st'] = '서명됨'; $c['signed'] = ['how' => $how, 'who' => mb_substr(trim($who), 0, 40), 'proof' => mb_substr(trim($proof), 0, 80), 'at' => $t];
  $c['signed']['hash'] = hash('sha256', $c['hash'] . '|' . $how . '|' . $c['signed']['who'] . '|' . $c['signed']['proof'] . '|' . $t); $c['hist'][] = ['at' => $t, 'ev' => '서명 기록(' . DEAL_SIGNED_HOW[$how] . ')']; return ['ok' => true] + $c;
}
// ── 입금 → 게재 → 만료·연장(PR4, 12/19) ── 계약 칸(지문값)은 그대로 두고 pay·run·notice·renewQ·end 를 덧붙임
function deal_signed(array $c): bool { return isset($c['signed']) && ($c['st'] ?? '') !== '취소'; }
function deal_ymd(string $v): bool { return (bool)preg_match('/^20\d\d-\d\d-\d\d$/', $v) && ($d = DateTimeImmutable::createFromFormat('!Y-m-d', $v)) && $d->format('Y-m-d') === $v; }
// 입금 확인: 서명된 계약만 · 입금액 = 계약 합계(부가세 포함)일 때만(나눠 낸 입금·차액은 기록하지 않음) · 입금일이 시작일보다 늦으면 같은 일수로 게재를 밀어 줌(입금 전 게재 0)
function deal_contract_pay(array $c, string $date, int $amt, string $who, string $memo = '', string $now = 'now'): array {
  if (($c['st'] ?? '') !== '서명됨') return ['ok' => false, 'err' => '서명된 계약만 입금을 기록할 수 있습니다(지금: ' . ($c['st'] ?? '') . ')'];
  if (!hash_equals((string)$c['hash'], deal_contract_hash($c))) return ['ok' => false, 'err' => '계약서 지문값이 맞지 않습니다 — 입금을 기록하지 않음'];
  $t = new DateTimeImmutable($now); $today = $t->format('Y-m-d');
  if (!deal_ymd($date)) return ['ok' => false, 'err' => '입금일을 바르게 넣으세요'];
  if ($date > $today) return ['ok' => false, 'err' => '앞날짜 입금은 기록하지 않습니다(통장에 들어온 날)'];
  if ($date < substr((string)$c['at'], 0, 10)) return ['ok' => false, 'err' => '입금일이 계약서를 만든 날(' . substr((string)$c['at'], 0, 10) . ')보다 앞입니다'];
  if ($amt !== (int)$c['total']) return ['ok' => false, 'err' => '입금액 ' . number_format($amt) . '원이 계약 합계 ' . number_format((int)$c['total']) . '원(부가세 포함)과 다릅니다 — 나눠 낸 입금·차액은 기록하지 않음(대표님 확인)'];
  if (mb_strlen(trim($who)) < 2) return ['ok' => false, 'err' => '입금을 확인한 사람을 적으세요'];
  if (preg_match('/\d{6,}/', preg_replace('/[\s-]/', '', $memo) ?? '')) return ['ok' => false, 'err' => '메모에 계좌번호 같은 긴 숫자는 적지 마세요'];
  $from = max((string)$c['from'], $date); $moved = $from !== (string)$c['from'];
  $to = $moved ? (new DateTimeImmutable($from))->modify('+' . ((int)$c['days'] - 1) . ' days')->format('Y-m-d') : (string)$c['to'];
  $at = $t->format('Y-m-d H:i'); $c['st'] = '입금 확인'; $c['pay'] = ['date' => $date, 'amt' => $amt, 'who' => mb_substr(trim($who), 0, 40), 'memo' => mb_substr(trim($memo), 0, 60), 'at' => $at];
  $c['run'] = ['from' => $from, 'to' => $to, 'moved' => $moved];
  $c['hist'][] = ['at' => $at, 'ev' => '입금 확인 ' . number_format($amt) . '원(' . $date . ') → 게재 ' . $from . '~' . $to . ($moved ? ' (입금이 늦어 ' . (int)$c['days'] . '일 그대로 밀림)' : '')];
  return ['ok' => true] + $c;
}
// 지금 단계: [이름, 종류(wait|pay|soon|on|exp|end|done|void), 남은 날]
function deal_phase(array $c, string $today): array {
  $st = (string)($c['st'] ?? '');
  if ($st === '취소') return ['취소', 'void', null];
  if ($st === '서명 대기') return ['서명 대기', 'wait', null];
  if ($st === '서명됨') return ['입금 대기', 'pay', null];
  if ($st === '종료') return ['종료(내림 확인 ' . substr((string)($c['end']['at'] ?? ''), 0, 10) . ')', 'done', null];
  $r = (array)($c['run'] ?? []); $f = (string)($r['from'] ?? ''); $to = (string)($r['to'] ?? '');
  if ($f > $today) return ['게재 예정(' . $f . '부터)', 'soon', null];
  if ($to < $today) return ['끝남 — 광고 내리기 확인', 'end', null];
  $d = (int)(new DateTimeImmutable($today))->diff(new DateTimeImmutable($to))->days;
  return $d <= 7 ? ['게재 중 · 만료 D-' . $d, 'exp', $d] : ['게재 중(' . $to . '까지)', 'on', $d];
}
// 만료 7일 전 안내 기록(조항: 끝나기 7일 전 문자·이메일로 알림 — 기록이 없으면 연장하지 않고 내림). 보내기는 사람이 함(자동 발송은 대표님 결정 뒤)
const DEAL_NOTICE_HOW = ['sms' => '문자', 'email' => '이메일', 'tel' => '전화(통화 뒤 문자·이메일로 남김)'];
function deal_contract_notice(array $c, string $how, string $who, string $now = 'now'): array {
  if (($c['st'] ?? '') !== '입금 확인') return ['ok' => false, 'err' => '게재 중인 계약만 만료 안내를 기록합니다'];
  if (!isset(DEAL_NOTICE_HOW[$how])) return ['ok' => false, 'err' => '안내 방법을 고르세요'];
  if (mb_strlen(trim($who)) < 2) return ['ok' => false, 'err' => '안내한 사람을 적으세요'];
  $at = (new DateTimeImmutable($now))->format('Y-m-d H:i'); $c['notice'] = ['how' => $how, 'who' => mb_substr(trim($who), 0, 40), 'at' => $at];
  $c['hist'][] = ['at' => $at, 'ev' => '만료 안내 기록(' . DEAL_NOTICE_HOW[$how] . ')']; return ['ok' => true] + $c;
}
// 연장 견적 입력: 기간 상품은 끝날 다음 날부터 같은 길이로 옮김, 편 단위·구독은 그대로. 값은 그날 상담표로 다시 계산(조항 '같은 조건' — 값이 다르면 광고주 동의)
function deal_renew_in(array $qin, array $c): array {
  $r = (array)($c['run'] ?? []); $to = (string)($r['to'] ?? $c['to']); $base = (string)($r['from'] ?? $c['from']);
  $f0 = (new DateTimeImmutable($to))->modify('+1 day'); $items = [];
  foreach ((array)($qin['items'] ?? []) as $it) {
    if (isset($it['from'], $it['to']) && deal_ymd((string)$it['from']) && deal_ymd((string)$it['to'])) {
      $off = (int)(new DateTimeImmutable((string)$c['from']))->diff(new DateTimeImmutable((string)$it['from']))->format('%r%a'); $len = (int)deal_days((string)$it['from'], (string)$it['to']);
      $nf = $f0->modify(($off >= 0 ? '+' : '') . $off . ' days'); $it['from'] = $nf->format('Y-m-d'); $it['to'] = $nf->modify('+' . ($len - 1) . ' days')->format('Y-m-d'); }
    $items[] = $it; }
  return ['items' => $items, 'renew_of' => (string)$c['no']];
}
// 내림 확인: 끝날이 지났고 연장 계약이 없을 때 — 실제 광고 내리기는 사람이 하고 여기에 남김
function deal_contract_end(array $c, string $who, string $now = 'now'): array {
  $t = new DateTimeImmutable($now); if (($c['st'] ?? '') !== '입금 확인' || (string)($c['run']['to'] ?? '9') >= $t->format('Y-m-d')) return ['ok' => false, 'err' => '끝날이 지난 게재 계약만 내림 확인을 합니다'];
  if (mb_strlen(trim($who)) < 2) return ['ok' => false, 'err' => '광고를 내린 사람을 적으세요'];
  $at = $t->format('Y-m-d H:i'); $c['st'] = '종료'; $c['end'] = ['who' => mb_substr(trim($who), 0, 40), 'at' => $at]; $c['hist'][] = ['at' => $at, 'ev' => '광고 내림 확인']; return ['ok' => true] + $c;
}
