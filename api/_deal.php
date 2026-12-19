<?php
// 공통 계약 엔진(정본 E-44, 2026-12-18) — 브랜드와 상관없는 부분만. 지마당(G-20)·에코레버가 같은 파일을 씀
//   거래처 저장·이력 · 서명 방식 판정 · 국세청 사업자 상태 조회 · 받지 않는 업종 대조 틀 · 값 계산 틀(원가 → 값 → 기간 할인 → 묶음)
// 브랜드별로 다른 것(상품표·입력값·받지 않는 업종 표·칸 이름·저장 이름)은 브랜드 파일이 넘겨 줌(지마당: _adv.php)
// 바꿀 때: 두 저장소의 이 파일을 똑같이 유지(맨 아래 DEAL_VER 올림). 필요한 공용 함수: gm_dir·gm_read_json·gm_write_json·gm_brn_ok(_lib.php)
declare(strict_types=1);
if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) { http_response_code(404); exit; }
const DEAL_VER = '2026-12-20.8';   // .8: 판 번호(값 바꾸기·옛 판 남김)·손님 링크 서명·카드 승인번호·세금계산서 발행 자료(C-45) · .7: 현장·오프라인 판매(바꾼 값·이유)·비용·손익표·현금흐름표(C-44 §8) · Q·PO·C·INV 순번 하나 · .6: 문서 번호 Q→PO→C→INV 이어짐 · 일부 입금·미수 · 매출·입금 장부(덧붙이기만) · 미수 나이 · 월 마감(검산) · CSV(C-42, 공통 규격 2026-12-19) · .2: 견적(deal_quote·deal_days·deal_next_no) · .3: 달 수 = 달력 달(deal_months, 총괄 12/18) · .4: 발주서·계약서(deal_contract·서명 기록, PR3) · .5: 입금·게재·만료 안내·연장 견적·내림(PR4)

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
// ── 문서 번호(C-42 공통 규격 §2): Q-YYMMDD-nn 하나가 PO-·C-·INV- 로 그대로 이어짐(어느 화면에서든 원래 견적까지 거슬러 올라감) ──
//   nn = 그날 견적 순번(모든 거래처 통틀어). 예전 번호(Q-사업자번호-001·사업자번호-001)는 그대로 두고 읽기만 함
function deal_doc_next(array $nos, string $kind, string $date): string {
  $d = (new DateTimeImmutable($date))->format('ymd'); $n = 0;
  foreach ($nos as $x) if (preg_match('/^(?:Q|PO|C|INV)-' . $d . '-(\d{2,3})$/', (string)$x, $m)) $n = max($n, (int)$m[1]);   // 순번 하나를 Q·PO·C·INV가 같이 씀 → 견적에서 온 C-와 현장 판매 C-가 겹치지 않음
  return $kind . '-' . $d . '-' . sprintf('%02d', $n + 1);
}
function deal_chain(string $qno, string $kind): string { return preg_match('/^Q-(\d{6}-\d{2,3})$/', $qno, $m) ? $kind . '-' . $m[1] : ''; }
function deal_chain_txt(array $c): string { return implode(' → ', array_values(array_filter([(string)($c['q'] ?? ''), (string)($c['po'] ?? ''), (string)($c['no'] ?? ''), (string)($c['inv'] ?? '')]))); }
function deal_contract(array $q, string $brn, array $party, string $from, string $to, string $sign, array $prev, array $clauses, string $cver, string $now = 'now'): array {
  if (empty($q['ok']) && !isset($q['supply'])) return ['ok' => false, 'err' => '견적서가 없습니다'];
  if (deal_days($from, $to) === null) return ['ok' => false, 'err' => '게재 시작일·끝날을 바르게 넣으세요(끝날이 시작일보다 앞일 수 없음)'];
  $t = new DateTimeImmutable($now); if ((string)($q['until'] ?? '') < $t->format('Y-m-d')) return ['ok' => false, 'err' => '견적서 유효 기한(' . ($q['until'] ?? '') . ')이 지났습니다 — 새 견적서를 만드세요'];
  foreach ($prev as $c) if (($c['q'] ?? '') === ($q['no'] ?? '-') && ($c['st'] ?? '') !== '취소') return ['ok' => false, 'err' => '이 견적서로 만든 계약(' . $c['no'] . ')이 이미 있습니다'];
  $cn = deal_chain((string)($q['no'] ?? ''), 'C'); $no = $cn !== '' ? $cn : deal_next_no($prev, '', $brn);
  $c = ['no' => $no, 'po' => $cn !== '' ? deal_chain((string)$q['no'], 'PO') : 'P-' . $no, 'q' => (string)($q['no'] ?? ''), 'qhash' => (string)($q['hash'] ?? ''), 'at' => $t->format('Y-m-d H:i'),
    'from' => $from, 'to' => $to, 'days' => deal_days($from, $to), 'lines' => $q['lines'], 'rows' => $q['rows'] ?? [], 'supply' => (int)$q['supply'], 'vat' => (int)$q['vat'], 'total' => (int)$q['total'],
    'party' => $party, 'sign' => $sign, 'clauses' => $clauses, 'cver' => $cver, 'ver' => DEAL_VER, 'st' => '서명 대기', 'hist' => [['at' => $t->format('Y-m-d H:i'), 'ev' => '발주서·계약서 만듦']]];
  $c['hash'] = deal_contract_hash($c); return ['ok' => true] + $c;
}
function deal_contract_hash(array $c): string { $k = []; foreach (['no', 'po', 'q', 'qhash', 'from', 'to', 'days', 'lines', 'supply', 'vat', 'total', 'party', 'sign', 'clauses', 'cver'] as $x) $k[$x] = $c[$x] ?? null; return hash('sha256', (string)json_encode($k, JSON_UNESCAPED_UNICODE)); }
// 서명 기록(0원 방식): 이메일 확인 번호 + 동의 기록 + 지문값 / 지류 서명본. 서명 뒤에는 계약 칸을 바꾸지 않음(지문값 다시 셈이 같아야 함)
const DEAL_SIGNED_HOW = ['email' => '이메일 확인 번호 + 동의 기록', 'paper' => '지류 서명·도장(서명본 보관)', 'link' => '손님 링크 동의(이름·때·기기) + 지문값'];
function deal_contract_sign(array $c, string $how, string $who, string $proof, string $now = 'now'): array {
  if (($c['st'] ?? '') !== '서명 대기') return ['ok' => false, 'err' => '서명 대기인 계약만 서명을 기록할 수 있습니다(지금: ' . ($c['st'] ?? '') . ')'];
  if (!isset(DEAL_SIGNED_HOW[$how])) return ['ok' => false, 'err' => '서명 방법을 고르세요'];
  if (mb_strlen(trim($who)) < 2 || mb_strlen(trim($proof)) < 2) return ['ok' => false, 'err' => '서명한 사람(직함·이름)과 확인 근거(확인 번호 끝 4자리·서명본 보관 위치)를 적으세요'];
  if (!hash_equals((string)$c['hash'], deal_contract_hash($c))) return ['ok' => false, 'err' => '계약서 지문값이 맞지 않습니다(만든 뒤 칸이 바뀜) — 서명을 기록하지 않음'];
  $t = (new DateTimeImmutable($now))->format('Y-m-d H:i'); $c['st'] = '서명됨'; $c['signed'] = ['how' => $how, 'who' => mb_substr(trim($who), 0, 40), 'proof' => mb_substr(trim($proof), 0, 80), 'at' => $t];
  $c['signed']['hash'] = hash('sha256', $c['hash'] . '|' . $how . '|' . $c['signed']['who'] . '|' . $c['signed']['proof'] . '|' . $t); $c['hist'][] = ['at' => $t, 'ev' => '서명 기록(' . DEAL_SIGNED_HOW[$how] . ')']; return ['ok' => true] + $c;
}
// ── 판 번호(C-45 §10-1, 12/20 .8): 서명 전 견적·계약을 고치거나 할인하면 같은 번호로 판이 올라감(v1→v2→…), 옛 판은 'old'에 그대로 남김 ──
//   서명 뒤에는 판을 올리지 않음(새 견적·계약으로). 계약 지문값 칸은 그대로(판 번호는 지문값 밖) → 예전 계약의 지문값이 바뀌지 않음
function deal_v(array $x): int { return max(1, (int)($x['v'] ?? 1)); }
function deal_qhash(array $q): string { foreach (['no', 'hash', 'old', 'hist', 'v', 'why'] as $k) unset($q[$k]); return hash('sha256', (string)json_encode($q, JSON_UNESCAPED_UNICODE)); }
function deal_quote_revise(array $old, array $new, string $why, string $now = 'now'): array {
  if (empty($new['ok'])) return ['ok' => false, 'err' => (string)($new['err'] ?? '새 견적이 없습니다')];
  $why = trim(preg_replace('/[\x00-\x1F\x7F]/u', '', $why) ?? ''); if (mb_strlen($why) < 2) return ['ok' => false, 'err' => '고친 이유를 적으세요(판 기록에 남고 손님 화면에도 보임)'];
  if (preg_match('/\d{6,}/', preg_replace('/[\s-]/', '', $why) ?? '')) return ['ok' => false, 'err' => '이유에 계좌번호 같은 긴 숫자는 적지 마세요'];
  $o = $old; unset($o['old']); unset($new['ok']); $t = new DateTimeImmutable($now);
  $new['no'] = (string)($old['no'] ?? ''); $new['v'] = deal_v($old) + 1; $new['why'] = mb_substr($why, 0, 60); $new['at'] = $t->format('Y-m-d H:i');
  if ((string)($new['until'] ?? '') < $t->format('Y-m-d')) $new['until'] = $t->modify('+6 days')->format('Y-m-d');
  $new['old'] = array_merge((array)($old['old'] ?? []), [$o]); $new['hash'] = deal_qhash($new);
  return ['ok' => true] + $new; }
// 값 바꾸기(할인·추가): 새 공급가와 이유 → '조정' 줄 하나(품목 코드 없음 → 장부 품목 나눔은 코드 있는 줄 비율로 새 공급가를 나눔). 원가 아래로는 막음
function deal_quote_adjust(array $q, int $newSupply, string $why, string $now = 'now'): array {
  $old = (int)$q['supply']; $d = $newSupply - $old;
  if (mb_strlen(trim($why)) < 2) return ['ok' => false, 'err' => '바꾼 이유를 적으세요(판 기록에 남고 손님 화면에도 보임)'];
  if ($newSupply <= 0) return ['ok' => false, 'err' => '새 공급가를 넣으세요'];
  if ($d === 0) return ['ok' => false, 'err' => '공급가가 그대로입니다'];
  if ($newSupply < (int)($q['cost'] ?? 0)) return ['ok' => false, 'err' => '원가 하한에 걸렸습니다(새 공급가 ' . number_format($newSupply) . '원 < 원가 ' . number_format((int)$q['cost']) . '원) — 더 깎으려면 대표님 확인'];
  $w = mb_substr(trim($why), 0, 30); $n = $q; unset($n['old']);
  $n['lines'][] = [($d < 0 ? '할인' : '추가') . ' — ' . $w, 1, $d, $d, '']; $n['supply'] = $newSupply; $n['vat'] = intdiv($newSupply, 10); $n['total'] = $newSupply + $n['vat'];
  $n['rows'][] = [$d < 0 ? '할인' : '추가', number_format(abs($d)) . '원(' . $w . ') → 공급가 ' . number_format($old) . '원 → ' . number_format($newSupply) . '원'];
  $n['basis'][] = '값 바꿈 ' . ($d < 0 ? '−' : '+') . number_format(abs($d)) . '원 · 이유 ' . $w . ' · 원가 하한 ' . number_format((int)($q['cost'] ?? 0)) . '원 확인';
  return deal_quote_revise($q, ['ok' => true] + $n, ($d < 0 ? '할인 ' : '추가 ') . number_format(abs($d)) . '원 — ' . $why, $now); }
function deal_contract_revise(array $c, array $q, string $now = 'now'): array {
  if (($c['st'] ?? '') !== '서명 대기') return ['ok' => false, 'err' => '서명 전 계약만 판을 올립니다(서명 뒤에는 새 견적·계약으로)'];
  if ((string)($c['q'] ?? '') !== (string)($q['no'] ?? '-')) return ['ok' => false, 'err' => '이 계약의 견적서가 아닙니다'];
  $o = $c; unset($o['old']); $t = (new DateTimeImmutable($now))->format('Y-m-d H:i');
  foreach (['lines', 'rows', 'supply', 'vat', 'total'] as $k) $c[$k] = $q[$k];
  $c['qhash'] = (string)$q['hash']; $c['v'] = deal_v($q); $c['why'] = (string)($q['why'] ?? ''); $c['old'] = array_merge((array)($c['old'] ?? []), [$o]);
  $c['hist'][] = ['at' => $t, 'ev' => '판 v' . $c['v'] . '(' . $c['why'] . ') — 합계 ' . number_format((int)$o['total']) . '원 → ' . number_format((int)$c['total']) . '원 · 손님 링크도 새 판'];
  $c['hash'] = deal_contract_hash($c); return ['ok' => true] + $c; }
// ── 손님 링크(C-45 §10-2): 추측 못 하는 주소(24바이트 무작위) · 30일 · 열람 기록. 손님은 이 화면에서 최신판을 보고 이름 + 동의로 서명 ──
function deal_link_new(string $now = 'now', int $days = 30): array { $t = new DateTimeImmutable($now);
  return ['k' => rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '='), 'at' => $t->format('Y-m-d H:i'), 'exp' => $t->modify('+' . ($days - 1) . ' days')->format('Y-m-d'), 'n' => 0]; }
function deal_link_live(array $c, string $k, string $today): bool { $l = (array)($c['link'] ?? []);
  return $k !== '' && isset($l['k']) && strlen($k) === strlen((string)$l['k']) && hash_equals((string)$l['k'], $k) && (string)$l['exp'] >= $today && ($c['st'] ?? '') !== '취소'; }
function deal_link_seen(array $c, string $dev, string $now = 'now'): array { $at = (new DateTimeImmutable($now))->format('Y-m-d H:i');
  $c['link']['n'] = (int)($c['link']['n'] ?? 0) + 1; $c['link']['last'] = $at; $c['link']['log'] = array_slice(array_merge((array)($c['link']['log'] ?? []), [[$at, mb_substr($dev, 0, 20)]]), -20); return $c; }
// 손님이 링크에서 서명: 보고 있던 판(지문값)이 지금 판과 같아야 함(그 사이 판이 올라가면 다시 보게 함)
function deal_link_sign(array $c, string $seenHash, string $who, bool $agree, bool $agreePi, string $dev, string $now = 'now'): array {
  if (!hash_equals((string)$c['hash'], $seenHash)) return ['ok' => false, 'err' => '그 사이 계약서가 새 판으로 바뀌었습니다 — 화면을 새로 보고 다시 동의해 주세요'];
  if (!$agree || !$agreePi) return ['ok' => false, 'err' => '계약 조항과 개인정보 수집·이용에 모두 동의해야 서명됩니다'];
  $who = trim(preg_replace('/[\x00-\x1F\x7F]/u', '', $who) ?? ''); if (mb_strlen($who) < 2) return ['ok' => false, 'err' => '서명하시는 분의 직함·이름을 적어 주세요'];
  return deal_contract_sign($c, 'link', $who, '손님 링크 동의 · 판 v' . deal_v($c) . ' · ' . mb_substr($dev, 0, 20), $now); }
// ── 세금계산서 발행 자료(C-45 §10-2 단계 0): 홈택스 입력 칸 순서대로. 발행은 사람이 홈택스에서(인증서·비밀번호는 시스템에 넣지 않음), 뒤에 승인번호만 적음 ──
const DEAL_HOMETAX = 'https://www.hometax.go.kr';
function deal_tax_data(array $c, array $seller, string $date = ''): array {
  $p = (array)($c['party'] ?? []); $f = fn(string $b) => deal_brn_fmt($b); $date = $date !== '' ? $date : (string)($c['pay']['date'] ?? substr((string)($c['signed']['at'] ?? $c['at']), 0, 10));
  $items = []; foreach ((array)$c['lines'] as $l) $items[] = [mb_substr((string)$l[0], 0, 40), (int)$l[1], (int)$l[2], (int)$l[3], intdiv((int)$l[3], 10)];
  $iv = array_sum(array_map(fn($x) => $x[4], $items)); if ($items) $items[count($items) - 1][4] += (int)$c['vat'] - $iv;   // 줄 세액 합 = 계약 세액(끝 원은 마지막 줄)
  return ['date' => $date, 'kind' => ($c['st'] ?? '') === '입금 확인' || ($c['st'] ?? '') === '종료' ? '영수' : '청구',
    'seller' => ['brn' => $f((string)$seller['brn']), 'co' => (string)$seller['co'], 'ceo' => (string)$seller['ceo']],
    'buyer' => ['brn' => $f((string)($p['brn'] ?? '')), 'co' => (string)($p['co'] ?? ''), 'name' => (string)($p['name'] ?? ''), 'addr' => (string)($p['addr'] ?? '')],
    'items' => $items, 'supply' => (int)$c['supply'], 'vat' => (int)$c['vat'], 'total' => (int)$c['total'], 'memo' => '계약 ' . (string)$c['no'] . ' · 청구 ' . (string)($c['inv'] ?? '')]; }
// ── 입금 → 게재 → 만료·연장(PR4, 12/19) ── 계약 칸(지문값)은 그대로 두고 pay·run·notice·renewQ·end 를 덧붙임
function deal_signed(array $c): bool { return isset($c['signed']) && ($c['st'] ?? '') !== '취소'; }
function deal_ymd(string $v): bool { return (bool)preg_match('/^20\d\d-\d\d-\d\d$/', $v) && ($d = DateTimeImmutable::createFromFormat('!Y-m-d', $v)) && $d->format('Y-m-d') === $v; }
// 입금(C-42 .6): 서명된 계약만 · 나눠 낸 입금 허용(받을 돈 = 합계 − 낸 돈, 넘치게는 막음) · 다 받으면 '입금 확인'(= 정산 완료)이 되고 게재 시작
//   게재는 다 받은 날 기준 — 그날이 시작일보다 늦으면 같은 일수로 밀어 줌(입금 전 게재 0). 계좌·카드 번호는 저장하지 않음(은행 이름·끝 4자리까지만)
const DEAL_PAY_HOW = ['bank' => '계좌 이체', 'card' => '카드', 'cash' => '현금', 'etc' => '기타'];
function deal_paid(array $c): int { $s = 0; foreach ((array)($c['pays'] ?? []) as $p) $s += (int)($p['amt'] ?? 0); if (!isset($c['pays']) && isset($c['pay'])) $s = (int)$c['pay']['amt']; return $s; }
function deal_due(array $c): int { return deal_signed($c) ? max(0, (int)$c['total'] - deal_paid($c)) : 0; }
function deal_contract_pay(array $c, string $date, int $amt, string $who, string $memo = '', string $now = 'now', string $how = 'bank', string $bank = '', string $last4 = '', string $apv = ''): array {
  if (($c['st'] ?? '') !== '서명됨') return ['ok' => false, 'err' => (($c['st'] ?? '') === '입금 확인' || ($c['st'] ?? '') === '종료' ? '이미 다 받은 계약입니다(받을 돈 0원)' : '서명된 계약만 입금을 기록할 수 있습니다(지금: ' . ($c['st'] ?? '') . ')')];
  if (!hash_equals((string)$c['hash'], deal_contract_hash($c))) return ['ok' => false, 'err' => '계약서 지문값이 맞지 않습니다 — 입금을 기록하지 않음'];
  $t = new DateTimeImmutable($now); $today = $t->format('Y-m-d');
  if (!deal_ymd($date)) return ['ok' => false, 'err' => '입금일을 바르게 넣으세요'];
  if ($date > $today) return ['ok' => false, 'err' => '앞날짜 입금은 기록하지 않습니다(통장에 들어온 날)'];
  if ($date < substr((string)$c['at'], 0, 10)) return ['ok' => false, 'err' => '입금일이 계약서를 만든 날(' . substr((string)$c['at'], 0, 10) . ')보다 앞입니다'];
  $pays = (array)($c['pays'] ?? []); foreach ($pays as $p0) if ((string)$p0['date'] > $date) return ['ok' => false, 'err' => '앞서 기록한 입금(' . $p0['date'] . ')보다 이른 날짜입니다 — 날짜 순서대로 넣으세요'];
  $due = (int)$c['total'] - deal_paid($c);
  if ($amt <= 0) return ['ok' => false, 'err' => '입금액을 넣으세요'];
  if ($amt > $due) return ['ok' => false, 'err' => '입금액 ' . number_format($amt) . '원이 받을 돈 ' . number_format($due) . '원(부가세 포함 합계 ' . number_format((int)$c['total']) . '원 − 이미 받은 ' . number_format(deal_paid($c)) . '원)보다 많습니다 — 넘치는 입금은 기록하지 않음(돌려줄 돈은 대표님 확인)'];
  if (!isset(DEAL_PAY_HOW[$how])) return ['ok' => false, 'err' => '입금 방법을 고르세요'];
  $last4 = preg_replace('/\D/', '', $last4) ?? ''; if ($last4 !== '' && strlen($last4) !== 4) return ['ok' => false, 'err' => '계좌·카드 번호는 끝 4자리만 적습니다(전체 번호는 저장하지 않음)'];
  if (preg_match('/\d{5,}/', preg_replace('/[\s-]/', '', $bank) ?? '')) return ['ok' => false, 'err' => '은행 칸에는 은행 이름만 적으세요(번호 저장 안 함)'];
  if (mb_strlen(trim($who)) < 2) return ['ok' => false, 'err' => '입금을 확인한 사람을 적으세요'];
  if (preg_match('/\d{6,}/', preg_replace('/[\s-]/', '', $memo) ?? '')) return ['ok' => false, 'err' => '메모에 계좌번호 같은 긴 숫자는 적지 마세요'];
  $apv = trim($apv);   // 카드(C-45 현장 수납): 단말기 결제 뒤 승인번호만 적음 — 카드 번호는 받지도 저장하지도 않음
  if ($how === 'card' && !preg_match('/^\d{6,12}$/', $apv)) return ['ok' => false, 'err' => '카드는 단말기 영수증의 승인번호(숫자 6~12자리)를 적으세요(카드 번호는 적지 않음)'];
  if ($how !== 'card' && $apv !== '') return ['ok' => false, 'err' => '승인번호는 카드 결제일 때만 적습니다'];
  $at = $t->format('Y-m-d H:i'); $left = $due - $amt;
  $p = ['date' => $date, 'amt' => $amt, 'how' => $how, 'bank' => mb_substr(trim($bank), 0, 20), 'last4' => $last4, 'who' => mb_substr(trim($who), 0, 40), 'memo' => mb_substr(trim($memo), 0, 60), 'at' => $at, 'left' => $left] + ($apv !== '' ? ['apv' => $apv] : []);
  $c['pays'] = array_merge($pays, [$p]);
  $c['hist'][] = ['at' => $at, 'ev' => '입금 ' . number_format($amt) . '원(' . $date . ', ' . DEAL_PAY_HOW[$how] . ($apv !== '' ? ' 승인 ' . $apv : '') . ')' . ($left > 0 ? ' — 남은 돈 ' . number_format($left) . '원' : ' — 다 받음(정산 완료)')];
  if ($left > 0) return ['ok' => true, 'done' => false] + $c;
  $from = max((string)$c['from'], $date); $moved = $from !== (string)$c['from'];
  $to = $moved ? (new DateTimeImmutable($from))->modify('+' . ((int)$c['days'] - 1) . ' days')->format('Y-m-d') : (string)$c['to'];
  $c['st'] = '입금 확인'; $c['pay'] = ['date' => $date, 'amt' => (int)$c['total'], 'who' => $p['who'], 'memo' => $p['memo'], 'at' => $at, 'n' => count($c['pays'])];
  $c['run'] = ['from' => $from, 'to' => $to, 'moved' => $moved];
  $c['hist'][] = ['at' => $at, 'ev' => '정산 완료 ' . number_format((int)$c['total']) . '원 → 게재 ' . $from . '~' . $to . ($moved ? ' (입금이 늦어 ' . (int)$c['days'] . '일 그대로 밀림)' : '')];
  return ['ok' => true, 'done' => true] + $c;
}
// 지금 단계: [이름, 종류(wait|pay|soon|on|exp|end|done|void), 남은 날]
function deal_phase(array $c, string $today): array {
  $st = (string)($c['st'] ?? '');
  if ($st === '취소') return ['취소', 'void', null];
  if ($st === '서명 대기') return ['서명 대기', 'wait', null];
  if ($st === '서명됨') return deal_paid($c) > 0 ? ['일부 입금 · 남은 돈 ' . number_format(deal_due($c)) . '원', 'pay', null] : ['입금 대기', 'pay', null];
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

/* ── 7. 장부(C-42 공통 규격 §4) — 덧붙이기만 하는 한 파일(<ns>-book.jsonl.php). 손으로 두 번 적지 않음: 계약 서명 = 매출 + 매출채권 한 줄, 입금 = 입금 한 줄 ──
   sale: [t=sale, date, c 계약, inv 청구, q 견적, brn, co, codes [품목 코드], supply, vat, total] · pay: [t=pay, date, c, inv, amt, how, bank, last4]
   미수(매출채권) = 계약별 매출 합계 − 그 계약 입금 합(따로 적지 않고 늘 셈). 나이 = 청구일(매출 날짜)부터 오늘까지 */
function deal_book_path(string $ns): string { return gm_dir() . '/' . preg_replace('/[^a-z0-9_-]/', '', $ns) . '-book.jsonl.php'; }
function deal_book(string $ns): array { $p = deal_book_path($ns); if (!is_file($p)) return []; $o = [];
  foreach (file($p, FILE_IGNORE_NEW_LINES) as $l) { if (strncmp($l, '<?php', 5) === 0) continue; $r = json_decode($l, true); if (is_array($r) && isset($r['t'])) $o[] = $r; } return $o; }
function deal_book_add(string $ns, array $e): void { $p = deal_book_path($ns); $new = !is_file($p);
  file_put_contents($p, ($new ? "<?php http_response_code(404); exit; ?>\n" : '') . json_encode($e + ['at' => date('Y-m-d H:i:s')], JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND | LOCK_EX); @chmod($p, 0640); }
function deal_sale_entry(array $c, string $date, int $cost = 0, string $ch = 'online'): array {
  $codes = []; foreach ((array)$c['lines'] as $l) if (isset($l[4]) && $l[4] !== '') $codes[] = (string)$l[4];
  // 품목별 나눔(본사 취합 C-46): 줄 금액 비율로 공급가·원가를 나눔, 끝 원 단위는 마지막 줄에 맞춤 → 나눈 합 = 계약 공급가·원가
  $L = array_values(array_filter((array)$c['lines'], fn($l) => isset($l[4]) && $l[4] !== '')); $base = array_sum(array_map(fn($l) => (int)$l[3], $L)); $parts = []; $ss = 0; $cs = 0;
  foreach ($L as $i => $l) { $last = $i === count($L) - 1; $sp = $last ? (int)$c['supply'] - $ss : ($base ? (int)floor((int)$c['supply'] * (int)$l[3] / $base) : 0); $cp = $last ? $cost - $cs : ($base ? (int)floor($cost * (int)$l[3] / $base) : 0);
    $ss += $sp; $cs += $cp; $parts[] = [(string)$l[4], (int)$l[1], $sp, $cp]; }
  return ['t' => 'sale', 'date' => $date, 'c' => (string)$c['no'], 'inv' => (string)($c['inv'] ?? ''), 'q' => (string)($c['q'] ?? ''), 'brn' => (string)($c['party']['brn'] ?? ''), 'co' => (string)($c['party']['co'] ?? ''),
    'codes' => array_values(array_unique($codes)), 'supply' => (int)$c['supply'], 'vat' => (int)$c['vat'], 'total' => (int)$c['total'], 'cost' => $cost, 'ch' => $ch, 'parts' => $parts]; }
function deal_pay_entry(array $c, array $p): array { return ['t' => 'pay', 'date' => (string)$p['date'], 'c' => (string)$c['no'], 'inv' => (string)($c['inv'] ?? ''), 'brn' => (string)($c['party']['brn'] ?? ''), 'co' => (string)($c['party']['co'] ?? ''), 'amt' => (int)$p['amt'], 'how' => (string)$p['how'], 'bank' => (string)($p['bank'] ?? ''), 'last4' => (string)($p['last4'] ?? '')]; }
const DEAL_AGES = ['0-30' => '0~30일', '31-60' => '31~60일', '61+' => '61일 넘음'];
function deal_age_band(int $d): string { return $d <= 30 ? '0-30' : ($d <= 60 ? '31-60' : '61+'); }
// 미수: 계약마다 [c, inv, co, brn, date 청구일, total 매출, paid 받은 돈, due 남은 돈, age 일, band]. $asOf 날까지의 줄만 셈(월 마감 검산에 씀)
function deal_ar(array $book, string $asOf): array {
  $o = []; foreach ($book as $e) { if (!in_array($e['t'] ?? '', ['sale', 'pay'], true) || (string)($e['date'] ?? '') > $asOf) continue; $k = (string)$e['c'];
    if ($e['t'] === 'sale') $o[$k] = ($o[$k] ?? ['paid' => 0, 'total' => 0]) + ['c' => $k, 'inv' => (string)$e['inv'], 'co' => (string)$e['co'], 'brn' => (string)$e['brn'], 'date' => (string)$e['date'], 'q' => (string)($e['q'] ?? '')];
    if ($e['t'] === 'sale') $o[$k]['total'] += (int)$e['total'];
    if ($e['t'] === 'pay') { $o[$k] = $o[$k] ?? ['c' => $k, 'inv' => (string)$e['inv'], 'co' => (string)$e['co'], 'brn' => (string)$e['brn'], 'date' => (string)$e['date'], 'paid' => 0, 'total' => 0, 'q' => '']; $o[$k]['paid'] += (int)$e['amt']; } }
  foreach ($o as $k => $r) { $o[$k]['due'] = $r['total'] - $r['paid']; $o[$k]['age'] = (int)(new DateTimeImmutable($r['date']))->diff(new DateTimeImmutable($asOf))->days; $o[$k]['band'] = deal_age_band($o[$k]['age']); }
  return $o;
}
function deal_ar_open(array $book, string $asOf): array { return array_values(array_filter(deal_ar($book, $asOf), fn($r) => $r['due'] > 0)); }
// 월 마감 표: 달마다 [지난달 미수, 매출(합계), 입금, 미수 잔액 = 지난달 + 매출 − 입금, 검산 = 그달 말 계약별 남은 돈 합, 맞음]
function deal_close(array $book, string $today): array {
  $first = ''; foreach ($book as $e) if ($first === '' || (string)$e['date'] < $first) $first = (string)$e['date'];
  if ($first === '') return []; $o = []; $open = 0; $m = substr($first, 0, 7);
  while ($m <= substr($today, 0, 7)) { $s = 0; $sv = 0; $p = 0; $n = 0;
    foreach ($book as $e) if (str_starts_with((string)$e['date'], $m)) { if ($e['t'] === 'sale') { $s += (int)$e['total']; $sv += (int)$e['supply']; $n++; } elseif ($e['t'] === 'pay') $p += (int)$e['amt']; }
    $end = min($today, (new DateTimeImmutable($m . '-01'))->format('Y-m-t')); $close = $open + $s - $p; $chk = 0; foreach (deal_ar($book, $end) as $r) $chk += $r['due'];
    $o[$m] = ['open' => $open, 'sales' => $s, 'supply' => $sv, 'vat' => $s - $sv, 'n' => $n, 'pays' => $p, 'close' => $close, 'chk' => $chk, 'ok' => $chk === $close, 'end' => $end];
    $open = $close; $m = (new DateTimeImmutable($m . '-01'))->modify('+1 month')->format('Y-m'); }
  return $o;
}

/* ── 8. 현장 계약·오프라인 판매 · 비용 · 손익표 · 현금흐름표(C-44, 공통 규격 §8 — 지마당은 재고 없음, 원가 = 사람 시간) ──
   판매 경로: 온라인 문의(견적→계약) · 현장 · 행사 · 도매. 오프라인 판매 저장 = 매출 + (바로 받으면) 입금, 외상이면 받을 돈 — 한 번에
   기본값(품목 코드의 비공개 값)과 다른 단가를 넣으면 '바꾼 값'과 이유 한 줄을 남김. 목록에 없는 것은 '기타' 코드로 이름·값 직접 */
const DEAL_CH = ['online' => '온라인 문의', 'site' => '현장', 'event' => '행사', 'whole' => '도매'];
const DEAL_EXP = ['ship' => '택배·배송', 'fee' => '수수료(카드·플랫폼)', 'tool' => '도구·구독', 'ad' => '광고비', 'out' => '외주', 'etc' => '기타'];
// $in: date, co, brn(선택), code, name(기타일 때), qty, unit(빈칸 = 기본값), disc(원), vatin(단가에 부가세 포함?), why(바꾼 값 이유), ch, pay(now|credit), how, bank, last4
// $def: [code => [이름, 기본 단가(공급가), 단위 원가]] — 브랜드가 넘김. 돌려줌: ['ok', 'c' 번호, 'sale' 장부 줄, 'pay' 장부 줄|null, 'changed' bool]
function deal_offline_sale(array $in, array $def, array $nos, string $now = 'now'): array {
  $t = new DateTimeImmutable($now); $date = (string)($in['date'] ?? ''); $today = $t->format('Y-m-d');
  if (!deal_ymd($date) || $date > $today) return ['ok' => false, 'err' => '판매 날짜를 바르게 넣으세요(앞날짜 안 됨)'];
  $ch = (string)($in['ch'] ?? ''); if (!isset(DEAL_CH[$ch]) || $ch === 'online') return ['ok' => false, 'err' => '판매 경로(현장·행사·도매)를 고르세요 — 온라인 문의는 견적→계약 흐름으로'];
  $co = mb_substr(trim((string)($in['co'] ?? '')), 0, 30); if (mb_strlen($co) < 2) return ['ok' => false, 'err' => '거래처(상호·이름)를 적으세요'];
  $brn = preg_replace('/\D/', '', (string)($in['brn'] ?? '')) ?? ''; if ($brn !== '' && !gm_brn_ok($brn)) return ['ok' => false, 'err' => '사업자등록번호가 맞지 않습니다(없으면 비워 두기)'];
  $code = (string)($in['code'] ?? ''); $etc = str_ends_with($code, '-ETC-001');
  if (!$etc && (!isset($def[$code]) || $code === 'stock')) return ['ok' => false, 'err' => '품목 코드를 고르세요'];
  $name = $etc ? mb_substr(trim((string)($in['name'] ?? '')), 0, 40) : (string)$def[$code][0]; if ($etc && mb_strlen($name) < 2) return ['ok' => false, 'err' => '기타 품목 이름을 적으세요'];
  $qty = (int)($in['qty'] ?? 0); if ($qty < 1 || $qty > 999) return ['ok' => false, 'err' => '수량은 1~999'];
  $u0 = $etc ? null : (int)$def[$code][1]; $raw = trim((string)($in['unit'] ?? '')); $unit = $raw === '' ? $u0 : (int)preg_replace('/\D/', '', $raw);
  if ($unit === null || $unit <= 0) return ['ok' => false, 'err' => $etc ? '기타 품목은 단가를 넣어야 합니다' : '단가를 바르게 넣으세요'];
  $vatin = !empty($in['vatin']); $disc = (int)preg_replace('/\D/', '', (string)($in['disc'] ?? ''));
  $gross = $unit * $qty - $disc; if ($gross <= 0) return ['ok' => false, 'err' => '할인이 금액보다 큽니다'];
  if ($vatin) { $supply = (int)round($gross / 1.1); $vat = $gross - $supply; } else { $supply = $gross; $vat = intdiv($supply, 10); }
  $changed = $etc || $unit !== $u0 || $disc > 0 || $vatin; $why = mb_substr(trim((string)($in['why'] ?? '')), 0, 60);
  if (!$etc && ($unit !== $u0 || $disc > 0) && mb_strlen($why) < 2) return ['ok' => false, 'err' => '기본값(' . number_format((int)$u0) . '원)과 다른 값·할인을 넣었습니다 — 이유 한 줄(행사가·묶음 등)을 적으세요'];
  $cost = $etc ? (int)preg_replace('/\D/', '', (string)($in['cost'] ?? '0')) : (int)$def[$code][2] * $qty;
  $stk = !$etc && !empty($def['stock']) && isset($in['book']);   // 재고 켠 브랜드: 원가 = 수량 × 이동평균 단가, 남은 수량보다 많이 팔기 막음
  if ($stk) { $st = deal_stock((array)$in['book'], $date)[$code] ?? ['qty' => 0, 'avg' => 0]; if ($st['qty'] < $qty) return ['ok' => false, 'err' => '남은 재고(' . $st['qty'] . ')보다 많습니다']; $cost = $st['avg'] * $qty; }
  $no = deal_doc_next($nos, 'C', $date); $inv = 'INV-' . substr($no, 2);
  $sale = ['t' => 'sale', 'date' => $date, 'c' => $no, 'inv' => $inv, 'q' => '', 'brn' => $brn, 'co' => $co, 'codes' => [$code], 'supply' => $supply, 'vat' => $vat, 'total' => $supply + $vat, 'cost' => $cost, 'ch' => $ch, 'parts' => [[$code, $qty, $supply, $cost]],
    'item' => ['stock' => $stk, 'name' => $name, 'qty' => $qty, 'unit' => $unit, 'def' => $u0, 'disc' => $disc, 'vatin' => $vatin, 'changed' => $changed, 'why' => $why]];
  $pay = null;
  if (($in['pay'] ?? '') === 'now') { $how = (string)($in['how'] ?? ''); if (!isset(DEAL_PAY_HOW[$how])) return ['ok' => false, 'err' => '받은 방법(현금·카드·계좌 이체)을 고르세요'];
    $l4 = preg_replace('/\D/', '', (string)($in['last4'] ?? '')) ?? ''; if ($l4 !== '' && strlen($l4) !== 4) return ['ok' => false, 'err' => '카드·계좌 번호는 끝 4자리만'];
    $pay = ['t' => 'pay', 'date' => $date, 'c' => $no, 'inv' => $inv, 'brn' => $brn, 'co' => $co, 'amt' => $supply + $vat, 'how' => $how, 'bank' => mb_substr(trim((string)($in['bank'] ?? '')), 0, 20), 'last4' => $l4]; }
  elseif (($in['pay'] ?? '') !== 'credit') return ['ok' => false, 'err' => '바로 받았는지(현금·카드·이체) 외상인지 고르세요'];
  return ['ok' => true, 'c' => $no, 'sale' => $sale, 'pay' => $pay, 'changed' => $changed];
}
// 비용: [t=exp, date, kind, amt(부가세 포함 낸 돈), memo, paid 낸 날(빈칸 = 아직 안 냄 = 줄 돈), proof 증빙 메모]
function deal_expense(array $in, string $now = 'now'): array {
  $today = (new DateTimeImmutable($now))->format('Y-m-d'); $d = (string)($in['date'] ?? '');
  if (!deal_ymd($d) || $d > $today) return ['ok' => false, 'err' => '비용 날짜를 바르게 넣으세요'];
  $k = (string)($in['kind'] ?? ''); if (!isset(DEAL_EXP[$k])) return ['ok' => false, 'err' => '비용 항목을 고르세요'];
  $amt = (int)preg_replace('/\D/', '', (string)($in['amt'] ?? '')); if ($amt <= 0) return ['ok' => false, 'err' => '금액을 넣으세요'];
  $memo = mb_substr(trim((string)($in['memo'] ?? '')), 0, 60); if (mb_strlen($memo) < 2) return ['ok' => false, 'err' => '무엇에 쓴 돈인지 한 줄 적으세요'];
  if (preg_match('/\d{6,}/', preg_replace('/[\s-]/', '', $memo . ' ' . (string)($in['proof'] ?? '')) ?? '')) return ['ok' => false, 'err' => '메모·증빙 칸에 계좌·카드 번호 같은 긴 숫자는 적지 마세요'];
  $paid = !empty($in['unpaid']) ? '' : $d;
  return ['ok' => true, 'e' => ['t' => 'exp', 'id' => 'X-' . bin2hex(random_bytes(4)), 'date' => $d, 'kind' => $k, 'amt' => $amt, 'memo' => $memo, 'paid' => $paid, 'proof' => mb_substr(trim((string)($in['proof'] ?? '')), 0, 60)]];
}
// 비용을 나중에 냄(줄 돈 → 냄): 같은 비용 줄을 고치지 않고 [t=exppay, ref=비용 id] 한 줄을 덧붙임
function deal_book_exp_open(array $book): array { $paid = []; foreach ($book as $e) if ($e['t'] === 'exppay') $paid[(string)$e['ref']] = (string)$e['date'];
  $o = []; foreach ($book as $e) if ($e['t'] === 'exp' && (string)$e['paid'] === '' && !isset($paid[(string)$e['id']])) $o[] = $e; return $o; }
// 손익표(월): 매출(공급가) − 매출원가(용역 원가 = 사람 시간) = 매출총이익 − 판매관리비(비용, 부가세 뺀 값 ÷1.1) = 영업이익. 경로별 매출도
function deal_pl(array $book, string $today): array {
  $ms = []; foreach ($book as $e) if (in_array($e['t'], ['sale', 'exp'], true)) $ms[substr((string)$e['date'], 0, 7)] = 1; ksort($ms); $o = [];
  foreach (array_keys($ms) as $m) { $r = ['sales' => 0, 'on' => 0, 'off' => 0, 'cost' => 0, 'exp' => 0];
    foreach ($book as $e) { if (!str_starts_with((string)$e['date'], $m)) continue;
      if ($e['t'] === 'sale') { $r['sales'] += (int)$e['supply']; $r[(($e['ch'] ?? 'online') === 'online') ? 'on' : 'off'] += (int)$e['supply']; $r['cost'] += (int)($e['cost'] ?? 0); }
      if ($e['t'] === 'exp') $r['exp'] += (int)round((int)$e['amt'] / 1.1); }
    $r['gross'] = $r['sales'] - $r['cost']; $r['op'] = $r['gross'] - $r['exp']; $r['gm'] = $r['sales'] ? round($r['gross'] * 100 / $r['sales'], 1) : null; $r['om'] = $r['sales'] ? round($r['op'] * 100 / $r['sales'], 1) : null; $o[$m] = $r; }
  return $o;
}
// 현금흐름표(월): 기초 현금 + 들어온 돈(입금) − 나간 돈(낸 비용) = 기말 현금 · 검산 = 장부 처음부터 그달 말까지 입금 합 − 낸 비용 합. 장부 시작 = 0원 기준(통장 잔액과는 따로 맞춤)
function deal_cash(array $book, string $today): array {
  $out = function (array $e) use ($book): array { if ($e['t'] === 'exp' && (string)$e['paid'] !== '') return [(string)$e['paid'], (int)$e['amt']];
    if ($e['t'] === 'exppay') foreach ($book as $x) if ($x['t'] === 'exp' && (string)$x['id'] === (string)$e['ref']) return [(string)$e['date'], (int)$x['amt']]; return ['', 0]; };
  $first = ''; foreach ($book as $e) if ($first === '' || (string)$e['date'] < $first) $first = (string)$e['date']; if ($first === '') return [];
  $o = []; $open = 0; $m = substr($first, 0, 7);
  while ($m <= substr($today, 0, 7)) { $in = 0; $ot = 0; $end = min($today, (new DateTimeImmutable($m . '-01'))->format('Y-m-t')); $ci = 0; $co = 0;
    foreach ($book as $e) { if ($e['t'] === 'pay') { if (str_starts_with((string)$e['date'], $m)) $in += (int)$e['amt']; if ((string)$e['date'] <= $end) $ci += (int)$e['amt']; }
      [$d, $a] = $out($e); if ($d !== '') { if (str_starts_with($d, $m)) $ot += $a; if ($d <= $end) $co += $a; } }
    $close = $open + $in - $ot; $o[$m] = ['open' => $open, 'in' => $in, 'out' => $ot, 'close' => $close, 'chk' => $ci - $co, 'ok' => $ci - $co === $close]; $open = $close;
    $m = (new DateTimeImmutable($m . '-01'))->modify('+1 month')->format('Y-m'); }
  return $o;
}
/* ── 9. 재고(C-44 §8 — 켜고 끄는 설정: 브랜드가 deal_offline_sale 의 $def 에 'stock' => true 를 넘길 때만 씀. 지마당은 끔(ADV_STOCK = false)) ──
   입고 [t=in, id IN-YYMMDD-nn, date, code, qty, unit(단가), from(공급처)] · 출고 = 판매 줄의 item.qty(code) 또는 [t=out, code, qty, why 샘플·불량·반품]
   원가는 이동평균법 하나(세무 신고 방법과 다르면 세무사 확인 뒤 바꿈). 남은 수량 × 이동평균 단가 = 재고자산 */
function deal_stock(array $book, string $asOf = '9999-12-31'): array {
  $S = []; $ev = [];
  foreach ($book as $e) { if ((string)($e['date'] ?? '') > $asOf) continue;
    if ($e['t'] === 'in') $ev[] = [(string)$e['date'], 0, (string)$e['code'], (int)$e['qty'], (int)$e['unit']];
    if ($e['t'] === 'out') $ev[] = [(string)$e['date'], 1, (string)$e['code'], -(int)$e['qty'], 0];
    if ($e['t'] === 'sale' && !empty($e['item']['stock'])) $ev[] = [(string)$e['date'], 1, (string)$e['codes'][0], -(int)$e['item']['qty'], 0]; }
  usort($ev, fn($a, $b) => [$a[0], $a[1]] <=> [$b[0], $b[1]]);   // 같은 날은 입고 먼저
  foreach ($ev as [$d, $k, $c, $q, $u]) { $s = $S[$c] ?? ['qty' => 0, 'avg' => 0.0, 'in' => 0, 'out' => 0];
    if ($q > 0) { $s['avg'] = ($s['qty'] * $s['avg'] + $q * $u) / max(1, $s['qty'] + $q); $s['in'] += $q; } else $s['out'] -= $q;
    $s['qty'] += $q; $S[$c] = $s; }
  foreach ($S as $c => $s) { $S[$c]['avg'] = (int)round($s['avg']); $S[$c]['value'] = (int)round($s['qty'] * $s['avg']); }
  return $S;
}
// 입고 한 줄 만들기(검사만, 저장은 브랜드가 deal_book_add)
function deal_stock_in(array $in, array $nos, string $now = 'now'): array {
  $today = (new DateTimeImmutable($now))->format('Y-m-d'); $d = (string)($in['date'] ?? '');
  if (!deal_ymd($d) || $d > $today) return ['ok' => false, 'err' => '입고 날짜를 바르게 넣으세요'];
  $q = (int)($in['qty'] ?? 0); $u = (int)preg_replace('/\D/', '', (string)($in['unit'] ?? '')); if ($q < 1 || $u < 1) return ['ok' => false, 'err' => '수량·단가를 넣으세요'];
  $id = 'IN-' . (new DateTimeImmutable($d))->format('ymd') . '-' . sprintf('%02d', 1 + count(array_filter($nos, fn($x) => str_starts_with((string)$x, 'IN-' . (new DateTimeImmutable($d))->format('ymd') . '-'))));
  return ['ok' => true, 'e' => ['t' => 'in', 'id' => $id, 'date' => $d, 'code' => (string)($in['code'] ?? ''), 'qty' => $q, 'unit' => $u, 'from' => mb_substr(trim((string)($in['from'] ?? '')), 0, 30)]];
}
/* ── 10. 본사 취합(C-46, 공유\본사-취합-구조 §3) — 숫자만, 개인정보 0 ──
   줄 = 날짜 × 품목 코드 × 판매 경로. 품목에 묶이지 않는 숫자(현금·받을 돈·줄 돈·견적·계약·방문·문의)는 code '*'·ch '*' 줄에.
   $ev: 브랜드가 넘기는 날짜별 건수 [date => ['quotes'=>n,'contracts'=>n,'renew_or_rebuy'=>n,'visits'=>n,'inquiries'=>n]] · $stock: 재고 칸 켜기 */
const DEAL_HQ_COLS = ['qty_sold', 'sales_supply', 'vat', 'cogs', 'gross_profit', 'cash_in', 'cash_out', 'ar_balance', 'ap_balance', 'quotes', 'contracts', 'renew_or_rebuy', 'visits', 'inquiries'];
function deal_hq_rows(array $book, array $ev, string $from, string $to, bool $stock = false): array {
  $cols = array_merge(DEAL_HQ_COLS, $stock ? ['qty_in', 'qty_end', 'stock_value'] : []); $zero = array_fill_keys($cols, 0); $R = [];
  $add = function (string $d, string $c, string $ch, string $k, int $v) use (&$R, $zero) { $key = $d . '|' . $c . '|' . $ch; $R[$key] = $R[$key] ?? ['date' => $d, 'code' => $c, 'ch' => $ch] + $zero; $R[$key][$k] += $v; };
  $vatOf = []; foreach ($book as $e) if ($e['t'] === 'sale') $vatOf[(string)$e['c']] = [(int)$e['vat'], (int)$e['supply']];
  $expPaid = []; foreach ($book as $e) if ($e['t'] === 'exppay') $expPaid[(string)$e['ref']] = (string)$e['date'];
  foreach ($book as $e) { $d = (string)($e['date'] ?? ''); if ($d < $from || $d > $to) continue;
    if ($e['t'] === 'sale') { $ch = (string)($e['ch'] ?? 'online'); $parts = (array)($e['parts'] ?? []) ?: [[(string)($e['codes'][0] ?? '?'), 1, (int)$e['supply'], (int)($e['cost'] ?? 0)]]; $vs = 0;
      foreach ($parts as $i => [$cd, $q, $sp, $cp]) { $v = $i === count($parts) - 1 ? (int)$e['vat'] - $vs : ((int)$e['supply'] ? (int)floor((int)$e['vat'] * $sp / (int)$e['supply']) : 0); $vs += $v;
        $add($d, $cd, $ch, 'qty_sold', (int)$q); $add($d, $cd, $ch, 'sales_supply', (int)$sp); $add($d, $cd, $ch, 'vat', $v); $add($d, $cd, $ch, 'cogs', (int)$cp); $add($d, $cd, $ch, 'gross_profit', (int)$sp - (int)$cp); } }
    if ($e['t'] === 'pay') $add($d, '*', '*', 'cash_in', (int)$e['amt']);
    if ($e['t'] === 'exp' && (string)$e['paid'] !== '') $add((string)$e['paid'], '*', '*', 'cash_out', (int)$e['amt']);
    if ($e['t'] === 'exppay') foreach ($book as $x) if ($x['t'] === 'exp' && (string)($x['id'] ?? '') === (string)$e['ref']) $add($d, '*', '*', 'cash_out', (int)$x['amt']);
    if ($stock && $e['t'] === 'in') $add($d, (string)$e['code'], '*', 'qty_in', (int)$e['qty']); }
  $days = []; for ($t = new DateTimeImmutable($from); $t->format('Y-m-d') <= $to; $t = $t->modify('+1 day')) $days[] = $t->format('Y-m-d');
  foreach ($days as $d) { $ar = 0; foreach (deal_ar($book, $d) as $r) $ar += $r['due']; $ap = 0;
    foreach ($book as $e) if ($e['t'] === 'exp' && (string)$e['date'] <= $d && ((string)$e['paid'] === '' || (string)$e['paid'] > $d) && (!isset($expPaid[(string)($e['id'] ?? '')]) || $expPaid[(string)$e['id']] > $d)) $ap += (int)$e['amt'];
    $add($d, '*', '*', 'ar_balance', $ar); $add($d, '*', '*', 'ap_balance', $ap);
    foreach (['quotes', 'contracts', 'renew_or_rebuy', 'visits', 'inquiries'] as $k) if (!empty($ev[$d][$k])) $add($d, '*', '*', $k, (int)$ev[$d][$k]);
    if ($stock) foreach (deal_stock($book, $d) as $cd => $st) { $add($d, $cd, '*', 'qty_end', (int)$st['qty']); $add($d, $cd, '*', 'stock_value', (int)$st['value']); } }
  $rows = array_values($R); usort($rows, fn($a, $b) => [$a['date'], $a['code'], $a['ch']] <=> [$b['date'], $b['code'], $b['ch']]);
  $sum = $zero; foreach ($rows as $r) foreach (['qty_sold', 'sales_supply', 'vat', 'cogs', 'gross_profit', 'cash_in', 'cash_out', 'quotes', 'contracts', 'renew_or_rebuy', 'visits', 'inquiries'] + ($stock ? [12 => 'qty_in'] : []) as $k) $sum[$k] += $r[$k];
  unset($sum['ar_balance'], $sum['ap_balance'], $sum['qty_end'], $sum['stock_value']);   // 잔액 칸은 합하지 않음(마지막 날 값을 봄)
  return ['cols' => $cols, 'rows' => $rows, 'sum' => $sum];
}
// 서명: hex(HMAC-SHA256(키, "from|to|ts")), ts = 유닉스 초, 앞뒤 300초 안만
function deal_hq_sig(string $key, string $from, string $to, int $ts): string { return hash_hmac('sha256', $from . '|' . $to . '|' . $ts, $key); }
function deal_hq_ok(string $key, string $from, string $to, string $ts, string $sig, int $now): bool {
  return $key !== '' && strlen($key) >= 32 && ctype_digit($ts) && abs($now - (int)$ts) <= 300 && preg_match('/^[a-f0-9]{64}$/', $sig) && hash_equals(deal_hq_sig($key, $from, $to, (int)$ts), $sig); }

