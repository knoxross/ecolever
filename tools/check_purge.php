<?php
// php tools/check_purge.php — 문의 자동 파기 대상 검사(C-43 기본 12줄 7번, 처리방침 '처리 완료 후 1년이 지나면 삭제')
// 가짜 문의 상태로만 봅니다(실제 data/ 를 읽거나 지우지 않음).
require __DIR__ . '/../api/_lib.php';
$n = 0; $bad = 0;
function ok($v, $m) { global $n, $bad; $n++; if (!$v) { $bad++; echo "실패: $m\n"; } }

$now = strtotime('2027-12-20 09:00');
$S = [
  'A' => ['st' => '종료', 'at' => '2026-12-19 09:00'],     // 366일 → 지움
  'B' => ['st' => '종료', 'at' => '2026-12-20 09:00'],     // 정확히 365일 → 지움
  'C' => ['st' => '종료', 'at' => '2026-12-21 09:00'],     // 364일 → 아직
  'D' => ['st' => '견적 발송', 'at' => '2025-01-01 09:00'],  // 종료가 아님 → 안 지움(처리 완료 전)
  'E' => ['st' => '접수'],                                  // 날짜 없음 → 안 지움
  'F' => ['st' => '종료', 'at' => ''],                      // 종료인데 날짜 없음 → 안 지움(모르면 지우지 않음)
  'G' => ['st' => '종료', 'at' => '2026-12-26 09:00'],     // 359일 → 7일 안 예정
];
ok(PURGE_DAYS === 365 && PURGE_WARN === 7, '기간 365일·예고 7일');
ok(inq_purge_due($S, $now, PURGE_DAYS) === ['A', 'B'], '오늘 지울 것 = A·B ' . json_encode(inq_purge_due($S, $now, PURGE_DAYS)));
ok(inq_purge_due($S, $now + PURGE_WARN * 86400, PURGE_DAYS) === ['A', 'B', 'C', 'G'], '7일 안 = A·B·C·G');
ok(inq_purge_due([], $now, PURGE_DAYS) === [], '빈 목록');

// 처리방침 글과 코드가 같은 기간인지
$h = (string)file_get_contents(__DIR__ . '/../index.html');
ok(strpos($h, '상담(처리) 완료 후 1년이 지나면 삭제합니다') !== false, '처리방침 보유 기간 1년 문구');
ok(strpos($h, 'Google LLC(미국)') !== false && strpos($h, '담당자 이름') !== false, '처리방침: 국외 이전·담당자 이름');
$a = (string)file_get_contents(__DIR__ . '/../api/admin.php');
ok(strpos($a, "sec_audit('inq_purge', ['n' => \$n, 'days' => PURGE_DAYS])") !== false, '감사 로그에는 건수만');

echo $bad ? "실패 $bad / $n\n" : "통과 $n\n";
exit($bad ? 1 : 0);
