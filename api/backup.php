<?php
// data/ 백업 받기(C-43 기본 12줄 9번). 백업 PC의 tools/backup_pull.php 만 부릅니다.
// - 백업 열쇠(X-Backup-Token)가 맞아야 함. 서버에는 열쇠의 sha256 과 공개키만 있음(data/backup.json.php, 배포 때 GitHub Secrets 로 만듦).
// - https 만(이 PC 시험 127.0.0.1 은 예외). 10분에 한 번만. 받을 때마다 감사 로그(건수·크기만).
// - 돌려주는 것은 공개키로 잠근 묶음이라, 서버도 중간에서도 열 수 없습니다.
declare(strict_types=1);
require __DIR__ . '/_lib.php';
require __DIR__ . '/_sec.php';
require __DIR__ . '/_backup.php';
header('Content-Type: application/json; charset=utf-8'); header('X-Content-Type-Options: nosniff'); header('Cache-Control: no-store'); header('X-Robots-Tag: noindex');
$local = in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
$https = (($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off') || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
if (!$https && !$local) { http_response_code(403); exit('{"error":"https"}'); }
$cfg = eco_read_json('backup');
$tok = (string)($_SERVER['HTTP_X_BACKUP_TOKEN'] ?? '');
if (empty($cfg['token_sha256']) || empty($cfg['pub'])) { http_response_code(404); exit('{}'); }   // 설정 전에는 없는 주소처럼
if ($tok === '' || !hash_equals((string)$cfg['token_sha256'], hash('sha256', $tok))) { sec_audit('backup_denied'); http_response_code(403); exit('{"error":"key"}'); }
$last = eco_read_json('backup-last');
if (!$local && (time() - (int)($last['t'] ?? 0)) < 600) { http_response_code(429); exit('{"error":"wait"}'); }
try {
  $files = backup_collect(eco_dir());
  $blob = backup_pack($files, (string)$cfg['pub'], date('c'));
} catch (Throwable $e) { http_response_code(500); exit((string)json_encode(['error' => $e->getMessage()], JSON_UNESCAPED_UNICODE)); }
eco_write_json('backup-last', ['t' => time()]);
sec_audit('backup', ['n' => count($files), 'bytes' => array_sum(array_column($files, 'size'))]);
echo $blob;
