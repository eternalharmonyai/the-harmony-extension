import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import { AsyncLocalStorage } from 'async_hooks';
import { currentWorkspaceFingerprint, recallMemory } from './memory';
import { getPrivatePlanningExtensions } from './privatePathPolicy';

export type ContinuityKind = 'handoff' | 'import' | 'compact' | 'fork' | 'verification' | 'orchestrator' | 'note';
export type ContinuityPrivacy = 'local' | 'handoff' | 'public';

/** Maximum consecutive handoff entries before the chain is considered too deep.
 *  Prevents infinite handoff loops that can bloat context and state. */
const HANDOFF_MAX_CHAIN = 12;

export interface ContinuityEntry {
    id: string;
    ts: string;
    kind: ContinuityKind;
    source: string;
    summary: string;
    body?: string;
    files?: string[];
    nextActions?: string[];
    privacy: ContinuityPrivacy;
    workspace?: string;
    workspaceFingerprint?: string;
    metadata?: Record<string, unknown>;
}

export interface ContinuityStatus {
    directory?: string;
    ledger?: string;
    count: number;
    latest?: ContinuityEntry;
    autoInjectLatest: boolean;
}

interface AppendContinuityInput {
    kind: ContinuityKind;
    source: string;
    summary: string;
    body?: string;
    files?: string[];
    nextActions?: string[];
    privacy?: ContinuityPrivacy;
    metadata?: Record<string, unknown>;
}

const CONTINUITY_DIR = '.harmony/continuity';
const LEDGER_FILE = 'ledger.jsonl';
const STATE_FILE = 'state.json';
const IN_FLIGHT_FILE = 'in-flight-turn.json';
const MAX_BODY_CHARS = 24000;
const MAX_SUMMARY_CHARS = 500;
const ACTIVATION_BOOT_ID = `boot-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;

export interface InFlightTurnSnapshot {
    version: 1;
    turnId: string;
    bootId: string;
    pid: number;
    source: string;
    status: 'streaming' | 'completed';
    outcome?: 'ok' | 'cancelled' | 'error' | 'recovered';
    startedAt: string;
    updatedAt: string;
    seq: number;
    workspace?: string;
    workspaceFingerprint?: string;
    promptSummary: string;
    partialBody: string;
    toolNames?: string[];
    files?: string[];
    steps: number;
    /** Set once a completed-but-UI-cutoff turn has been echoed back into VS Code chat on a later boot. */
    uiEchoedBootId?: string;
}

export interface InFlightTurnController {
    readonly turnId: string;
    readonly bootId: string;
    appendMarkdown(chunk: string): void;
    replaceMarkdown(fullText: string): void;
    recordStep(toolNames?: string[], files?: string[]): void;
    flushNow(): Promise<void>;
    complete(outcome: 'ok' | 'cancelled' | 'error'): Promise<void>;
}

let continuityWriteQueue: Promise<void> = Promise.resolve();

function workspaceFolder(): vscode.WorkspaceFolder | undefined {
    return vscode.workspace.workspaceFolders?.[0];
}

function workspaceRootPath(): string | undefined {
    return workspaceFolder()?.uri.fsPath;
}

function workspaceName(): string | undefined {
    return workspaceFolder()?.name;
}

function continuityDirPath(): string | undefined {
    const root = workspaceRootPath();
    return root ? path.join(root, CONTINUITY_DIR) : undefined;
}

function ledgerPath(): string | undefined {
    const dir = continuityDirPath();
    return dir ? path.join(dir, LEDGER_FILE) : undefined;
}

function statePath(): string | undefined {
    const dir = continuityDirPath();
    return dir ? path.join(dir, STATE_FILE) : undefined;
}

function handoffDirPath(): string | undefined {
    const root = workspaceRootPath();
    return root ? path.join(root, '.harmony', 'handoffs') : undefined;
}

function relativeWorkspacePath(filePath: string): string {
    const root = workspaceRootPath();
    return root ? path.relative(root, filePath).replace(/\\/g, '/') : filePath.replace(/\\/g, '/');
}

function clipText(text: string | undefined, maxChars: number): string | undefined {
    if (text === undefined) return undefined;
    return text.length > maxChars ? text.slice(0, maxChars) + `\n...[truncated ${text.length - maxChars} chars]` : text;
}

function normalizeLines(values: string[] | undefined, maxItems: number): string[] | undefined {
    const cleaned = (values ?? [])
        .map(value => String(value).trim())
        .filter(Boolean)
        .slice(0, maxItems);
    return cleaned.length > 0 ? cleaned : undefined;
}

function summarizeText(text: string): string {
    const first = text.trim().split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? 'Continuity update';
    return first.replace(/\s+/g, ' ').slice(0, MAX_SUMMARY_CHARS);
}

function safeId(kind: ContinuityKind): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const random = crypto.randomBytes(4).toString('hex');
    return `${kind}-${stamp}-${random}`;
}

async function ensureLocalExcludes(rootOverride?: string): Promise<void> {
    const root = rootOverride ? path.resolve(rootOverride) : workspaceRootPath();
    if (!root) return;
    const excludePath = path.join(root, '.git', 'info', 'exclude');
    try {
        const existing = await fs.readFile(excludePath, 'utf8');
        const lines = new Set(existing.split(/\r?\n/).map(line => line.trim()).filter(Boolean));
        const privatePatterns = getPrivatePlanningExtensions(root).flatMap(ext => [`*${ext}`, `**/*${ext}`]);
        const additions = ['.harmony/', ...privatePatterns].filter(line => !lines.has(line));
        if (additions.length > 0) {
            await fs.appendFile(excludePath, `${existing.endsWith('\n') ? '' : '\n'}${additions.join('\n')}\n`, 'utf8');
        }
    } catch {
        // Non-git workspaces are allowed; .gitignore/.vscodeignore still cover shipped files.
    }
}

async function ensureContinuityDir(): Promise<string> {
    const dir = continuityDirPath();
    if (!dir) throw new Error('No workspace open - cannot use Harmony continuity.');
    await ensureLocalExcludes();
    await fs.mkdir(dir, { recursive: true });
    return dir;
}

const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const CONTINUITY_LOCK_TIMEOUT_MS = 15_000;
const continuityLockContext = new AsyncLocalStorage<boolean>();

export async function writeFileAtomic(
    filePath: string,
    contents: string,
    renameImpl: (oldPath: string, newPath: string) => Promise<void> = fs.rename
): Promise<void> {
    const tmp = path.join(
        path.dirname(filePath),
        `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
    );
    try {
        await fs.writeFile(tmp, contents, { encoding: 'utf8', mode: 0o600 });
        let lastErr: unknown;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                await renameImpl(tmp, filePath);
                return;
            } catch (err: any) {
                lastErr = err;
                if (attempt < 2 && err && TRANSIENT_RENAME_CODES.has(String(err.code || ''))) {
                    await new Promise<void>(resolve => setTimeout(resolve, 25 * (attempt + 1)));
                    continue;
                }
                throw err;
            }
        }
        throw lastErr;
    } catch (err) {
        await fs.unlink(tmp).catch(() => undefined);
        throw err;
    }
}

export async function withContinuityWriteLock<T>(
    fn: () => Promise<T>,
    timeoutMs: number = CONTINUITY_LOCK_TIMEOUT_MS
): Promise<T> {
    if (continuityLockContext.getStore() === true) {
        return await fn();
    }

    const effectiveTimeoutMs = Math.max(25, timeoutMs);
    const previous = continuityWriteQueue;
    let release!: () => void;
    continuityWriteQueue = new Promise<void>(resolve => { release = resolve; });

    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    let acquired = false;
    try {
        await Promise.race([
            previous.catch(() => undefined).then(() => { acquired = true; }),
            new Promise<never>((_resolve, reject) => {
                waitTimer = setTimeout(() => {
                    reject(new Error(`Continuity write lock wait timed out after ${effectiveTimeoutMs}ms`));
                }, effectiveTimeoutMs);
            }),
        ]);

        let opTimer: ReturnType<typeof setTimeout> | undefined;
        const opTimeout = new Promise<never>((_resolve, reject) => {
            opTimer = setTimeout(() => {
                reject(new Error(`Continuity write lock timed out after ${effectiveTimeoutMs}ms`));
            }, effectiveTimeoutMs);
        });

        const task = continuityLockContext.run(true, () => Promise.resolve().then(fn));
        // Prevent unhandledRejection if `fn` settles after `opTimeout` has already rejected.
        void task.catch(() => undefined);
        try {
            return await Promise.race([task, opTimeout]);
        } finally {
            if (opTimer) clearTimeout(opTimer);
        }
    } finally {
        if (waitTimer) clearTimeout(waitTimer);
        if (!acquired) {
            // Do not advance past `previous` if we timed out before acquiring: chain release onto `previous`
            // so later callers still respect the active holder until its own timeout/completion fires.
            void previous.catch(() => undefined).finally(() => release());
        } else {
            release();
        }
    }
}

export async function appendContinuityEntry(input: AppendContinuityInput): Promise<ContinuityEntry> {
    return await withContinuityWriteLock(async () => {
        await ensureContinuityDir();
        const ledger = ledgerPath();
        const state = statePath();
        if (!ledger || !state) throw new Error('No workspace open - cannot write Harmony continuity.');

        const entry: ContinuityEntry = {
            id: safeId(input.kind),
            ts: new Date().toISOString(),
            kind: input.kind,
            source: input.source,
            summary: clipText(input.summary.trim() || summarizeText(input.body ?? ''), MAX_SUMMARY_CHARS) ?? 'Continuity update',
            body: clipText(input.body?.trim(), MAX_BODY_CHARS),
            files: normalizeLines(input.files, 100),
            nextActions: normalizeLines(input.nextActions, 20),
            privacy: input.privacy ?? 'local',
            workspace: workspaceName(),
            workspaceFingerprint: currentWorkspaceFingerprint(),
            metadata: input.metadata,
        };

        await fs.appendFile(ledger, JSON.stringify(entry) + '\n', 'utf8');
        await writeFileAtomic(state, JSON.stringify({ updated: entry.ts, latestEntryId: entry.id, latest: entry }, null, 2));
        return entry;
    });
}

export async function listContinuityEntries(limit = 10): Promise<ContinuityEntry[]> {
    const ledger = ledgerPath();
    if (!ledger) return [];
    try {
        const MAX_LEDGER_READ_BYTES = 500_000;
        const stat = await fs.stat(ledger);
        let raw: string;
        if (stat.size > MAX_LEDGER_READ_BYTES) {
            const buf = await fs.readFile(ledger);
            raw = buf.toString('utf8', buf.length - MAX_LEDGER_READ_BYTES);
            // Skip first line if it's partial (we started mid-line)
            const firstNewline = raw.indexOf('\n');
            if (firstNewline > 0 && firstNewline < raw.length - 1) raw = raw.slice(firstNewline + 1);
        } else {
            raw = await fs.readFile(ledger, 'utf8');
        }
        const lines = raw.split(/\r?\n/).filter(Boolean);
        const entries: ContinuityEntry[] = [];
        for (let i = lines.length - 1; i >= 0 && entries.length < limit; i--) {
            try {
                const entry = JSON.parse(lines[i]) as ContinuityEntry;
                if (entry.workspaceFingerprint && currentWorkspaceFingerprint() && entry.workspaceFingerprint !== currentWorkspaceFingerprint()) continue;
                entries.push(entry);
            } catch { /* skip malformed continuity line */ }
        }
        return entries;
    } catch {
        return [];
    }
}

export async function latestContinuityEntry(): Promise<ContinuityEntry | undefined> {
    return (await listContinuityEntries(1))[0];
}

export async function getContinuityStatus(): Promise<ContinuityStatus> {
    const entries = await listContinuityEntries(1000);
    const dir = continuityDirPath();
    const ledger = ledgerPath();
    const cfg = vscode.workspace.getConfiguration('harmony');
    return {
        directory: dir ? relativeWorkspacePath(dir) : undefined,
        ledger: ledger ? relativeWorkspacePath(ledger) : undefined,
        count: entries.length,
        latest: entries[0],
        autoInjectLatest: cfg.get<boolean>('continuity.autoInjectLatest') ?? true,
    };
}

export async function formatContinuityForPrompt(): Promise<string> {
    try {
        await recoverInterruptedInFlightTurn();
    } catch {
        // Non-blocking: recovery failure must never break prompt assembly.
    }
    const cfg = vscode.workspace.getConfiguration('harmony');
    if (!(cfg.get<boolean>('continuity.autoInjectLatest') ?? true)) return '';
    const latest = await latestContinuityEntry();
    if (!latest) return '';
    const body = latest.body ? `\nDetails:\n${latest.body.slice(0, cfg.get<number>('continuity.maxPromptChars') ?? 6000)}` : '';
    const files = latest.files?.length ? `\nFiles:\n${latest.files.map(file => `- ${file}`).join('\n')}` : '';
    const next = latest.nextActions?.length ? `\nNext actions:\n${latest.nextActions.map(action => `- ${action}`).join('\n')}` : '';
    return `\n\nHARMONY CONTINUITY LEDGER (latest explicit handoff/sync state):\n` +
        `- id: ${latest.id}\n- source: ${latest.source}\n- kind: ${latest.kind}\n- timestamp: ${latest.ts}\n- summary: ${latest.summary}${files}${next}${body}\n\nUse this as explicit task continuity. Do not expose private details unless the user asks or the next step requires it.`;
}

export async function importContinuityFromText(text: string, source = 'manual import'): Promise<ContinuityEntry> {
    const clean = text.trim();
    if (!clean) throw new Error('No handoff text was provided.');
    return appendContinuityEntry({
        kind: 'import',
        source,
        summary: summarizeText(clean),
        body: clean,
        privacy: 'handoff',
    });
}

export async function compactContinuity(note = ''): Promise<ContinuityEntry> {
    const entries = await listContinuityEntries(20);
    const body = [
        note.trim() ? `Note: ${note.trim()}` : '',
        `Compacted ${entries.length} continuity entr${entries.length === 1 ? 'y' : 'ies'} on ${new Date().toISOString()}.`,
        '',
        ...entries.reverse().map((entry, index) => [
            `## ${index + 1}. ${entry.kind} / ${entry.source} / ${entry.ts}`,
            entry.summary,
            entry.files?.length ? `Files: ${entry.files.join(', ')}` : '',
            entry.nextActions?.length ? `Next: ${entry.nextActions.join('; ')}` : '',
        ].filter(Boolean).join('\n')),
    ].filter(Boolean).join('\n\n');
    return appendContinuityEntry({
        kind: 'compact',
        source: 'harmony.compact',
        summary: note.trim() || `Compacted ${entries.length} continuity entries`,
        body,
        privacy: 'local',
    });
}

export async function forkContinuity(name: string, notes = ''): Promise<ContinuityEntry> {
    const latest = await latestContinuityEntry();
    const forkName = name.trim() || `fork-${new Date().toISOString()}`;
    return appendContinuityEntry({
        kind: 'fork',
        source: 'harmony.fork',
        summary: `Forked continuity: ${forkName}`,
        body: [
            `Fork name: ${forkName}`,
            notes.trim() ? `Notes: ${notes.trim()}` : '',
            latest ? `Forked from ${latest.id}: ${latest.summary}` : 'No previous continuity entry existed.',
        ].filter(Boolean).join('\n'),
        files: latest?.files,
        nextActions: latest?.nextActions,
        privacy: 'local',
        metadata: { forkName, forkedFrom: latest?.id },
    });
}

export async function createContinuityHandoff(notes = ''): Promise<string> {
    const dir = handoffDirPath();
    if (!dir) throw new Error('No workspace open - cannot create a handoff packet.');
    await ensureLocalExcludes();
    await fs.mkdir(dir, { recursive: true });

    // Depth-limit guard: prevent infinite handoff chains
    const recentEntries = await listContinuityEntries(HANDOFF_MAX_CHAIN);
    const handoffCount = recentEntries.filter(e => e.kind === 'handoff').length;
    if (handoffCount >= HANDOFF_MAX_CHAIN) {
        throw new Error(`Handoff chain limit reached (${HANDOFF_MAX_CHAIN} consecutive handoffs). Compact or fork continuity before creating another handoff.`);
    }

    const recentMemory = await recallMemory(20);
    const recentContinuity = await listContinuityEntries(10);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filePath = path.join(dir, `handoff-${stamp}.md`);
    const rel = relativeWorkspacePath(filePath);

    const body = [
        '# Harmony Handoff Packet',
        '',
        `Created: ${new Date().toISOString()}`,
        `Workspace: ${workspaceName() ?? '(no workspace)'}`,
        `Workspace fingerprint: ${currentWorkspaceFingerprint() ?? '(none)'}`,
        '',
        notes.trim() ? `## Notes\n\n${notes.trim()}\n` : '',
        '## Current Continuity State',
        '',
        recentContinuity.length === 0 ? '_No explicit continuity entries yet._' : recentContinuity.map((entry, index) => [
            `### ${index + 1}. ${entry.kind} / ${entry.source} / ${entry.ts}`,
            '',
            entry.summary,
            entry.files?.length ? `\nFiles:\n${entry.files.map(file => `- ${file}`).join('\n')}` : '',
            entry.nextActions?.length ? `\nNext actions:\n${entry.nextActions.map(action => `- ${action}`).join('\n')}` : '',
            entry.body ? `\nDetails:\n${entry.body.slice(0, 3000)}` : '',
        ].filter(Boolean).join('\n')).join('\n\n'),
        '',
        '## Recent Harmony Memory',
        '',
        recentMemory.length === 0 ? '_No persisted Harmony memory yet._' : recentMemory.map((entry, index) => {
            const summary = entry.summary ?? 'No summary available.';
            return `### ${index + 1}. ${entry.ts}\n\n${summary}\n\nUser:\n${entry.prompt.trim().slice(0, 1200)}\n\nConductor:\n${entry.response.trim().slice(0, 1800)}`;
        }).join('\n\n'),
        '',
        '## How To Resume',
        '',
        'Paste or attach this packet into Harmony, Copilot, Gemini, a terminal agent, or another AI seat. Ask the next collaborator to continue from this handoff. This packet contains visible summaries and recent excerpts only; it does not contain API keys or hidden reasoning traces.',
        ''
    ].filter(Boolean).join('\n');

    await fs.writeFile(filePath, body, 'utf8');
    await appendContinuityEntry({
        kind: 'handoff',
        source: 'harmony.handoff',
        summary: `Created handoff packet ${rel}`,
        body: notes.trim() || `Handoff packet written to ${rel}`,
        files: [rel],
        nextActions: ['Paste or attach the handoff packet into the next AI seat before continuing.'],
        privacy: 'handoff',
        metadata: { handoffPath: rel },
    });
    return rel;
}

export function formatContinuityEntry(entry: ContinuityEntry): string {
    return [
        `**${entry.kind}** from **${entry.source}** at ${entry.ts}`,
        `id: \`${entry.id}\``,
        entry.summary,
        entry.files?.length ? `Files: ${entry.files.join(', ')}` : '',
        entry.nextActions?.length ? `Next: ${entry.nextActions.join('; ')}` : '',
    ].filter(Boolean).join('\n');
}

function inFlightFilePathFor(rootOverride?: string): string | undefined {
    const root = rootOverride ? path.resolve(rootOverride) : workspaceRootPath();
    return root ? path.join(root, CONTINUITY_DIR, IN_FLIGHT_FILE) : undefined;
}

export function getActivationBootId(): string {
    return ACTIVATION_BOOT_ID;
}

/**
 * Create a throttled, atomic in-flight turn checkpoint writer (.harmony/continuity/in-flight-turn.json).
 * Protects active responses from being lost if VS Code reloads or terminates mid-stream,
 * without touching append-only ledger.jsonl until recovery runs in a subsequent boot.
 */
export function createInFlightTurnController(options: {
    source: string;
    prompt: string;
    rootOverride?: string;
    bootIdOverride?: string;
    minCharsBeforeWrite?: number;
    flushIntervalMs?: number;
}): InFlightTurnController {
    const turnId = `inflight-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
    const bootId = options.bootIdOverride || ACTIVATION_BOOT_ID;
    const minChars = Math.max(0, options.minCharsBeforeWrite ?? 80);
    const flushIntervalMs = Math.max(50, options.flushIntervalMs ?? 1500);
    const startedAt = new Date().toISOString();
    const promptSummary = summarizeText(options.prompt || 'Harmony turn');

    let partialBody = '';
    let steps = 0;
    let seq = 0;
    let materialized = false;
    let finished = false;
    const toolSet = new Set<string>();
    const fileSet = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const writeSnapshot = async (status: 'streaming' | 'completed', outcome?: 'ok' | 'cancelled' | 'error'): Promise<void> => {
        const filePath = inFlightFilePathFor(options.rootOverride);
        if (!filePath) return;
        if (status === 'streaming') {
            materialized = true;
        }
        const dir = path.dirname(filePath);
        await withContinuityWriteLock(async () => {
            await ensureLocalExcludes(options.rootOverride).catch(() => undefined);
            await fs.mkdir(dir, { recursive: true });
            seq += 1;
            const snap: InFlightTurnSnapshot = {
                version: 1,
                turnId,
                bootId,
                pid: process.pid,
                source: options.source,
                status,
                ...(outcome ? { outcome } : {}),
                startedAt,
                updatedAt: new Date().toISOString(),
                seq,
                workspace: workspaceName(),
                workspaceFingerprint: currentWorkspaceFingerprint(),
                promptSummary,
                partialBody: clipText(partialBody, MAX_BODY_CHARS) ?? '',
                ...(toolSet.size > 0 ? { toolNames: [...toolSet].slice(0, 60) } : {}),
                ...(fileSet.size > 0 ? { files: [...fileSet].slice(0, 80) } : {}),
                steps,
            };
            await writeFileAtomic(filePath, JSON.stringify(snap, null, 2));
        });
    };

    const scheduleFlush = (): void => {
        if (finished || timer) return;
        if (partialBody.trim().length < minChars && steps === 0) return;
        timer = setTimeout(() => {
            timer = undefined;
            if (finished) return;
            void writeSnapshot('streaming').catch(() => undefined);
        }, flushIntervalMs);
        if (typeof (timer as any)?.unref === 'function') {
            (timer as any).unref();
        }
    };

    return {
        turnId,
        bootId,
        appendMarkdown(chunk: string): void {
            if (finished || !chunk) return;
            partialBody += chunk;
            scheduleFlush();
        },
        replaceMarkdown(fullText: string): void {
            if (finished) return;
            partialBody = fullText || '';
            scheduleFlush();
        },
        recordStep(toolNames?: string[], files?: string[]): void {
            if (finished) return;
            steps += 1;
            for (const t of toolNames ?? []) {
                if (t && t.trim()) toolSet.add(t.trim());
            }
            for (const f of files ?? []) {
                if (f && f.trim()) fileSet.add(f.trim());
            }
            scheduleFlush();
        },
        async flushNow(): Promise<void> {
            if (finished) return;
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            if (partialBody.trim().length === 0 && steps === 0) return;
            await writeSnapshot('streaming').catch(() => undefined);
        },
        async complete(outcome: 'ok' | 'cancelled' | 'error'): Promise<void> {
            if (finished) return;
            finished = true;
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            // Only write a completed marker if we previously enqueued a streaming file
            if (!materialized) return;
            await writeSnapshot('completed', outcome).catch(() => undefined);
        },
    };
}

/**
 * Wrap a VS Code ChatResponseStream without violating ECMAScript Proxy `[[Get]]` invariants (§10.5.8).
 *
 * VS Code's extension host defines `stream.markdown`, `stream.reference`, `stream.progress`, etc.
 * as non-configurable, non-writable own data properties (`{ writable: false, configurable: false }`).
 * Wrapping `new Proxy(stream, ...)` directly causes V8 to throw:
 *   `TypeError: 'get' on proxy: property 'markdown' is a read-only and non-configurable data property
 *    on the proxy target but the proxy did not return its actual value`
 * whenever a trap returns a tracking closure or `.bind(stream)` wrapper.
 *
 * Delegating from a fresh unconstrained `{}` shadow target satisfies Proxy invariants for all frozen
 * or read-only host streams while preserving:
 *   - `this === stream` inside host methods (required by VS Code's `throwIfDone(this.markdown)` guard),
 *   - fluent chaining (`res === stream ? proxy : res`) so chained `.markdown().markdown()` calls stay tracked,
 *   - arbitrary current and future `ChatResponseStream` methods/properties,
 *   - `undefined` for absent properties (e.g. `.then`) so the wrapper never becomes accidentally thenable.
 */
export function wrapTrackedChatResponseStream<T extends object>(
    stream: T,
    inFlight?: Pick<InFlightTurnController, 'appendMarkdown'>
): T {
    if (!inFlight) {
        return stream;
    }
    const shadowTarget: Record<PropertyKey, unknown> = {};
    const proxy: any = new Proxy(shadowTarget, {
        get(_target, prop) {
            const fnOrVal = Reflect.get(stream as object, prop, stream);
            if (prop === 'markdown' && typeof fnOrVal === 'function') {
                return (value: unknown) => {
                    const chunk = typeof value === 'string'
                        ? value
                        : (typeof (value as { value?: unknown })?.value === 'string'
                            ? (value as { value: string }).value
                            : '');
                    if (chunk) {
                        inFlight.appendMarkdown(chunk);
                    }
                    const res = fnOrVal.call(stream, value);
                    return res === stream ? proxy : res;
                };
            }
            if (prop === 'push' && typeof fnOrVal === 'function') {
                return (part: unknown, ...rest: unknown[]) => {
                    if (
                        part &&
                        typeof part === 'object' &&
                        (part as { constructor?: { name?: string } }).constructor?.name === 'ChatResponseMarkdownPart'
                    ) {
                        const mdVal = (part as { value?: unknown }).value;
                        const chunk = typeof mdVal === 'string'
                            ? mdVal
                            : (typeof (mdVal as { value?: unknown })?.value === 'string'
                                ? (mdVal as { value: string }).value
                                : '');
                        if (chunk) {
                            inFlight.appendMarkdown(chunk);
                        }
                    }
                    const res = fnOrVal.call(stream, part, ...rest);
                    return res === stream ? proxy : res;
                };
            }
            if (typeof fnOrVal === 'function') {
                return (...args: unknown[]) => {
                    const res = fnOrVal.apply(stream, args);
                    return res === stream ? proxy : res;
                };
            }
            return fnOrVal;
        },
        has(_target, prop) {
            return Reflect.has(stream as object, prop);
        },
    });
    return proxy as T;
}

/**
 * Inspect .harmony/continuity/in-flight-turn.json and, if an earlier host boot was interrupted
 * mid-stream (status === 'streaming' && bootId !== currentBootId), atomically mark it recovered
 * and promote its partial output into ledger.jsonl so reload cutoffs never lose context.
 */
export async function recoverInterruptedInFlightTurn(options?: {
    rootOverride?: string;
    currentBootId?: string;
    staleSameBootMs?: number;
}): Promise<ContinuityEntry | undefined> {
    const filePath = inFlightFilePathFor(options?.rootOverride);
    if (!filePath) return undefined;
    const activeBoot = options?.currentBootId || ACTIVATION_BOOT_ID;
    const staleSameBootMs = Math.max(5_000, options?.staleSameBootMs ?? 600_000);

    let parsed: InFlightTurnSnapshot | undefined;
    try {
        const raw = await fs.readFile(filePath, 'utf8');
        parsed = JSON.parse(raw) as InFlightTurnSnapshot;
    } catch {
        return undefined;
    }

    if (!parsed || parsed.version !== 1 || parsed.status !== 'streaming') {
        return undefined;
    }
    if (parsed.bootId === activeBoot) {
        const ageMs = Date.now() - Date.parse(parsed.updatedAt || parsed.startedAt || '');
        if (!Number.isFinite(ageMs) || ageMs < staleSameBootMs) {
            return undefined;
        }
    }
    const trimmedBody = (parsed.partialBody ?? '').trim();
    if (!trimmedBody && !(parsed.steps > 0)) {
        return undefined;
    }

    const recoveredSummary = `[Recovered interrupted turn from ${parsed.source}] ${summarizeText(trimmedBody || parsed.promptSummary)}`;
    const recoveredBody = [
        `Prompt: ${parsed.promptSummary}`,
        parsed.steps > 0 ? `Completed tool steps before reload/interruption: ${parsed.steps}${parsed.toolNames?.length ? ` (${parsed.toolNames.join(', ')})` : ''}` : '',
        trimmedBody ? `\nPartial assistant output before reload:\n${trimmedBody}` : '',
    ].filter(Boolean).join('\n');

    // Mark file recovered first under the shared write lock so concurrent callers cannot double-recover.
    const claimed = await withContinuityWriteLock(async () => {
        try {
            const latestRaw = await fs.readFile(filePath, 'utf8');
            const latestSnap = JSON.parse(latestRaw) as InFlightTurnSnapshot;
            if (latestSnap.turnId !== parsed!.turnId || latestSnap.status !== 'streaming') {
                return false;
            }
            const updated: InFlightTurnSnapshot = {
                ...latestSnap,
                status: 'completed',
                outcome: 'recovered',
                updatedAt: new Date().toISOString(),
                seq: (latestSnap.seq ?? 0) + 1,
            };
            await writeFileAtomic(filePath, JSON.stringify(updated, null, 2));
            return true;
        } catch {
            return false;
        }
    });

    if (!claimed) return undefined;

    if (options?.rootOverride && !workspaceRootPath()) {
        // Headless explicit-root call when no VS Code workspace is open: append directly to rootOverride's ledger
        const dir = path.join(path.resolve(options.rootOverride), CONTINUITY_DIR);
        const ledger = path.join(dir, LEDGER_FILE);
        const state = path.join(dir, STATE_FILE);
        return await withContinuityWriteLock(async () => {
            await fs.mkdir(dir, { recursive: true });
            const entry: ContinuityEntry = {
                id: safeId('note'),
                ts: new Date().toISOString(),
                kind: 'note',
                source: 'harmony.in-flight-recovery',
                summary: clipText(recoveredSummary, MAX_SUMMARY_CHARS) ?? 'Recovered interrupted turn',
                body: clipText(recoveredBody, MAX_BODY_CHARS),
                files: normalizeLines(parsed!.files, 80),
                privacy: 'local',
                metadata: { recoveredTurnId: parsed!.turnId, originalSource: parsed!.source, steps: parsed!.steps },
            };
            await fs.appendFile(ledger, JSON.stringify(entry) + '\n', 'utf8');
            await writeFileAtomic(state, JSON.stringify({ updated: entry.ts, latestEntryId: entry.id, latest: entry }, null, 2));
            return entry;
        });
    }

    return await appendContinuityEntry({
        kind: 'note',
        source: 'harmony.in-flight-recovery',
        summary: recoveredSummary,
        body: recoveredBody,
        files: parsed.files,
        privacy: 'local',
        metadata: { recoveredTurnId: parsed.turnId, originalSource: parsed.source, steps: parsed.steps },
    });
}

function stripLeadingTurnBanners(raw: string): string {
    if (!raw) return '';
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    let idx = 0;
    while (idx < lines.length) {
        const t = lines[idx].trim();
        if (!t) {
            idx += 1;
            continue;
        }
        if (
            t.startsWith('> 🤖') ||
            t.startsWith('> HarmonyHub ') ||
            t.startsWith('> 📥 Whisper Inbox:') ||
            t.startsWith('> 🌐 Cross-workspace memory:')
        ) {
            idx += 1;
            continue;
        }
        break;
    }
    return lines.slice(idx).join('\n').trim();
}

function normalizePromptHead(raw: string, maxChars = 64): string {
    return (raw || '').replace(/\s+/g, ' ').trim().slice(0, maxChars).toLowerCase();
}

/**
 * Detect when a prior extension-host boot completed its turn cleanly on disk
 * (`status === 'completed' && outcome === 'ok'`), yet VS Code's saved chat history
 * cut off or dropped the rendered assistant bubble (e.g. OS lock/sleep right as the
 * turn finished). Claims the snapshot atomically once (`uiEchoedBootId`) so the
 * next `@harmony` turn can render a collapsible recovery card without repeating.
 */
export async function claimCutoffCompletedTurnForUi(options: {
    lastHistoryPrompt?: string;
    lastHistoryAssistantText?: string;
    rootOverride?: string;
    currentBootId?: string;
    maxAgeMs?: number;
}): Promise<{ turnId: string; source: string; updatedAt: string; body: string } | undefined> {
    const filePath = inFlightFilePathFor(options.rootOverride);
    if (!filePath) return undefined;
    const activeBoot = options.currentBootId || ACTIVATION_BOOT_ID;
    const maxAgeMs = Math.max(60_000, options.maxAgeMs ?? 72 * 3_600_000);

    let parsed: InFlightTurnSnapshot | undefined;
    try {
        const raw = await fs.readFile(filePath, 'utf8');
        parsed = JSON.parse(raw) as InFlightTurnSnapshot;
    } catch {
        return undefined;
    }

    if (
        !parsed ||
        parsed.version !== 1 ||
        parsed.status !== 'completed' ||
        parsed.outcome !== 'ok' ||
        parsed.bootId === activeBoot ||
        Boolean(parsed.uiEchoedBootId)
    ) {
        return undefined;
    }

    const updatedMs = Date.parse(parsed.updatedAt || parsed.startedAt || '');
    if (!Number.isFinite(updatedMs) || Date.now() - updatedMs > maxAgeMs) {
        return undefined;
    }

    const substantiveSaved = stripLeadingTurnBanners(parsed.partialBody ?? '');
    if (substantiveSaved.length < 120) {
        return undefined;
    }

    // Require positive evidence from VS Code's visible chatContext.history — including a
    // non-empty lastHistoryPrompt — so brand-new empty chats ALWAYS fail closed.
    if (!options.lastHistoryPrompt || !options.lastHistoryPrompt.trim() || !parsed.promptSummary) {
        return undefined;
    }

    const histHead = normalizePromptHead(options.lastHistoryPrompt, 48);
    const snapHead = normalizePromptHead(parsed.promptSummary, 48);
    if (!histHead || !snapHead || (!histHead.startsWith(snapHead.slice(0, 28)) && !snapHead.startsWith(histHead.slice(0, 28)))) {
        return undefined;
    }

    const substantiveVisible = stripLeadingTurnBanners(options.lastHistoryAssistantText ?? '');
    const isCutoffInUi =
        substantiveVisible.length < 80 ||
        substantiveVisible.length < Math.floor(substantiveSaved.length * 0.25);
    if (!isCutoffInUi) {
        return undefined;
    }

    const claimed = await withContinuityWriteLock(async () => {
        try {
            const latestRaw = await fs.readFile(filePath, 'utf8');
            const latestSnap = JSON.parse(latestRaw) as InFlightTurnSnapshot;
            if (
                latestSnap.turnId !== parsed!.turnId ||
                latestSnap.status !== 'completed' ||
                latestSnap.outcome !== 'ok' ||
                Boolean(latestSnap.uiEchoedBootId)
            ) {
                return false;
            }
            const stamped: InFlightTurnSnapshot = {
                ...latestSnap,
                uiEchoedBootId: activeBoot,
                seq: (latestSnap.seq ?? 0) + 1,
            };
            await writeFileAtomic(filePath, JSON.stringify(stamped, null, 2));
            return true;
        } catch {
            return false;
        }
    });

    if (!claimed) return undefined;
    return {
        turnId: parsed.turnId,
        source: parsed.source,
        updatedAt: parsed.updatedAt,
        body: substantiveSaved,
    };
}

/**
 * Format a recovered completed turn into a safe collapsible `<details>` block:
 *  - Escapes inner `</details>` tags so nested diagnostic blocks never prematurely close the fold.
 *  - Neutralizes `[label](command:...)` markdown links so recovered text cannot inject clickable host commands.
 */
export function formatRecoveredCutoffTurnMarkdown(turn: { updatedAt: string; body: string }): string {
    const safeTimestamp = String(turn.updatedAt || '').replace(/[^0-9TZ:.+-]/g, '').slice(0, 40) || 'prior boot';
    const sanitizedBody = String(turn.body || '')
        .replace(/<\/details\s*>/gi, '&lt;/details&gt;')
        .replace(/\[([^\]]+)\]\(\s*command:[^)]*\)/gi, '$1');
    return (
        `<details><summary>📜 <b>Recovered previous turn response</b> (completed at <code>${safeTimestamp}</code> — cut off from VS Code saved history on sleep/reload)</summary>\n\n` +
        `${sanitizedBody}\n\n` +
        `</details>\n\n`
    );
}