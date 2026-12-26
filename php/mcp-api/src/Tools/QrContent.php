<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tools;

use Nordalux\ToolsApi\JsString;
use Nordalux\ToolsApi\ToolError;
use Rowbot\URL\Exception\TypeError;
use Rowbot\URL\URL;

/** Baut den Inhalt eines QR-Codes wie der QR-Generator der Webseite. */
final class QrContent
{
    public const array TYPES = ['url', 'text', 'email', 'phone', 'whatsapp', 'wifi'];
    public const array SECURITY = ['WPA', 'WEP', 'nopass'];

    private const int MAX_BYTES = 2500;

    /** Muster aus dem HTML-Standard für <input type="email">, dazu mindestens ein Punkt in der Domain. */
    private const string EMAIL = '~\A[a-zA-Z0-9.!#$%&\'*+/=?^_`{|}\~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+\z~';

    /** @param array<string,mixed> $fields */
    public function build(string $type, array $fields): string
    {
        $content = match ($type) {
            'url' => $this->url($this->line($fields, 'url')),
            'text' => $this->text($fields, 'text'),
            'email' => $this->email($fields),
            'phone' => $this->phone($this->line($fields, 'number')),
            'whatsapp' => $this->whatsapp($fields),
            'wifi' => $this->wifi($fields),
            default => throw new ToolError('unknown_type', 'Bitte wähle eine unterstützte Art: ' . implode(', ', self::TYPES) . '.'),
        };
        if ($content === '') {
            throw new ToolError('missing_content', 'Gib einen Inhalt ein, um den QR-Code zu erstellen.');
        }
        if (strlen($content) > self::MAX_BYTES || ($type === 'text' && JsString::length($content) > 2000)) {
            throw $this->tooLong();
        }

        return $content;
    }

    private function url(string $raw): string
    {
        $raw = JsString::trim($raw);
        if ($raw === '') {
            return '';
        }
        // Vor dem Zerlegen prüfen: Lange Hostnamen kosten dort sehr viel Rechenzeit.
        if (strlen($raw) > self::MAX_BYTES) {
            throw $this->tooLong();
        }
        try {
            $url = new URL(preg_match('#\Ahttps?://#i', $raw) ? $raw : "https://$raw");
        } catch (TypeError) {
            $url = null;
        }
        if ($url === null || !str_contains($url->hostname, '.')) {
            throw new ToolError('invalid_url', 'Bitte eine gültige Website-Adresse eingeben.');
        }

        return $url->href;
    }

    private function email(array $fields): string
    {
        $address = JsString::trim($this->line($fields, 'address'));
        if ($address === '') {
            return '';
        }
        if (!preg_match(self::EMAIL, $address)) {
            throw new ToolError('invalid_email', 'Bitte eine gültige E-Mail-Adresse eingeben.');
        }
        $query = [];
        foreach (['subject' => $this->line($fields, 'subject'), 'body' => $this->text($fields, 'body')] as $name => $value) {
            if ($value !== '') {
                // Zeichen wie URLSearchParams kodieren, Leerzeichen aber als %20: Mailprogramme zeigen "+" als Plus.
                $query[] = "$name=" . strtr(rawurlencode($value), ['%2A' => '*', '~' => '%7E']);
            }
        }

        return "mailto:$address" . ($query ? '?' . implode('&', $query) : '');
    }

    private function phone(string $raw): string
    {
        $number = JsString::withoutSpace(str_replace(['(', ')', '.', '-'], '', $raw));
        if ($number === '') {
            return '';
        }
        if (!preg_match('/\A\+?\d{3,20}\z/', $number)) {
            throw new ToolError('invalid_phone', 'Bitte eine gültige Telefonnummer eingeben.');
        }

        return "tel:$number";
    }

    private function whatsapp(array $fields): string
    {
        $number = JsString::replace('/[^0-9]++/', '', $this->line($fields, 'number'));
        if ($number === '') {
            return '';
        }
        if (strlen($number) < 6 || strlen($number) > 15) {
            throw new ToolError('invalid_phone', 'Bitte eine WhatsApp-Nummer mit Ländervorwahl eingeben.');
        }
        $message = strtr(rawurlencode($this->text($fields, 'message')), ['%21' => '!', '%27' => "'", '%28' => '(', '%29' => ')', '%2A' => '*']);

        return "https://wa.me/$number" . ($message !== '' ? "?text=$message" : '');
    }

    private function wifi(array $fields): string
    {
        $ssid = $this->line($fields, 'ssid');
        $password = $this->line($fields, 'password');
        $security = $fields['security'] ?? 'WPA';
        $hidden = $fields['hidden'] ?? false;
        if (!in_array($security, self::SECURITY, true)) {
            throw new ToolError('invalid_wifi_security', 'Die Verschlüsselung muss WPA, WEP oder nopass sein.');
        }
        if (!is_bool($hidden)) {
            throw new ToolError('invalid_type', 'Das Feld hidden muss true oder false sein.');
        }
        if ($ssid === '') {
            return '';
        }
        if ($security !== 'nopass' && $password === '') {
            throw new ToolError('missing_password', 'Bitte das WLAN-Passwort eingeben.');
        }
        $escape = static fn (string $value): string => addcslashes($value, '\\;,:"');

        return "WIFI:T:$security;S:{$escape($ssid)};P:" . ($security === 'nopass' ? '' : $escape($password)) . ';H:' . ($hidden ? 'true' : 'false') . ';;';
    }

    private function text(array $fields, string $name): string
    {
        $value = $fields[$name] ?? '';
        if (!is_string($value)) {
            throw new ToolError('invalid_type', "Das Feld $name muss eine Zeichenkette sein.");
        }
        if (!mb_check_encoding($value, 'UTF-8')) {
            throw new ToolError('invalid_text', 'Der Text ist kein gültiges UTF-8.');
        }

        return $value;
    }

    /** Einzeilige Felder verlieren im Browser ihre Zeilenumbrüche. */
    private function line(array $fields, string $name): string
    {
        return str_replace(["\r", "\n"], '', $this->text($fields, $name));
    }

    private function tooLong(): ToolError
    {
        return new ToolError('content_too_long', 'Der Inhalt ist zu lang für einen gut scannbaren QR-Code.');
    }
}
