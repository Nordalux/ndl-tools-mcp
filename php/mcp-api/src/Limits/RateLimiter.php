<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Limits;

/** Grenzen je Adresse und Minute sowie eine gemeinsame Tagesgrenze. Speichert keine IP-Adressen. */
final class RateLimiter
{
    /** @param array{api:int,mcp:int,daily:int} $limits */
    public function __construct(private readonly Store $store, private readonly array $limits)
    {
    }

    /** @return ?int null, wenn der Aufruf erlaubt ist, sonst Sekunden bis zum nächsten Versuch */
    public function check(string $channel, string $ip, int $now): ?int
    {
        $date = (new \DateTimeImmutable("@$now"))->setTimezone(new \DateTimeZone('Europe/Berlin'));
        $day = $date->format('Y-m-d');
        $minute = intdiv($now, 60);

        return $this->store->write(function (\PDO $db) use ($channel, $ip, $now, $date, $day, $minute): ?int {
            $db->prepare('DELETE FROM rate WHERE minute < ?')->execute([$minute - 1]);
            $db->prepare('DELETE FROM secret WHERE day <> ?')->execute([$day]);
            $db->prepare('DELETE FROM total WHERE day <> ?')->execute([$day]);
            $visitor = hash_hmac('sha256', $this->network($ip), $this->secret($db, $day), true);

            if ($this->increment($db, 'rate (channel, visitor, minute, count) VALUES (?, ?, ?, 1)', [$channel, $visitor, $minute]) > $this->limits[$channel]) {
                return 60 - $now % 60;
            }
            if ($this->increment($db, 'total (day, count) VALUES (?, 1)', [$day]) > $this->limits['daily']) {
                return $date->modify('tomorrow')->getTimestamp() - $now;
            }

            return null;
        });
    }

    /** @param list<mixed> $values */
    private function increment(\PDO $db, string $into, array $values): int
    {
        $statement = $db->prepare("INSERT INTO $into ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count");
        foreach ($values as $i => $value) {
            $statement->bindValue($i + 1, $value, is_int($value) ? \PDO::PARAM_INT : ($i === 1 ? \PDO::PARAM_LOB : \PDO::PARAM_STR));
        }
        $statement->execute();
        $count = (int) $statement->fetchColumn();
        $statement->closeCursor();

        return $count;
    }

    private function secret(\PDO $db, string $day): string
    {
        $db->prepare('INSERT INTO secret (day, value) VALUES (?, ?) ON CONFLICT DO NOTHING')->execute([$day, bin2hex(random_bytes(32))]);
        $statement = $db->prepare('SELECT value FROM secret WHERE day = ?');
        $statement->execute([$day]);

        return (string) $statement->fetchColumn();
    }

    /** IPv4-Adresse oder das /64-Netz einer IPv6-Adresse, denn ein Anschluss bekommt meist ein ganzes /64. */
    private function network(string $ip): string
    {
        $bytes = filter_var($ip, FILTER_VALIDATE_IP) ? (string) inet_pton($ip) : '';
        if (strlen($bytes) === 16) {
            return str_starts_with($bytes, str_repeat("\0", 10) . "\xff\xff") ? substr($bytes, 12) : substr($bytes, 0, 8);
        }

        return $bytes;
    }
}
