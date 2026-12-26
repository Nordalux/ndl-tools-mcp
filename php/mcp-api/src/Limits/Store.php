<?php

declare(strict_types=1);

namespace Nordalux\ToolsApi\Limits;

use Nordalux\ToolsApi\ToolError;

/** SQLite-Datei für Grenzen und Tageszähler, außerhalb des öffentlichen Ordners. */
final class Store
{
    private ?\PDO $db = null;

    public function __construct(private readonly string $file)
    {
    }

    /**
     * Führt $work in einer Schreibtransaktion aus.
     *
     * @template T
     * @param callable(\PDO):T $work
     * @return T
     */
    public function write(callable $work): mixed
    {
        try {
            $db = $this->open();
            $db->exec('BEGIN IMMEDIATE');
            try {
                $result = $work($db);
                $db->exec('COMMIT');

                return $result;
            } catch (\Throwable $e) {
                $db->exec('ROLLBACK');
                throw $e;
            }
        } catch (\PDOException $e) {
            throw new ToolError('temporarily_unavailable', 'Die Schnittstelle ist gerade überlastet. Bitte in 30 Sekunden erneut versuchen.', 503, 30, $e);
        }
    }

    private function open(): \PDO
    {
        if ($this->db === null) {
            $db = new \PDO('sqlite:' . $this->file, options: [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
            $db->exec('PRAGMA busy_timeout = 500');
            $db->exec('PRAGMA journal_mode = WAL');
            $db->exec('PRAGMA synchronous = NORMAL');
            $db->exec('PRAGMA secure_delete = ON');
            $db->exec(<<<'SQL'
                CREATE TABLE IF NOT EXISTS rate (channel TEXT, visitor BLOB, minute INTEGER, count INTEGER NOT NULL, PRIMARY KEY (channel, visitor, minute)) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS total (day TEXT PRIMARY KEY, count INTEGER NOT NULL) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS secret (day TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS usage (day TEXT, channel TEXT, tool TEXT, client TEXT, status TEXT, count INTEGER NOT NULL, PRIMARY KEY (day, channel, tool, client, status)) WITHOUT ROWID;
                SQL);
            $this->db = $db;
        }

        return $this->db;
    }
}
