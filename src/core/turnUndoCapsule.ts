import * as crypto from 'crypto';
import * as fsSync from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { READ_ONLY_TOOL_NAMES } from '../auditScope';
import {
    normalizeSnapshotPath,
    PRE_ACTION_SNAPSHOT_EXCLUDED_PARTS,
    PRE_ACTION_SNAPSHOT_EXCLUDED_PREFIXES,
    shouldSkipPreActionSnapshotPath,
    snapshotCopyName,
} from '../snapshotUtils';

/**
 * Sovereign Smooth Flow — Hardened Turn-Scoped Undo Capsule & 3-Zone Risk Envelope (`v0.4.20`).
 *
 * Implements "Reversible Autonomy" (`AGENTS.md` §3 & §6) with Fleet Triple-Check hardenings:
 *  - Fail-closed default: unknown or unparsed mutating tools default to `red`, never `green`.
 *  - Realpath + `lstat` containment: blocks symlinks, Windows junctions, NTFS ADS (`:`),
 *    and outside-workspace paths on both backup and restore.
 *  - Capsule & governance protection: `.git/**`, `.harmony/snapshots/**`, `.harmony/private/**`,
 *    `.harmony/settings.json`, `.github/workflows/**`, `.vscode/**`, `.env*`, and key/secret
 *    files are hard-`red` so an agent cannot tamper with Undo Capsules or persistence hooks.
 *  -Serialized per-workspace mutex + atomic `tmp -> rename` manifest writes + SHA-256 copy
 *    verification + honest `failed[]` reporting (`revertedAt` is stamped only on clean restore).
 */

export type ExperienceMode = 'guided' | 'balanced' | 'smooth';
export type SmoothFlowRiskZone = 'green' | 'amber' | 'red';

export interface SmoothFlowZoneAssessment {
    zone: SmoothFlowRiskZone;
    reason: string;
    targetPaths: string[];
}

export interface TurnCapsuleFileEntry {
    path: string;
    existedBeforeTurn: boolean;
    copied: boolean;
    copyFile?: string;
    sizeBefore?: number;
    sha256Before?: string;
    skipReason?: string;
}

export interface TurnUndoCapsuleManifest {
    version: 1;
    capsuleId: string;
    createdAt: string;
    workspaceRoot: string;
    revertedAt?: string;
    files: TurnCapsuleFileEntry[];
}

export interface TurnUndoRestoreResult {
    ok: boolean;
    capsuleId: string;
    restored: string[];
    deleted: string[];
    skipped: string[];
    failed: string[];
    error?: string;
}

export interface SmoothFlowTurnReceipt {
    mode: 'smooth';
    capsuleId?: string;
    touchedFiles: string[];
    unbackedFiles?: string[];
    autoApprovedCount: number;
    redZoneEscrows: number;
    undoAvailable: boolean;
}

const CAPSULES_REL_DIR = '.harmony/snapshots/capsules';
const DEFAULT_MAX_CAPSULE_FILE_BYTES = 4 * 1024 * 1024; // 4 MB per file
const VALID_CAPSULE_ID_RE = /^capsule-[a-z0-9]+(?:-[a-z0-9]+)+$/;

// Covers .env, .env.local, .env.production.local, .envrc, .npmrc, .netrc, .git-credentials, SSH keys, certs
const SENSITIVE_FILE_RE = /(?:^|\/)(?:\.env(?:\.[a-z0-9._-]+)?|\.envrc|\.npmrc|\.netrc|\.git-credentials|.*\.(?:pem|key|pfx|p12|crt)|id_(?:rsa|ed25519|ecdsa|dsa)(?:[._-][a-z0-9._-]+)?|.*(?:secret|credential)s?\.(?:json|ya?ml|toml|txt|env))$/i;

// Governance, persistence hooks, and capsule stores must never be silently modified under Smooth Flow
const PROTECTED_WORKSPACE_PREFIX_RE = /^(?:\.git(?:\/|$)|\.github\/workflows(?:\/|$)|\.vscode(?:\/|$)|\.harmony\/snapshots(?:\/|$)|\.harmony\/private(?:\/|$)|\.harmony\/settings\.json$)/i;

// Terminal blocklist + safe dev command allowlist (defense in depth)
const RED_ZONE_TERMINAL_RE = /(?:[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\ufeff]|\bgit(?:\.exe)?\b[^\n;]*\b(?:push|pull|reset|clean|checkout|restore|filter-branch|update-ref)\b|\bgit(?:\.exe)?\s+branch\s+-[dD]\b|\bgit(?:\.exe)?\s+stash\s+(?:drop|clear)\b|\brm\s+-[a-z]*r|\b(?:remove-item|ri|del|erase|rmdir|rd)\b|\bformat\s+[a-z]:|\b(?:npm|pnpm|yarn|vsce)\b[^\n;]*\bpublish\b|\bgh\s+release\b|\b(?:curl|wget|invoke-webrequest|iwr|invoke-restmethod|irm|invoke-expression|iex|nc|ncat|socat|ssh|scp|rsync|shutdown|reboot|kubectl|terraform|gcloud|aws|az)\b|-(?:enc|encodedcommand)\b|\|\s*(?:sh|bash|zsh|pwsh|powershell|cmd|iex)\b|[>]{1,2}\s*(?:~|[\/\\]|\$HOME|\$env:USERPROFILE))/i;

const SAFE_DEV_TERMINAL_ALLOW_RE = /^\s*(?:npm(?:\.cmd)?\s+(?:run\s+[\w:.-]+|test\b|exec\b)|npx(?:\.cmd)?\s+(?:tsc\b|jest\b|vitest\b|eslint\b|prettier\s+--check\b)|pnpm\s+(?:run\s+[\w:.-]+|test\b)|yarn\s+(?:run\s+[\w:.-]+|test\b)|node(?:\.exe)?\s+scripts\/[\w./-]+|tsc(?:\.cmd)?\b|pytest\b|python(?:3)?\s+-m\s+(?:pytest|unittest)\b|cargo\s+(?:check|test|clippy)\b|go\s+(?:test|vet)\b|git\s+(?:status|diff|log|show|rev-parse)\b)/i;

const FILE_MUTATION_TOOLS = new Set([
    'write_file',
    'harmony_write_file',
    'edit_file',
    'harmony_edit_file',
    'apply_patch',
    'harmony_apply_patch',
    'rename_symbol',
    'harmony_rename_symbol',
]);

const HARD_RED_TOOLS = new Set([
    'harmony_git_push',
    'git_push',
    'harmony_git_pull',
    'git_pull',
    'harmony_git_revert',
    'git_revert',
    'harmony_git_restore',
    'git_restore',
    'harmony_package_and_install',
    'harmony_swarm_execute',
    'harmony_swarm_autonomy_run',
    'harmony_swarm_commit_execute',
]);

const capsuleQueues = new Map<string, Promise<unknown>>();

function enqueueCapsuleOp<T>(workspaceRoot: string, fn: () => Promise<T>): Promise<T> {
    const resolved = path.resolve(workspaceRoot);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    const prev = capsuleQueues.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    capsuleQueues.set(key, next.catch(() => {}));
    return next;
}

export function isTruthyToolFlag(val: unknown): boolean {
    if (val === true || val === 1) return true;
    if (typeof val === 'string') {
        const lower = val.trim().toLowerCase();
        return lower === 'true' || lower === '1' || lower === 'yes';
    }
    return false;
}

export function normalizeExperienceMode(raw: unknown): ExperienceMode {
    const val = String(raw ?? '').trim().toLowerCase();
    if (val === 'smooth') return 'smooth';
    if (val === 'balanced') return 'balanced';
    return 'guided';
}

export function extractMutatedFilePaths(toolName: string, args: Record<string, unknown>): string[] {
    const clean = toolName.trim();
    const isFileTool = FILE_MUTATION_TOOLS.has(clean)
        || ((clean === 'harmony_code_actions' || clean === 'code_actions') && isTruthyToolFlag(args.apply));
    if (!isFileTool) return [];

    const out = new Set<string>();
    for (const key of ['path', 'file', 'file_path', 'target']) {
        const raw = args[key];
        if (typeof raw === 'string' && raw.trim()) {
            out.add(raw.trim());
        }
    }
    if (Array.isArray(args.paths)) {
        for (const p of args.paths) {
            if (typeof p === 'string' && p.trim()) out.add(p.trim());
        }
    }
    if (Array.isArray(args.files)) {
        for (const f of args.files) {
            if (typeof f === 'string' && f.trim()) out.add(f.trim());
            else if (f && typeof f === 'object' && typeof (f as any).path === 'string' && (f as any).path.trim()) {
                out.add((f as any).path.trim());
            }
        }
    }
    for (const patchKey of ['patch', 'patch_text', 'diff']) {
        const diffText = args[patchKey];
        if (typeof diffText === 'string' && diffText.trim()) {
            const matches = diffText.matchAll(/^(?:\+\+\+|---)\s+(?:[ab]\/)?([^\r\n\t]+)$/gm);
            for (const m of matches) {
                const candidate = m[1].trim();
                if (candidate && candidate !== '/dev/null') out.add(candidate);
            }
        }
    }
    return Array.from(out);
}

/**
 * Lexical + realpath/symlink containment check:
 * - Rejects null bytes, Windows `\\?\` extended prefixes, and NTFS Alternate Data Streams (`:`).
 * - Properly checks `rel === '..' || rel.startsWith('..' + path.sep)` so `..eslintrc` is valid.
 * - Resolves `realpathSync` on the workspace root and the nearest existing ancestor of `candidate`
 *   to block directory symlinks and Windows junctions escaping the workspace.
 */
function checkWorkspacePathContainmentSync(workspaceRoot: string, rawPath: string): { ok: boolean; rel: string; reason?: string } {
    if (!rawPath || typeof rawPath !== 'string' || rawPath.includes('\0') || /^\\\\\?\\/.test(rawPath)) {
        return { ok: false, rel: normalizeSnapshotPath(String(rawPath || '')), reason: 'invalid or extended-prefix path' };
    }
    const root = path.resolve(workspaceRoot);
    const candidate = path.isAbsolute(rawPath)
        ? path.resolve(rawPath)
        : path.resolve(root, rawPath);
    const rel = path.relative(root, candidate);
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
        return { ok: false, rel: normalizeSnapshotPath(rawPath), reason: 'resolves outside workspace' };
    }
    // Block NTFS Alternate Data Streams (colon anywhere in relative segments)
    if (rel.includes(':')) {
        return { ok: false, rel: normalizeSnapshotPath(rel), reason: 'NTFS alternate data stream is forbidden' };
    }

    try {
        const realRoot = fsSync.existsSync(root) ? fsSync.realpathSync(root) : root;
        // Walk every prefix from root -> candidate to reject symlinks/junctions anywhere along the chain
        const segments = rel.split(path.sep).filter(Boolean);
        let cursor = root;
        for (const seg of segments) {
            cursor = path.join(cursor, seg);
            if (!fsSync.existsSync(cursor)) break;
            const st = fsSync.lstatSync(cursor);
            if (st.isSymbolicLink()) {
                return { ok: false, rel: normalizeSnapshotPath(rel), reason: 'symbolic link or junction is not allowed in Smooth Flow' };
            }
            const realCursor = fsSync.realpathSync(cursor);
            const realRel = path.relative(realRoot, realCursor);
            if (realRel === '..' || realRel.startsWith('..' + path.sep) || path.isAbsolute(realRel)) {
                return { ok: false, rel: normalizeSnapshotPath(rel), reason: 'realpath escapes workspace root' };
            }
        }
    } catch (err: any) {
        return { ok: false, rel: normalizeSnapshotPath(rel), reason: err?.message ?? 'path inspection failed' };
    }

    return { ok: true, rel: normalizeSnapshotPath(rel) };
}

function isExplicitReadOnlyTool(toolName: string, args: Record<string, unknown>): boolean {
    const clean = toolName.trim();
    const prefixed = clean.startsWith('harmony_') ? clean : `harmony_${clean}`;
    const action = String(args.action ?? '').trim().toLowerCase();
    if (READ_ONLY_TOOL_NAMES.has(prefixed) || READ_ONLY_TOOL_NAMES.has(clean)) return true;
    if (prefixed === 'harmony_todo') return true;
    if ((prefixed === 'harmony_working_memory' || prefixed === 'harmony_uncertainty_map') && (!action || action === 'get')) return true;
    if (prefixed === 'harmony_continuity' && (!action || action === 'latest' || action === 'list')) return true;
    if (prefixed === 'harmony_code_actions' && !isTruthyToolFlag(args.apply)) return true;
    if (prefixed === 'harmony_port_status' && !isTruthyToolFlag(args.kill)) return true;
    if (
        (prefixed === 'harmony_git_branch' || prefixed === 'harmony_git_tag' || prefixed === 'harmony_git_remote' || prefixed === 'harmony_git_stash')
        && (!action || action === 'list')
    ) {
        return true;
    }
    return false;
}

/**
 * Deterministically classify a tool call into Smooth Flow's 3-Zone Risk Envelope:
 *  - `green`: Explicit read-only tools + workspace-contained source edits (auto-snapshotted).
 *  - `amber`: Allowlisted local verification commands, task runners, local git commit/branch/stash.
 *  - `red`:   External push/deploy, non-allowlisted shell commands, symlinks, `.git`/`.vscode`/capsule
 *             governance paths, `.env`/secret files, outside-workspace paths, or unknown tools (fail-closed).
 */
export function classifySmoothFlowRiskZone(
    toolName: string,
    args: Record<string, unknown>,
    workspaceRoot: string
): SmoothFlowZoneAssessment {
    const clean = toolName.trim();
    const action = String(args.action ?? '').trim().toLowerCase();

    if (HARD_RED_TOOLS.has(clean)) {
        return {
            zone: 'red',
            reason: `${clean} has external or history-altering blast radius.`,
            targetPaths: [],
        };
    }

    if ((clean === 'harmony_git_remote' || clean === 'git_remote') && action && action !== 'list') {
        return {
            zone: 'red',
            reason: `${clean} (${action}) modifies git remotes.`,
            targetPaths: [],
        };
    }

    if ((clean === 'harmony_git_tag' || clean === 'git_tag') && action === 'delete') {
        return {
            zone: 'red',
            reason: `${clean} (delete) removes a git tag.`,
            targetPaths: [],
        };
    }

    if ((clean === 'harmony_port_status' || clean === 'port_status') && isTruthyToolFlag(args.kill)) {
        if (isTruthyToolFlag(args.force) || isTruthyToolFlag(args.allow_protected_kill)) {
            return {
                zone: 'red',
                reason: `${clean} requests force/protected process termination.`,
                targetPaths: [],
            };
        }
        return {
            zone: 'amber',
            reason: `${clean} requests graceful local port stop.`,
            targetPaths: [],
        };
    }

    if (clean === 'harmony_run_terminal' || clean === 'run_terminal') {
        const cmd = String(args.command ?? '').trim();
        if (!cmd || RED_ZONE_TERMINAL_RE.test(cmd)) {
            return {
                zone: 'red',
                reason: `Terminal command matches destructive or external blast-radius guard: "${cmd.slice(0, 80)}".`,
                targetPaths: [],
            };
        }
        // Split chained commands (`&&`, `||`, `;`) and require every subcommand to match safe dev allowlist
        const subcommands = cmd.split(/&&|\|\||;/).map(s => s.trim()).filter(Boolean);
        if (subcommands.length === 0 || !subcommands.every(sub => SAFE_DEV_TERMINAL_ALLOW_RE.test(sub))) {
            return {
                zone: 'red',
                reason: `Terminal command "${cmd.slice(0, 80)}" is outside Smooth Flow's local compile/test/git-read allowlist.`,
                targetPaths: [],
            };
        }
        if (typeof args.cwd === 'string' && args.cwd.trim()) {
            const rawCwd = args.cwd.trim();
            const resolvedCwd = path.isAbsolute(rawCwd) ? path.resolve(rawCwd) : path.resolve(workspaceRoot, rawCwd);
            if (resolvedCwd !== path.resolve(workspaceRoot)) {
                const cwdCheck = checkWorkspacePathContainmentSync(workspaceRoot, rawCwd);
                if (!cwdCheck.ok) {
                    return {
                        zone: 'red',
                        reason: `Terminal working directory "${rawCwd}" is outside workspace (${cwdCheck.reason}).`,
                        targetPaths: [],
                    };
                }
            }
        }
        return {
            zone: 'amber',
            reason: 'Allowlisted workspace-local verification command.',
            targetPaths: [],
        };
    }

    const isFileTool = FILE_MUTATION_TOOLS.has(clean)
        || ((clean === 'harmony_code_actions' || clean === 'code_actions') && isTruthyToolFlag(args.apply));
    if (isFileTool) {
        const mutatedPaths = extractMutatedFilePaths(clean, args);
        if (mutatedPaths.length === 0) {
            return {
                zone: 'red',
                reason: `${clean} did not expose verifiable workspace target path(s) for pre-turn Undo Capsule.`,
                targetPaths: [],
            };
        }
        const normalizedTargets: string[] = [];
        for (const rawTarget of mutatedPaths) {
            const check = checkWorkspacePathContainmentSync(workspaceRoot, rawTarget);
            if (!check.ok) {
                return {
                    zone: 'red',
                    reason: `Target path "${rawTarget}" rejected (${check.reason}).`,
                    targetPaths: [rawTarget],
                };
            }
            if (SENSITIVE_FILE_RE.test(check.rel)) {
                return {
                    zone: 'red',
                    reason: `Target path "${check.rel}" is a credential/secret/key file.`,
                    targetPaths: [check.rel],
                };
            }
            if (PROTECTED_WORKSPACE_PREFIX_RE.test(check.rel)) {
                return {
                    zone: 'red',
                    reason: `Target path "${check.rel}" is a protected governance, workflow, or snapshot path.`,
                    targetPaths: [check.rel],
                };
            }
            normalizedTargets.push(check.rel);
        }
        return {
            zone: 'green',
            reason: 'Workspace-contained file edit protected by automatic pre-turn Undo Capsule.',
            targetPaths: normalizedTargets,
        };
    }

    if (
        clean === 'harmony_git_commit' ||
        clean === 'git_commit' ||
        clean === 'harmony_git_stash' ||
        clean === 'git_stash' ||
        clean === 'harmony_git_branch' ||
        clean === 'git_branch' ||
        clean === 'harmony_run_task' ||
        clean === 'run_task' ||
        clean === 'harmony_run_fail_fix' ||
        clean === 'harmony_test_probe' ||
        clean === 'test_probe'
    ) {
        return {
            zone: 'amber',
            reason: `${clean} runs bounded local workspace workflow.`,
            targetPaths: [],
        };
    }

    if (isExplicitReadOnlyTool(clean, args)) {
        return {
            zone: 'green',
            reason: 'Explicit read-only workspace inspection tool.',
            targetPaths: [],
        };
    }

    // Fail-closed default: any unrecognized or non-allowlisted tool pauses for human review
    return {
        zone: 'red',
        reason: `Unclassified tool "${clean}" defaults to confirmation (fail-closed).`,
        targetPaths: [],
    };
}

async function writeAtomicJson(targetPath: string, data: unknown): Promise<void> {
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const serialized = JSON.stringify(data, null, 2);
    const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, serialized, 'utf8');
    try {
        await fs.rename(tmpPath, targetPath);
    } catch {
        await fs.writeFile(targetPath, serialized, 'utf8');
        await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    }
}

/**
 * Incremental Turn-Scoped Undo Capsule recorder.
 * Serialized per workspace so concurrent requests can never race `this.entries`
 * or tear `manifest.json`.
 */
export class TurnUndoCapsuleRecorder {
    public readonly capsuleId: string;
    private readonly workspaceRoot: string;
    private readonly capsuleDir: string;
    private readonly filesDir: string;
    private readonly manifestPath: string;
    private readonly entries = new Map<string, TurnCapsuleFileEntry>();
    private readonly createdAt: string;

    constructor(workspaceRoot: string, customCapsuleId?: string) {
        this.workspaceRoot = path.resolve(workspaceRoot);
        const normalizedId = typeof customCapsuleId === 'string' ? customCapsuleId.trim().toLowerCase() : '';
        this.capsuleId = normalizedId && VALID_CAPSULE_ID_RE.test(normalizedId)
            ? normalizedId
            : `capsule-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
        this.capsuleDir = path.join(this.workspaceRoot, CAPSULES_REL_DIR, this.capsuleId);
        this.filesDir = path.join(this.capsuleDir, 'files');
        this.manifestPath = path.join(this.capsuleDir, 'manifest.json');
        this.createdAt = new Date().toISOString();
    }

    public async recordPathsBeforeMutation(relPaths: string[]): Promise<{ backedUp: string[]; unbacked: string[] }> {
        return enqueueCapsuleOp(this.workspaceRoot, async () => {
            const backedUp: string[] = [];
            const unbacked: string[] = [];

            for (const rawRel of relPaths) {
                const check = checkWorkspacePathContainmentSync(this.workspaceRoot, rawRel);
                if (!check.ok) {
                    unbacked.push(rawRel);
                    continue;
                }
                const rel = check.rel;
                if (SENSITIVE_FILE_RE.test(rel) || PROTECTED_WORKSPACE_PREFIX_RE.test(rel)) {
                    unbacked.push(rel);
                    continue;
                }
                const existing = this.entries.get(rel);
                if (existing) {
                    if (existing.copied || !existing.existedBeforeTurn) {
                        backedUp.push(rel);
                    } else {
                        unbacked.push(rel);
                    }
                    continue;
                }

                const absTarget = path.resolve(this.workspaceRoot, rel);
                const lstat = await fs.lstat(absTarget).catch(() => undefined);
                if (!lstat) {
                    this.entries.set(rel, {
                        path: rel,
                        existedBeforeTurn: false,
                        copied: false,
                    });
                    backedUp.push(rel);
                    continue;
                }

                if (lstat.isSymbolicLink() || !lstat.isFile()) {
                    this.entries.set(rel, {
                        path: rel,
                        existedBeforeTurn: true,
                        copied: false,
                        skipReason: lstat.isSymbolicLink() ? 'symbolic link skipped' : 'not a regular file',
                    });
                    unbacked.push(rel);
                    continue;
                }

                if (shouldSkipPreActionSnapshotPath(rel)) {
                    this.entries.set(rel, {
                        path: rel,
                        existedBeforeTurn: true,
                        copied: false,
                        sizeBefore: lstat.size,
                        skipReason: 'excluded by snapshot policy',
                    });
                    unbacked.push(rel);
                    continue;
                }

                if (lstat.size > DEFAULT_MAX_CAPSULE_FILE_BYTES) {
                    this.entries.set(rel, {
                        path: rel,
                        existedBeforeTurn: true,
                        copied: false,
                        sizeBefore: lstat.size,
                        skipReason: `exceeds ${DEFAULT_MAX_CAPSULE_FILE_BYTES} byte capsule cap`,
                    });
                    unbacked.push(rel);
                    continue;
                }

                await fs.mkdir(this.filesDir, { recursive: true });
                const copyName = snapshotCopyName(rel);
                const copyAbs = path.join(this.filesDir, copyName);
                try {
                    const buf = await fs.readFile(absTarget);
                    const sha = crypto.createHash('sha256').update(buf).digest('hex');
                    await fs.writeFile(copyAbs, buf);
                    this.entries.set(rel, {
                        path: rel,
                        existedBeforeTurn: true,
                        copied: true,
                        copyFile: `files/${copyName}`,
                        sizeBefore: lstat.size,
                        sha256Before: sha,
                    });
                    backedUp.push(rel);
                } catch (err: any) {
                    this.entries.set(rel, {
                        path: rel,
                        existedBeforeTurn: true,
                        copied: false,
                        sizeBefore: lstat.size,
                        skipReason: err?.message ?? String(err),
                    });
                    unbacked.push(rel);
                }
            }

            if (this.entries.size > 0) {
                await this.flushManifest();
            }

            return { backedUp, unbacked };
        });
    }

    public hasUndoableEntries(): boolean {
        for (const entry of this.entries.values()) {
            if (entry.copied || !entry.existedBeforeTurn) return true;
        }
        return false;
    }

    public getTouchedFiles(): string[] {
        return Array.from(this.entries.keys());
    }

    public getUnbackedFiles(): string[] {
        const out: string[] = [];
        for (const entry of this.entries.values()) {
            if (entry.existedBeforeTurn && !entry.copied) {
                out.push(entry.path);
            }
        }
        return out;
    }

    private async flushManifest(): Promise<void> {
        const manifest: TurnUndoCapsuleManifest & { excludes: string[] } = {
            version: 1,
            capsuleId: this.capsuleId,
            createdAt: this.createdAt,
            workspaceRoot: this.workspaceRoot,
            excludes: [...Array.from(PRE_ACTION_SNAPSHOT_EXCLUDED_PARTS), ...PRE_ACTION_SNAPSHOT_EXCLUDED_PREFIXES],
            files: Array.from(this.entries.values()),
        };
        await writeAtomicJson(this.manifestPath, manifest);
    }
}

/**
 * Restore all files recorded in a Turn Undo Capsule back to their exact pre-turn state.
 * Serialized per workspace, verifies realpath/symlink containment + SHA-256 backup integrity,
 * and marks `revertedAt` ONLY when every recorded action succeeded cleanly (`AGENTS.md` §6).
 */
export async function restoreTurnUndoCapsule(
    workspaceRoot: string,
    capsuleId: string
): Promise<TurnUndoRestoreResult> {
    const cleanId = String(capsuleId ?? '').trim().toLowerCase();
    if (!VALID_CAPSULE_ID_RE.test(cleanId)) {
        return {
            ok: false,
            capsuleId: cleanId,
            restored: [],
            deleted: [],
            skipped: [],
            failed: [],
            error: `Invalid capsule ID "${cleanId}".`,
        };
    }

    const root = path.resolve(workspaceRoot);
    return enqueueCapsuleOp(root, async () => {
        const capsuleDir = path.join(root, CAPSULES_REL_DIR, cleanId);
        const manifestPath = path.join(capsuleDir, 'manifest.json');

        const manifestExists = await fs.stat(manifestPath).then(() => true).catch(() => false);
        if (!manifestExists) {
            return {
                ok: false,
                capsuleId: cleanId,
                restored: [],
                deleted: [],
                skipped: [],
                failed: [],
                error: `Turn Undo Capsule "${cleanId}" was not found.`,
            };
        }

        let manifest: TurnUndoCapsuleManifest;
        try {
            manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as TurnUndoCapsuleManifest;
        } catch (parseErr: any) {
            return {
                ok: false,
                capsuleId: cleanId,
                restored: [],
                deleted: [],
                skipped: [],
                failed: [],
                error: `Turn Undo Capsule "${cleanId}" manifest is unreadable: ${parseErr?.message ?? String(parseErr)}`,
            };
        }

        if (manifest.revertedAt) {
            return {
                ok: false,
                capsuleId: cleanId,
                restored: [],
                deleted: [],
                skipped: [],
                failed: [],
                error: `Turn Undo Capsule "${cleanId}" was already reverted at ${manifest.revertedAt}.`,
            };
        }

        const restored: string[] = [];
        const deleted: string[] = [];
        const skipped: string[] = [];
        const failed: string[] = [];

        for (const item of manifest.files ?? []) {
            const check = checkWorkspacePathContainmentSync(root, item.path);
            if (!check.ok || SENSITIVE_FILE_RE.test(check.rel) || PROTECTED_WORKSPACE_PREFIX_RE.test(check.rel)) {
                failed.push(`${item.path} (blocked by containment/governance policy)`);
                continue;
            }
            const absTarget = path.resolve(root, check.rel);
            const targetLstat = await fs.lstat(absTarget).catch(() => undefined);
            if (targetLstat?.isSymbolicLink()) {
                failed.push(`${check.rel} (destination became a symbolic link)`);
                continue;
            }

            if (!item.existedBeforeTurn) {
                if (!targetLstat) {
                    deleted.push(check.rel);
                    continue;
                }
                if (!targetLstat.isFile()) {
                    failed.push(`${check.rel} (expected regular file to remove, found directory/special)`);
                    continue;
                }
                try {
                    await fs.rm(absTarget);
                    deleted.push(check.rel);
                } catch (rmErr: any) {
                    failed.push(`${check.rel} (${rmErr?.message ?? String(rmErr)})`);
                }
                continue;
            }

            if (!item.copied || !item.copyFile) {
                skipped.push(check.rel);
                continue;
            }

            const absSource = path.resolve(capsuleDir, item.copyFile);
            const relSource = path.relative(capsuleDir, absSource);
            if (!relSource || relSource === '..' || relSource.startsWith('..' + path.sep) || path.isAbsolute(relSource)) {
                failed.push(`${check.rel} (invalid backup path)`);
                continue;
            }

            let backupBytes: Buffer;
            try {
                backupBytes = await fs.readFile(absSource);
            } catch {
                failed.push(`${check.rel} (backup copy missing)`);
                continue;
            }

            if (item.sha256Before) {
                const actualSha = crypto.createHash('sha256').update(backupBytes).digest('hex');
                if (actualSha !== item.sha256Before) {
                    failed.push(`${check.rel} (backup SHA-256 mismatch — tampered or corrupted)`);
                    continue;
                }
            }

            try {
                await fs.mkdir(path.dirname(absTarget), { recursive: true });
                await fs.writeFile(absTarget, backupBytes);
                restored.push(check.rel);
            } catch (writeErr: any) {
                failed.push(`${check.rel} (${writeErr?.message ?? String(writeErr)})`);
            }
        }

        if (failed.length > 0) {
            return {
                ok: false,
                capsuleId: cleanId,
                restored,
                deleted,
                skipped,
                failed,
                error: `Undo incomplete (${failed.length} failed): ${failed.join('; ')}`,
            };
        }

        manifest.revertedAt = new Date().toISOString();
        await writeAtomicJson(manifestPath, manifest);

        return {
            ok: true,
            capsuleId: cleanId,
            restored,
            deleted,
            skipped,
            failed: [],
        };
    });
}
