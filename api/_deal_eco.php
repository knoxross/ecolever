<?php
// 에코레버 쪽 연결(정본 E-44): 공통 엔진 _deal.php(지마당과 같은 파일, 고치지 않음)가 부르는 공용 함수 4개를
// 에코레버 _lib.php 위에 얇게 두고, 에코레버 견적 계산기를 엔진의 deal_quote 에 꽂습니다.
// 엔진을 바꿀 때는 gmadang release/api/_deal.php 를 그대로 복사하고 DEAL_VER 를 맞춥니다(지금 2026-12-18.3).
if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) { http_response_code(404); exit; }
require_once __DIR__ . '/_lib.php';

if (!function_exists('gm_dir')) { function gm_dir(): string { return eco_dir(); } }
if (!function_exists('gm_read_json')) {
  function gm_read_json(string $p): array {
    if (!is_file($p)) return [];
    $j = preg_replace('/^<\?php.*?\?>\n/s', '', (string)file_get_contents($p));
    return json_decode((string)$j, true) ?: [];
  }
}
if (!function_exists('gm_write_json')) {
  function gm_write_json(string $p, array $v): void { file_put_contents($p, ECO_GUARD . json_encode($v, JSON_UNESCAPED_UNICODE), LOCK_EX); }
}
// 사업자등록번호 검증 숫자(국세청 공개 방식, 지마당 gm_brn_ok 와 같은 식)
if (!function_exists('gm_brn_ok')) {
  function gm_brn_ok(string $b): bool {
    if (!preg_match('/^\d{10}$/', $b)) return false;
    $w = [1, 3, 7, 1, 3, 7, 1, 3, 5]; $t = 0;
    for ($i = 0; $i < 9; $i++) $t += (int)$b[$i] * $w[$i];
    $t += intdiv((int)$b[8] * 5, 10);
    return (10 - $t % 10) % 10 === (int)$b[9];
  }
}
require_once __DIR__ . '/_deal.php';
require_once __DIR__ . '/_quote_eco.php';

const ECO_DEAL_NS = 'eco-deal';   // 거래처 저장 이름(data/eco-deal.json.php, 키 = 사업자등록번호)
// 에코레버 단계(지마당과 다른 것만 넘김): 견적 → 발주 → 계약 → 입금 → 제작 → 납품, 정기 납품은 끝나기 7일 전 안내 뒤 연장
const ECO_DEAL_STEPS = ['견적', '발주', '계약', '입금', '제작', '납품'];

// 견적 한 건: 계산기 → 엔진(원가 하한·줄 합 = 공급가·부가세·유효 7일·지문값)
function eco_deal_quote(array $in, array $opt = [], ?array $rates = null): array {
  $calc = function (array $x) use ($rates): array { return eco_quote_calc($x, $rates); };
  $q = deal_quote($calc, $in, $opt);
  if ($q['ok'] ?? false) $q['note'] = '택배비 포함(한 곳으로 보내는 경우) · 관리 화면 견적 전용';
  return $q;
}
