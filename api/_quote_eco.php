<?php
// 에코레버 견적 계산기 (정본 E-44) — 지마당 공통 계약 엔진 deal_quote($calc, $input, $opt) 에 꽂는 '브랜드 계산기'
// 식은 공유 문서 '에코레버 견적 원가표 1쪽' ②와 같습니다. 값(원가·단가·택배 요금)은 이 파일에 없고
// data/eco-quote-rates.json.php(저장소에 올리지 않음, 관리 화면 전용)에서 읽습니다. 공개 화면 가격 0(E-19·E-41).
//
// 입력  : qty(장) · color(1|2 가방) · sides(인쇄 면 0|1|2) · inks(색 수 0|1|2) · places(납품지 수 ≥1) · pack(납품 묶음 이름, 없으면 '')
// 돌려줌: ['lines'=>[[칸, 수량, 단가, 금액]…], 'supply'=>공급가, 'cost'=>원가, 'basis'=>[근거 줄…]]  — 틀리면 ['error'=>사유]
// 엔진이 원가 하한(공급가 < 원가면 견적 안 나옴)·부가세·합계·견적 번호·유효 7일·지문값을 붙입니다.

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) { http_response_code(404); exit; }
if (!defined('ECO_QUOTE_RATES')) define('ECO_QUOTE_RATES', 'eco-quote-rates');

// 값 표 읽기(없으면 빈 배열 → 계산기가 '값 표 없음' 오류를 돌려줌)
function eco_quote_rates(): array { return function_exists('eco_read_json') ? eco_read_json(ECO_QUOTE_RATES) : []; }

// 택배 한 상자 값: 무게·크기 중 큰 단계(우체국 창구 등기소포 표, R['tiers'] = [[kg, cm, 원], …])
function eco_quote_box_fee(int $n, int $color, array $R): int {
  $kg = $n * ($color === 1 ? $R['g1'] : $R['g2']) + $R['box_kg'];
  $cm = $R['box_base_cm'] + $n * $R['thick'];
  $wi = $si = -1;
  foreach ($R['tiers'] as $i => $t) {
    if ($wi < 0 && $kg <= $t[0]) $wi = $i;
    if ($si < 0 && $cm <= $t[1]) $si = $i;
  }
  if ($wi < 0 || $si < 0) return -1;   // 한 상자 한도(30kg·160cm) 넘음
  return (int)$R['tiers'][max($wi, $si)][2];
}
// 한 곳으로 보내는 택배: per_box 장씩 상자로 나눔
function eco_quote_ship(int $q, int $color, array $R): int {
  $s = 0;
  for ($left = $q; $left > 0; $left -= $R['per_box']) {
    $f = eco_quote_box_fee(min($left, $R['per_box']), $color, $R);
    if ($f < 0) return -1;
    $s += $f;
  }
  return $s;
}

function eco_quote_calc(array $in, ?array $R = null): array {
  $R = $R ?? eco_quote_rates();
  foreach (['bag', 'bag2', 'sell1', 'sell2', 'ink', 'ink_min', 'plate', 'add', 'per_box', 'g1', 'g2', 'box_kg', 'box_base_cm', 'thick', 'tiers', 'H', 'I', 't_base', 't_print', 't_per1000', 'min_plain', 'min_print'] as $k)
    if (!isset($R[$k])) return ['error' => "값 표 없음: $k"];
  $q = (int)($in['qty'] ?? 0); $color = (int)($in['color'] ?? 0);
  $sides = (int)($in['sides'] ?? 0); $inks = (int)($in['inks'] ?? 0); $places = max(1, (int)($in['places'] ?? 1));
  $pack = (string)($in['pack'] ?? '');
  if ($color !== 1 && $color !== 2) return ['error' => '가방은 1칼라 또는 2칼라'];
  if ($sides < 0 || $sides > 2 || $inks < 0 || $inks > 2) return ['error' => '인쇄 면·색 수는 0~2'];
  if (($sides === 0) !== ($inks === 0)) return ['error' => '인쇄 면과 색 수는 둘 다 0이거나 둘 다 1 이상'];
  if ($color === 1 && $sides > 1) return ['error' => '1칼라는 앞면에 ECO 글자가 있어 뒷면 한 면만 인쇄'];
  $passes = $sides * $inks;
  $min = $passes ? (int)$R['min_print'] : (int)$R['min_plain'];
  if ($q < $min) return ['error' => ($passes ? '로고 인쇄' : '인쇄 없는 주문') . " {$min}장부터"];
  if ($places > $q) return ['error' => '납품지가 수량보다 많음'];
  $packCost = 0;
  if ($pack !== '') { if (!isset($R['pack'][$pack])) return ['error' => "납품 묶음 값 없음: $pack"]; $packCost = (int)$R['pack'][$pack]; }

  // 택배: 한 곳 기준과 실제(납품지마다 고르게 나눔)
  $one = eco_quote_ship($q, $color, $R);
  $share = (int)ceil($q / $places); $out = 0;
  for ($k = 0, $left = $q; $k < $places; $k++) { $n = min($share, $left); $f = eco_quote_ship($n, $color, $R); if ($f < 0 || $one < 0) return ['error' => '상자 한도 넘음']; $out += $f; $left -= $n; }
  $tpam = $passes ? 2 * $one : 0;                                   // 인쇄소 왕복
  $print = $passes ? $passes * ((int)$R['plate'] + max($q, (int)$R['ink_min']) * (int)$R['ink']) : 0;
  $hours = $R['t_base'] + ($passes ? $R['t_print'] : 0) + $R['t_per1000'] * $q / 1000;
  $people = (int)round($hours * $R['H'] * (1 + $R['I']));
  $bagCost = $q * (int)($color === 1 ? $R['bag'] : $R['bag2']);
  $cost = $bagCost + $print + $out + $tpam + $people + $q * $packCost;

  $unit = (int)($color === 1 ? $R['sell1'] : $R['sell2']) + $passes * (int)$R['add'];
  $extraShip = $out - $one;
  $name = '에코백 ' . ($color === 1 ? '1칼라' : '2칼라') . ($passes ? ' · 로고 인쇄 ' . ($sides === 2 ? '양면' : ($color === 1 ? '뒷면' : '앞면')) . " {$inks}도" : ' · 인쇄 없음');
  $lines = [[$name . ' (택배비 포함, 한 곳)', $q, $unit, $unit * $q]];
  if ($extraShip > 0) $lines[] = ['추가 납품지 택배 (' . ($places - 1) . '곳)', $places - 1, 0, $extraShip];
  $supply = $unit * $q + $extraShip;

  $basis = [
    "가방 {$q} × " . ($color === 1 ? $R['bag'] : $R['bag2']) . " = $bagCost",
    $passes ? "인쇄 판 {$passes} × (판비 {$R['plate']} + max({$q}, {$R['ink_min']}) × {$R['ink']}) = $print" : '인쇄 없음',
    "택배 {$places}곳 = $out" . ($passes ? " + 인쇄소 왕복 $tpam" : ''),
    '사람 ' . round($hours, 3) . "h × {$R['H']} × " . (1 + $R['I']) . " = $people",
    $packCost ? "납품 묶음 {$pack} {$q} × $packCost = " . ($q * $packCost) : '납품 묶음 없음(0원)',
    "원가 $cost · 장당 값 $unit · 공급가 $supply",
  ];
  return ['lines' => $lines, 'supply' => $supply, 'cost' => $cost, 'basis' => $basis];
}
