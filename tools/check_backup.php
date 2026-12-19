<?php
// php tools/check_backup.php — data/ 백업 묶기·풀기 검사(C-43 기본 12줄 9번). 가짜 폴더·시험용 키로만 봅니다.
declare(strict_types=1);
$_SERVER['SCRIPT_FILENAME'] = __FILE__;
require __DIR__ . '/../api/_backup.php';
$n = 0; $bad = 0;
function ok($v, $m) { global $n, $bad; $n++; if (!$v) { $bad++; echo "실패: $m\n"; } }

$tmp = sys_get_temp_dir() . '/eco-bk-' . bin2hex(random_bytes(4));
mkdir("$tmp/sub", 0700, true);
file_put_contents("$tmp/inquiry.jsonl.php", "<?php exit; ?>\n{\"id\":\"Q1\",\"phone\":\"010-0000-0000\"}\n");
file_put_contents("$tmp/ledger.json.php", str_repeat('가', 5000));
file_put_contents("$tmp/sub/x.json.php", "{}");
file_put_contents("$tmp/rate-0123abcd.php", "1");          // 임시 파일 → 빠져야 함
file_put_contents("$tmp/.htaccess", "Require all denied\n");

$cfg = ['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA];
if (getenv('OPENSSL_CONF')) $cfg['config'] = getenv('OPENSSL_CONF');
$k = openssl_pkey_new($cfg); openssl_pkey_export($k, $priv, null, $cfg); $pub = openssl_pkey_get_details($k)['key'];
$k2 = openssl_pkey_new($cfg); openssl_pkey_export($k2, $priv2, null, $cfg);

$files = backup_collect($tmp);
ok(array_column($files, 'n') === ['.htaccess', 'inquiry.jsonl.php', 'ledger.json.php', 'sub/x.json.php'], '모은 파일(임시 rate- 빠짐) ' . json_encode(array_column($files, 'n')));
$blob = backup_pack($files, $pub, '2026-12-20T09:00:00+09:00');
$o = json_decode($blob, true);
ok($o['n'] === 4 && $o['bytes'] === array_sum(array_column($files, 'size')), '겉: 개수·크기');
ok(strpos($blob, 'inquiry') === false && strpos($blob, '010-0000') === false && strpos($blob, 'ledger') === false, '겉에 파일 이름·내용 0');
$r = backup_unpack($blob, $priv);
ok(count($r['files']) === 4 && $r['files']['inquiry.jsonl.php'] === file_get_contents("$tmp/inquiry.jsonl.php") && $r['files']['ledger.json.php'] === file_get_contents("$tmp/ledger.json.php"), '풀면 바이트까지 같음');
$e = ''; try { backup_unpack($blob, $priv2); } catch (Throwable $x) { $e = $x->getMessage(); }
ok($e !== '', '다른 개인키로는 못 엶');
$t = $o; $t['sha256'] = str_repeat('0', 64); $e = ''; try { backup_unpack((string)json_encode($t), $priv); } catch (Throwable $x) { $e = $x->getMessage(); }
ok($e !== '', '해시를 바꾸면 거절');
$t = $o; $d = base64_decode($o['data']); $d[20] = chr(ord($d[20]) ^ 1); $t['data'] = base64_encode($d); $e = ''; try { backup_unpack((string)json_encode($t), $priv); } catch (Throwable $x) { $e = $x->getMessage(); }
ok($e !== '', '내용을 한 비트 바꾸면 거절');
$a = (string)file_get_contents(__DIR__ . '/../api/backup.php');
ok(strpos($a, "hash_equals((string)\$cfg['token_sha256']") !== false && strpos($a, "'error' => 'wait'") === false && strpos($a, '< 600') !== false, '주소: 열쇠 비교(hash_equals)·10분 제한');
ok(strpos($a, "sec_audit('backup', ['n' => count(\$files)") !== false, '감사 로그는 개수·크기만');

array_map('unlink', array_filter(glob("$tmp/{,.}*", GLOB_BRACE) ?: [], 'is_file')); @unlink("$tmp/sub/x.json.php"); @rmdir("$tmp/sub"); @rmdir($tmp);
echo $bad ? "실패 $bad / $n\n" : "통과 $n\n";
exit($bad ? 1 : 0);
