<?php
// data/ 백업 묶기·풀기(C-43 기본 12줄 9번). 다른 PHP가 불러 쓰는 파일이라 주소로 열면 404.
// 서버는 '공개키'로만 잠급니다(openssl_seal, AES-256-CBC + RSA). 푸는 '개인키'는 백업 받는 PC에만 있어서, 서버가 털려도 지난 백업은 못 엽니다.
declare(strict_types=1);
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) { http_response_code(404); exit; }

const BACKUP_SKIP = '/^rate-[0-9a-f]+\.php$/';   // 접수 횟수 제한용 임시 파일은 빼고(몇 분 뒤 쓸모없음)

// $dir 아래 파일을 모두 읽어 [{n, size, sha256, b64}] 로. 하위 폴더도 'a/b' 이름으로 넣음.
function backup_collect(string $dir): array {
  $out = []; $base = rtrim(str_replace('\\', '/', $dir), '/') . '/';
  $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
  foreach ($it as $f) {
    if (!$f->isFile() || preg_match(BACKUP_SKIP, $f->getFilename())) continue;
    $n = substr(str_replace('\\', '/', $f->getPathname()), strlen($base));
    $b = (string)file_get_contents($f->getPathname());
    $out[] = ['n' => $n, 'size' => strlen($b), 'sha256' => hash('sha256', $b), 'b64' => base64_encode($b)];
  }
  usort($out, fn($a, $b) => strcmp($a['n'], $b['n']));
  return $out;
}

// 잠그기: 겉에는 개수·전체 크기·속 내용 해시만(파일 이름·내용 0), 속은 gzip + 봉투 암호화.
function backup_pack(array $files, string $pubPem, string $at): string {
  if (!function_exists('openssl_seal')) throw new RuntimeException('openssl 없음');
  $pub = openssl_pkey_get_public($pubPem); if (!$pub) throw new RuntimeException('공개키 읽기 실패');
  $plain = (string)gzencode((string)json_encode(['v' => 1, 'at' => $at, 'files' => $files], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), 9);
  $iv = random_bytes(16); $sealed = ''; $ek = [];
  if (openssl_seal($plain, $sealed, $ek, [$pub], 'aes-256-cbc', $iv) === false) throw new RuntimeException('잠그기 실패');
  return (string)json_encode(['v' => 1, 'at' => $at, 'n' => count($files), 'bytes' => array_sum(array_column($files, 'size')),
    'sha256' => hash('sha256', $plain), 'alg' => 'aes-256-cbc', 'ek' => base64_encode($ek[0]), 'iv' => base64_encode($iv), 'data' => base64_encode($sealed)]);
}

// 풀기 + 검사(복원 시험): 겉 해시·개수·파일마다 해시가 모두 맞아야 함. 틀리면 예외.
function backup_unpack(string $blob, string $privPem): array {
  $o = json_decode($blob, true); if (!is_array($o) || ($o['v'] ?? 0) !== 1) throw new RuntimeException('형식이 다름');
  $priv = openssl_pkey_get_private($privPem); if (!$priv) throw new RuntimeException('개인키 읽기 실패');
  $plain = '';
  if (!openssl_open((string)base64_decode((string)$o['data']), $plain, (string)base64_decode((string)$o['ek']), $priv, 'aes-256-cbc', (string)base64_decode((string)$o['iv']))) throw new RuntimeException('풀기 실패(키가 다름)');
  if (!hash_equals((string)$o['sha256'], hash('sha256', $plain))) throw new RuntimeException('속 내용 해시가 다름');
  $in = json_decode((string)gzdecode($plain), true); $files = $in['files'] ?? null;
  if (!is_array($files) || count($files) !== (int)$o['n']) throw new RuntimeException('파일 개수가 다름');
  $out = [];
  foreach ($files as $f) {
    $b = (string)base64_decode((string)$f['b64'], true);
    if (strlen($b) !== (int)$f['size'] || !hash_equals((string)$f['sha256'], hash('sha256', $b))) throw new RuntimeException('파일 해시가 다름: ' . $f['n']);
    if (!preg_match('#^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$#', (string)$f['n']) || strpos((string)$f['n'], '..') !== false) throw new RuntimeException('이상한 파일 이름');
    $out[(string)$f['n']] = $b;
  }
  return ['at' => (string)$o['at'], 'files' => $out];
}
