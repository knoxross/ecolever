<?php
// 백업 열쇠 만들기(처음 한 번, 백업 PC에서). php tools/backup_setup.php
// - ~/.ecolever/backup/ 에 개인키(private.pem)·열쇠(token)를 만듭니다(저장소·Drive 밖). 이미 있으면 다시 만들지 않습니다.
// - 서버에 넣을 값 두 개(열쇠 sha256, 공개키)를 secrets.txt 에 적습니다. 이 둘을 GitHub Secrets
//   BACKUP_TOKEN_SHA256, BACKUP_PUBKEY 로 넣으면(사람이 직접, 또는 승인 뒤) 다음 배포 때 서버 data/backup.json.php 가 만들어집니다.
// - 개인키를 잃으면 백업을 못 엽니다 → private.pem 사본을 USB 등 PC 밖 한 곳에 따로 두세요(Drive 의 백업 폴더에는 두지 않음).
declare(strict_types=1);
$home = rtrim((string)(getenv('USERPROFILE') ?: getenv('HOME')), '/\\');
$kdir = $home . '/.ecolever/backup';
@mkdir($kdir, 0700, true);
if (is_file("$kdir/private.pem")) { echo "이미 있음: $kdir/private.pem (다시 만들지 않음)\n"; exit(0); }
$cfg = ['private_key_bits' => 3072, 'private_key_type' => OPENSSL_KEYTYPE_RSA];
$cnf = getenv('OPENSSL_CONF'); if ($cnf) $cfg['config'] = $cnf;
$k = openssl_pkey_new($cfg); if (!$k) { fwrite(STDERR, "키 만들기 실패: " . openssl_error_string() . "\n"); exit(1); }
openssl_pkey_export($k, $priv, null, $cfg);
$pub = (string)openssl_pkey_get_details($k)['key'];
$tok = bin2hex(random_bytes(32));
file_put_contents("$kdir/private.pem", $priv); file_put_contents("$kdir/token", $tok); file_put_contents("$kdir/public.pem", $pub);
file_put_contents("$kdir/secrets.txt", "BACKUP_TOKEN_SHA256=" . hash('sha256', $tok) . "\nBACKUP_PUBKEY(base64)=" . base64_encode($pub) . "\n");
echo "만듦: $kdir (private.pem · token · public.pem · secrets.txt)\n";
