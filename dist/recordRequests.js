/** Correlated, retried recording RPCs. Late replies cannot complete another verb. */
export class RecordRequests {
    constructor(send) {
        this.send = send;
        this.seq = 0;
        this.prefix = `record-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        this.pending = null;
    }
    request(action, payload = {}, timeoutMs = 10000) {
        if (this.pending)
            return Promise.reject(new Error("Another recording request is in progress"));
        const id = `${this.prefix}-${++this.seq}`;
        const frame = { ...payload, type: "record", action, request_id: id };
        return new Promise((resolve, reject) => {
            const fail = (message) => {
                if (this.pending?.id !== id)
                    return;
                this.clear();
                reject(new Error(message));
            };
            this.pending = {
                id, resolve, reject,
                timeout: setTimeout(() => fail("Recording request timed out; reconnect to recover its result"), timeoutMs),
                retry: setInterval(() => {
                    if (!this.send(frame))
                        fail("Recording connection lost; reconnect to recover its result");
                }, 750),
            };
            if (!this.send(frame))
                fail("Recording connection unavailable");
        });
    }
    owns(id) { return this.pending?.id === id; }
    accept(id, result) {
        if (!this.pending || !this.owns(id))
            return;
        const { resolve, reject } = this.pending;
        this.clear();
        if (result.ok)
            resolve(result);
        else
            reject(new Error(result.error || "Recording request refused"));
    }
    close() {
        const waiter = this.pending;
        this.clear();
        waiter?.reject(new Error("Recording session closed; reconnect to recover its result"));
    }
    clear() {
        if (this.pending) {
            clearTimeout(this.pending.timeout);
            clearInterval(this.pending.retry);
            this.pending = null;
        }
    }
}
/** One-shot read-only status discovery. Legacy replies never acknowledge mutations. */
export class RecordStatusProbe {
    constructor(send) {
        this.send = send;
        this.pending = null;
    }
    request(timeoutMs = 1500) {
        if (this.pending)
            return this.pending.promise;
        let resolve;
        let reject;
        const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
        this.pending = { promise, resolve, reject,
            timer: setTimeout(() => this.fail("Recorder status unavailable; check the robot connection"), timeoutMs) };
        if (!this.send())
            this.fail("Recording connection unavailable");
        return promise;
    }
    accept(status) {
        const pending = this.pending;
        if (!pending)
            return;
        clearTimeout(pending.timer);
        this.pending = null;
        if (status.ok)
            pending.resolve(status);
        else
            pending.reject(new Error(status.error || "Recorder unavailable"));
    }
    close() { this.fail("Recording connection closed"); }
    fail(message) {
        const pending = this.pending;
        if (!pending)
            return;
        clearTimeout(pending.timer);
        this.pending = null;
        pending.reject(new Error(message));
    }
}
//# sourceMappingURL=recordRequests.js.map