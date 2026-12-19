<?php
// 에코레버 data/ 백업 받기(C-43 기본 12줄 9번) — 백업 PC에서 하루 한 번.
//   php tools/backup_pull.php [저장 폴더] [주소]
//     저장 폴더 기본: G:/내 드라이브/에코레버-백업 (Google Drive 데스크톱이 이미 올림, 무료 범위)
//     주소 기본: https://www.ecolever.co.kr/api/backup.php
//   php tools/backup_pull.php --restore 백업파일 풀폴더   (풀어서 폴더에만 씀. 서버에 올리지 않음)
// 열쇠·개인키: ~/.ecolever/backup/token, ~/.ecolever/backup/private.pem (tools/backup_setup.php 가 만듦, 저장소·Drive 밖)
// 받을 때마다 바로 풀어 보고(복원 시험) 해시가 다 맞을 때만 저장합니다. 잠긴 파일만 Drive 에 둡니다.
// 남기는 것: 최근 30일 + 달마다 첫 파일 12달. 기록(backup-log.txt)에는 날짜·개수·크기·결과만.
declare(strict_types=1);
date_default_timezone_set('Asia/Seoul');   // 파일 이름 날짜·정리 기준 = 한국 날짜
$_SERVER['SCRIPT_FILENAME'] = __FILE__;
require __DIR__ . '/../api/_backup.php';
$home = rtrim((string)(getenv('USERPROFILE') ?: getenv('HOME')), '/\\');
$kdir = $home . '/.ecolever/backup';

if (($argv[1] ?? '') === '--restore') {
  [$src, $outDir] = [$argv[2] ?? '', $argv[3] ?? ''];
  if ($src === '' || $outDir === '') { fwrite(STDERR, "쓰는 법: --restore 백업파일 풀폴더\n"); exit(2); }
  $r = backup_unpack((string)file_get_contents($src), (string)file_get_contents("$kdir/private.pem"));
  foreach ($r['files'] as $n => $b) { $p = "$outDir/$n"; @mkdir(dirname($p), 0700, true); file_put_contents($p, $b); }
  echo "풀었음: " . count($r['files']) . "개 ($r[at]) → $outDir\n"; exit(0);
}

$dest = $argv[1] ?? 'G:/내 드라이브/에코레버-백업';
$url = $argv[2] ?? 'https://www.ecolever.co.kr/api/backup.php';
$log = function (string $m) use ($dest) { @file_put_contents("$dest/backup-log.txt", date('Y-m-d H:i') . " $m\n", FILE_APPEND); echo "$m\n"; };
if (!is_dir($dest) && !@mkdir($dest, 0700, true)) { fwrite(STDERR, "저장 폴더를 못 만듦: $dest\n"); exit(1); }
$tok = trim((string)@file_get_contents("$kdir/token")); $priv = (string)@file_get_contents("$kdir/private.pem");
if ($tok === '' || $priv === '') { $log('실패 열쇠 없음(tools/backup_setup.php 먼저)'); exit(1); }

// 받기: curl 확장이 있으면 그것으로, 없으면 curl.exe 로(열쇠는 명령줄에 안 보이게 머리글 파일로)
$body = ''; $code = 0;
if (function_exists('curl_init')) {
  $c = curl_init($url);
  curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => ["X-Backup-Token: $tok"], CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 120, CURLOPT_SSL_VERIFYPEER => true]);
  $body = (string)curl_exec($c); $code = (int)curl_getinfo($c, CURLINFO_HTTP_CODE); curl_close($c);
} else {
  $hf = tempnam(sys_get_temp_dir(), 'bk'); file_put_contents($hf, "X-Backup-Token: $tok\n");
  $of = tempnam(sys_get_temp_dir(), 'bk');
  $code = (int)trim((string)shell_exec('curl -sS -m 120 -o ' . escapeshellarg($of) . ' -w "%{http_code}" -H @' . escapeshellarg($hf) . ' ' . escapeshellarg($url)));
  $body = (string)file_get_contents($of); @unlink($hf); @unlink($of);
}
if ($code !== 200) { $log("실패 HTTP $code"); exit(1); }

// 복원 시험: 바로 풀어서 해시를 모두 맞춰 봄
try { $r = backup_unpack($body, $priv); } catch (Throwable $e) { $log('실패 복원 시험: ' . $e->getMessage()); exit(1); }
$name = 'ecolever-data-' . date('Y-m-d') . '.json.enc';
file_put_contents("$dest/$name.tmp", $body); rename("$dest/$name.tmp", "$dest/$name");
$bytes = array_sum(array_map('strlen', $r['files']));
$log("성공 $name 파일 " . count($r['files']) . "개 · " . number_format($bytes) . "바이트 · 복원 시험 통과");

// 정리: 최근 30일 + 달마다 첫 파일 12달
$keep = []; $monthFirst = [];
$all = glob("$dest/ecolever-data-????-??-??.json.enc") ?: []; sort($all);
foreach ($all as $f) { $d = substr(basename($f), 14, 10); $m = substr($d, 0, 7); if (!isset($monthFirst[$m])) $monthFirst[$m] = $f; }
$cut = date('Y-m-d', strtotime('-30 days')); $mcut = date('Y-m', strtotime('-12 months'));
foreach ($all as $f) { $d = substr(basename($f), 14, 10); if ($d >= $cut || (in_array($f, $monthFirst, true) && substr($d, 0, 7) > $mcut)) $keep[] = $f; }
$gone = 0; foreach (array_diff($all, $keep) as $f) { if (@unlink($f)) $gone++; }
if ($gone) $log("정리 오래된 백업 {$gone}개 지움");
