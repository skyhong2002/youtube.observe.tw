import { Duplex } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
const pool = vi.hoisted(() => ({ getConnection: vi.fn() }));
vi.mock('mysql2/promise', () => ({ default: { createPool: () => pool } }));
import { createReader } from '../src/db/client.js';

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    pool.getConnection.mockReset();
});

function connection(execute: () => Promise<unknown>) {
    const stream = new Duplex({ read() {}, write(_chunk, _encoding, done) { done(); } });
    stream.on('error', () => {}); // mysql2 normally handles transport errors
    return { connection: { stream }, execute: vi.fn(execute), release: vi.fn(), destroy: vi.fn(() => stream.end()) };
}

it.each(['resolve', 'reject'])('bounds an unanswered prepare and ignores a late %s', async late => {
    vi.useFakeTimers();
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    let resolve!: (value: unknown) => void, reject!: (error: Error) => void;
    const pending = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
    const stalled = connection(() => pending);
    const healthy = connection(async () => [[{ value: 42 }], []]);
    pool.getConnection.mockResolvedValueOnce(stalled).mockResolvedValueOnce(healthy);
    const reader = createReader('mysql://fixture', { acquireMs: 50, statementMs: 100 });
    const outcome = vi.fn();
    const done = reader.rows(sql`SELECT 1`, { statementMs: 40 }).then(outcome, outcome);
    await vi.advanceTimersByTimeAsync(1039);
    expect(stalled.execute).toHaveBeenCalledWith({ sql: 'SET STATEMENT max_statement_time=0.04 FOR SELECT 1', timeout: 1040 }, []);
    expect(outcome).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toHaveBeenCalledWith(expect.objectContaining({
        category: 'statement-deadline', driverCode: 'PROTOCOL_SEQUENCE_TIMEOUT'
    }));
    await done;
    expect(stalled.connection.stream.destroyed).toBe(true);
    expect(stalled.connection.stream.errored).toMatchObject({ code: 'PROTOCOL_SEQUENCE_TIMEOUT' });
    expect(stalled.release).not.toHaveBeenCalled();
    await expect(reader.rows(sql`SELECT 42 AS value`)).resolves.toEqual([{ value: 42 }]);
    if (late === 'resolve') resolve([[{ value: 1 }], []]);
    else reject(new Error('late'));
    await vi.advanceTimersByTimeAsync(1100);
    expect(outcome).toHaveBeenCalledOnce();
    expect(stalled.destroy).toHaveBeenCalledOnce();
    expect(healthy.release).toHaveBeenCalledOnce();
    expect(healthy.destroy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});

it('also closes the silent peer when the driver reports the timeout first', async () => {
    vi.useFakeTimers();
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const stalled = connection(async () => { throw { code: 'PROTOCOL_SEQUENCE_TIMEOUT' }; });
    pool.getConnection.mockResolvedValueOnce(stalled);
    await expect(createReader('mysql://fixture').rows(sql`SELECT 1`)).rejects.toMatchObject({
        category: 'statement-deadline', driverCode: 'PROTOCOL_SEQUENCE_TIMEOUT'
    });
    expect(stalled.connection.stream.destroyed).toBe(true);
    expect(stalled.connection.stream.errored).toMatchObject({ code: 'PROTOCOL_SEQUENCE_TIMEOUT' });
    expect(stalled.destroy).toHaveBeenCalledOnce();
    expect(stalled.release).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});
