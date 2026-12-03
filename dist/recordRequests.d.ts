/** Correlated, retried recording RPCs. Late replies cannot complete another verb. */
export declare class RecordRequests<T extends {
    ok: boolean;
    error?: string;
}> {
    private send;
    private seq;
    private prefix;
    private pending;
    constructor(send: (frame: Record<string, unknown>) => boolean);
    request(action: string, payload?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
    owns(id: string): boolean;
    accept(id: string, result: T): void;
    close(): void;
    private clear;
}
/** One-shot read-only status discovery. Legacy replies never acknowledge mutations. */
export declare class RecordStatusProbe<T extends {
    ok: boolean;
    error?: string;
}> {
    private send;
    private pending;
    constructor(send: () => boolean);
    request(timeoutMs?: number): Promise<T>;
    accept(status: T): void;
    close(): void;
    private fail;
}
//# sourceMappingURL=recordRequests.d.ts.map