<?php

declare(strict_types=1);

// Gibt je Format einen erzeugten Code als JSON aus. Wird von tests/readback.test.mjs gelesen.
require __DIR__ . '/bootstrap.php';

use Nordalux\ToolsApi\Tools\BarcodeRules;
use Nordalux\ToolsApi\Tools\QrContent;
use Nordalux\ToolsApi\Tools\SvgRenderer;

$rules = new BarcodeRules();
$renderer = new SvgRenderer();
$out = [];
$add = static function (string $name, string $format, string $value, string $level = 'M') use (&$out, $rules, $renderer): void {
    $code = $rules->prepare($format, $value);
    $out[] = ['name' => $name, 'format' => $code['format'], 'text' => $code['text'], 'symbol' => $code['symbol'], 'svg' => $renderer->render($code['format'], $code['symbol'], $level)];
};
foreach (json_decode(file_get_contents(__DIR__ . '/../../shared/barcode-formats.json'), true) as $format) {
    if ($format['online']) {
        $add($format['id'], $format['id'], $format['example']);
    }
}
foreach (['0', '1'] as $system) {
    foreach (range(0, 9) as $last) {
        $add("upce $system..$last", 'upce', "{$system}12345$last");
    }
}
$add('code128 80 Zeichen', 'code128', str_pad('Abc ~}|{ 001', 80, 'x9'));
foreach (['datamatrix', 'pdf417', 'azteccode'] as $format) {
    $add("$format 500 Zeichen", $format, str_repeat('~a1B ', 100));
}
$content = new QrContent();
foreach (['M', 'Q', 'H'] as $level) {
    foreach ([['wifi', ['ssid' => 'Büro;"1"', 'password' => 'a\\b:c,ä']], ['text', ['text' => 'Größe 😀👩‍💻']], ['email', ['address' => 'a@b.de', 'subject' => 'Guten Tag']], ['text', ['text' => str_repeat('~a1B ', 100)]]] as [$type, $fields]) {
        $text = $content->build($type, $fields);
        $out[] = ['name' => "qr $type $level", 'format' => 'qrcode', 'text' => $text, 'symbol' => $text, 'svg' => $renderer->render('qrcode', $text, $level)];
    }
}
echo json_encode($out, JSON_THROW_ON_ERROR);
