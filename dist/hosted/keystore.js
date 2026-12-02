// SPDX-License-Identifier: AGPL-3.0-only
// File-based API key store for the LOCAL hosted stub. Only a SHA-256 hash of each key is stored; the full key
// exists in memory once, at issue time. No network, no real payment provider.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
export const KEY_PREFIX = "msk_live_";
export const hashKey = (key) => createHash("sha256").update(key).digest("hex");
/** Mask all but the last 4 characters. Use this for every log line or message that mentions a key. */
export const maskKey = (key) => !key ? "(none)" : key.length <= 4 ? "****" : "*".repeat(Math.min(key.length - 4, 12)) + key.slice(-4);
export class KeyStore {
    file;
    constructor(dir) {
        mkdirSync(dir, { recursive: true });
        this.file = join(dir, "keys.json");
    }
    load() {
        return existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : [];
    }
    save(rows) {
        const tmp = this.file + ".tmp";
        writeFileSync(tmp, JSON.stringify(rows, null, 2), { mode: 0o600 });
        renameSync(tmp, this.file);
    }
    /** Issue a key for a checkout session. Same sessionRef again returns alreadyIssued (the key cannot be shown twice). */
    issue(customerRef, sessionRef) {
        const rows = this.load();
        const prior = rows.find((r) => r.sessionRef === sessionRef);
        if (prior)
            return { record: prior, alreadyIssued: true };
        const key = KEY_PREFIX + randomBytes(24).toString("base64url");
        const hash = hashKey(key);
        const record = {
            keyId: "key_" + hash.slice(0, 12), hash, last4: key.slice(-4), status: "active",
            customerRef, sessionRef, createdAt: new Date().toISOString(),
        };
        rows.push(record);
        this.save(rows);
        return { key, record, alreadyIssued: false };
    }
    verify(presented) {
        if (!presented)
            return { ok: false, reason: "missing" };
        const h = hashKey(presented);
        const rec = this.load().find((r) => r.hash === h);
        if (!rec)
            return { ok: false, reason: "invalid" };
        if (rec.status !== "active")
            return { ok: false, reason: "disabled", keyId: rec.keyId };
        return { ok: true, keyId: rec.keyId };
    }
    /** Disable every active key of a customer (subscription canceled / past_due). Returns how many were disabled. */
    disableCustomer(customerRef, reason) {
        const rows = this.load();
        let n = 0;
        for (const r of rows) {
            if (r.customerRef === customerRef && r.status === "active") {
                r.status = "disabled";
                r.disabledAt = new Date().toISOString();
                r.disabledReason = reason;
                n++;
            }
        }
        if (n)
            this.save(rows);
        return n;
    }
}
