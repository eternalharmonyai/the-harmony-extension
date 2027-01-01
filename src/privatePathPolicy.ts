import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Shipped, neutral private-planning file suffixes.
 *
 * Workspace- or machine-specific private suffixes can be added outside tracked
 * source via:
 *   - `HARMONY_PRIVATE_EXTENSIONS_FILE` (explicit override, e.g. in tests)
 *   - `~/.harmony-hygiene/private-extensions.txt`
 *   - `<workspace>/.harmony/private-extensions.txt`
 *
 * One suffix per line (comments starting with `#` are ignored). Each entry is
 * normalized to lowercase with a leading `.`, validated against safe path
 * characters, and checked against broad single-segment source/document suffixes
 * (such as `.ts` or `.md`) so an untrusted workspace file can never hide normal
 * project files from git or rule discovery.
 */
export const DEFAULT_PRIVATE_PLANNING_EXTENSIONS = ['.private.md', '.local.md'] as const;

const SAFE_EXTENSION_RE = /^\.[a-z0-9][a-z0-9._-]{1,63}$/;
const DENIED_BROAD_EXTENSIONS = new Set([
    '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts',
    '.json', '.jsonl', '.md', '.mdx', '.txt', '.rst',
    '.py', '.pyi', '.rs', '.go', '.java', '.kt', '.cs', '.c', '.cc', '.cpp', '.h', '.hpp',
    '.css', '.scss', '.less', '.html', '.htm', '.svg', '.xml',
    '.yml', '.yaml', '.toml', '.ini', '.cfg', '.lock', '.sh', '.bash', '.ps1', '.cmd', '.bat',
]);
const MAX_CUSTOM_EXTENSIONS = 32;
const MAX_CACHE_ENTRIES = 32;
const CACHE_TTL_MS = 5_000;

interface CachedExtensions {
    loadedAt: number;
    extensions: readonly string[];
}

const extensionCache = new Map<string, CachedExtensions>();

export function normalizePrivateExtensionLine(raw: string): string | undefined {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed || trimmed.startsWith('#')) {
        return undefined;
    }
    const withDot = trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
    if (!SAFE_EXTENSION_RE.test(withDot) || withDot.includes('..') || withDot.endsWith('.')) {
        return undefined;
    }
    if (DENIED_BROAD_EXTENSIONS.has(withDot)) {
        return undefined;
    }
    return withDot;
}

function candidateMarkerFiles(envOverride: string, workspaceRoot?: string): string[] {
    const files: string[] = [];
    if (envOverride) {
        files.push(envOverride);
    } else {
        try {
            const home = os.homedir();
            if (home) {
                files.push(path.join(home, '.harmony-hygiene', 'private-extensions.txt'));
            }
        } catch {
            // Ignore missing homedir in restricted environments.
        }
    }
    if (workspaceRoot) {
        files.push(path.join(workspaceRoot, '.harmony', 'private-extensions.txt'));
    }
    return files;
}

export function clearPrivatePlanningExtensionCache(): void {
    extensionCache.clear();
}

export function getPrivatePlanningExtensions(workspaceRoot?: string): readonly string[] {
    const envOverride = (process.env.HARMONY_PRIVATE_EXTENSIONS_FILE ?? '').trim();
    const resolvedRoot = workspaceRoot && workspaceRoot.trim() ? path.resolve(workspaceRoot.trim()) : '';
    const cacheKey = `${envOverride}::${process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot}`;
    const now = Date.now();
    const cached = extensionCache.get(cacheKey);
    if (cached && now - cached.loadedAt < CACHE_TTL_MS) {
        return cached.extensions;
    }

    const seen = new Set<string>(DEFAULT_PRIVATE_PLANNING_EXTENSIONS);
    let customCount = 0;
    for (const file of candidateMarkerFiles(envOverride, resolvedRoot || undefined)) {
        if (customCount >= MAX_CUSTOM_EXTENSIONS) break;
        try {
            if (!fs.existsSync(file)) continue;
            const stat = fs.statSync(file);
            if (!stat.isFile() || stat.size > 64 * 1024) continue;
            const raw = fs.readFileSync(file, 'utf8');
            for (const line of raw.split(/\r?\n/)) {
                if (customCount >= MAX_CUSTOM_EXTENSIONS) break;
                const ext = normalizePrivateExtensionLine(line);
                if (ext && !seen.has(ext)) {
                    seen.add(ext);
                    customCount += 1;
                }
            }
        } catch {
            // Unreadable optional local marker file; keep defaults.
        }
    }

    if (extensionCache.size >= MAX_CACHE_ENTRIES) {
        extensionCache.clear();
    }
    const extensions = Object.freeze(Array.from(seen));
    extensionCache.set(cacheKey, { loadedAt: now, extensions });
    return extensions;
}

export function isPrivatePlanningPath(filePath: string, workspaceRoot?: string): boolean {
    const normalized = String(filePath || '').replace(/\\/g, '/').trim().toLowerCase();
    if (!normalized) return false;
    for (const ext of getPrivatePlanningExtensions(workspaceRoot)) {
        if (normalized.endsWith(ext)) {
            return true;
        }
    }
    return false;
}
