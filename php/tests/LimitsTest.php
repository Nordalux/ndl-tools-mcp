<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Tests;

use Nordalux\ToolsApi\Limits\RateLimiter;
use Nordalux\ToolsApi\Limits\Store;
use Nordalux\ToolsApi\Limits\UsageCounter;
use Nordalux\ToolsApi\ToolError;
use PHPUnit\Framework\Attributes\TestWith;
use PHPUnit\Framework\TestCase;

final class LimitsTest extends TestCase
{
    private const array LIMITS = ['api' => 30, 'mcp' => 300, 'daily' => 20_000];

    private string $dir;
    private string $file;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/ndl-limits-' . bin2hex(random_bytes(6));
        mkdir($this->dir);
        $this->file = $this->dir . '/limits.sqlite';
    }

    protected function tearDown(): void
    {
        gc_collect_cycles();
        array_map(unlink(...), glob($this->dir . '/*'));
        rmdir($this->dir);
    }

    private function limiter(array $limits = self::LIMITS): RateLimiter
    {
        return new RateLimiter(new Store($this->file), $limits);
    }

    private static function at(string $time): int
    {
        return (new \DateTimeImmutable($time, new \DateTimeZone('Europe/Berlin')))->getTimestamp();
    }

    #[TestWith(['api', 30])]
    #[TestWith(['mcp', 300])]
    public function testLimitPerMinute(string $channel, int $allowed): void
    {
        $limiter = $this->limiter();
        $now = self::at('2027-01-05 12:00:10');
        for ($i = 0; $i < $allowed; $i++) {
            self::assertNull($limiter->check($channel, '203.0.113.5', $now));
        }
        self::assertSame(50, $limiter->check($channel, '203.0.113.5', $now));
        self::assertNull($limiter->check($channel, '203.0.113.6', $now), 'andere Adresse');
        self::assertNull($limiter->check($channel === 'api' ? 'mcp' : 'api', '203.0.113.5', $now), 'anderer Kanal');
        self::assertNull($limiter->check($channel, '203.0.113.5', $now + 50), 'nächste Minute');
    }

    public function testDailyTotal(): void
    {
        $limiter = $this->limiter(['api' => 2, 'mcp' => 100, 'daily' => 5]);
        $now = self::at('2027-01-05 22:59:59');
        self::assertNull($limiter->check('api', '203.0.113.1', $now));
        self::assertNull($limiter->check('api', '203.0.113.1', $now));
        self::assertSame(1, $limiter->check('api', '203.0.113.1', $now), 'abgelehnte Aufrufe zählen nicht zur Tagesgrenze');
        for ($i = 2; $i < 5; $i++) {
            self::assertNull($limiter->check('mcp', "203.0.113.$i", $now));
        }
        self::assertSame(3601, $limiter->check('mcp', '203.0.113.9', $now));
        self::assertNull($limiter->check('mcp', '203.0.113.9', $now + 3601));
    }

    public function testDailyTotalOnTheLongDay(): void
    {
        $limiter = $this->limiter(['api' => 9, 'mcp' => 9, 'daily' => 1]);
        $now = self::at('2027-10-31 00:00:00');
        $limiter->check('api', '203.0.113.1', $now);
        self::assertSame(25 * 3600, $limiter->check('api', '203.0.113.2', $now));
    }

    #[TestWith(['2001:db8:1:2::1', '2001:db8:1:2:ffff::9', true])]
    #[TestWith(['2001:db8:1:2::1', '2001:db8:1:3::1', false])]
    #[TestWith(['::ffff:203.0.113.5', '203.0.113.5', true])]
    #[TestWith(['::ffff:203.0.113.5', '::ffff:203.0.113.6', false])]
    public function testIpv6Prefix(string $a, string $b, bool $shared): void
    {
        $limiter = $this->limiter(['api' => 1, 'mcp' => 1, 'daily' => 100]);
        $now = self::at('2027-01-05 12:00:00');
        self::assertNull($limiter->check('api', $a, $now));
        self::assertSame($shared, $limiter->check('api', $b, $now) !== null);
    }

    public function testNoIpStored(): void
    {
        $this->limiter()->check('api', '203.0.113.77', self::at('2027-01-05 12:00:00'));
        $bytes = implode('', array_map(file_get_contents(...), glob($this->dir . '/*')));
        foreach (['203.0.113.77', inet_pton('203.0.113.77') . '', hash('sha256', '203.0.113.77'), hash('sha256', '203.0.113.77', true), hash('sha256', inet_pton('203.0.113.77'), true)] as $trace) {
            self::assertStringNotContainsString($trace, $bytes);
        }
    }

    public function testOldKeysDeleted(): void
    {
        $limiter = $this->limiter();
        $now = self::at('2027-01-05 23:58:00');
        $limiter->check('api', '203.0.113.1', $now);
        $limiter->check('api', '203.0.113.2', $now + 120);
        $db = new \PDO('sqlite:' . $this->file);
        self::assertSame(1, (int) $db->query('SELECT COUNT(*) FROM rate')->fetchColumn());
        self::assertSame(['2027-01-06'], $db->query('SELECT day FROM secret')->fetchAll(\PDO::FETCH_COLUMN));
        self::assertSame(['2027-01-06'], $db->query('SELECT day FROM total')->fetchAll(\PDO::FETCH_COLUMN));
    }

    #[TestWith(['Claude Desktop', 'claude'])]
    #[TestWith(['claude-code', 'claude'])]
    #[TestWith(['openai-mcp', 'chatgpt'])]
    #[TestWith(['Cursor', 'cursor'])]
    #[TestWith(['Visual Studio Code', 'vscode'])]
    #[TestWith(['gemini-cli-mcp-client', 'gemini'])]
    #[TestWith(['irgendwas', 'sonstige'])]
    #[TestWith(['', 'unbekannt'])]
    #[TestWith([null, 'unbekannt'])]
    public function testClientAllowlist(?string $name, string $expected): void
    {
        self::assertSame($expected, UsageCounter::client($name));
    }

    public function testUsageCounts(): void
    {
        $usage = new UsageCounter(new Store($this->file));
        $usage->add('2027-01-05', 'mcp', 'qr_create', 'claude', 'ok');
        $usage->add('2027-01-05', 'mcp', 'qr_create', 'claude', 'ok');
        $usage->add('2027-01-05', 'mcp', 'qr_create', 'claude', 'error');
        self::assertSame(
            [['2027-01-05', 'mcp', 'qr_create', 'claude', 'error', 1], ['2027-01-05', 'mcp', 'qr_create', 'claude', 'ok', 2]],
            (new \PDO('sqlite:' . $this->file))->query('SELECT day, channel, tool, client, status, count FROM usage ORDER BY status')->fetchAll(\PDO::FETCH_NUM),
        );
    }

    public function testUnwritableStore(): void
    {
        $this->file = $this->dir . '/fehlt/limits.sqlite';
        $this->assertUnavailable();
    }

    public function testLockedStore(): void
    {
        $this->limiter()->check('api', '203.0.113.1', time());
        $other = new \PDO('sqlite:' . $this->file);
        $other->exec('BEGIN IMMEDIATE');
        $start = microtime(true);
        $this->assertUnavailable();
        self::assertLessThan(2, microtime(true) - $start);
        $other->exec('ROLLBACK');
        self::assertNull($this->limiter()->check('api', '203.0.113.1', time()));
    }

    private function assertUnavailable(): void
    {
        try {
            $this->limiter()->check('api', '203.0.113.1', time());
        } catch (ToolError $e) {
            self::assertSame(['temporarily_unavailable', 503, 30], [$e->errorCode, $e->status, $e->retryAfter]);

            return;
        }
        self::fail('kein Fehler');
    }
}
