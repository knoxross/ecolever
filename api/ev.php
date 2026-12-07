<?php
// 원자료 받는 곳 — js/ev.js 가 이벤트마다 한 번 부릅니다. 기록 규칙은 _ev.php (세그먼트 분석 1단계, 대표님 12/7).
declare(strict_types=1);
require __DIR__ . '/_ev.php';
header('Content-Type: application/json; charset=utf-8'); header('X-Content-Type-Options: nosniff'); header('Cache-Control: no-store');
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { http_response_code(405); exit('{}'); }
$host = strtolower((string)preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
$orig = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
if ($orig !== '' && strtolower((string)parse_url($orig, PHP_URL_HOST)) !== $host) { http_response_code(403); exit('{}'); }
// 봇·직원·내부는 제한 전에 빼서 수만 셈. 사람은 같은 곳에서 10분에 300번까지
if (ev_skip_kind($_POST) === '' && !eco_rate_ok('ev-' . eco_visitor_key() . '-' . date('YmdH') . intdiv((int)date('i'), 10), 300, 600)) { http_response_code(429); exit('{}'); }
ev_write($_POST);
echo '{"ok":true}';
