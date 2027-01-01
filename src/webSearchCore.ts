/**
 * Web Search Core — host-agnostic search layer (no `vscode` import).
 *
 * This is the pilot for the portable-by-design host abstraction: everything
 * here depends only on an injected `SearchHost` interface (config + secrets +
 * workspace root), so it can lift into a floating UI, a CLI, or an MCP server
 * without a rewrite.
 *
 * Design (see .harmony/search/SEARCH-DESIGN.md):
 *   - Two modes: resolve (one engine, cascade) and corroborate (fan-out across
 *     independent axes, preserving per-engine attribution — no dedupe/merge).
 *   - Citation candidates are emitted shaped for verbatim-or-abstain, wire-
 *     compatible with the citation schema (verbatim-or-abstain).
 *   - Failure classification: auth/quota -> mark cold for a TTL; transient ->
 *     one jittered retry then demote; empty -> fan out, never demote.
 *   - Cache preserves the ORIGINAL `retrieved` timestamp across cache hits.
 */
import * as crypto from 'crypto';
import * as fsSync from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { INSTITUTIONAL_SOURCES, createInstitutionalAdapter, harvest, MemoryIndexStore, type IndexStore } from './institutionalIndex';
import { federate } from './federation';

// ─── Host interface (the HarmonyHost pilot) ─────────────────────────────────

export interface SearchHost {
    getConfig<T>(key: string, dflt?: T): T | undefined;
    getSecret(key: string): Promise<string | undefined>;
    workspaceRoot?: string;
    /** Optional fetch override for deterministic offline gate tests. */
    fetchImpl?: typeof fetch;
}

// ─── Public types ───────────────────────────────────────────────────────────

export type EngineId =
    | 'deepseek'
    | 'google-cse'
    | 'gemini'
    | 'ddg'
    | 'brave'
    | 'yandex'
    | 'baidu'
    | 'mojeek';

export type Jurisdiction = 'US' | 'CN' | 'RU' | 'EU' | 'independent' | 'institutional' | 'unknown';
export type EvidenceTier = 'snippet' | 'content';
export type SearchMode = 'resolve' | 'corroborate' | 'federate';
export type SearchType = 'text' | 'text_to_image' | 'image_to_image';

export interface ImageRegion {
    x_min?: number;
    y_min?: number;
    x_max?: number;
    y_max?: number;
}

export interface SearchImageMatch {
    /** Temporary 7-day link to the matched image served by DeepSeek's image service (or null). */
    url: string | null;
    /** Temporary 7-day link to the thumbnail served by DeepSeek's image service (or null). */
    thumbnail_url: string | null;
    /** Original image URL on the source page (may be omitted). */
    originurl?: string;
    /** Alt text of the matched image (empty string when absent). */
    image_alt: string;
}

/** A single search result, shaped as a citation candidate. */
export interface SearchCitation {
    /** Operative text. Non-empty is the verbatim-or-abstain gate. */
    verbatim: string;
    /** URL of the cited authority. */
    source: string;
    /** Date (YYYY-MM-DD) of the ORIGINAL retrieval — never overwritten on cache hit. */
    retrieved: string;
    /** Provenance: which index answered. */
    engine: string;
    jurisdiction: Jurisdiction;
    /** Position in the engine's result set. */
    rank: number;
    /** snippet = lead (not citable); content = operative text (citable). */
    evidence_tier: EvidenceTier;
    title?: string;
    site_name?: string;
    published_at?: string;
    authority?: number;
    rerank_score?: number;
    image?: SearchImageMatch;
}

export interface SearchOutcome {
    mode: SearchMode;
    searchType?: SearchType;
    query: string;
    generated: string;
    citations: SearchCitation[];
    enginesUsed: string[];
    enginesSkipped: { engine: string; reason: string }[];
    consensus?: Record<string, string[]>;
    divergent?: Record<string, string[]>;
    absent?: string[];
    jurisdictions?: Record<string, { engines: string[]; urls: string[] }>;
    jurisdictionConsensus?: Record<string, string[]>;
    jurisdictionDivergent?: Record<string, string[]>;
    primaryDomainsTried?: string[];
    note?: string;
}

export interface SearchInput {
    /** Search query (1..10000 Unicode chars). Required for text and text_to_image; optional auxiliary query for image_to_image. */
    query?: string;
    mode?: SearchMode;
    /** Search modality: 'text' (default), 'text_to_image', or 'image_to_image' (DeepSeek Search API 2026-12-25). */
    search_type?: SearchType;
    /** HTTP(S) query image URL for image_to_image (max 8192 chars, no embedded credentials). */
    image_url?: string;
    /** Workspace-relative query image file path (PNG/JPEG/GIF/WebP <= 32 MiB) for image_to_image. */
    image_path?: string;
    /** Inline standard base64 query image (<= 32 MiB decoded) for programmatic image_to_image calls. */
    image_base64?: string;
    /** Optional normalized [0, 1] crop box {x_min, y_min, x_max, y_max} for image_to_image. */
    image_region?: ImageRegion;
    depth?: 'basic' | 'advanced';
    freshness?: 'any' | 'day' | 'week' | 'month';
    max_results?: number;
    site?: string; // single institutional domain, or 'primary' to fan out over the list
    engines?: string[];
}

interface EngineFailure {
    kind: 'auth' | 'quota' | 'transient' | 'other' | 'unavailable';
    error: string;
    status?: number;
}

// ─── Constants ──────────────────────────────────────────────────────────────

const DDG_HTML = 'https://html.duckduckgo.com/html/';
const CSE_API = 'https://www.googleapis.com/customsearch/v1';
const DEEPSEEK_SEARCH_API = 'https://api.deepseek.com/v1/tools/search';
const DEEPSEEK_FETCH_API = 'https://api.deepseek.com/v1/tools/fetch';
const UA = 'Harmony-Search/0.1';

const HALF_LIFE_MS = 5 * 60 * 1000;
const COLD_TTL_MS = 10 * 60 * 1000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** Curated primary-source domains — stable, directly queryable open endpoints (non-governmental). */
const INSTITUTIONAL_DOMAINS: Record<string, string> = {
    'archive.org': 'Internet Archive / Wayback Machine',
    'arxiv.org': 'arXiv',
};

// ─── State (health / metering / cache) ──────────────────────────────────────

interface EngineHealth {
    score: number;
    attempts: number;
    successes: number;
    coldUntil: number;
}

const health = new Map<string, EngineHealth>();
const meter = new Map<string, number>(); // engine -> fresh API calls this session (in-memory, resets on reload)
const cache = new Map<string, { citations: SearchCitation[]; savedAt: string }>();

// ─── Helpers ────────────────────────────────────────────────────────────────

function stripHtml(html: string): string {
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

function classify(status: number | undefined, message?: string): EngineFailure['kind'] {
    if (status === 401 || status === 403) return 'auth';
    if (status === 402 || status === 429) return 'quota';
    if (status === undefined || status === 0 || status === 408 || status >= 500) return 'transient';
    return 'other';
}

function failure(kind: EngineFailure['kind'], error: string, status?: number): EngineFailure {
    return { kind, error, status };
}

function nowIso(): string {
    return new Date().toISOString();
}

function nowDate(): string {
    return new Date().toISOString().slice(0, 10); // YYYY-MM-DD (verdict retrieved format)
}

const DEEPSEEK_MAX_QUERY_CHARS = 10_000;
const DEEPSEEK_MAX_IMAGE_URL_CHARS = 8_192;
const DEEPSEEK_MAX_IMAGE_BYTES = 32 * 1024 * 1024; // 32 MiB per DeepSeek Search API spec
const MAX_CACHE_ENTRIES = 256;
const SAFE_HARMONY_IMAGE_PREFIX_RE = /^\.harmony\/(?:screenshots|assets|raster)\//i;
const SENSITIVE_KEY_FILE_RE = /(?:^|\/)(?:.*\.(?:pem|key|pfx|p12|crt)|id_(?:rsa|ed25519|ecdsa|dsa)(?:[._-][a-z0-9._-]+)?|.*(?:secret|credential)s?\.(?:json|ya?ml|toml|txt|env))$/i;

function isProtectedImageRelPath(relSlash: string): boolean {
    const clean = relSlash.replace(/\\/g, '/');
    if (SENSITIVE_KEY_FILE_RE.test(clean)) return true;
    if (SAFE_HARMONY_IMAGE_PREFIX_RE.test(clean)) {
        const sub = clean.replace(SAFE_HARMONY_IMAGE_PREFIX_RE, '');
        return sub.split('/').some(seg => seg.startsWith('.') || /[ .]$/.test(seg));
    }
    // Block all dotfiles / dot-directories (.env, .git, .ssh, .aws, .npmrc, .vscode, .harmony/private, etc.)
    // and Windows trailing-dot / trailing-space segment aliases (e.g. ".env.")
    return clean.split('/').some(seg => seg.startsWith('.') || /[ .]$/.test(seg));
}

function clipUnicodeChars(input: string, maxChars: number): string {
    return Array.from(input).slice(0, maxChars).join('');
}

function freshnessAfterDate(freshness: SearchInput['freshness']): string | undefined {
    const dayMs = 24 * 60 * 60 * 1000;
    if (freshness === 'day') return new Date(Date.now() - dayMs).toISOString().slice(0, 10);
    if (freshness === 'week') return new Date(Date.now() - 7 * dayMs).toISOString().slice(0, 10);
    if (freshness === 'month') return new Date(Date.now() - 30 * dayMs).toISOString().slice(0, 10);
    return undefined;
}

function imageCacheFingerprint(opts?: Partial<SearchInput>, workspaceRoot?: string): string {
    if (!opts || (opts.search_type ?? 'text') !== 'image_to_image') return '';
    const region = opts.image_region
        ? `${opts.image_region.x_min ?? 0},${opts.image_region.y_min ?? 0},${opts.image_region.x_max ?? 1},${opts.image_region.y_max ?? 1}`
        : '';
    let rawSource = '';
    if (opts.image_url?.trim()) {
        rawSource = `url:${opts.image_url.trim()}`;
    } else if (opts.image_path?.trim()) {
        const ws = workspaceRoot ? path.resolve(workspaceRoot) : '';
        let statStamp = 'missing';
        if (ws) {
            try {
                const full = path.isAbsolute(opts.image_path.trim())
                    ? path.resolve(opts.image_path.trim())
                    : path.resolve(ws, opts.image_path.trim());
                const st = fsSync.statSync(full);
                statStamp = `${st.size}:${st.mtimeMs}`;
            } catch {
                statStamp = 'err';
            }
        }
        rawSource = `path:${ws}:${path.normalize(opts.image_path.trim())}:${statStamp}`;
    } else if (opts.image_base64) {
        rawSource = `b64:${crypto.createHash('sha256').update(opts.image_base64).digest('hex')}`;
    }
    return `${rawSource}|${region}`;
}

function cacheKeyFor(
    query: string,
    engine: string,
    site?: string,
    maxResults = 10,
    extra?: { searchType?: SearchType; depth?: string; freshness?: string; imageFingerprint?: string },
): string {
    const norm = [
        engine,
        extra?.searchType ?? 'text',
        query.trim().toLowerCase(),
        site ?? '',
        String(maxResults),
        extra?.depth ?? 'basic',
        extra?.freshness ?? 'any',
        extra?.imageFingerprint ?? '',
    ].join('\u0000');
    return crypto.createHash('sha256').update(norm).digest('hex');
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
    try {
        return await fn();
    } catch (e: any) {
        const kind = e?.kind ?? classify(e?.status, e?.error);
        if (kind !== 'transient') throw e;
        const delay = 300 + Math.random() * 700; // jittered
        await new Promise(r => setTimeout(r, delay));
        return await fn();
    }
}

// ─── Health ─────────────────────────────────────────────────────────────────

function recordEngineHealth(engine: string, success: boolean): void {
    const h = health.get(engine) ?? { score: 0, attempts: 0, successes: 0, coldUntil: 0 };
    h.attempts += 1;
    if (success) h.successes += 1;
    h.score = Math.max(-10, Math.min(10, h.score + (success ? 1 : -2)));
    health.set(engine, h);
}

function isEngineCold(engine: string): boolean {
    return Date.now() < (health.get(engine)?.coldUntil ?? 0);
}

function markEngineCold(engine: string): void {
    const h = health.get(engine) ?? { score: -2, attempts: 1, successes: 0, coldUntil: 0 };
    h.coldUntil = Date.now() + COLD_TTL_MS;
    health.set(engine, h);
}

// ─── Metering (query budget, free-tier burn-down) ───────────────────────────

function meterRecord(engine: string): void {
    meter.set(engine, (meter.get(engine) ?? 0) + 1);
}

function meterCount(engine: string): number {
    return meter.get(engine) ?? 0;
}

// ─── Cache ──────────────────────────────────────────────────────────────────

function cacheGet(key: string, ttlMs: number): SearchCitation[] | undefined {
    const entry = cache.get(key);
    if (!entry) return undefined;
    if (Date.now() - Date.parse(entry.savedAt) > ttlMs) {
        cache.delete(key);
        return undefined;
    }
    // Returned citations keep their ORIGINAL `retrieved` (never overwritten) and clone to prevent caller mutation.
    return entry.citations.map(c => ({ ...c, image: c.image ? { ...c.image } : undefined }));
}

function cacheSet(key: string, citations: SearchCitation[]): void {
    if (cache.has(key)) cache.delete(key);
    while (cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
    }
    cache.set(key, {
        citations: citations.map(c => ({ ...c, image: c.image ? { ...c.image } : undefined })),
        savedAt: nowIso(),
    });
}

function freshnessTtl(freshness: SearchInput['freshness']): number {
    switch (freshness) {
        case 'day': return 6 * 60 * 60 * 1000;
        case 'week': return 24 * 60 * 60 * 1000;
        case 'month': return 7 * 24 * 60 * 60 * 1000;
        default: return CACHE_TTL_MS;
    }
}

// ─── Engine adapters ────────────────────────────────────────────────────────

interface AdapterSearchOptions {
    maxResults: number;
    site?: string;
    depth?: string;
    freshness?: SearchInput['freshness'];
    searchType?: SearchType;
    imageUrl?: string;
    imagePath?: string;
    imageBase64?: string;
    imageRegion?: ImageRegion;
    oriQuestion?: string;
}

interface EngineAdapter {
    id: EngineId;
    label: string;
    jurisdiction: Jurisdiction;
    available(host: SearchHost): Promise<boolean>;
    search(query: string, opts: AdapterSearchOptions, host: SearchHost): Promise<SearchCitation[]>;
}

async function ddgSearch(query: string, opts: { maxResults: number; site?: string }, host?: SearchHost): Promise<SearchCitation[]> {
    const q = opts.site ? `site:${opts.site} ${query}` : query;
    const doFetch = host?.fetchImpl ?? fetch;
    const res = await doFetch(`${DDG_HTML}?q=${encodeURIComponent(q)}`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw failure(classify(res.status), `DDG HTTP ${res.status}`, res.status);
    const html = await res.text();
    const citations = parseDdg(html, opts.maxResults, opts.site);
    if (citations.length === 0) throw failure('other', 'DDG returned no parseable results', res.status);
    return citations;
}

function parseDdg(html: string, maxResults: number, site?: string): SearchCitation[] {
    const out: SearchCitation[] = [];
    const blocks = html.split(/class="result results_links/).slice(1);
    for (const block of blocks) {
        if (out.length >= maxResults) break;
        const linkM = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
        if (!linkM) continue;
        let url = linkM[1];
        const uddg = /uddg=([^&]+)/.exec(url);
        if (uddg) { try { url = decodeURIComponent(uddg[1]); } catch { /* keep as-is */ } }
        if (!/^https?:\/\//i.test(url)) continue;
        const title = stripHtml(linkM[2]);
        const snipM = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block);
        const snippet = snipM ? stripHtml(snipM[1]) : '';
        out.push({
            verbatim: [title, snippet].filter(Boolean).join(' — '),
            source: url,
            retrieved: nowDate(),
            engine: 'ddg',
            jurisdiction: site ? 'institutional' : 'US',
            rank: out.length + 1,
            evidence_tier: 'snippet',
            title,
        });
    }
    return out;
}

async function cseSearch(query: string, opts: { maxResults: number; site?: string }, host: SearchHost): Promise<SearchCitation[]> {
    const key = await host.getSecret('harmony.googleCse.apiKey');
    const cx = await host.getSecret('harmony.googleCse.cx');
    if (!key || !cx) throw failure('auth', 'missing harmony.googleCse.apiKey or harmony.googleCse.cx');
    const num = Math.min(10, Math.max(1, opts.maxResults));
    const params = new URLSearchParams({ key, cx, q: query, num: String(num) });
    if (opts.site) params.set('siteSearch', opts.site);
    const doFetch = host.fetchImpl ?? fetch;
    const res = await doFetch(`${CSE_API}?${params.toString()}`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw failure(classify(res.status), `Google CSE HTTP ${res.status}`, res.status);
    const data = (await res.json()) as any;
    const items: any[] = data?.items ?? [];
    return items.map((it, i) => ({
        verbatim: it.snippet ?? '',
        source: it.link,
        retrieved: nowDate(),
        engine: 'google-cse',
        jurisdiction: opts.site ? 'institutional' : 'US',
        rank: i + 1,
        evidence_tier: 'snippet' as EvidenceTier,
        title: it.title,
    }));
}

function hasSupportedImageMagic(buf: Buffer): boolean {
    if (buf.length < 12) return false;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // GIF87a / GIF89a
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
    // WebP: RIFF....WEBP
    if (
        buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
        buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
    ) {
        return true;
    }
    return false;
}

function validateImageUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) throw failure('other', 'image_url cannot be empty');
    if (trimmed.length > DEEPSEEK_MAX_IMAGE_URL_CHARS) {
        throw failure('other', `image_url exceeds ${DEEPSEEK_MAX_IMAGE_URL_CHARS} characters`);
    }
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw failure('other', 'image_url must be a valid HTTP or HTTPS URL');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw failure('other', 'image_url must use http:// or https://');
    }
    if (!parsed.hostname) {
        throw failure('other', 'image_url must include a hostname');
    }
    if (parsed.username || parsed.password) {
        throw failure('other', 'image_url must not contain embedded username or password credentials');
    }
    return trimmed;
}

function normalizeImageRegion(region?: ImageRegion): Required<ImageRegion> | undefined {
    if (!region) return undefined;
    const x_min = region.x_min ?? 0;
    const y_min = region.y_min ?? 0;
    const x_max = region.x_max ?? 1;
    const y_max = region.y_max ?? 1;
    for (const [label, v] of [['x_min', x_min], ['y_min', y_min], ['x_max', x_max], ['y_max', y_max]] as const) {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
            throw failure('other', `image_region.${label} must be a finite number between 0 and 1`);
        }
    }
    if (!(x_max > x_min) || !(y_max > y_min)) {
        throw failure('other', 'image_region requires x_max > x_min and y_max > y_min');
    }
    return { x_min, y_min, x_max, y_max };
}

async function resolveWorkspaceImageBase64(imagePath: string, workspaceRoot?: string): Promise<string> {
    if (!workspaceRoot) {
        throw failure('other', 'image_path requires an open workspace folder');
    }
    const raw = imagePath.trim();
    if (!raw) throw failure('other', 'image_path cannot be empty');
    if (
        raw.includes('\0') ||
        /^\\\\[?.]\\/.test(raw) ||
        /^[a-zA-Z]:(?![\/\\])/.test(raw) ||
        (process.platform === 'win32' && (path.isAbsolute(raw) ? raw.slice(2).includes(':') : raw.includes(':')))
    ) {
        throw failure('other', 'image_path contains disallowed path characters');
    }
    const wsReal = fsSync.realpathSync(path.resolve(workspaceRoot));
    const candidate = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(wsReal, raw);
    const relCheck = path.relative(wsReal, candidate);
    if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        throw failure('other', 'image_path must stay inside the open workspace');
    }
    if (isProtectedImageRelPath(relCheck)) {
        throw failure('other', 'image_path points to a protected path');
    }
    // Reject symlinks/junctions anywhere along the relative ancestor chain
    const parts = relCheck.split(/[\/\\]/).filter(Boolean);
    let walkCur = wsReal;
    for (let i = 0; i < parts.length; i += 1) {
        walkCur = path.join(walkCur, parts[i]);
        let stStep: fsSync.Stats;
        try {
            stStep = await fs.lstat(walkCur);
        } catch {
            throw failure('other', `image_path not found: ${raw}`);
        }
        if (stStep.isSymbolicLink()) {
            throw failure('other', 'image_path must be a regular workspace file (symlinks/junctions are not allowed)');
        }
        if (i === parts.length - 1 && !stStep.isFile()) {
            throw failure('other', 'image_path must be a regular workspace file');
        }
    }
    const fileReal = await fs.realpath(candidate);
    const realRel = path.relative(wsReal, fileReal);
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
        throw failure('other', 'image_path resolves outside the open workspace');
    }
    if (isProtectedImageRelPath(realRel)) {
        throw failure('other', 'image_path points to a protected path');
    }
    const st = await fs.stat(fileReal);
    if (st.size <= 0 || st.size > DEEPSEEK_MAX_IMAGE_BYTES) {
        throw failure('other', `image_path must be between 1 byte and 32 MiB (got ${st.size} bytes)`);
    }
    const buf = await fs.readFile(fileReal);
    if (!hasSupportedImageMagic(buf)) {
        throw failure('other', 'image_path must be a valid PNG, JPEG, GIF, or WebP image');
    }
    return buf.toString('base64');
}

function normalizeInlineBase64(rawBase64: string): string {
    const stripped = rawBase64.trim().replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '');
    if (!stripped || !/^[A-Za-z0-9+/]+={0,2}$/.test(stripped)) {
        throw failure('other', 'image_base64 is not valid standard base64');
    }
    const buf = Buffer.from(stripped, 'base64');
    if (buf.length <= 0 || buf.length > DEEPSEEK_MAX_IMAGE_BYTES) {
        throw failure('other', `image_base64 decoded size must be at most 32 MiB (got ${buf.length} bytes)`);
    }
    if (!hasSupportedImageMagic(buf)) {
        throw failure('other', 'image_base64 must decode to a valid PNG, JPEG, GIF, or WebP image');
    }
    return stripped;
}

function formatImageSearchContentSegments(segments: unknown): string {
    if (!Array.isArray(segments) || segments.length === 0) return '';
    const parts: string[] = [];
    for (const seg of segments) {
        if (!seg || typeof seg !== 'object') continue;
        const s = seg as Record<string, unknown>;
        if (s.type === 'text' && typeof s.text === 'string' && s.text.trim()) {
            parts.push(s.text.trim());
        } else if (s.type === 'image' && typeof s.img_url === 'string' && s.img_url.trim()) {
            const alt = typeof s.img_alt === 'string' && s.img_alt.trim() ? s.img_alt.trim() : 'image';
            parts.push(`[image: ${alt}](${s.img_url.trim()})`);
        }
    }
    return parts.join('\n');
}

async function deepseekSearch(query: string, opts: AdapterSearchOptions, host: SearchHost): Promise<SearchCitation[]> {
    const key = (await host.getSecret('harmony.deepseekApiKey'))?.trim();
    if (!key) throw failure('auth', 'missing harmony.deepseekApiKey');
    const searchType: SearchType = opts.searchType ?? 'text';
    if (searchType !== 'text' && searchType !== 'text_to_image' && searchType !== 'image_to_image') {
        throw failure('other', `unsupported search_type: ${String(searchType)}`);
    }

    const trimmedQuery = query.trim();
    if ((searchType === 'text' || searchType === 'text_to_image') && !trimmedQuery) {
        throw failure('other', `query is required for search_type="${searchType}"`);
    }
    if (searchType !== 'image_to_image' && (opts.imageUrl || opts.imagePath || opts.imageBase64 || opts.imageRegion)) {
        throw failure('other', `image parameters are only accepted when search_type="image_to_image"`);
    }

    let qForApi = trimmedQuery;
    if (searchType === 'text') {
        if (opts.site) qForApi = `site:${opts.site} ${qForApi}`;
        const afterDate = freshnessAfterDate(opts.freshness);
        if (afterDate && !/\b(?:after|before):\d{4}/i.test(qForApi)) {
            qForApi = `${qForApi} after:${afterDate}`;
        }
    }
    // DeepSeek /v1/tools/search supports 1..10,000 Unicode characters
    const q = qForApi ? clipUnicodeChars(qForApi, DEEPSEEK_MAX_QUERY_CHARS) : '';
    const oriRaw = (opts.oriQuestion ?? trimmedQuery).trim();
    const oriQuestion = oriRaw ? clipUnicodeChars(oriRaw, DEEPSEEK_MAX_QUERY_CHARS) : null;
    const count = Math.min(50, Math.max(1, opts.maxResults));
    const needContent = opts.depth === 'advanced';

    const body: Record<string, unknown> = {
        type: searchType,
        count,
        ori_question: oriQuestion,
        need_content: needContent,
    };
    if (q) {
        body.query = q;
    }

    if (searchType === 'image_to_image') {
        const providedSources = [
            opts.imageUrl ? 'image_url' : '',
            opts.imagePath ? 'image_path' : '',
            opts.imageBase64 ? 'image_base64' : '',
        ].filter(Boolean);
        if (providedSources.length === 0) {
            throw failure('other', 'search_type="image_to_image" requires exactly one of image_url, image_path, or image_base64');
        }
        if (providedSources.length > 1) {
            throw failure('other', `search_type="image_to_image" accepts only one image source (got ${providedSources.join(' + ')})`);
        }
        const imageObj: Record<string, unknown> = {};
        if (opts.imageUrl) {
            imageObj.url = validateImageUrl(opts.imageUrl);
        } else if (opts.imagePath) {
            imageObj.base64 = await resolveWorkspaceImageBase64(opts.imagePath, host.workspaceRoot);
        } else if (opts.imageBase64) {
            imageObj.base64 = normalizeInlineBase64(opts.imageBase64);
        }
        const region = normalizeImageRegion(opts.imageRegion);
        if (region) imageObj.region = region;
        body.image = imageObj;
    }

    const doFetch = host.fetchImpl ?? fetch;
    const timeoutMs = searchType === 'image_to_image' ? 25_000 : 15_000;
    const res = await doFetch(DEEPSEEK_SEARCH_API, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${key}`,
            'User-Agent': UA,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
        let detail = '';
        try {
            const errJson = (await res.json()) as any;
            const msg = errJson?.error?.message ?? errJson?.message;
            if (typeof msg === 'string' && msg.trim()) detail = `: ${msg.trim().slice(0, 240)}`;
        } catch {
            // ignore non-JSON error body
        }
        throw failure(classify(res.status), `DeepSeek Search HTTP ${res.status}${detail}`, res.status);
    }
    const data = (await res.json()) as any;
    const items: any[] = Array.isArray(data?.results) ? data.results : [];
    return items.slice(0, opts.maxResults).map((it, i) => {
        const contentText = searchType === 'text'
            ? (typeof it.content === 'string' ? it.content.trim() : '')
            : formatImageSearchContentSegments(it.content);
        const hasOperativeContent = needContent && contentText.length > 0;
        const fallbackSummary = (it.summary || it.snippet || it.image?.image_alt || it.title || '').trim();
        const verbatim = hasOperativeContent ? contentText : fallbackSummary;
        const sourceUrl = String(it.url || it.image?.originurl || it.image?.url || '');
        const imgObj = it.image && typeof it.image === 'object'
            ? {
                url: typeof it.image.url === 'string' ? it.image.url : null,
                thumbnail_url: typeof it.image.thumbnail_url === 'string' ? it.image.thumbnail_url : null,
                originurl: typeof it.image.originurl === 'string' && it.image.originurl ? it.image.originurl : undefined,
                image_alt: typeof it.image.image_alt === 'string' ? it.image.image_alt : '',
            }
            : undefined;
        return {
            verbatim,
            source: sourceUrl,
            retrieved: nowDate(),
            engine: 'deepseek',
            jurisdiction: (opts.site ? 'institutional' : 'CN') as Jurisdiction,
            rank: i + 1,
            evidence_tier: (hasOperativeContent ? 'content' : 'snippet') as EvidenceTier,
            title: typeof it.title === 'string' ? it.title : undefined,
            site_name: typeof it.site_name === 'string' && it.site_name ? it.site_name : undefined,
            published_at: typeof it.date === 'string' && it.date ? it.date : undefined,
            authority: typeof it.authority === 'number' ? it.authority : undefined,
            rerank_score: typeof it.rerank_score === 'number' ? it.rerank_score : undefined,
            image: imgObj,
        };
    }).filter(c => Boolean(c.source));
}

export async function deepseekFetchUrl(url: string, host: SearchHost): Promise<{ title: string; content: string }> {
    const key = (await host.getSecret('harmony.deepseekApiKey'))?.trim();
    if (!key) throw failure('auth', 'missing harmony.deepseekApiKey');
    const res = await fetch(DEEPSEEK_FETCH_API, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${key}`,
            'User-Agent': UA,
        },
        body: JSON.stringify({ url: url.slice(0, 8192) }),
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw failure(classify(res.status), `DeepSeek Fetch HTTP ${res.status}`, res.status);
    const data = (await res.json()) as any;
    return {
        title: typeof data?.title === 'string' ? data.title : '',
        content: typeof data?.content === 'string' ? data.content : '',
    };
}

const adapters: Record<EngineId, EngineAdapter> = {
    'deepseek': {
        id: 'deepseek', label: 'DeepSeek Search (in-house crawler)', jurisdiction: 'CN',
        available: async (host) => Boolean((await host.getSecret('harmony.deepseekApiKey'))?.trim()),
        search: (q, o, h) => deepseekSearch(q, o, h),
    },
    'google-cse': {
        id: 'google-cse', label: 'Google CSE', jurisdiction: 'US',
        available: async (host) => Boolean(await host.getSecret('harmony.googleCse.apiKey') && await host.getSecret('harmony.googleCse.cx')),
        search: (q, o, h) => cseSearch(q, o, h),
    },
    'gemini': {
        id: 'gemini', label: 'Gemini grounding', jurisdiction: 'US',
        available: async () => false, // not wired in v1 (needs grounding tool config)
        search: async () => { throw failure('unavailable', 'Gemini grounding not wired in v1'); },
    },
    'ddg': {
        id: 'ddg', label: 'DuckDuckGo (no-key floor)', jurisdiction: 'US',
        available: async () => true,
        search: (q, o, h) => ddgSearch(q, o, h),
    },
    'brave': {
        id: 'brave', label: 'Brave (own crawler)', jurisdiction: 'US',
        available: async (host) => Boolean(await host.getSecret('harmony.brave.apiKey')),
        search: async () => { throw failure('unavailable', 'Brave adapter not implemented in v1'); },
    },
    'yandex': {
        id: 'yandex', label: 'Yandex (own crawler)', jurisdiction: 'RU',
        available: async () => false,
        search: async () => { throw failure('unavailable', 'Yandex adapter not implemented in v1'); },
    },
    'baidu': {
        id: 'baidu', label: 'Baidu (own crawler)', jurisdiction: 'CN',
        available: async () => false,
        search: async () => { throw failure('unavailable', 'Baidu adapter not implemented in v1'); },
    },
    'mojeek': {
        id: 'mojeek', label: 'Mojeek (independent index)', jurisdiction: 'independent',
        available: async () => false,
        search: async () => { throw failure('unavailable', 'Mojeek adapter not implemented in v1'); },
    },
};

// ─── Resolve (default) ──────────────────────────────────────────────────────

async function resolve(query: string, opts: SearchInput, host: SearchHost): Promise<SearchOutcome> {
    const searchType: SearchType = opts.search_type ?? 'text';
    const isImageSearch = searchType === 'text_to_image' || searchType === 'image_to_image';
    const requestedOrder: EngineId[] = opts.engines?.length
        ? (opts.engines as EngineId[])
        : (isImageSearch ? ['deepseek'] : ['deepseek', 'google-cse', 'gemini', 'ddg']);
    const citations: SearchCitation[] = [];
    const used: string[] = [];
    const skipped: { engine: string; reason: string }[] = [];
    const maxResults = opts.max_results ?? 10;
    const imgFp = imageCacheFingerprint(opts, host.workspaceRoot);

    for (const id of requestedOrder) {
        if (isImageSearch && id !== 'deepseek') {
            skipped.push({ engine: id, reason: 'image search requires deepseek engine' });
            continue;
        }
        const adapter = adapters[id];
        if (!adapter) { skipped.push({ engine: id, reason: 'unknown engine' }); continue; }
        if (isEngineCold(id)) { skipped.push({ engine: id, reason: 'cold (recent auth/quota failure)' }); continue; }
        let available = false;
        try { available = await adapter.available(host); } catch { available = false; }
        if (!available) { skipped.push({ engine: id, reason: 'no key / unavailable' }); continue; }

        const key = cacheKeyFor(query, id, opts.site, maxResults, {
            searchType,
            depth: opts.depth,
            freshness: opts.freshness,
            imageFingerprint: imgFp,
        });
        const cached = cacheGet(key, freshnessTtl(opts.freshness));
        if (cached) {
            citations.push(...cached);
            used.push(id);
            break;
        }

        try {
            const results = await withRetry(() => adapter.search(query, {
                maxResults,
                site: opts.site,
                depth: opts.depth,
                freshness: opts.freshness,
                searchType,
                imageUrl: opts.image_url,
                imagePath: opts.image_path,
                imageBase64: opts.image_base64,
                imageRegion: opts.image_region,
                oriQuestion: query,
            }, host));
            recordEngineHealth(id, true);
            if (results.length > 0) {
                // DeepSeek Search bills only HTTP 200 with non-empty results
                meterRecord(id);
                cacheSet(key, results);
                citations.push(...results);
                used.push(id);
                break;
            }
            used.push(id);
            skipped.push({ engine: id, reason: 'empty results (fanning out)' });
        } catch (e: any) {
            const kind = e?.kind ?? classify(e?.status, e?.error);
            recordEngineHealth(id, false);
            if (kind === 'auth' || kind === 'quota') markEngineCold(id);
            skipped.push({ engine: id, reason: `${kind}: ${e?.error ?? e?.message ?? 'error'}` });
        }
    }

    const displayQuery = query || (searchType === 'image_to_image' ? '(image_to_image)' : '');
    return { mode: 'resolve', searchType, query: displayQuery, generated: nowIso(), citations, enginesUsed: used, enginesSkipped: skipped };
}

/**
 * Comparison identity for corroborate grouping ONLY. The same document spelled
 * differently across indexes must compare equal — WITHOUT merging the results
 * themselves. The original URL stays in the citation; this key is never shown.
 * Normalizing the comparison key is not deduping: we still refuse to merge.
 */
function comparisonKey(url: string): string {
    const u = url.trim();
    try {
        const p = new URL(u);
        let host = p.hostname.toLowerCase();
        for (const prefix of ['www.', 'm.', 'amp.']) {
            if (host.startsWith(prefix)) host = host.slice(prefix.length);
        }
        let path = p.pathname.replace(/\/+$/, '');
        path = path.replace(/\/amp\/?$/, '/').replace(/\/amp\//, '/');
        const TRACK = /^(utm_|gclid|fbclid|mc_|ref$|spm|__|wbraid|gbraid|dclid)/i;
        for (const k of [...p.searchParams.keys()]) {
            if (TRACK.test(k)) p.searchParams.delete(k);
        }
        return `https://${host}${path}${p.search}`;
    } catch {
        let s = u.replace(/^https?:\/\//i, '').toLowerCase();
        for (const prefix of ['www.', 'm.', 'amp.']) {
            if (s.startsWith(prefix)) s = s.slice(prefix.length);
        }
        return s.replace(/\/+$/, '');
    }
}

// ─── Corroborate (fan-out, preserve attribution) ────────────────────────────

async function corroborate(query: string, opts: SearchInput, host: SearchHost): Promise<SearchOutcome> {
    const order: EngineId[] = opts.engines?.length ? (opts.engines as EngineId[]) : ['deepseek', 'google-cse', 'gemini', 'ddg', 'brave', 'yandex', 'baidu', 'mojeek'];
    const candidates: EngineId[] = [];
    const skipped: { engine: string; reason: string }[] = [];
    const maxResults = opts.max_results ?? 10;

    for (const id of order) {
        const adapter = adapters[id];
        if (!adapter) { skipped.push({ engine: id, reason: 'unknown engine' }); continue; }
        if (isEngineCold(id)) { skipped.push({ engine: id, reason: 'cold (recent auth/quota failure)' }); continue; }
        let available = false;
        try { available = await adapter.available(host); } catch { available = false; }
        if (!available) { skipped.push({ engine: id, reason: 'no key / unavailable' }); continue; }
        candidates.push(id);
    }

    const perEngine = await Promise.all(candidates.map(async id => {
        const adapter = adapters[id];
        const key = cacheKeyFor(query, id, opts.site, maxResults, {
            searchType: 'text',
            depth: opts.depth,
            freshness: opts.freshness,
        });
        const cached = cacheGet(key, freshnessTtl(opts.freshness));
        if (cached) { recordEngineHealth(id, true); return { engine: id, citations: cached, ok: true }; }
        try {
            const results = await withRetry(() => adapter.search(query, {
                maxResults,
                site: opts.site,
                depth: opts.depth,
                freshness: opts.freshness,
                searchType: 'text',
                oriQuestion: query,
            }, host));
            recordEngineHealth(id, true);
            if (results.length > 0) {
                meterRecord(id);
                cacheSet(key, results);
            }
            return { engine: id, citations: results, ok: true };
        } catch (e: any) {
            const kind = e?.kind ?? classify(e?.status, e?.error);
            recordEngineHealth(id, false);
            if (kind === 'auth' || kind === 'quota') markEngineCold(id);
            skipped.push({ engine: id, reason: `${kind}: ${e?.error ?? e?.message ?? 'error'}` });
            return { engine: id, citations: [], ok: false };
        }
    }));

    const okEngines = perEngine.filter(r => r.ok);
    const allCitations = okEngines.flatMap(r => r.citations);
    if (okEngines.length < 2) {
        return {
            mode: 'corroborate', query, generated: nowIso(), citations: allCitations,
            enginesUsed: okEngines.map(r => r.engine), enginesSkipped: skipped,
            consensus: {}, divergent: {}, absent: [],
            note: `Insufficient indexes for cross-index corroboration (${okEngines.length} live of ${order.length} requested). Consensus/divergence requires ≥2 indexes — no cross-index verdict is asserted.`,
        };
    }
    const keyToEngines = new Map<string, Set<string>>();
    const keyToUrl = new Map<string, string>();
    for (const c of allCitations) {
        const key = comparisonKey(c.source);
        if (!keyToEngines.has(key)) {
            keyToEngines.set(key, new Set());
            keyToUrl.set(key, c.source); // canonical: first-seen original URL
        }
        keyToEngines.get(key)!.add(c.engine);
    }

    const consensus: Record<string, string[]> = {};
    for (const [key, engines] of keyToEngines.entries()) {
        if (engines.size >= 2) consensus[keyToUrl.get(key)!] = [...engines].sort();
    }
    const divergent: Record<string, string[]> = {};
    for (const r of okEngines) {
        const unique = r.citations.filter(c => (keyToEngines.get(comparisonKey(c.source))?.size ?? 0) === 1).map(c => c.source);
        if (unique.length) divergent[r.engine] = unique;
    }
    const absent = okEngines.filter(r => r.citations.length === 0).map(r => r.engine);

    // ── Jurisdiction grouping: cross-jurisdiction divergence IS signal ─────
    // Use each engine's STABLE jurisdiction (US/RU/CN/independent), not the
    // site-overridden 'institutional' value, so the grouping is a true
    // "which national/independent index found this" comparison.
    const keyToJurisdictions = new Map<string, Set<string>>();
    const jurisdictionToUrls = new Map<string, Set<string>>();
    const jurisdictionToEngines = new Map<string, Set<string>>();
    for (const c of allCitations) {
        const key = comparisonKey(c.source);
        const adapter = adapters[c.engine as EngineId];
        const jur: Jurisdiction = adapter?.jurisdiction ?? c.jurisdiction;
        if (!keyToJurisdictions.has(key)) keyToJurisdictions.set(key, new Set());
        keyToJurisdictions.get(key)!.add(jur);
        if (!jurisdictionToUrls.has(jur)) jurisdictionToUrls.set(jur, new Set());
        jurisdictionToUrls.get(jur)!.add(keyToUrl.get(key) ?? c.source);
        if (!jurisdictionToEngines.has(jur)) jurisdictionToEngines.set(jur, new Set());
        jurisdictionToEngines.get(jur)!.add(c.engine);
    }
    const jurisdictionConsensus: Record<string, string[]> = {};
    for (const [key, jurs] of keyToJurisdictions.entries()) {
        if (jurs.size >= 2) jurisdictionConsensus[keyToUrl.get(key)!] = [...jurs].sort();
    }
    const jurisdictionDivergent: Record<string, string[]> = {};
    for (const [key, jurs] of keyToJurisdictions.entries()) {
        if (jurs.size === 1) {
            const jur = [...jurs][0];
            if (!jurisdictionDivergent[jur]) jurisdictionDivergent[jur] = [];
            jurisdictionDivergent[jur].push(keyToUrl.get(key)!);
        }
    }
    const jurisdictions: Record<string, { engines: string[]; urls: string[] }> = {};
    for (const [jur, engines] of jurisdictionToEngines.entries()) {
        jurisdictions[jur] = {
            engines: [...engines].sort(),
            urls: [...(jurisdictionToUrls.get(jur) ?? [])],
        };
    }

    return {
        mode: 'corroborate', query, generated: nowIso(), citations: allCitations,
        enginesUsed: okEngines.map(r => r.engine), enginesSkipped: skipped,
        consensus, divergent, absent,
        jurisdictions, jurisdictionConsensus, jurisdictionDivergent,
    };
}

// ─── Primary-source tier ────────────────────────────────────────────────────

// ─── Primary-source tier (keyless, sovereign institutional index) ───────────

const institutionalStore: IndexStore = new MemoryIndexStore();
const institutionalAdapters = new Map<string, ReturnType<typeof createInstitutionalAdapter>>();
for (const source of INSTITUTIONAL_SOURCES) {
    institutionalAdapters.set(source.domain, createInstitutionalAdapter(source, institutionalStore, { autoIngestTop: 3 }));
}

/** Bounded, polite harvest of all institutional sources (OAI-PMH / sitemaps). Populates the local index. */
export async function harvestInstitutionalIndex(maxRecords = 500): Promise<{ domain: string; docs: number; error?: string }[]> {
    const out: { domain: string; docs: number; error?: string }[] = [];
    for (const source of INSTITUTIONAL_SOURCES) {
        try {
            const docs = await harvest(source, { maxRecords });
            await institutionalStore.save(source.domain, docs);
            out.push({ domain: source.domain, docs: docs.length });
        } catch (e: any) {
            out.push({ domain: source.domain, docs: 0, error: e?.message ?? String(e) });
        }
    }
    return out;
}

async function primarySource(query: string, opts: SearchInput, _host: SearchHost): Promise<SearchOutcome> {
    const citations: SearchCitation[] = [];
    const used: string[] = [];
    const skipped: { engine: string; reason: string }[] = [];
    const maxResults = opts.max_results ?? 10;

    for (const source of INSTITUTIONAL_SOURCES) {
        const adapter = institutionalAdapters.get(source.domain);
        if (!adapter) continue;
        const engine = `primary:${source.domain}`;
        if (!(await adapter.available().catch(() => false))) {
            skipped.push({ engine, reason: 'no local index (not harvested yet)' });
            continue;
        }
        try {
            const results = await adapter.search(query, { maxResults });
            citations.push(...results);
            used.push(engine);
        } catch (e: any) {
            skipped.push({ engine, reason: e?.message ?? String(e) });
        }
    }

    return {
        mode: 'resolve', query, generated: nowIso(), citations,
        enginesUsed: used, enginesSkipped: skipped,
        primaryDomainsTried: INSTITUTIONAL_SOURCES.map(s => s.domain),
        note: `Primary-source tier: searched the local institutional index (${INSTITUTIONAL_SOURCES.map(s => s.domain).join(', ') || 'no sources configured'}). Run harvestInstitutionalIndex() to populate it from sources you configure.`,
    };
}

// ─── Entry point ────────────────────────────────────────────────────────────

export async function runSearch(host: SearchHost, input: SearchInput): Promise<SearchOutcome> {
    const searchType: SearchType = input.search_type ?? 'text';
    if (searchType !== 'text' && searchType !== 'text_to_image' && searchType !== 'image_to_image') {
        throw new Error(`invalid search_type: ${String(searchType)} (expected text, text_to_image, or image_to_image)`);
    }
    const query = (input.query ?? '').trim();
    if (!query && searchType !== 'image_to_image') {
        throw new Error('missing query');
    }
    const maxCap = searchType === 'text' ? 20 : 50;
    const opts: SearchInput = {
        ...input,
        search_type: searchType,
        mode: input.mode ?? 'resolve',
        depth: input.depth ?? 'basic',
        freshness: input.freshness ?? 'any',
        max_results: Math.max(1, Math.min(maxCap, Number(input.max_results) || 10)),
    };

    if (searchType !== 'text') {
        // DeepSeek's in-house image search handles text_to_image and image_to_image directly.
        return resolve(query, opts, host);
    }

    if (opts.site === 'primary') {
        return primarySource(query, opts, host);
    }
    if (opts.mode === 'federate') {
        const fed = await federate(query, { maxResults: opts.max_results });
        return {
            mode: 'federate', query, generated: nowIso(),
            citations: fed.citations.map(c => ({ ...c, jurisdiction: c.jurisdiction as Jurisdiction })),
            enginesUsed: Object.keys(fed.coverage).filter(k => fed.coverage[k] > 0),
            enginesSkipped: fed.errors.map(e => ({ engine: e.endpoint, reason: e.error })),
            note: `Federated open endpoints (union/coverage, not agreement): ${Object.entries(fed.coverage).map(([k, v]) => `${k}=${v}`).join(', ')}.`,
        };
    }
    if (opts.mode === 'corroborate') {
        return corroborate(query, opts, host);
    }
    return resolve(query, opts, host);
}

/** Known primary-source domains, for the tool to surface to the model. */
export function institutionalDomains(): Record<string, string> {
    return INSTITUTIONAL_DOMAINS;
}

/** Fresh API calls per engine this session (for the tool's footer). */
export function meterSnapshot(): Record<string, number> {
    return Object.fromEntries(meter.entries());
}

/** Deterministic state reset for offline verification gates. */
export function resetSearchStateForTests(): void {
    health.clear();
    meter.clear();
    cache.clear();
}
