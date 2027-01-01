/**
 * Fresh Machine Quick-Setup — one command that takes a brand-new VS Code
 * install of Harmony from "nothing configured" to "can hold a conversation".
 *
 * Why this exists (each item was measured on a real install, not assumed):
 *   1. A fresh install has no provider key, so no model can answer a turn.
 *      Keys can live in VS Code Secret Storage, in process.env, or in a
 *      workspace `.env` — the user has no single place that shows which.
 *   2. `harmony.autoApproveTools` defaults to false, so every write asks first.
 *   3. Nothing in the product told the user either of those facts, so the
 *      first run felt broken rather than unconfigured.
 *
 * Design rules honoured here:
 *   - Every check reports what it found; nothing is filtered silently.
 *   - Nothing is changed unless the user ticks that step.
 *   - The first-run invitation is shown at most once (globalState flag).
 *   - A cancelled or empty run says so instead of failing quietly.
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    getProviderKeys,
    hasKey,
    invalidateKeyCache,
    PROVIDER_IDS,
    ProviderId,
    providerDisplayName,
    secretKeyFor,
    setProviderKeys,
} from './providers';

/** globalState flag: we invite a user to run setup at most once per machine. */
export const QUICK_SETUP_PROMPTED_FLAG = 'harmony.quickSetup.prompted.v1';

/** Providers offered first in the manual key picker — the common choices. */
const PRIMARY_PROVIDERS: ProviderId[] = [
    'deepseek', 'gemini', 'openai', 'claude', 'openrouter', 'moonshot', 'alibaba', 'tencent',
];

export interface FreshMachineAssessment {
    /** Providers that answered a key lookup (slots, legacy, env, Vertex ambient). */
    readonly configured: ProviderId[];
    readonly hasAnyProvider: boolean;
    readonly autoApproveTools: boolean;
    /** Absolute paths of workspace `.env` files that exist right now. */
    readonly envFiles: string[];
}

type SetupStepId = 'keys-env' | 'keys-manual' | 'approvals' | 'open-chat';

interface SetupStep extends vscode.QuickPickItem {
    id: SetupStepId;
}

/** Workspace `.env` files that actually exist. A missing file is not an error. */
export async function findWorkspaceEnvFiles(): Promise<string[]> {
    const found: string[] = [];
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
        const candidate = path.join(folder.uri.fsPath, '.env');
        try {
            const stat = await fs.stat(candidate);
            if (stat.isFile()) { found.push(candidate); }
        } catch {
            // No .env in this folder — expected, and not worth a dialog.
        }
    }
    return found;
}

/** Read-only snapshot of what a fresh install is missing. */
export async function assessFreshMachine(secrets: vscode.SecretStorage): Promise<FreshMachineAssessment> {
    const checks = await Promise.all(
        PROVIDER_IDS.map(async p => ({ p, ok: await hasKey(secrets, p).catch(() => false) }))
    );
    const configured = checks.filter(c => c.ok).map(c => c.p);
    const cfg = vscode.workspace.getConfiguration('harmony');
    return {
        configured,
        hasAnyProvider: configured.length > 0,
        autoApproveTools: cfg.get<boolean>('autoApproveTools') ?? false,
        envFiles: await findWorkspaceEnvFiles(),
    };
}

function buildSteps(assessment: FreshMachineAssessment): SetupStep[] {
    const steps: SetupStep[] = [];

    if (assessment.envFiles.length > 0) {
        steps.push({
            id: 'keys-env',
            label: '$(key) Import provider keys from .env',
            description: assessment.envFiles.length === 1
                ? assessment.envFiles[0]
                : `${assessment.envFiles.length} workspace .env files`,
            detail: 'Stores the keys in VS Code Secret Storage. Values are never printed.',
            picked: !assessment.hasAnyProvider,
        });
    }

    steps.push({
        id: 'keys-manual',
        label: '$(key) Paste a provider API key',
        description: assessment.hasAnyProvider
            ? `Already configured: ${assessment.configured.map(providerDisplayName).join(', ')}`
            : 'No provider key found yet',
        detail: 'Type a key for DeepSeek, Gemini, OpenAI, Claude, or another supported provider.',
        picked: false,
    });

    steps.push({
        id: 'approvals',
        label: '$(shield) Choose tool-approval mode',
        description: assessment.autoApproveTools
            ? 'Currently: auto-approve ON'
            : 'Currently: approval prompts ON',
        detail: 'Guided approvals ask before writes; auto-approve lets write tools run without asking.',
        picked: !assessment.autoApproveTools,
    });

    steps.push({
        id: 'open-chat',
        label: '$(comment-discussion) Open Harmony Chat',
        description: 'Opens the Harmony chat surface when setup finishes.',
        picked: true,
    });

    return steps;
}

async function runManualKeyEntry(secrets: vscode.SecretStorage): Promise<string | undefined> {
    const ordered: ProviderId[] = [
        ...PRIMARY_PROVIDERS,
        ...PROVIDER_IDS.filter(p => !PRIMARY_PROVIDERS.includes(p)),
    ];
    const providerPick = await vscode.window.showQuickPick(
        ordered.map(p => ({ label: providerDisplayName(p), description: p, provider: p })),
        { title: 'Harmony Quick-Setup — Provider', placeHolder: 'Which provider is this key for?', ignoreFocusOut: true }
    );
    if (!providerPick) { return undefined; }

    const key = await vscode.window.showInputBox({
        title: `Harmony Quick-Setup — ${providerPick.label} API key`,
        prompt: 'Pasted into VS Code Secret Storage. The value is never echoed or logged.',
        password: true,
        ignoreFocusOut: true,
        validateInput: value => (value.trim().length === 0 ? 'Key cannot be empty.' : undefined),
    });
    if (!key) { return undefined; }

    const trimmedKey = key.trim();
    if (providerPick.provider === 'tencent') {
        // Tencent uses single-key `harmony.tencent.apiKey` (or paired SecretId/SecretKey), not 4-slot storage.
        await secrets.store(secretKeyFor('tencent'), trimmedKey);
    } else {
        // Preserve any already-configured Agents [1], External [2], and Vision [3] slot keys (AGENTS.md §3).
        const existingSlots = await getProviderKeys(secrets, providerPick.provider);
        await setProviderKeys(secrets, providerPick.provider, [
            trimmedKey,
            existingSlots[1] ?? '',
            existingSlots[2] ?? '',
            existingSlots[3] ?? '',
        ]);
    }
    invalidateKeyCache(providerPick.provider);
    return providerPick.label;
}

async function runApprovalChoice(): Promise<boolean | undefined> {
    const choice = await vscode.window.showQuickPick(
        [
            {
                label: '$(shield) Guided approvals (recommended)',
                description: 'Ask before writes and terminal commands',
                value: false,
            },
            {
                label: '$(zap) Auto-approve tools',
                description: 'Write tools run without asking first',
                value: true,
            },
        ],
        { title: 'Harmony Quick-Setup — Tool approvals', placeHolder: 'How should Harmony ask before writing?', ignoreFocusOut: true }
    );
    if (!choice) { return undefined; }
    await vscode.workspace.getConfiguration('harmony').update('autoApproveTools', choice.value, true);
    return choice.value;
}

/**
 * The command behind `Harmony: Fresh Machine Quick-Setup`.
 * Shows what was found, lets the user tick the steps to run, then reports
 * exactly what changed.
 */
export async function runFreshMachineQuickSetup(context: vscode.ExtensionContext): Promise<void> {
    const assessment = await assessFreshMachine(context.secrets);
    const steps = buildSteps(assessment);

    const picked = await vscode.window.showQuickPick(steps, {
        title: 'Harmony: Fresh Machine Quick-Setup',
        placeHolder: assessment.hasAnyProvider
            ? `Keys found: ${assessment.configured.map(providerDisplayName).join(', ')} — pick the steps to run`
            : 'No provider key found yet — pick the steps to run',
        canPickMany: true,
        ignoreFocusOut: true,
    });

    if (!picked || picked.length === 0) {
        vscode.window.showInformationMessage('Harmony Quick-Setup cancelled — nothing was changed.');
        return;
    }

    const done: string[] = [];
    const skipped: string[] = [];

    for (const step of picked) {
        switch (step.id) {
            case 'keys-env': {
                const result = await vscode.commands.executeCommand<{ status?: string; imported?: string[] }>(
                    'harmony.importProviderKeysFromEnv'
                );
                if (result?.status === 'imported' && result.imported?.length) {
                    done.push(`Imported keys: ${result.imported.join(', ')}`);
                } else {
                    skipped.push('No keys were imported from .env');
                }
                break;
            }
            case 'keys-manual': {
                const label = await runManualKeyEntry(context.secrets);
                if (label) { done.push(`Stored a ${label} key in VS Code Secret Storage`); }
                else { skipped.push('Key entry cancelled'); }
                break;
            }
            case 'approvals': {
                const value = await runApprovalChoice();
                if (value === undefined) { skipped.push('Approval mode unchanged'); }
                else { done.push(value ? 'Tool approvals set to auto-approve' : 'Tool approvals set to guided'); }
                break;
            }
            case 'open-chat': {
                await vscode.commands.executeCommand('harmony.openChat');
                done.push('Opened Harmony Chat');
                break;
            }
        }
    }

    await context.globalState.update(QUICK_SETUP_PROMPTED_FLAG, true);

    const lines: string[] = [];
    if (done.length) { lines.push(`Done: ${done.join(' · ')}`); }
    if (skipped.length) { lines.push(`Skipped: ${skipped.join(' · ')}`); }
    lines.push('VS Code\'s own chat panel may still ask its own confirmation the first time a tool runs.');

    if (done.length) {
        vscode.window.showInformationMessage(`Harmony Quick-Setup — ${lines.join(' | ')}`);
    } else {
        vscode.window.showWarningMessage(`Harmony Quick-Setup — ${lines.join(' | ')}`);
    }
}

/**
 * First-run invitation. Shown at most once per machine, and only when this
 * install genuinely has no provider credential — an already-working setup is
 * never nagged.
 */
export async function maybeOfferFreshMachineQuickSetup(context: vscode.ExtensionContext): Promise<void> {
    if (context.globalState.get<boolean>(QUICK_SETUP_PROMPTED_FLAG)) { return; }

    const assessment = await assessFreshMachine(context.secrets);
    if (assessment.hasAnyProvider) { return; }

    await context.globalState.update(QUICK_SETUP_PROMPTED_FLAG, true);

    const run = 'Run Quick-Setup';
    const choice = await vscode.window.showInformationMessage(
        'Harmony: no provider key found on this machine yet. Fresh Machine Quick-Setup can import keys from .env, set tool approvals, and open chat.',
        run,
        'Not now'
    );
    if (choice === run) {
        await runFreshMachineQuickSetup(context);
    }
}
