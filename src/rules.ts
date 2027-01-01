import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import { getPrivatePlanningExtensions, isPrivatePlanningPath } from './privatePathPolicy';

export interface RuleAnchor {
    path: string;
    privatePlanning: boolean;
    included: boolean;
    chars: number;
    reason?: string;
}

const PUBLIC_ROOT_ANCHORS = ['AGENTS.md', 'GEMINI.md', 'HARMONY.md'];
const PRIVATE_ROOT_ANCHOR_STEMS = ['HARMONY', 'ROADMAP', 'PLAN'];
const RULE_EXCLUDE = '{**/node_modules/**,**/out/**,**/dist/**,**/build/**,**/target/**,**/.venv/**,**/venv/**,**/.cache/**,**/.next/**,**/__pycache__/**,**/_extract_*/**,**/_temp_extract_*/**,**/_backups*/**,**/.git/**}';
const PRIVATE_RULE_EXCLUDE = '{**/node_modules/**,**/out/**,**/dist/**,**/build/**,**/target/**,**/.venv/**,**/venv/**,**/.cache/**,**/.next/**,**/__pycache__/**,**/_extract_*/**,**/_temp_extract_*/**,**/_backups*/**,**/.git/**,**/.harmony/**}';

function cfg() {
    return vscode.workspace.getConfiguration('harmony');
}

function rulesEnabled(): boolean {
    return cfg().get<boolean>('rules.enabled') ?? true;
}

function includePrivateFiles(): boolean {
    return cfg().get<boolean>('rules.includePrivateFiles') ?? false;
}

function maxRulesChars(): number {
    return Math.max(1000, Math.min(120000, cfg().get<number>('rules.maxPromptChars') ?? 20000));
}

function workspaceFolders(): readonly vscode.WorkspaceFolder[] {
    return vscode.workspace.workspaceFolders ?? [];
}

function rel(uri: vscode.Uri): string {
    const includeFolder = workspaceFolders().length > 1;
    return vscode.workspace.asRelativePath(uri, includeFolder).replace(/\\/g, '/');
}

async function uriExists(uri: vscode.Uri): Promise<boolean> {
    try {
        await vscode.workspace.fs.stat(uri);
        return true;
    } catch {
        return false;
    }
}

interface CollectedAnchorUri {
    uri: vscode.Uri;
    folderRoot: string;
    priority: number;
}

function canonicalFsKey(uri: vscode.Uri): string {
    const resolved = path.resolve(uri.fsPath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

async function collectAnchorUris(): Promise<CollectedAnchorUri[]> {
    const items: CollectedAnchorUri[] = [];
    const seen = new Set<string>();
    const add = (uri: vscode.Uri, folderRoot: string, priority: number) => {
        const key = canonicalFsKey(uri);
        if (!seen.has(key)) {
            seen.add(key);
            items.push({ uri, folderRoot, priority });
        }
    };

    for (const folder of workspaceFolders()) {
        const folderRoot = folder.uri.fsPath;
        const privateExts = getPrivatePlanningExtensions(folderRoot);
        for (const name of PUBLIC_ROOT_ANCHORS) {
            const uri = vscode.Uri.joinPath(folder.uri, name);
            if (await uriExists(uri)) add(uri, folderRoot, 0);
        }
        for (const stem of PRIVATE_ROOT_ANCHOR_STEMS) {
            for (const ext of privateExts) {
                const uri = vscode.Uri.joinPath(folder.uri, `${stem}${ext}`);
                if (await uriExists(uri)) add(uri, folderRoot, 1);
            }
        }
        const publicRuleUris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '.harmony/rules/**/*.md'), RULE_EXCLUDE, 30);
        publicRuleUris.forEach(u => add(u, folderRoot, 2));
        for (const ext of privateExts) {
            const privateUris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, `**/*${ext}`), PRIVATE_RULE_EXCLUDE, 30);
            privateUris.forEach(u => add(u, folderRoot, 3));
        }
    }
    return items.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        const pa = rel(a.uri);
        const pb = rel(b.uri);
        return pa < pb ? -1 : pa > pb ? 1 : 0;
    });
}

interface DiscoveredRuleAnchorEntry {
    anchor: RuleAnchor;
    uri: vscode.Uri;
}

async function discoverRuleAnchorEntries(options?: { includePrivateFiles?: boolean }): Promise<DiscoveredRuleAnchorEntry[]> {
    if (!rulesEnabled()) return [];
    const allowPrivate = options?.includePrivateFiles ?? includePrivateFiles();
    const collected = await collectAnchorUris();
    const entries: DiscoveredRuleAnchorEntry[] = [];
    for (const { uri, folderRoot } of collected) {
        const anchorPath = rel(uri);
        const privatePlanning = isPrivatePlanningPath(anchorPath, folderRoot);
        let chars = 0;
        try {
            const stat = await vscode.workspace.fs.stat(uri);
            chars = stat.size;
        } catch { /* ignored below */ }
        entries.push({
            uri,
            anchor: {
                path: anchorPath,
                privatePlanning,
                included: !privatePlanning || allowPrivate,
                chars,
                reason: privatePlanning && !allowPrivate ? 'private planning file; enable harmony.rules.includePrivateFiles to inject' : undefined,
            },
        });
    }
    return entries;
}

export async function discoverRuleAnchors(options?: { includePrivateFiles?: boolean }): Promise<RuleAnchor[]> {
    const entries = await discoverRuleAnchorEntries(options);
    return entries.map(entry => entry.anchor);
}

export async function loadRulesContext(options?: { includePrivateFiles?: boolean }): Promise<string> {
    if (!rulesEnabled()) return '';
    const entries = await discoverRuleAnchorEntries(options);
    const included = entries.filter(entry => entry.anchor.included);
    if (included.length === 0) return '';

    const blocks: string[] = [];
    const budget = maxRulesChars();
    let remaining = budget;
    let omittedCount = 0;
    for (let i = 0; i < included.length; i++) {
        const { anchor, uri } = included[i];
        if (remaining <= 0) {
            omittedCount = included.length - i;
            break;
        }
        try {
            const raw = await fs.readFile(uri.fsPath, 'utf8');
            const content = raw.length > remaining ? raw.slice(0, remaining) + `\n...[rules truncated]` : raw;
            remaining -= raw.length > remaining ? remaining : content.length;
            blocks.push(`--- ${anchor.path}${anchor.privatePlanning ? ' (private planning)' : ''} ---\n${content.trim()}\n--- end ${anchor.path} ---`);
        } catch { /* skip unreadable rule */ }
    }

    if (blocks.length === 0) return '';
    const omittedNotice = omittedCount > 0
        ? `\n[Harmony Rules Notice: ${omittedCount} lower-priority rule anchor(s) omitted after reaching the ${budget}-char prompt budget.]`
        : '';
    return `\n\nHARMONY PROJECT RULES AND CONTEXT ANCHORS:\n${blocks.join('\n\n')}${omittedNotice}\n\nApply these rules quietly where relevant. If a rule conflicts with the user's current request, ask before overriding the current request.`;
}

export async function formatRulesStatus(): Promise<string> {
    if (!rulesEnabled()) return 'disabled';
    const anchors = await discoverRuleAnchors();
    if (anchors.length === 0) return 'no anchors found';
    const included = anchors.filter(anchor => anchor.included).length;
    const privateCount = anchors.filter(anchor => anchor.privatePlanning).length;
    const hiddenPrivate = anchors.filter(anchor => anchor.privatePlanning && !anchor.included).length;
    return `${included}/${anchors.length} included (${privateCount} private, ${hiddenPrivate} private skipped)`;
}

export async function formatRulesDetails(): Promise<string> {
    const anchors = await discoverRuleAnchors();
    if (anchors.length === 0) return 'No Harmony rule anchors found.';
    return anchors.map(anchor => {
        const state = anchor.included ? 'included' : 'skipped';
        const kind = anchor.privatePlanning ? 'private-planning' : 'public';
        return `- ${anchor.path} — ${state}, ${kind}, ${anchor.chars} chars${anchor.reason ? ` (${anchor.reason})` : ''}`;
    }).join('\n');
}