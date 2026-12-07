<?php
// 원자료 읽기 속도 관문(설계: 하루 10만 줄 1초 안). 저장소 맨 위에서: php tools/bench_events.php
// 쓰지 않는 먼 달(2099-01)에 가짜 10만 줄을 만들어 _ev.php 의 ev_each() 로 하루치를 한 줄씩 읽고 칸별로 센 뒤 지웁니다.
declare(strict_types=1);
$_SERVER['SCRIPT_FILENAME'] = __FILE__;
require __DIR__ . '/../api/_ev.php';
$N = 100000; $day = '2099-01-15'; $f = eco_dir() . '/events-2099-01.jsonl.php';
$evs = EV_NAMES; $refs = EV_REFS; $fh = fopen($f, 'wb'); fwrite($fh, ECO_GUARD);
for ($i = 0; $i < $N; $i++) {
  $row = ['t' => $day . 'T' . sprintf('%02d:%02d:%02d', intdiv($i, 3600) % 24, intdiv($i, 60) % 60, $i % 60), 'v' => substr(md5((string)($i % 9000)), 0, 12), 'sn' => 1 + $i % 3,
    'ev' => $evs[$i % count($evs)], 'p' => '/', 'ref' => $refs[$i % count($refs)], 'utm' => $i % 7 ? '' : 'dm/email/dm12b', 'dv' => 'm', 'os' => 'ios', 'br' => 'safari', 'nv' => 'new', 'x' => ''];
  fwrite($fh, json_encode($row, JSON_UNESCAPED_SLASHES) . "\n");
}
// 앞뒤 날짜 줄도 섞어 날짜 거르기까지 잼
fwrite($fh, json_encode(['t' => '2099-01-16T00:00:00', 'v' => 'x', 'sn' => 1, 'ev' => 'view', 'p' => '/', 'ref' => 'direct', 'utm' => '', 'dv' => 'd', 'os' => 'win', 'br' => 'chrome', 'nv' => 'new', 'x' => '']) . "\n");
fclose($fh);
$t0 = microtime(true); $n = 0; $by = [];
ev_each($day, $day, function (array $r) use (&$n, &$by): void { $n++; $k = $r['ref'] . '|' . $r['dv']; $by[$k] = ($by[$k] ?? 0) + 1; });
$sec = microtime(true) - $t0;
// 옛 줄(12/7 #139 첫 판: 세션 칸 's', 제외 이름 'qa')도 새 이름(sn·inside)으로 읽히는지
file_put_contents($f, '{"t":"2099-01-20T09:00:00","v":"aaaaaaaaaaaa","s":3,"ev":"view","p":"/","ref":"dm","utm":"","dv":"m","os":"ios","br":"safari","nv":"new","x":""}' . "\n", FILE_APPEND);
$old = []; ev_each('2099-01-20', '2099-01-20', function (array $r) use (&$old): void { $old[] = $r; });
$xf = eco_dir() . '/evx-2099-01.json.php'; file_put_contents($xf, ECO_GUARD . '{"2099-01-20":{"bot":2,"qa":1}}');
$sk = ev_skips('2099-01-01', '2099-01-31'); @unlink($xf); @unlink($f);
if (count($old) !== 1 || ($old[0]['sn'] ?? null) !== 3 || isset($old[0]['s']) || array_keys($old[0])[2] !== 'sn') { fwrite(STDERR, "옛 줄 's' 를 'sn' 으로 못 읽음: " . json_encode($old) . "\n"); exit(1); }
if ($sk['inside'] !== 1 || $sk['bot'] !== 2 || isset($sk['qa'])) { fwrite(STDERR, "옛 제외 이름 'qa' 를 'inside' 로 못 읽음: " . json_encode($sk) . "\n"); exit(1); }
echo "옛 줄 읽기 통과: s→sn, qa→inside\n";
printf("원자료 읽기: %d줄 %.3f초 (교차 칸 %d개)\n", $n, $sec, count($by));
if ($n !== $N) { fwrite(STDERR, "줄 수가 다름: $n ≠ $N\n"); exit(1); }
if ($sec > 1.0) { fwrite(STDERR, "하루 10만 줄이 1초를 넘음\n"); exit(1); }
echo "통과: 하루 10만 줄 1초 안\n";
