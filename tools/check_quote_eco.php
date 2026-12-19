<?php
// php tools/check_quote_eco.php — 에코레버 견적 계산기 검사(정본 E-44)
// 저장소에 올리는 이 검사는 '가짜 값 표'(실제 원가·단가 아님)로 식과 규칙만 봅니다.
// 실제 값 표(data/eco-quote-rates.json.php)가 있으면 원가표 1쪽 ③의 숫자와 1원 단위로도 대조합니다(그 숫자는 data/eco-quote-expect.json.php, 저장소 밖).
require __DIR__ . '/../api/_lib.php';
require __DIR__ . '/../api/_quote_eco.php';
$n = 0; $bad = 0;
function ok($v, $m) { global $n, $bad; $n++; if (!$v) { $bad++; echo "실패: $m\n"; } }

// 가짜 값 표: 숫자는 손계산이 쉬운 값(실제와 다름)
$F = ['bag' => 10, 'bag2' => 20, 'sell1' => 110, 'sell2' => 200, 'ink' => 3, 'ink_min' => 10, 'plate' => 50, 'add' => 40,
  'per_box' => 10, 'g1' => 0.1, 'g2' => 0.2, 'box_kg' => 0, 'box_base_cm' => 50, 'thick' => 1,
  'tiers' => [[1, 55, 5], [2, 60, 7], [30, 160, 9]], 'H' => 100, 'I' => 0.5, 't_base' => 1, 't_print' => 2, 't_per1000' => 0,
  'min_plain' => 5, 'min_print' => 10, 'pack' => ['10장 묶음' => 1]];

// 인쇄 없음 1칼라 5장: 가방 50 + 택배(0.5kg·55cm → 5) + 사람 1h×100×1.5=150 = 205, 공급가 550
$r = eco_quote_calc(['qty' => 5, 'color' => 1], $F);
ok(($r['cost'] ?? 0) === 205 && $r['supply'] === 550, '인쇄 없음 1칼라 5장 ' . json_encode($r, JSON_UNESCAPED_UNICODE));
// 2칼라 앞면 1도 12장: 가방 240 + 인쇄 50+12×3=86 + 택배(10장 2kg·60cm→7, 2장 0.4kg·52cm→5)=12 + 왕복 24 + 사람 3h×150=450 = 812, 공급가 (200+40)×12=2880
$r = eco_quote_calc(['qty' => 12, 'color' => 2, 'sides' => 1, 'inks' => 1], $F);
ok(($r['cost'] ?? 0) === 812 && $r['supply'] === 2880, '2칼라 앞면 1도 12장 ' . json_encode($r, JSON_UNESCAPED_UNICODE));
// 인쇄 10장 아래도 10장 값: 2칼라 양면 2도 10장 → 판 4 × (50 + 10×3) = 320
$r = eco_quote_calc(['qty' => 10, 'color' => 2, 'sides' => 2, 'inks' => 2], $F);
ok(strpos(implode(' ', $r['basis'] ?? []), '= 320') !== false && $r['supply'] === (200 + 4 * 40) * 10, '판 수 = 면 × 색');
// 납품지 2곳(인쇄 없음 1칼라 10장 → 5장씩 5+5, 한 곳이면 10장 1상자 7): 추가 택배 3 이 공급가에 붙음
$r = eco_quote_calc(['qty' => 10, 'color' => 1, 'places' => 2], $F);
ok($r['supply'] === 1103 && count($r['lines']) === 2, '추가 납품지 택배 ' . json_encode($r['lines'] ?? null, JSON_UNESCAPED_UNICODE));
// 납품 묶음은 원가에만
$a = eco_quote_calc(['qty' => 10, 'color' => 1], $F); $b = eco_quote_calc(['qty' => 10, 'color' => 1, 'pack' => '10장 묶음'], $F);
ok($b['cost'] - $a['cost'] === 10 && $b['supply'] === $a['supply'], '납품 묶음 원가');
// 막는 것
foreach ([[['qty' => 4, 'color' => 1], '부터'], [['qty' => 9, 'color' => 2, 'sides' => 1, 'inks' => 1], '부터'], [['qty' => 50, 'color' => 1, 'sides' => 2, 'inks' => 1], 'ECO'],
  [['qty' => 50, 'color' => 3], '칼라'], [['qty' => 50, 'color' => 1, 'sides' => 1, 'inks' => 0], '둘 다'], [['qty' => 50, 'color' => 1, 'pack' => '없는 것'], '묶음'],
  [['qty' => 5, 'color' => 1, 'places' => 6], '납품지']] as [$in, $w])
  ok(strpos(eco_quote_calc($in, $F)['error'] ?? '', $w) !== false, "막음: $w " . json_encode($in, JSON_UNESCAPED_UNICODE));
ok(strpos(eco_quote_calc(['qty' => 5, 'color' => 1], [])['error'] ?? '', '값 표 없음') === 0, '값 표 없으면 오류');
// 견적 줄 = 공급가
$r = eco_quote_calc(['qty' => 12, 'color' => 2, 'sides' => 1, 'inks' => 1, 'places' => 2], $F);
ok(array_sum(array_column($r['lines'], 3)) === $r['supply'], '줄 합 = 공급가');
// 공개 저장소에 실제 값이 없음: data/ 값 표(있을 때만)의 숫자가 저장소에 올리는 코드·검사 파일 어디에도 없는지 봄.
// 실제 숫자는 이 파일에 적지 않고 실행할 때 data/ 에서 읽음(검사 파일 자체가 값을 흘리지 않게).
$RV = eco_read_json(ECO_QUOTE_RATES);
if ($RV) {
  $nums = [];
  // 비공개 값만 봄: 가방 매입가·인쇄 단가·판비·인쇄 덧값·시간 값·2칼라 단가(공개 택배 요금·최소 수량은 공개 정보라 뺌)
  foreach (['bag', 'bag2', 'ink', 'plate', 'add', 'H', 'sell2'] as $k) if (isset($RV[$k]) && is_numeric($RV[$k])) $nums[(string)$RV[$k]] = 1;
  $leak = [];
  foreach (['api/_quote_eco.php', 'api/_deal_eco.php', 'api/_deal.php', 'tools/check_quote_eco.php'] as $f) {
    $s = (string)file_get_contents(__DIR__ . '/../' . $f);
    foreach (array_keys($nums) as $x) if (preg_match('/(?<![\d.])' . preg_quote((string)$x, '/') . '(?![\d.])/', $s)) $leak[] = "$f";
  }
  ok(!$leak, '저장소 파일에 실제 값 숫자 없음 ' . implode(',', array_unique($leak)));
}

// 공통 엔진(_deal.php, 지마당과 같은 파일)에 꽂아 보기
require __DIR__ . '/../api/_deal_eco.php';
ok(DEAL_VER === '2026-12-19.5', '엔진 버전 ' . DEAL_VER);
$q = eco_deal_quote(['qty' => 12, 'color' => 2, 'sides' => 1, 'inks' => 1], ['now' => '2026-12-18 10:00'], $F);
ok(($q['ok'] ?? false) && $q['supply'] === 2880 && $q['vat'] === 288 && $q['total'] === 3168 && $q['until'] === '2026-12-24' && strlen($q['hash']) === 64, '엔진 견적 ' . json_encode($q['err'] ?? '', JSON_UNESCAPED_UNICODE));
$e = eco_deal_quote(['qty' => 4, 'color' => 1], [], $F);
ok(!($e['ok'] ?? true) && strpos($e['err'], '부터') !== false, '계산기 오류 → 견적 안 나옴');
$G = $F; $G['sell1'] = 1;   // 값이 원가보다 낮으면 엔진이 막음
$e = eco_deal_quote(['qty' => 5, 'color' => 1], [], $G);
ok(!($e['ok'] ?? true) && strpos($e['err'], '원가 하한') !== false, '원가 하한');
ok(gm_brn_ok('5228702135') && !gm_brn_ok('5228702136'), '사업자번호 검증(우리 회사 522-87-02135)');
$s = deal_sign('5228702135');
ok(strpos(json_encode($s, JSON_UNESCAPED_UNICODE), '법인') !== false, '서명 방식: 영리법인 ' . json_encode($s, JSON_UNESCAPED_UNICODE));
ok(deal_next_no([['no' => 'Q-5228702135-001']], 'Q', '5228702135') === 'Q-5228702135-002', '견적 번호');
ok(gm_dir() === eco_dir(), 'data 폴더 같음');
// 기간 = 달력 달(총괄 12/18, 정기 납품도 같은 규칙): 엔진 deal_months·deal_add_months 를 그대로 씀
ok(deal_months('2027-01-01', '2027-03-31') === 3 && deal_months('2027-01-01', '2027-12-31') === 12 && deal_months('2027-02-01', '2027-02-28') === 1 && deal_months('2027-01-01', '2027-04-01') === 4, '달력 달 수');
ok(deal_add_months(new DateTimeImmutable('2027-01-31'), 1)->format('Y-m-d') === '2027-02-28', '같은 날짜 없는 달 = 그달 마지막 날');

// 실제 값 표 대조(있을 때만)
$R = eco_read_json(ECO_QUOTE_RATES); $E = eco_read_json('eco-quote-expect');
if ($R && $E) {
  foreach ($E as $e) { $r = eco_quote_calc($e['in'], $R); ok(($r['supply'] ?? -1) === $e['P'] && ($r['cost'] ?? -1) === $e['C'], '원가표 대조 ' . json_encode([$e, $r['supply'] ?? $r, $r['cost'] ?? null], JSON_UNESCAPED_UNICODE)); }
  echo '원가표 대조 ' . count($E) . "건\n";
} else echo "실제 값 표 없음 — 원가표 대조는 건너뜀\n";
echo $bad ? "실패 $bad / $n\n" : "통과 $n\n";
exit($bad ? 1 : 0);
