<?php
// 작은 엑셀(.xlsx) 만들기: 확장 모듈(ZipArchive) 없이 PHP 기본 함수만 씁니다(12/12 총괄 '쉽게 보기 내려받기').
// 시트 = ['name' => 이름, 'cols' => [칸 너비...], 'rows' => [[칸...], ...], 'freeze' => [왼쪽 칸 수, 위쪽 줄 수], 'merge' => ['A1:C1', ...], 'heights' => [줄 번호 => 높이]]
// 칸 = 값(문자·숫자) 또는 ['v' => 값, 's' => 꼴 번호]. 줄 = 칸 배열 또는 ['cells' => [...], 's' => 줄 전체 꼴 번호].
// 다른 PHP가 불러 쓰는 파일이라, 주소로 직접 열면 404를 돌려줍니다.
declare(strict_types=1);
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) { http_response_code(404); exit; }

// 꼴 번호(styles.xml cellXfs 순서와 같음)
const XS_BASE = 0, XS_TITLE = 1, XS_SUB = 2, XS_SEC = 3, XS_VAL = 4, XS_NOTE = 5, XS_HEAD = 6, XS_C = 7, XS_ZERO = 8, XS_RED = 9,
  XS_MTOT = 10, XS_MTOTL = 11, XS_GTOT = 12, XS_GTOTL = 13, XS_LIVE = 14, XS_LIVEC = 15, XS_WRAP = 16, XS_L = 17;

function xlsx_col(int $i): string { $s = ''; for ($i++; $i > 0; $i = intdiv($i - 1, 26)) $s = chr(65 + ($i - 1) % 26) . $s; return $s; }
function xlsx_esc(string $s): string { return htmlspecialchars(preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}]/u', '', $s) ?? '', ENT_XML1 | ENT_QUOTES, 'UTF-8'); }

function xlsx_styles(): string {
  $G = 'FF1F6B3A'; $LG = 'FFEAF3EC'; $GR = 'FF7B867E';
  $fonts = [
    '<font><sz val="11"/><name val="맑은 고딕"/></font>',                                              // 0 기본
    '<font><b/><sz val="16"/><color rgb="' . $G . '"/><name val="맑은 고딕"/></font>',                 // 1 제목
    '<font><sz val="10"/><color rgb="' . $GR . '"/><name val="맑은 고딕"/></font>',                    // 2 흐린 작은 글
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/></font>',                   // 3 흰 굵은 글
    '<font><b/><sz val="13"/><name val="맑은 고딕"/></font>',                                          // 4 큰 숫자
    '<font><sz val="11"/><color rgb="FFCCCCCC"/><name val="맑은 고딕"/></font>',                       // 5 0(흐리게)
    '<font><sz val="11"/><color rgb="FFC0392B"/><name val="맑은 고딕"/></font>',                       // 6 주말(빨강)
    '<font><b/><sz val="11"/><name val="맑은 고딕"/></font>',                                          // 7 굵은 글
    '<font><i/><sz val="11"/><color rgb="' . $GR . '"/><name val="맑은 고딕"/></font>',                // 8 진행 중
  ];
  $fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="' . $G . '"/></patternFill></fill>',      // 2 초록
    '<fill><patternFill patternType="solid"><fgColor rgb="' . $LG . '"/></patternFill></fill>'];    // 3 연초록
  $C = '<alignment horizontal="center" vertical="center"/>';
  $xf = fn(int $font, int $fill = 0, string $al = ''): string => '<xf numFmtId="0" fontId="' . $font . '" fillId="' . $fill . '" borderId="0" xfId="0" applyFont="1"' . ($fill ? ' applyFill="1"' : '') . ($al ? ' applyAlignment="1">' . $al . '</xf>' : '/>');
  $cell = [
    $xf(0), $xf(1), $xf(2), $xf(3, 2), $xf(4, 0, '<alignment horizontal="right"/>'), $xf(2),                    // 0~5
    $xf(3, 2, '<alignment horizontal="center" vertical="center" wrapText="1"/>'), $xf(0, 0, $C), $xf(5, 0, $C), $xf(6, 0, $C), // 6~9
    $xf(7, 3, $C), $xf(7, 3), $xf(3, 2, $C), $xf(3, 2), $xf(8), $xf(8, 0, $C), $xf(2, 0, '<alignment wrapText="1" vertical="top"/>'), $xf(0, 0, '<alignment horizontal="left"/>'), // 10~17
  ];
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n"
    . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    . '<fonts count="' . count($fonts) . '">' . implode('', $fonts) . '</fonts>'
    . '<fills count="' . count($fills) . '">' . implode('', $fills) . '</fills>'
    . '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    . '<cellXfs count="' . count($cell) . '">' . implode('', $cell) . '</cellXfs>'
    . '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

function xlsx_sheet(array $sh): string {
  $x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n" . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
  [$fx, $fy] = $sh['freeze'] ?? [0, 0];
  $x .= '<sheetViews><sheetView workbookViewId="0"' . (!empty($sh['nogrid']) ? ' showGridLines="0"' : '') . '>';
  if ($fx || $fy) $x .= '<pane' . ($fx ? ' xSplit="' . $fx . '"' : '') . ($fy ? ' ySplit="' . $fy . '"' : '') . ' topLeftCell="' . xlsx_col($fx) . ($fy + 1) . '" activePane="' . ($fx && $fy ? 'bottomRight' : ($fy ? 'bottomLeft' : 'topRight')) . '" state="frozen"/>';
  $x .= '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/>';
  if (!empty($sh['cols'])) { $x .= '<cols>'; foreach ($sh['cols'] as $i => $w) $x .= '<col min="' . ($i + 1) . '" max="' . ($i + 1) . '" width="' . $w . '" customWidth="1"/>'; $x .= '</cols>'; }
  $x .= '<sheetData>';
  foreach ($sh['rows'] as $ri => $row) {
    $n = $ri + 1; $rs = null;
    if (isset($row['cells'])) { $rs = $row['s'] ?? null; $row = $row['cells']; }
    $h = $sh['heights'][$n] ?? null;
    $x .= '<row r="' . $n . '"' . ($h ? ' ht="' . $h . '" customHeight="1"' : '') . '>';
    foreach (array_values($row) as $ci => $c) {
      $v = is_array($c) ? ($c['v'] ?? '') : $c; $s = is_array($c) && isset($c['s']) ? $c['s'] : $rs;
      if ($v === '' || $v === null) { if ($s !== null) $x .= '<c r="' . xlsx_col($ci) . $n . '" s="' . $s . '"/>'; continue; }
      $a = ' r="' . xlsx_col($ci) . $n . '"' . ($s !== null ? ' s="' . $s . '"' : '');
      $x .= (is_int($v) || is_float($v)) ? '<c' . $a . '><v>' . $v . '</v></c>' : '<c' . $a . ' t="inlineStr"><is><t xml:space="preserve">' . xlsx_esc((string)$v) . '</t></is></c>';
    }
    $x .= '</row>';
  }
  $x .= '</sheetData>';
  if (!empty($sh['merge'])) { $x .= '<mergeCells count="' . count($sh['merge']) . '">'; foreach ($sh['merge'] as $m) $x .= '<mergeCell ref="' . $m . '"/>'; $x .= '</mergeCells>'; }
  return $x . '<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
}

// 압축 없는(stored) zip. 엑셀이 그대로 엽니다.
function xlsx_zip(array $files): string {
  $out = ''; $cd = ''; $t = getdate(); $dt = (($t['year'] - 1980) << 25) | ($t['mon'] << 21) | ($t['mday'] << 16) | ($t['hours'] << 11) | ($t['minutes'] << 5) | intdiv($t['seconds'], 2);
  foreach ($files as $name => $data) {
    $crc = crc32($data); $len = strlen($data); $nl = strlen($name); $off = strlen($out);
    $out .= pack('VvvvVVVVvv', 0x04034b50, 20, 0x0800, 0, $dt, $crc, $len, $len, $nl, 0) . $name . $data;
    $cd .= pack('VvvvvVVVVvvvvvVV', 0x02014b50, 20, 20, 0x0800, 0, $dt, $crc, $len, $len, $nl, 0, 0, 0, 0, 0, $off) . $name;
  }
  return $out . $cd . pack('VvvvvVVv', 0x06054b50, 0, 0, count($files), count($files), strlen($cd), strlen($out), 0);
}

function xlsx_build(array $sheets): string {
  $ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n" . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
  $wb = ''; $rel = '';
  foreach (array_values($sheets) as $i => $sh) { $n = $i + 1;
    $ct .= '<Override PartName="/xl/worksheets/sheet' . $n . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
    $wb .= '<sheet name="' . xlsx_esc($sh['name']) . '" sheetId="' . $n . '" r:id="rId' . $n . '"/>';
    $rel .= '<Relationship Id="rId' . $n . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $n . '.xml"/>'; }
  $k = count($sheets) + 1;
  $files = [
    '[Content_Types].xml' => $ct . '</Types>',
    '_rels/.rels' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n" . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n" . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' . $wb . '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n" . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' . $rel . '<Relationship Id="rId' . $k . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml' => xlsx_styles(),
  ];
  foreach (array_values($sheets) as $i => $sh) $files['xl/worksheets/sheet' . ($i + 1) . '.xml'] = xlsx_sheet($sh);
  return xlsx_zip($files);
}
