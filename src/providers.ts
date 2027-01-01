import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { recordUsage, recordFallbackEvent, recordRouteGuardEvent, evaluateProviderPolicy, recordProviderPolicyBlock } from './costTracker';
import { recordHealth, rankProviders, isHealthy } from './providerHealth';
import { parseSseLinesIncremental } from './sovereignChatStream';
import { vpnResilientFetch } from './vpnResilientTransport';
import {
    GEMINI_VERTEX_EXPRESS_BASE_URL,
    VERTEX_AUTH_SENTINEL,
    VertexAuthConfigurationError,
    VertexDedicatedVmBlockedError,
    ResolvedVertexAuth,
    resolveVertexAuthAsync,
    buildVertexGenerateContentEndpoint,
    buildVertexOpenAiCompatEndpoint,
    assertVertexServerlessEndpointUrl,
    enrichVertexHttpError,
    hasVertexAmbientCredentialsSync,
    invalidateVertexTokenCache,
    redactUrlCredentials,
} from './vertexAuth';

/** Per-model maximum output tokens. Used to clamp user-configured token budget. */
const MODEL_MAX_TOKENS: Record<string, number> = {
    'deepseek-flash': 393216,
    'deepseek-v4-pro': 393216,
    'deepseek-v4-flash': 393216,
    'deepseek-v4-flash-vision-exp': 393216,
    'deepseek-chat': 32768,
    'deepseek-reasoner': 32768,
    'gpt-4o': 16384,
    'gpt-4o-mini': 16384,
    'gpt-4-turbo': 4096,
    'gpt-3.5-turbo': 4096,
    'claude-3.5-sonnet': 8192,
    'claude-3-opus': 4096,
    'claude-3-haiku': 4096,
    'claude-fable-5-2': 131072,
    'claude-fable-5-1': 131072,
    'claude-mythos-5-2': 131072,
    'claude-mythos-5-1': 131072,
    'claude-opus-5-6': 131072,
    'claude-opus-5-5': 131072,
    'claude-opus-5': 131072,
    'claude-sonnet-5-6': 131072,
    'claude-sonnet-5-5': 131072,
    'claude-sonnet-5': 131072,
    'claude-haiku-5-5': 131072,
    'claude-haiku-4-5-20251001': 65536,
    'gpt-6.3-astra': 131072,
    'gpt-6.2-astra': 131072,
    'gpt-6-astra': 131072,
    'gpt-6.2-sol': 131072,
    'gpt-6.1-sol': 131072,
    'gpt-6.1-terra': 131072,
    'gpt-6-luna': 131072,
    'gpt-5.6-sol': 131072,
    'gpt-5.6-terra': 131072,
    'gpt-5.6-luna': 131072,
    'gemini-2.5-pro': 65536,
    'gemini-2.5-flash': 65536,
    'gemini-2.0-flash': 8192,
    'gemini-3.7-flash': 65536,
    'gemini-3.8-flash': 65536,
    'gemini-helium': 65536,
    'gemini-4-helium': 65536,
    'gemini-4-hydrogen': 65536,
    'gemini-4-neon': 65536,
    'gemini-4-carbon': 65536,
    'gemini-4-argon': 65536,
    'qwen4-max': 131072,
    'qwen4-35b-a3b': 131072,
    'qwen3.8-max': 65536,
    'qwen3.8-flash': 65536,
    'qwen3.7-plus': 65536,
    'qwen3.7-flash': 65536,
    'qwen3-coder-plus': 65536,
    'qwen-max': 8192,
    'qwen-plus': 8192,
    'qwen-turbo': 8192,
    'kimi-k3.2-flash': 65536,
    'moonshotai/kimi-k3.2-flash': 65536,
    'kimi-k3.1-pro': 131072,
    'kimi-k3': 131072,
    'k3': 131072,
    'kimi-k2.7-code': 65536,
    'kimi-k2.6': 65536,
    'kimi-latest': 8192,
    'hy4.1-flash': 65536,
    'tencent/hy4.1-flash': 65536,
    'hy3-preview': 8192,
    'glm-5.4': 131072,
    'glm-5.1': 131072,
    'glm-5.2': 131072,
    'glm-5.3': 131072,
    'glm-5.3-flash': 1048576,
    'glm-4-flash': 131072,
    'glm-4-plus': 131072,
    'glm-4-0520': 131072,
    'glm-4v-plus': 131072,
    'glm-4-airx': 131072,
};

/** Fallback model max tokens when model not in the map. */
const DEFAULT_MODEL_MAX_TOKENS = 32768;

/** Compute HTTP timeout from token budget: 30ms per token, floor 120s, ceiling 600s.
 *  Previously 200ms/token, which produced absurd timeouts (27 min for 8192 tokens).
 *  At ~50-100 tok/s generation speed, 4096 tokens ≈ 40-80s, so 30ms/token is generous. */
function computeTimeout(maxTokens: number): number {
    const floor = 120_000;  // 2 min
    const ceiling = 600_000; // 10 min
    const est = maxTokens * 30; // 30ms per token
    return Math.min(ceiling, Math.max(floor, est));
}

/** Read VS Code's explicit HTTP proxy configuration so resilient fetches honor user proxy settings. */
export function getVscodeHttpProxyOptions(): { explicitProxySetting: string; proxySupport?: string } {
    try {
        const httpCfg = vscode.workspace.getConfiguration('http');
        const explicitProxySetting = typeof httpCfg?.get === 'function' ? (httpCfg.get<string>('proxy') ?? '').trim() : '';
        const proxySupport = typeof httpCfg?.get === 'function' ? httpCfg.get<string>('proxySupport') : undefined;
        return { explicitProxySetting, proxySupport };
    } catch {
        return { explicitProxySetting: '' };
    }
}

/**
 * Sanitize an HTTP error response body for display.
 * Returns a concise, human-readable message even when the server returns
 * an HTML error page (e.g. 502 Bad Gateway from a reverse proxy).
 */
function sanitizeHttpError(status: number, body: string, label: string): string {
    const trimmed = body.trim();
    if (trimmed.startsWith('<') || /^<!doctype/i.test(trimmed)) {
        const titleMatch = trimmed.match(/<title>[^<]*<\/title>/i);
        const title = titleMatch ? titleMatch[0].replace(/<\/?title>/gi, '').trim() : '';
        return `${label} HTTP ${status}: ${title || 'Server returned an HTML error page (likely a gateway/proxy issue). Retry in a moment.'}`;
    }
    return `${label} HTTP ${status}: ${redactUrlCredentials(trimmed).slice(0, 500)}`;
}

/** Fallback models for OpenRouter coding tier (free models, in order of preference). */
const CODING_FALLBACKS: string[] = [
    'tencent/hy3-preview',               // Tencent Hy3 preview (flagship)
    'Qwen/Qwen3-235B-A22B-fp8-tput',  // Alibaba Qwen3 (free)
    'deepseek/deepseek-v4-flash',       // DeepSeek V4 Flash (your credits)
    'deepseek/deepseek-r1:free'         // Last resort free option
];

/** General fallback models for OpenRouter (free tier). */
const OPENROUTER_FREE_FALLBACKS: string[] = [
    'tencent/hy3-preview',
    'Qwen/Qwen3-235B-A22B-fp8-tput',
    'deepseek/deepseek-r1:free',
    'deepseek/deepseek-v4-flash'
];

/**
 * Multi-provider model router \u2014 standalone, no harmony-ui dependency.
 *
 * Each provider exposes tiered models so Harmony can pick the right tool:
 *   - light/flash: cheap, fast, routine queries
 *   - mid: balanced
 *   - heavy / "big guns": deep reasoning, hard problems
 *
 * Used primarily by the harmony_consult_model tool to get cross-model
 * second opinions from within the agent loop. The chat participant's
 * primary model (Copilot / DeepSeek) is configured separately.
 */

export type ProviderId = 'deepseek' | 'alibaba' | 'moonshot' | 'kimiCode' | 'gemini' | 'openrouter' | 'openai' | 'claude' | 'tencent' | 'zhipu' | 'zhipu-coding' | 'doubao' | 'doubao-coding' | 'doubao-rewards' | 'byteplus' | 'byteplus-coding' | 'stepfun';
export type Tier = 'light' | 'mid' | 'heavy' | 'coding' | 'premium';
export type CollabModelPreset = 'auto' | 'economy' | 'balanced' | 'power' | 'custom';
export type CollabDirectProvider = ProviderId | 'auto';
export type ProviderEndpointProfile = 'default' | 'international' | 'mainland' | 'us' | 'beijing' | 'asia' | 'europe' | 'ai-studio' | 'vertex' | 'custom';

const DEEPSEEK_DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const GEMINI_AISTUDIO_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const MOONSHOT_DEFAULT_BASE_URL = 'https://api.moonshot.ai/v1';
// KimiCode membership keys (sk-kimi-...) authenticate ONLY against the Kimi Code
// coding endpoint — NOT the Moonshot open-platform endpoint. Per official docs:
// OpenAI-compatible Base URL = https://api.kimi.com/coding/v1
const KIMICODE_DEFAULT_BASE_URL = 'https://api.kimi.com/coding/v1';
const ALIBABA_INTERNATIONAL_BASE_URL = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
const ALIBABA_MAINLAND_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const TENCENT_INTERNATIONAL_BASE_URL = 'https://api.hunyuan.cloud.tencent.com/v1';
const TENCENT_MAINLAND_BASE_URL = 'https://hunyuan.tencentcloudapi.com/v1';
const ZHIPU_DEFAULT_BASE_URL = 'https://open.bigmodel.cn/api/paas/v4';
const ZHIPU_CODING_BASE_URL = 'https://api.z.ai/api/coding/paas/v4';

export interface ProviderEndpointInfo {
    provider: EndpointProviderId;
    profile: ProviderEndpointProfile;
    label: string;
    baseUrl?: string;
    baseUrlSetting: string;
    needsCustomBaseUrl: boolean;
    detail: string;
}

export interface ProviderTierMap {
    light: string;
    mid: string;
    heavy: string;
    coding: string;
    premium?: string;
}

/** Default model names per provider/tier. User can override via settings. */
export const PROVIDER_DEFAULTS: Record<ProviderId, ProviderTierMap> = {
    deepseek: {
        light: 'deepseek-flash',
        mid: 'deepseek-flash',
        heavy: 'deepseek-v4-pro',
        premium: 'deepseek-v4-pro',
        coding: 'deepseek-flash'
    },
    alibaba: {
        light: 'qwen3.8-flash',
        mid: 'qwen3.7-plus',
        heavy: 'qwen4-max',
        coding: 'qwen3-coder-plus'
    },
    moonshot: {
        light: 'kimi-k2.6',
        mid: 'kimi-k2.7-code',
        heavy: 'kimi-k3.1-pro',
        coding: 'kimi-k3.1-pro'
    },
    kimiCode: {
        light: 'kimi-for-coding',
        mid: 'kimi-for-coding',
        heavy: 'k3',
        coding: 'k3'
    },
    tencent: {
        light: 'hy3-preview',
        mid: 'hy3-preview',
        heavy: 'hy3-preview',
        coding: 'hy3-preview'
    },
    gemini: {
        light: 'gemini-3.8-flash',
        mid: 'gemini-helium',
        heavy: 'gemini-4-neon',
        premium: 'gemini-4-carbon',
        coding: 'gemini-helium'
    },
    openrouter: {
        light: 'tencent/hy3-preview',
        mid: 'Qwen/Qwen3-235B-A22B-fp8-tput',
        heavy: 'deepseek/deepseek-r1:free',
        coding: 'tencent/hy3-preview'
    },
    openai: {
        light: 'gpt-6-luna',
        mid: 'gpt-6.1-terra',
        heavy: 'gpt-6.2-sol',
        premium: 'gpt-6.3-astra',
        coding: 'gpt-6.2-sol'
    },
    claude: {
        light: 'claude-haiku-5-5',
        mid: 'claude-sonnet-5-6',
        heavy: 'claude-opus-5-6',
        premium: 'claude-fable-5-2',
        coding: 'claude-opus-5-6'
    },
    zhipu: {
        light: 'glm-5.1',
        mid: 'glm-5.2',
        heavy: 'glm-5.4',
        coding: 'glm-5.4'
    },
    'zhipu-coding': {
        light: 'glm-5.2',
        mid: 'glm-5.2',
        heavy: 'glm-5.4',
        coding: 'glm-5.4'
    },
    doubao: {
        light: 'doubao-seed-2-1-turbo',
        mid: 'doubao-seed-2-1-turbo',
        heavy: 'doubao-seed-2-1-pro',
        coding: 'doubao-seed-2-1-pro'
    },
    'doubao-coding': {
        light: 'doubao-seed-code',
        mid: 'doubao-seed-code',
        heavy: 'doubao-seed-2-1-pro',
        coding: 'doubao-seed-2-1-pro'
    },
    'doubao-rewards': {
        light: 'ep-rewards-placeholder',
        mid: 'ep-rewards-placeholder',
        heavy: 'ep-rewards-placeholder',
        coding: 'ep-rewards-placeholder'
    },
    byteplus: {
        light: 'seed-2-0-lite-260428',
        mid: 'seed-2-0-lite-260428',
        heavy: 'seed-2-0-pro-260328',
        coding: 'seed-2-0-pro-260328'
    },
    'byteplus-coding': {
        light: 'seed-2-0-code-preview-260328',
        mid: 'seed-2-0-code-preview-260328',
        heavy: 'seed-2-0-pro-260328',
        coding: 'seed-2-0-pro-260328'
    },
    stepfun: {
        light: 'step-3.7-flash',
        mid: 'step-3.7-flash',
        heavy: 'step-3.7-flash',
        coding: 'step-3.7-flash'
    },
};

// StepFun dual-region endpoints
export const STEPFUN_INTERNATIONAL_BASE_URL = 'https://api.stepfun.ai/v1';
export const STEPFUN_MAINLAND_BASE_URL = 'https://api.stepfun.com/v1';

const SECRET_KEY: Record<ProviderId, string> = {
    deepseek: 'harmony.deepseekApiKey',
    alibaba: 'harmony.alibaba.apiKey',
    moonshot: 'harmony.moonshot.apiKey',
    kimiCode: 'harmony.kimiCode.apiKey',
    gemini: 'harmony.geminiApiKey',
    openrouter: 'harmony.openrouter.apiKey',
    openai: 'harmony.openaiApiKey',
    claude: 'harmony.claudeApiKey',
    tencent: 'harmony.tencent.apiKey',
    zhipu: 'harmony.zhipu.apiKey',
    'zhipu-coding': 'harmony.zhipu.apiKey',
    doubao: 'harmony.bytedance.apiKey',
    'doubao-coding': 'harmony.bytedance.apiKey',
    'doubao-rewards': 'harmony.bytedance.apiKey',
    byteplus: 'harmony.byteplus.apiKey',
    'byteplus-coding': 'harmony.byteplus.apiKey',
    stepfun: 'harmony.stepfun.apiKey'
};

export const PROVIDER_IDS: ProviderId[] = ['deepseek', 'alibaba', 'tencent', 'moonshot', 'kimiCode', 'gemini', 'openrouter', 'openai', 'claude', 'zhipu', 'zhipu-coding', 'doubao', 'doubao-coding', 'doubao-rewards', 'byteplus', 'byteplus-coding', 'stepfun'];
const FREE_QUOTA_PROVIDER_IDS: ProviderId[] = ['gemini', 'deepseek', 'alibaba', 'moonshot', 'kimiCode', 'openrouter', 'openai', 'claude'];

export function isProviderId(value: string | undefined): value is ProviderId {
    return !!value && (PROVIDER_IDS as string[]).includes(value);
}

export function providerDisplayName(provider: CollabDirectProvider): string {
    switch (provider) {
        case 'auto': return 'Auto';
        case 'deepseek': return 'DeepSeek';
        case 'alibaba': return 'Alibaba / Qwen';
        case 'moonshot': return 'Moonshot / Kimi';
        case 'kimiCode': return 'KimiCode';
        case 'gemini': return 'Gemini';
        case 'openrouter': return 'OpenRouter';
        case 'openai': return 'OpenAI';
        case 'claude': return 'Anthropic (Claude models)';
        case 'tencent': return 'Tencent / Hunyuan';
        case 'zhipu': return 'Zhipu / GLM (Z.AI)';
        case 'zhipu-coding': return 'Zhipu Coding (Z.AI Coding Plan)';
        case 'doubao': return 'Doubao / Volcengine (Mainland China)';
        case 'doubao-coding': return 'Doubao Coding Plan';
        case 'doubao-rewards': return 'Doubao Rewards';
        case 'byteplus': return 'BytePlus / Doubao (International)';
        case 'byteplus-coding': return 'ByteDance Coding Plan (Intl)';
        case 'stepfun': return 'StepFun';
    }
}

/** Chinese-localized provider display name with descriptive subtitle. */
export function providerDisplayNameZh(provider: CollabDirectProvider): string {
    switch (provider) {
        case 'auto': return '自动';
        case 'deepseek': return '深度求索 DeepSeek — 推理能力强，性价比高';
        case 'alibaba': return '阿里通义千问 — 多模态，国际/国内双端点';
        case 'moonshot': return '月之暗面 Kimi — 长上下文，中文理解优秀';
        case 'kimiCode': return 'Kimi 代码版 — 专注编程任务';
        case 'gemini': return 'Google Gemini — 多模态，国际化';
        case 'openrouter': return 'OpenRouter — 多模型聚合路由';
        case 'openai': return 'OpenAI GPT — 通用大模型';
        case 'claude': return 'Anthropic Claude — 推理与创作';
        case 'tencent': return '腾讯混元 — 腾讯云生态集成';
        case 'zhipu': return '智谱 GLM (Z.AI) — 通用大模型';
        case 'zhipu-coding': return '智谱编程计划 (Z.AI Coding Plan)';
        case 'doubao': return '字节跳动豆包 — 性价比极高，国内生态';
        case 'doubao-coding': return '豆包编程计划 — 编程专精，订阅制';
        case 'doubao-rewards': return '豆包奖励计划 — 免费额度，需接入点 ID';
        case 'byteplus': return 'BytePlus 豆包 — 国际版，美元计费';
        case 'byteplus-coding': return 'BytePlus 编程计划 — 国际版，编程专精';
        case 'stepfun': return '阶跃星辰 StepFun — MoE多模态，Agent/编程优化';
    }
}

function explicitConfigString(key: string): { value: string; explicit: boolean } {
    const cfg = vscode.workspace.getConfiguration('harmony');
    const inspected = cfg.inspect<string>(key);
    const value = (cfg.get<string>(key) ?? '').trim();
    return {
        value,
        explicit: inspected?.globalValue !== undefined || inspected?.workspaceValue !== undefined || inspected?.workspaceFolderValue !== undefined
    };
}

function configuredEndpointProfile(key: string, fallback: ProviderEndpointProfile, allowed: ProviderEndpointProfile[]): ProviderEndpointProfile {
    const raw = vscode.workspace.getConfiguration('harmony').get<string>(key);
    return raw && allowed.includes(raw as ProviderEndpointProfile) ? raw as ProviderEndpointProfile : fallback;
}

export type EndpointProviderId = Extract<ProviderId, 'deepseek' | 'alibaba' | 'moonshot' | 'kimiCode' | 'gemini' | 'tencent' | 'zhipu' | 'zhipu-coding' | 'stepfun' | 'doubao' | 'byteplus'>;

export function isGeminiVertexProfile(): boolean {
    return configuredEndpointProfile('gemini.endpointProfile', 'ai-studio', ['ai-studio', 'vertex', 'custom']) === 'vertex';
}

export function resolveGeminiGenerateContentRequest(
    model: string,
    apiKey: string,
    method: 'generateContent' | 'streamGenerateContent' = 'generateContent',
    sse = false
): { url: string; headers: Record<string, string>; backend: ProviderEndpointProfile } {
    const cfg = vscode.workspace.getConfiguration('harmony');
    const profile = configuredEndpointProfile('gemini.endpointProfile', 'ai-studio', ['ai-studio', 'vertex', 'custom']);
    const rawModelId = model.trim().replace(/^models\//, '');
    const modelId = /^(gemini-4-helium|gemini4helium|g4-helium|helium)$/i.test(rawModelId) ? 'gemini-helium' : rawModelId;
    const query = sse ? '?alt=sse' : '';
    const rawTrimmed = apiKey.trim();
    const trimmedKey = rawTrimmed === VERTEX_AUTH_SENTINEL ? '' : rawTrimmed;
    const envBearer = (
        process.env.HARMONY_VERTEX_ACCESS_TOKEN ||
        process.env.VERTEX_ACCESS_TOKEN ||
        process.env.GOOGLE_OAUTH_ACCESS_TOKEN ||
        process.env.CLOUDSDK_AUTH_ACCESS_TOKEN ||
        ''
    ).trim();
    const isBearerKey = /^ya29\./.test(trimmedKey);

    if (profile === 'vertex') {
        const configuredProject = (cfg.get<string>('gemini.vertexProjectId') ?? '').trim();
        const envProject = (
            process.env.HARMONY_VERTEX_PROJECT_ID ||
            process.env.VERTEX_PROJECT_ID ||
            process.env.GOOGLE_CLOUD_PROJECT ||
            process.env.GCLOUD_PROJECT ||
            process.env.CLOUDSDK_CORE_PROJECT ||
            ''
        ).trim();
        const projectId = configuredProject || envProject;
        const location = (cfg.get<string>('gemini.vertexLocation') ?? 'global').trim() || 'global';
        const isExplicitExpressKey = /^AQ\./.test(trimmedKey) && !configuredProject;
        const useVertexBearer = isBearerKey || (!!envBearer && !isExplicitExpressKey);
        if (useVertexBearer) {
            const bearerToken = isBearerKey ? trimmedKey : envBearer;
            const host = location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
            const base = projectId
                ? `https://${host}/v1beta1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(modelId)}`
                : `${GEMINI_VERTEX_EXPRESS_BASE_URL}/models/${encodeURIComponent(modelId)}`;
            return {
                url: `${base}:${method}${query}`,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${bearerToken}`
                },
                backend: 'vertex'
            };
        }
        const envVertexKey = (
            process.env.HARMONY_VERTEX_API_KEY ||
            process.env.VERTEX_API_KEY ||
            process.env.GOOGLE_CLOUD_API_KEY ||
            ''
        ).trim();
        const expressKey = isExplicitExpressKey ? trimmedKey : (envVertexKey || trimmedKey);
        const expressQuery = sse
            ? `?alt=sse&key=${encodeURIComponent(expressKey)}`
            : `?key=${encodeURIComponent(expressKey)}`;
        return {
            url: `${GEMINI_VERTEX_EXPRESS_BASE_URL}/models/${encodeURIComponent(modelId)}:${method}${expressQuery}`,
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': expressKey
            },
            backend: 'vertex'
        };
    }

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(isBearerKey
            ? { 'Authorization': `Bearer ${trimmedKey}` }
            : { 'x-goog-api-key': trimmedKey })
    };

    if (profile === 'custom') {
        const rawCustom = (cfg.get<string>('gemini.baseUrl') ?? '').trim().replace(/\/$/, '').replace(/\/openai$/, '');
        const baseRoot = rawCustom || 'https://generativelanguage.googleapis.com/v1beta';
        return {
            url: `${baseRoot}/models/${encodeURIComponent(modelId)}:${method}${query}`,
            headers,
            backend: 'custom'
        };
    }

    return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:${method}${query}`,
        headers,
        backend: 'ai-studio'
    };
}

export async function resolveGeminiGenerateContentRequestAsync(
    model: string,
    apiKey: string,
    method: 'generateContent' | 'streamGenerateContent' = 'generateContent',
    sse = false,
    options?: { bypassVertexCache?: boolean }
): Promise<{ url: string; headers: Record<string, string>; backend: ProviderEndpointProfile; vertexAuth?: ResolvedVertexAuth }> {
    const profile = configuredEndpointProfile('gemini.endpointProfile', 'ai-studio', ['ai-studio', 'vertex', 'custom']);
    if (profile !== 'vertex') {
        return resolveGeminiGenerateContentRequest(model, apiKey, method, sse);
    }
    const cfg = vscode.workspace.getConfiguration('harmony');
    const allowDedicatedVmEndpoints = cfg.get<boolean>('gemini.allowDedicatedVmEndpoints') === true;
    const rawModelId = model.trim().replace(/^models\//, '');
    const modelId = /^(gemini-4-helium|gemini4helium|g4-helium|helium)$/i.test(rawModelId) ? 'gemini-helium' : rawModelId;
    const dotenv = await readWorkspaceDotenv();
    const proxyOpts = getVscodeHttpProxyOptions();
    const vertexAuth = await resolveVertexAuthAsync({
        apiKey,
        configuredProjectId: (cfg.get<string>('gemini.vertexProjectId') ?? '').trim(),
        configuredLocation: (cfg.get<string>('gemini.vertexLocation') ?? 'global').trim() || 'global',
        dotenv,
        bypassCache: options?.bypassVertexCache,
        ...proxyOpts,
        onGuardEvent: (reason) => {
            try { recordRouteGuardEvent('gemini', 'native', modelId, reason); } catch { /* best-effort */ }
        },
    });
    try {
        const built = buildVertexGenerateContentEndpoint(modelId, method, sse, vertexAuth, { allowDedicatedVmEndpoints });
        return {
            url: built.url,
            headers: built.headers,
            backend: 'vertex',
            vertexAuth,
        };
    } catch (err: any) {
        if (err instanceof VertexAuthConfigurationError || err instanceof VertexDedicatedVmBlockedError) {
            recordRouteGuardEvent('gemini', 'coding', modelId, err.message);
        }
        throw err;
    }
}

export async function resolveGeminiOpenAiCompatRequestAsync(
    model: string,
    apiKey: string,
    options?: { bypassVertexCache?: boolean }
): Promise<{ baseUrl: string; bearerToken: string; model: string; backend: ProviderEndpointProfile } | undefined> {
    const rawModelId = model.trim().replace(/^models\//, '');
    const canonicalModel = /^(gemini-4-helium|gemini4helium|g4-helium|helium)$/i.test(rawModelId) ? 'gemini-helium' : rawModelId;
    const profile = configuredEndpointProfile('gemini.endpointProfile', 'ai-studio', ['ai-studio', 'vertex', 'custom']);
    if (profile !== 'vertex') {
        const trimmed = apiKey.trim() === VERTEX_AUTH_SENTINEL ? '' : apiKey.trim();
        if (!trimmed) return undefined;
        const baseUrl = providerBaseUrlForCall('gemini');
        const allowDedicatedVm = vscode.workspace.getConfiguration('harmony').get<boolean>('gemini.allowDedicatedVmEndpoints') === true;
        assertVertexServerlessEndpointUrl(baseUrl, allowDedicatedVm);
        return {
            baseUrl,
            bearerToken: trimmed,
            model: canonicalModel,
            backend: profile,
        };
    }
    const cfg = vscode.workspace.getConfiguration('harmony');
    const allowDedicatedVmEndpoints = cfg.get<boolean>('gemini.allowDedicatedVmEndpoints') === true;
    const dotenv = await readWorkspaceDotenv();
    const proxyOpts = getVscodeHttpProxyOptions();
    const vertexAuth = await resolveVertexAuthAsync({
        apiKey,
        configuredProjectId: (cfg.get<string>('gemini.vertexProjectId') ?? '').trim(),
        configuredLocation: (cfg.get<string>('gemini.vertexLocation') ?? 'global').trim() || 'global',
        dotenv,
        bypassCache: options?.bypassVertexCache,
        ...proxyOpts,
        onGuardEvent: (reason) => {
            try { recordRouteGuardEvent('gemini', 'coding', canonicalModel, reason); } catch { /* best-effort */ }
        },
    });
    const compat = buildVertexOpenAiCompatEndpoint(canonicalModel, vertexAuth, { allowDedicatedVmEndpoints });
    if (!compat) return undefined;
    return {
        ...compat,
        backend: 'vertex',
    };
}

export function providerEndpointInfo(provider: EndpointProviderId): ProviderEndpointInfo {
    if (provider === 'gemini') {
        const profile = configuredEndpointProfile('gemini.endpointProfile', 'ai-studio', ['ai-studio', 'vertex', 'custom']);
        const custom = explicitConfigString('gemini.baseUrl');
        const cfg = vscode.workspace.getConfiguration('harmony');
        const projectId = (cfg.get<string>('gemini.vertexProjectId') ?? '').trim();
        const location = (cfg.get<string>('gemini.vertexLocation') ?? 'global').trim() || 'global';
        if (profile === 'vertex') {
            const host = location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
            const baseUrl = projectId
                ? `https://${host}/v1beta1/projects/${projectId}/locations/${location}/endpoints/openapi`
                : GEMINI_VERTEX_EXPRESS_BASE_URL;
            return {
                provider,
                profile,
                label: projectId ? `Google Cloud Vertex AI (${location})` : 'Google Cloud Vertex AI (Express / API Key)',
                baseUrl,
                baseUrlSetting: 'harmony.gemini.baseUrl',
                needsCustomBaseUrl: false,
                detail: projectId
                    ? `Uses Google Cloud Vertex AI project "${projectId}" (${location}) — billed to your GCP account/credits with enterprise quotas.`
                    : 'Uses Google Cloud Vertex AI (aiplatform.googleapis.com) — billed to GCP invoice/credits instead of AI Studio prepay.'
            };
        }
        if (profile === 'custom') {
            const baseUrl = custom.value || GEMINI_AISTUDIO_OPENAI_BASE_URL;
            return {
                provider,
                profile,
                label: 'Gemini custom endpoint',
                baseUrl: baseUrl.replace(/\/$/, ''),
                baseUrlSetting: 'harmony.gemini.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses harmony.gemini.baseUrl.'
            };
        }
        return {
            provider,
            profile: 'ai-studio',
            label: 'Google AI Studio (default)',
            baseUrl: GEMINI_AISTUDIO_OPENAI_BASE_URL,
            baseUrlSetting: 'harmony.gemini.baseUrl',
            needsCustomBaseUrl: false,
            detail: 'Uses Google AI Studio / Generative Language API (generativelanguage.googleapis.com).'
        };
    }
    if (provider === 'deepseek') {
        const profile = configuredEndpointProfile('deepseek.endpointProfile', 'default', ['default', 'custom']);
        const custom = explicitConfigString('deepseekBaseUrl');
        const baseUrl = profile === 'custom' && custom.value ? custom.value : DEEPSEEK_DEFAULT_BASE_URL;
        return {
            provider,
            profile,
            label: profile === 'custom' ? 'DeepSeek custom endpoint' : 'DeepSeek default endpoint',
            baseUrl: baseUrl.replace(/\/$/, ''),
            baseUrlSetting: 'harmony.deepseekBaseUrl',
            needsCustomBaseUrl: false,
            detail: profile === 'custom' ? 'Uses harmony.deepseekBaseUrl.' : 'Uses the standard DeepSeek OpenAI-compatible endpoint.'
        };
    }
    if (provider === 'moonshot') {
        const profile = configuredEndpointProfile('moonshot.endpointProfile', 'default', ['default', 'custom']);
        const custom = explicitConfigString('moonshot.baseUrl');
        const baseUrl = profile === 'custom' && custom.value ? custom.value : MOONSHOT_DEFAULT_BASE_URL;
        return {
            provider,
            profile,
            label: profile === 'custom' ? 'Moonshot custom endpoint' : 'Moonshot default endpoint',
            baseUrl: baseUrl.replace(/\/$/, ''),
            baseUrlSetting: 'harmony.moonshot.baseUrl',
            needsCustomBaseUrl: false,
            detail: profile === 'custom' ? 'Uses harmony.moonshot.baseUrl.' : 'Uses the standard Moonshot/Kimi OpenAI-compatible endpoint.'
        };
    }
    if (provider === 'kimiCode') {
        const profile = configuredEndpointProfile('kimiCode.endpointProfile', 'default', ['default', 'custom']);
        const custom = explicitConfigString('kimiCode.baseUrl');
        const baseUrl = profile === 'custom' && custom.value ? custom.value : KIMICODE_DEFAULT_BASE_URL;
        return {
            provider,
            profile,
            label: profile === 'custom' ? 'KimiCode custom endpoint' : 'KimiCode default endpoint',
            baseUrl: baseUrl.replace(/\/$/, ''),
            baseUrlSetting: 'harmony.kimiCode.baseUrl',
            needsCustomBaseUrl: false,
            detail: profile === 'custom' ? 'Uses harmony.kimiCode.baseUrl.' : 'Uses the standard KimiCode OpenAI-compatible endpoint (api.kimi.com/coding/v1).'
        };
    }
    if (provider === 'alibaba') {
        const profile = configuredEndpointProfile('alibaba.endpointProfile', 'international', ['international', 'mainland', 'us', 'custom']);
        const custom = explicitConfigString('alibaba.baseUrl');
        if (profile === 'mainland') {
            return {
                provider,
                profile,
                label: 'Alibaba mainland China endpoint',
                baseUrl: ALIBABA_MAINLAND_BASE_URL,
                baseUrlSetting: 'harmony.alibaba.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses the mainland China DashScope endpoint. This is the Beijing/China account route; international keys commonly return 401 here.'
            };
        }
        if (profile === 'custom') {
            const baseUrl = custom.value || ALIBABA_INTERNATIONAL_BASE_URL;
            return {
                provider,
                profile,
                label: 'Alibaba custom endpoint',
                baseUrl: baseUrl.replace(/\/$/, ''),
                baseUrlSetting: 'harmony.alibaba.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses harmony.alibaba.baseUrl exactly, for provider-issued regional endpoints.'
            };
        }
        if (profile === 'us') {
            const hasCustomBaseUrl = custom.explicit && Boolean(custom.value);
            const baseUrl = hasCustomBaseUrl ? custom.value.replace(/\/$/, '') : ALIBABA_INTERNATIONAL_BASE_URL;
            return {
                provider,
                profile,
                label: 'Alibaba US/Virginia endpoint',
                baseUrl,
                baseUrlSetting: 'harmony.alibaba.baseUrl',
                needsCustomBaseUrl: false,
                detail: hasCustomBaseUrl
                    ? 'Uses the configured US/Virginia base URL override for this account.'
                    : 'Uses the Alibaba international OpenAI-compatible endpoint for US/Virginia keys unless the account is issued a different regional base URL.'
            };
        }
        return {
            provider,
            profile,
            label: 'Alibaba international endpoint',
            baseUrl: ALIBABA_INTERNATIONAL_BASE_URL,
            baseUrlSetting: 'harmony.alibaba.baseUrl',
            needsCustomBaseUrl: false,
            detail: 'Uses the international DashScope endpoint. This is the Singapore/global route that passed the recent live smoke.'
        };
    }
    // --- Tencent / Hunyuan ---
    if (provider === 'tencent') {
        const profile = configuredEndpointProfile('tencent.endpointProfile', 'international', ['international', 'mainland', 'custom']);
        const custom = explicitConfigString('tencent.baseUrl');
        if (profile === 'mainland') {
            return {
                provider,
                profile,
                label: 'Tencent mainland China endpoint',
                baseUrl: TENCENT_MAINLAND_BASE_URL,
                baseUrlSetting: 'harmony.tencent.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses the mainland China Hunyuan endpoint. This is the Beijing/China account route; international keys commonly return 401 here.'
            };
        }
        if (profile === 'custom') {
            const baseUrl = custom.value || TENCENT_INTERNATIONAL_BASE_URL;
            return {
                provider,
                profile,
                label: 'Tencent custom endpoint',
                baseUrl: baseUrl.replace(/\/$/, ''),
                baseUrlSetting: 'harmony.tencent.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses harmony.tencent.baseUrl exactly, for provider-issued regional endpoints.'
            };
        }
        return {
            provider,
            profile,
            label: 'Tencent international endpoint',
            baseUrl: TENCENT_INTERNATIONAL_BASE_URL,
            baseUrlSetting: 'harmony.tencent.baseUrl',
            needsCustomBaseUrl: false,
            detail: 'Uses the international Hunyuan OpenAI-compatible endpoint. Accessible globally; uses Tencent Cloud API key authentication.'
        };
    }
    // --- Zhipu (Z.AI / GLM) ---
    if (provider === 'zhipu') {
        const profile = configuredEndpointProfile('zhipu.endpointProfile', 'default', ['default', 'custom']);
        const custom = explicitConfigString('zhipu.baseUrl');
        const baseUrl = profile === 'custom' && custom.value ? custom.value : ZHIPU_DEFAULT_BASE_URL;
        return {
            provider,
            profile,
            label: profile === 'custom' ? 'Zhipu custom endpoint' : 'Zhipu default endpoint',
            baseUrl: baseUrl.replace(/\/$/, ''),
            baseUrlSetting: 'harmony.zhipu.baseUrl',
            needsCustomBaseUrl: false,
            detail: profile === 'custom' ? 'Uses harmony.zhipu.baseUrl.' : 'Uses the standard Zhipu (Z.AI) OpenAI-compatible endpoint.'
        };
    }
    // --- Zhipu Coding Plan ---
    if (provider === 'zhipu-coding') {
        return {
            provider,
            profile: 'default',
            label: 'Zhipu Coding Plan endpoint',
            baseUrl: ZHIPU_CODING_BASE_URL,
            baseUrlSetting: 'harmony.zhipu.baseUrl',
            needsCustomBaseUrl: false,
            detail: 'Uses the Z.AI Coding Plan endpoint (api.z.ai). Reuses the same API key as the standard Zhipu provider.'
        };
    }
    // --- StepFun / 阶跃星辰 ---
    if (provider === 'stepfun') {
        const profile = configuredEndpointProfile('stepfun.endpointProfile', 'international', ['international', 'mainland', 'custom'] as ProviderEndpointProfile[]);
        const custom = explicitConfigString('stepfun.baseUrl');
        if (profile === 'mainland') {
            return {
                provider,
                profile,
                label: 'StepFun mainland China endpoint',
                baseUrl: STEPFUN_MAINLAND_BASE_URL,
                baseUrlSetting: 'harmony.stepfun.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses the mainland China StepFun endpoint (api.stepfun.com). Use this for China-based accounts.'
            };
        }
        if (profile === 'custom') {
            const baseUrl = custom.value || STEPFUN_INTERNATIONAL_BASE_URL;
            return {
                provider,
                profile,
                label: 'StepFun custom endpoint',
                baseUrl: baseUrl.replace(/\/$/, ''),
                baseUrlSetting: 'harmony.stepfun.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses harmony.stepfun.baseUrl exactly, for provider-issued regional endpoints.'
            };
        }
        return {
            provider,
            profile,
            label: 'StepFun international endpoint',
            baseUrl: STEPFUN_INTERNATIONAL_BASE_URL,
            baseUrlSetting: 'harmony.stepfun.baseUrl',
            needsCustomBaseUrl: false,
            detail: 'Uses the international StepFun endpoint (api.stepfun.ai). Accessible globally; recommended for non-China users.'
        };
    }
    // --- Doubao / Volcengine (Volcano Engine Ark, China) ---
    if (provider === 'doubao') {
        const profile = configuredEndpointProfile('bytedance.endpointProfile', 'beijing', ['beijing', 'custom'] as ProviderEndpointProfile[]);
        const custom = explicitConfigString('bytedance.baseUrl');
        if (profile === 'custom') {
            const baseUrl = custom.value || 'https://ark.cn-beijing.volces.com/api/v3';
            return {
                provider,
                profile,
                label: 'Doubao / Volcengine custom endpoint',
                baseUrl: baseUrl.replace(/\/$/, ''),
                baseUrlSetting: 'harmony.bytedance.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses harmony.bytedance.baseUrl exactly, for Volcano Engine regional endpoints.'
            };
        }
        return {
            provider,
            profile,
            label: 'Doubao / Volcengine Beijing endpoint',
            baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
            baseUrlSetting: 'harmony.bytedance.baseUrl',
            needsCustomBaseUrl: false,
            detail: 'Uses the standard Volcano Engine Ark endpoint (Beijing region). Activate models in the Ark console first.'
        };
    }
    // --- BytePlus (International) ---
    if (provider === 'byteplus') {
        const profile = configuredEndpointProfile('byteplus.endpointProfile', 'asia', ['asia', 'europe', 'custom'] as ProviderEndpointProfile[]);
        const custom = explicitConfigString('byteplus.baseUrl');
        if (profile === 'custom') {
            const baseUrl = custom.value || 'https://ark.ap-southeast.bytepluses.com/api/v3';
            return {
                provider,
                profile,
                label: 'BytePlus custom endpoint',
                baseUrl: baseUrl.replace(/\/$/, ''),
                baseUrlSetting: 'harmony.byteplus.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses harmony.byteplus.baseUrl exactly.'
            };
        }
        if (profile === 'europe') {
            return {
                provider,
                profile,
                label: 'BytePlus Europe endpoint',
                baseUrl: 'https://ark.eu.bytepluses.com/api/v3',
                baseUrlSetting: 'harmony.byteplus.baseUrl',
                needsCustomBaseUrl: false,
                detail: 'Uses the BytePlus ModelArk Europe (eu-west-1) endpoint. USD billing.'
            };
        }
        // default: asia
        return {
            provider,
            profile,
            label: 'BytePlus Asia Pacific endpoint',
            baseUrl: 'https://ark.ap-southeast.bytepluses.com/api/v3',
            baseUrlSetting: 'harmony.byteplus.baseUrl',
            needsCustomBaseUrl: false,
            detail: 'Uses the BytePlus ModelArk Asia Pacific (ap-southeast-1) endpoint. USD billing.'
        };
    }
    throw new Error(`Unsupported endpoint provider: ${provider}`);
}

export function providerBaseUrlForCall(provider: EndpointProviderId): string {
    const endpoint = providerEndpointInfo(provider);
    if (!endpoint.baseUrl) {
        throw new Error(`${providerDisplayName(provider)} endpoint profile "${endpoint.profile}" needs a custom base URL. Set ${endpoint.baseUrlSetting} to the provider-issued regional URL.`);
    }
    return endpoint.baseUrl;
}

export function collabTierForPreset(preset: CollabModelPreset): Tier {
    switch (preset) {
        case 'economy': return 'light';
        case 'power': return 'heavy';
        case 'custom': {
            const raw = vscode.workspace.getConfiguration('harmony').get<string>('collabDirectTier');
            return raw === 'light' || raw === 'mid' || raw === 'heavy' || raw === 'coding' || raw === 'premium' ? raw : 'coding';
        }
        case 'balanced':
        case 'auto':
        default:
            return 'coding';
    }
}

export function getCollabModelPreset(): CollabModelPreset {
    const raw = vscode.workspace.getConfiguration('harmony').get<string>('collabModelPreset');
    if (raw === 'auto' || raw === 'economy' || raw === 'balanced' || raw === 'power' || raw === 'custom') return raw;
    return 'auto';
}

export function getCollabDirectProvider(): CollabDirectProvider {
    const raw = vscode.workspace.getConfiguration('harmony').get<string>('collabDirectProvider');
    if (raw === 'auto' || isProviderId(raw)) return raw;
    return 'auto';
}

function collabProviderOrder(preferred: CollabDirectProvider, preset: CollabModelPreset): ProviderId[] {
    if (preferred !== 'auto') return [preferred];
    const useGeminiFreeQuota = vscode.workspace.getConfiguration('harmony').get<boolean>('gemini.useFreeQuota') === true;
    if (useGeminiFreeQuota) return FREE_QUOTA_PROVIDER_IDS;
    return PROVIDER_IDS;
}

export async function resolveCollabModel(secrets: vscode.SecretStorage): Promise<{ provider: ProviderId; tier: Tier; model: string; preset: CollabModelPreset } | undefined> {
    const preset = getCollabModelPreset();
    const tier = collabTierForPreset(preset);
    const preferred = getCollabDirectProvider();
    for (const provider of collabProviderOrder(preferred, preset)) {
        if (await hasKey(secrets, provider)) {
            return { provider, tier, model: modelFor(provider, tier), preset };
        }
    }
    return undefined;
}

export function secretKeyFor(provider: ProviderId): string {
    return SECRET_KEY[provider];
}

export function modelFor(provider: ProviderId, tier: Tier): string {
    const cfg = vscode.workspace.getConfiguration('harmony');
    const override = cfg.get<string>(`providers.${provider}.${tier}`);
    if (override && override.trim()) return override.trim();
    return PROVIDER_DEFAULTS[provider][tier] ?? PROVIDER_DEFAULTS[provider].heavy;
}

// ── Multi-Key Slot Architecture ──────────────────────────────────────────
// Each provider stores one JSON array under harmony.{provider}.keys.
// Slots: 0=Chat, 1=Agents, 2=External, 3=Vision.
// One SecretStorage read per provider lookup — not 4 separate IPC calls.
// Tencent is excluded from slots (native SecretId+SecretKey dual-auth).

export const KEY_SLOTS = ['chat', 'agents', 'external', 'vision'] as const;
const KEY_SLOT_COUNT = 4;

/** SecretStorage key for the multi-key JSON blob. */
function slotStorageKey(provider: ProviderId): string {
    return `harmony.${provider}.keys`;
}

/** Read all 4 slots for a provider. Returns empty array if nothing stored. */
export async function getProviderKeys(secrets: vscode.SecretStorage, provider: ProviderId): Promise<string[]> {
    const raw = await secrets.get(slotStorageKey(provider));
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            const trimmed = parsed.map((v: unknown) => typeof v === 'string' ? v.trim() : '');
            while (trimmed.length < KEY_SLOT_COUNT) trimmed.push('');
            return trimmed.slice(0, KEY_SLOT_COUNT);
        }
    } catch { /* corrupt JSON — treat as missing */ }
    return [];
}

/** Store the 4-slot array for a provider. */
export async function setProviderKeys(secrets: vscode.SecretStorage, provider: ProviderId, keys: string[]): Promise<void> {
    const trimmed = keys.map(k => (k ?? '').trim());
    while (trimmed.length < KEY_SLOT_COUNT) trimmed.push('');
    await secrets.store(slotStorageKey(provider), JSON.stringify(trimmed.slice(0, KEY_SLOT_COUNT)));
}

/**
 * Resolve a single key for a provider with the full fallback chain:
 *   1. Specific slot (if index given and non-empty)
 *   2. Default slot [0]
 *   3. Legacy single key (harmony.{provider}ApiKey)
 *   4. .env (process.env)
 * Returns empty string if nothing found. Tencent is handled separately.
 */
export type ProviderKeySource = 'slot' | 'legacy' | 'process-env' | 'dotenv' | 'none';

// ── .env fallback for provider keys ──────────────────────────────────────
// Step 4 of the resolution chain. Two distinct situations need it:
//   1. The key only ever lived in a workspace .env and was never imported
//      into SecretStorage.
//   2. SecretStorage reports "not set" for a key that IS saved. VS Code 1.136
//      returns undefined (and deletes the row) when a secret's ciphertext no
//      longer decrypts, and silently swaps the whole store for an in-memory
//      one when OS-level encryption is unavailable. Neither is surfaced to the
//      extension — both are indistinguishable from "the user saved nothing".
// Ordered per provider: the HARMONY_ override, then the conventional name,
// then the slot variants.
const PROVIDER_ENV_NAMES: Record<ProviderId, string[]> = {
    deepseek: ['HARMONY_DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY', 'DEEPSEEK_AGENT_API_KEY', 'DEEPSEEK_EXTERNAL_API_KEY', 'EXTERNAL_UI_DEEPSEEK_API_KEY', 'DEEPSEEK_VISION_API_KEY'],
    alibaba: ['HARMONY_ALIBABA_API_KEY', 'ALIBABA_API_KEY', 'DASHSCOPE_API_KEY', 'ALIBABA_AGENT_API_KEY', 'ALIBABA_EXTERNAL_API_KEY', 'ALIBABA_VISION_API_KEY'],
    moonshot: ['HARMONY_MOONSHOT_API_KEY', 'MOONSHOT_API_KEY', 'MOONSHOT_AGENT_API_KEY', 'MOONSHOT_EXTERNAL_API_KEY'],
    kimiCode: ['HARMONY_KIMICODE_API_KEY', 'KIMICODE_API_KEY', 'KIMICODE_AGENT_API_KEY', 'KIMICODE_EXTERNAL_API_KEY'],
    gemini: ['HARMONY_GEMINI_API_KEY', 'GEMINI_API_KEY', 'HARMONY_VERTEX_API_KEY', 'VERTEX_API_KEY', 'GOOGLE_API_KEY'],
    openrouter: ['HARMONY_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY'],
    openai: ['HARMONY_OPENAI_API_KEY', 'OPENAI_API_KEY', 'openai_api_key'],
    claude: ['HARMONY_CLAUDE_API_KEY', 'CLAUDE_API_KEY', 'ANTHROPIC_API_KEY'],
    tencent: ['HARMONY_TENCENT_API_KEY', 'TENCENT_API_KEY', 'TENCENT_AGENT_API_KEY', 'TENCENT_EXTERNAL_API_KEY'],
    zhipu: ['HARMONY_ZHIPU_API_KEY', 'Z_API_KEY', 'Z_AGENT_API_KEY', 'Z_EXTERNAL_API_KEY', 'Z_VISION_API_KEY'],
    'zhipu-coding': ['HARMONY_ZHIPU_API_KEY', 'Z_API_KEY', 'Z_AGENT_API_KEY', 'Z_EXTERNAL_API_KEY', 'Z_VISION_API_KEY'],
    doubao: ['HARMONY_VOLCENGINE_API_KEY', 'VOLCENGINE_API_KEY', 'VOLCENGINE_AGENT_API_KEY', 'VOLCENGINE_EXTERNAL_API_KEY', 'VOLCENGINE_VISION_API_KEY'],
    'doubao-coding': ['HARMONY_VOLCENGINE_API_KEY', 'VOLCENGINE_API_KEY', 'VOLCENGINE_AGENT_API_KEY', 'VOLCENGINE_EXTERNAL_API_KEY', 'VOLCENGINE_VISION_API_KEY'],
    'doubao-rewards': ['HARMONY_VOLCENGINE_API_KEY', 'VOLCENGINE_API_KEY', 'VOLCENGINE_AGENT_API_KEY', 'VOLCENGINE_EXTERNAL_API_KEY', 'VOLCENGINE_VISION_API_KEY'],
    byteplus: ['HARMONY_BYTEPLUS_API_KEY', 'BYTEPLUS_API_KEY', 'BYTEPLUS_AGENT_API_KEY', 'BYTEPLUS_EXTERNAL_API_KEY'],
    'byteplus-coding': ['HARMONY_BYTEPLUS_API_KEY', 'BYTEPLUS_API_KEY', 'BYTEPLUS_AGENT_API_KEY', 'BYTEPLUS_EXTERNAL_API_KEY'],
    stepfun: ['HARMONY_STEPFUN_API_KEY', 'STEPFUN_API_KEY', 'STEPFUN_AGENT_API_KEY', 'STEPFUN_EXTERNAL_API_KEY']
};

/** The variable a user should set to unlock this provider without Secret Storage. */
export function primaryEnvNameFor(provider: ProviderId): string {
    const names = PROVIDER_ENV_NAMES[provider] ?? [];
    return names[1] ?? names[0] ?? '';
}

const dotenvCache = new Map<string, { entries: Map<string, string>; ts: number }>();
const DOTENV_CACHE_TTL_MS = 30_000;

function parseDotenvText(text: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const trimmed = raw.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const name = line.slice(0, eq).trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
        let value = line.slice(eq + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        value = value.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
        if (value && !out.has(name)) out.set(name, value);
    }
    return out;
}

/** Merge .env across workspace folders. Cached — this sits on the chat hot path. */
async function readWorkspaceDotenv(): Promise<Map<string, string>> {
    const merged = new Map<string, string>();
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
        const cacheKey = folder.uri.toString();
        const cached = dotenvCache.get(cacheKey);
        let entries: Map<string, string>;
        if (cached && Date.now() - cached.ts < DOTENV_CACHE_TTL_MS) {
            entries = cached.entries;
        } else {
            try {
                const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, '.env'));
                entries = parseDotenvText(Buffer.from(bytes).toString('utf8'));
            } catch {
                entries = new Map(); // a missing .env is the common case, not an error
            }
            dotenvCache.set(cacheKey, { entries, ts: Date.now() });
        }
        for (const [k, v] of entries) if (!merged.has(k)) merged.set(k, v);
    }
    return merged;
}

/** Provider key from process.env or a workspace .env. Never throws. */
export async function providerKeyFromEnv(
    provider: ProviderId
): Promise<{ key: string; source: ProviderKeySource }> {
    const names = PROVIDER_ENV_NAMES[provider] ?? [];
    for (const name of names) {
        const fromProcess = process.env[name];
        if (fromProcess && fromProcess.trim()) return { key: fromProcess.trim(), source: 'process-env' };
    }
    try {
        const entries = await readWorkspaceDotenv();
        for (const name of names) {
            const value = entries.get(name);
            if (value) return { key: value, source: 'dotenv' };
        }
    } catch {
        // Unreadable workspace — fall through to 'none'.
    }
    return { key: '', source: 'none' };
}

/**
 * Resolve a key and report which store answered, so callers can self-heal a
 * SecretStorage entry VS Code dropped and can tell the user what actually
 * unlocked the turn.
 */
export async function resolveProviderKeyDetailed(
    secrets: vscode.SecretStorage, provider: ProviderId, slotIndex?: number
): Promise<{ key: string; source: ProviderKeySource }> {
    if (provider === 'tencent') {
        // Tencent uses native dual-auth — not slot-based
        const direct = (await secrets.get(SECRET_KEY.tencent))?.trim();
        if (direct) return { key: direct, source: 'legacy' };
        return providerKeyFromEnv(provider);
    }
    const slots = await getProviderKeys(secrets, provider);
    // 1. Specific slot
    if (slotIndex !== undefined && slotIndex >= 0 && slotIndex < KEY_SLOT_COUNT && slots[slotIndex]) {
        return { key: slots[slotIndex], source: 'slot' };
    }
    // 2. Default slot
    if (slots[0]) return { key: slots[0], source: 'slot' };
    // 3. Legacy key
    const legacy = (await secrets.get(SECRET_KEY[provider]))?.trim();
    if (legacy) return { key: legacy, source: 'legacy' };
    // 4. process.env / workspace .env
    const fromEnv = await providerKeyFromEnv(provider);
    if (fromEnv.key) return fromEnv;
    // 5. Vertex AI ambient GCP credentials (ADC / Service Account / OAuth token / gcloud)
    if (provider === 'gemini' && isGeminiVertexProfile()) {
        const dotenv = await readWorkspaceDotenv().catch(() => new Map<string, string>());
        if (hasVertexAmbientCredentialsSync({ dotenv })) {
            return { key: VERTEX_AUTH_SENTINEL, source: 'process-env' };
        }
    }
    return { key: '', source: 'none' };
}

export async function resolveProviderKey(
    secrets: vscode.SecretStorage, provider: ProviderId, slotIndex?: number
): Promise<string> {
    return (await resolveProviderKeyDetailed(secrets, provider, slotIndex)).key;
}

/** Count non-empty slots for a provider. Used by sidebar indicators. */
export async function countProviderKeys(secrets: vscode.SecretStorage, provider: ProviderId): Promise<number> {
    if (provider === 'tencent') {
        const sid = await secrets.get('harmony.tencent.secretId');
        const sk = await secrets.get('harmony.tencent.secretKey');
        return (sid && sk) ? 1 : 0;
    }
    const slots = await getProviderKeys(secrets, provider);
    let count = 0;
    for (const s of slots) { if (s) count++; }
    return count;
}

/**
 * Migrate a legacy single-key SecretStorage entry into the multi-key slot array.
 * Runs once per provider on activate. Idempotent — skips if slots already exist.
 * The legacy key becomes slot[0] (default); it is NOT deleted for safety.
 */
export async function migrateLegacyToSlots(secrets: vscode.SecretStorage, provider: ProviderId): Promise<boolean> {
    if (provider === 'tencent') return false; // Tencent excluded
    const existingSlots = await getProviderKeys(secrets, provider);
    if (existingSlots.length > 0 && existingSlots.some(s => s)) return false; // already migrated
    const legacy = await secrets.get(SECRET_KEY[provider]);
    if (!legacy) return false;
    await setProviderKeys(secrets, provider, [legacy.trim(), '', '', '']);
    return true;
}

// ── Provider key caching ─────────────────────────────────────────────────
// OS keychain reads (especially on Windows) are expensive (~50-200ms each).
// Cache results for 30s to prevent re-reading keys on every sidebar refresh.
const keyCache = new Map<string, { value: boolean; ts: number }>();
const KEY_CACHE_TTL_MS = 30_000;

export async function hasKey(secrets: vscode.SecretStorage, provider: ProviderId): Promise<boolean> {
    const cached = keyCache.get(provider);
    if (cached && Date.now() - cached.ts < KEY_CACHE_TTL_MS) {
        return cached.value;
    }
    // Check multi-key slots first (new system)
    if (provider !== 'tencent') {
        const slots = await getProviderKeys(secrets, provider);
        if (slots.some(s => !!s)) {
            keyCache.set(provider, { value: true, ts: Date.now() });
            return true;
        }
    }
    // Fall back to legacy single key
    const k = await secrets.get(SECRET_KEY[provider]);
    if (k) { keyCache.set(provider, { value: true, ts: Date.now() }); return true; }
    // Env fallback: the same chain resolveProviderKeyDetailed walks, so the
    // availability shown in the UI matches what a turn can authenticate with.
    if (provider !== 'tencent') {
        const fromEnv = await providerKeyFromEnv(provider);
        if (fromEnv.key) { keyCache.set(provider, { value: true, ts: Date.now() }); return true; }
    }
    // Vertex AI ambient GCP auth (ADC / Service Account / OAuth env / gcloud)
    if (provider === 'gemini' && isGeminiVertexProfile()) {
        const dotenv = await readWorkspaceDotenv().catch(() => new Map<string, string>());
        if (hasVertexAmbientCredentialsSync({ dotenv })) {
            keyCache.set(provider, { value: true, ts: Date.now() });
            return true;
        }
    }
    // Tencent dual auth: also check native SecretId+SecretKey
    if (provider === 'tencent') {
        const sid = await secrets.get('harmony.tencent.secretId');
        const sk = await secrets.get('harmony.tencent.secretKey');
        const hasNative = !!(sid && sk);
        keyCache.set(provider, { value: hasNative, ts: Date.now() });
        return hasNative;
    }
    keyCache.set(provider, { value: false, ts: Date.now() });
    return false;
}

/** Invalidate the key cache (call after user sets/changes a provider key). */
export function invalidateKeyCache(provider?: ProviderId): void {
    if (provider) {
        keyCache.delete(provider);
        if (provider === 'gemini') invalidateVertexTokenCache();
    } else {
        keyCache.clear();
        invalidateVertexTokenCache();
    }
    // A re-saved key often means an edited .env too — drop the parsed copy.
    dotenvCache.clear();
}

export async function listAvailableProviders(secrets: vscode.SecretStorage): Promise<ProviderId[]> {
    const out: ProviderId[] = [];
    for (const p of PROVIDER_IDS) if (await hasKey(secrets, p)) out.push(p);
    return out;
}

export interface ConsultRequest {
    provider: ProviderId;
    tier: Tier;
    question: string;
    /** Optional explicit model ID override (e.g. 'gemini-4-carbon', 'gemini-4-hydrogen'). */
    modelOverride?: string;
    /** Optional system message / preamble. */
    system?: string;
    /** Hard cap on output tokens. */
    maxTokens?: number;
    /** Multi-key slot index: 0=Chat (default), 1=Agents, 2=External, 3=Vision. */
    slotIndex?: number;
    /** Optional live streaming callback invoked as visible text deltas arrive. */
    onDelta?: (deltaText: string) => void;
    /** Optional callback invoked if a failed partial stream resets before a fallback retry. */
    onReset?: () => void;
}

export interface ConsultResponse {
    provider: ProviderId;
    model: string;
    text: string;
    /** Optional usage info if the provider returned it. */
    usage?: { promptTokens?: number; completionTokens?: number; cachedPromptTokens?: number };
    /** Total provider wait time for this consult call. */
    durationMs?: number;
}

/**
 * One-shot non-streaming completion against any configured provider.
 * Used by harmony_consult_model. Throws on missing key or HTTP error.
 */
export async function consult(
    secrets: vscode.SecretStorage,
    req: ConsultRequest,
    token: vscode.CancellationToken
): Promise<ConsultResponse> {
    const tier = req.tier;
    const model = req.modelOverride?.trim() || modelFor(req.provider, tier);
    const policy = evaluateProviderPolicy(req.provider, tier, model, { includeModelFilters: req.provider !== 'openrouter' });
    if (!policy.allowed) {
        const reason = policy.reason ?? 'Provider policy blocked this call.';
        recordProviderPolicyBlock(req.provider, tier, model, reason);
        throw new Error(`Provider policy blocked ${req.provider}/${tier}/${model}: ${reason}`);
    }
    const apiKey = await resolveProviderKey(secrets, req.provider, req.slotIndex);
    // Tencent supports dual auth: single API key OR native SecretId+SecretKey
    if (!apiKey) {
        if (req.provider === 'tencent') {
            const tkSid = await secrets.get('harmony.tencent.secretId');
            const tkSkey = await secrets.get('harmony.tencent.secretKey');
            if (!tkSid || !tkSkey) {
                throw new Error(
                    `No Tencent credentials found. Set harmony.tencent.apiKey (OpenAI-compatible) or harmony.tencent.secretId + harmony.tencent.secretKey (native auth).`
                );
            }
        } else {
            throw new Error(
                `No API key for ${req.provider}. Run "Harmony: Set ${capitalize(req.provider)} API Key" from the Command Palette.`
            );
        }
    }
    
    const system = req.system ?? 'You are a helpful collaborator. Be concise and direct.';
    // Read user-configured token budget from workspace state, fall back to req.maxTokens or 32768
    const cfg = vscode.workspace.getConfiguration('harmony');
    const userBudget = cfg.get<number>('tokenBudget') ?? req.maxTokens ?? 32768;
    // Clamp to model's max output
    const modelMax = MODEL_MAX_TOKENS[model] ?? DEFAULT_MODEL_MAX_TOKENS;
    const maxTokens = Math.min(userBudget, modelMax);

    let result: ConsultResponse = { provider: req.provider, model: model, text: '', usage: undefined };
    const startedAt = Date.now();
    
    const attemptCall = async (provider: ProviderId, fallbackModel?: string): Promise<ConsultResponse> => {
        const rawKey = await resolveProviderKey(secrets, provider);
        // Tencent dual auth: key may be missing but native creds may exist
        if (!rawKey && provider !== 'tencent') {
            throw new Error(`No API key for ${provider}. Run "Harmony: Set ${capitalize(provider)} API Key" from the Command Palette.`);
        }
        if (!rawKey && provider === 'tencent') {
            const tkSid2 = await secrets.get('harmony.tencent.secretId');
            const tkSkey2 = await secrets.get('harmony.tencent.secretKey');
            if (!tkSid2 || !tkSkey2) throw new Error(`No Tencent credentials for fallback.`);
        }
        const pKey = rawKey!; // Narrowed by the guards above
        const pModel: string = fallbackModel ?? (provider === req.provider && req.modelOverride?.trim() ? req.modelOverride.trim() : modelFor(provider, tier));
        const pPolicy = evaluateProviderPolicy(provider, tier, pModel, { includeModelFilters: provider !== 'openrouter' });
        if (!pPolicy.allowed) {
            const reason = pPolicy.reason ?? 'Provider policy blocked this call.';
            recordProviderPolicyBlock(provider, tier, pModel, reason);
            throw new Error(`Provider policy blocked ${provider}/${tier}/${pModel}: ${reason}`);
        }
        const t0 = Date.now();
        switch (provider) {
            case 'openai':
                return await openaiCompat(pKey, 'https://api.openai.com/v1', pModel, system, req.question, maxTokens, token, 'openai', undefined, req.onDelta);
            case 'deepseek': {
                const baseUrl = providerBaseUrlForCall('deepseek');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'deepseek', undefined, req.onDelta);
            }
            case 'claude':
                return await anthropicCall(pKey, pModel, system, req.question, maxTokens, token, req.onDelta);
            case 'gemini':
                return await geminiCall(pKey, pModel, system, req.question, maxTokens, token, req.onDelta);
            case 'openrouter': {
                const cfg2 = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg2.get<string>('openrouter.baseUrl') ?? 'https://openrouter.ai/api/v1').replace(/\/$/, '');
                const fallbacks = tier === 'coding' ? CODING_FALLBACKS : OPENROUTER_FREE_FALLBACKS;
                let lastError: any = null;
                let hadAttempt = false;
                for (const tryModel of Array.from(new Set([pModel, ...fallbacks]))) {
                    const cp = evaluateProviderPolicy(provider, tier, tryModel);
                    if (!cp.allowed) { recordProviderPolicyBlock(provider, tier, tryModel, cp.reason ?? 'policy'); continue; }
                    if (hadAttempt) req.onReset?.();
                    hadAttempt = true;
                    try {
                        const r = await openaiCompat(pKey, baseUrl, tryModel, system, req.question, maxTokens, token, 'openrouter', undefined, req.onDelta);
                        if (tryModel !== pModel) recordFallbackEvent(provider, pModel, tryModel, 'model fallback');
                        return r;
                    } catch (e) { lastError = e; }
                }
                throw lastError ?? new Error('OpenRouter: all models failed');
            }
            case 'moonshot': {
                const baseUrl = providerBaseUrlForCall('moonshot');
                // kimi-k2.7+ requires temperature=1.0 or omitting it entirely; omit to avoid strict validation
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'moonshot', undefined, req.onDelta);
            }
            case 'kimiCode': {
                const baseUrl = providerBaseUrlForCall('kimiCode');
                // kimi-k2.7+ requires temperature=1.0 or omitting it entirely; omit to avoid strict validation
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'kimiCode', undefined, req.onDelta);
            }
            case 'alibaba': {
                const baseUrl = providerBaseUrlForCall('alibaba');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'alibaba', undefined, req.onDelta);
            }
            case 'tencent': {
                // Try OpenAI-compatible single-key first, fall back to native SecretId+SecretKey
                const tkCompat = await secrets.get('harmony.tencent.apiKey');
                if (tkCompat) {
                    const baseUrl = providerBaseUrlForCall('tencent');
                    return await openaiCompat(tkCompat, baseUrl, pModel, system, req.question, maxTokens, token, 'tencent', undefined, req.onDelta);
                }
                const tkSid = await secrets.get('harmony.tencent.secretId');
                const tkSkey = await secrets.get('harmony.tencent.secretKey');
                if (tkSid && tkSkey) {
                    const tnRes = await tencentNativeCall(tkSid, tkSkey, pModel, system, req.question, maxTokens, token);
                    if (tnRes.text) req.onDelta?.(tnRes.text);
                    return tnRes;
                }
                throw new Error(`No Tencent credentials found. Set harmony.tencent.apiKey for OpenAI-compatible or harmony.tencent.secretId + harmony.tencent.secretKey for native auth.`);
            }
            case 'zhipu': {
                const baseUrl = providerBaseUrlForCall('zhipu');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'zhipu', undefined, req.onDelta);
            }
            case 'zhipu-coding': {
                const baseUrl = providerBaseUrlForCall('zhipu-coding');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'zhipu-coding', undefined, req.onDelta);
            }
            case 'doubao': {
                const baseUrl = providerBaseUrlForCall('doubao');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'doubao', undefined, req.onDelta);
            }
            case 'doubao-coding':
            case 'doubao-rewards': {
                // Doubao Coding/Rewards reuse the standard Doubao Ark endpoint + key
                const baseUrl = providerBaseUrlForCall('doubao');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, provider, undefined, req.onDelta);
            }
            case 'byteplus': {
                const baseUrl = providerBaseUrlForCall('byteplus');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'byteplus', undefined, req.onDelta);
            }
            case 'byteplus-coding': {
                // ByteDance Coding Plan reuses the BytePlus ModelArk endpoint + key
                const baseUrl = providerBaseUrlForCall('byteplus');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'byteplus-coding', undefined, req.onDelta);
            }
            case 'stepfun': {
                const baseUrl = providerBaseUrlForCall('stepfun');
                return await openaiCompat(pKey, baseUrl, pModel, system, req.question, maxTokens, token, 'stepfun', undefined, req.onDelta);
            }
            default:
                throw new Error(`Unsupported provider: ${provider}`);
        }
    };
    
    try {
        result = await attemptCall(req.provider);
        recordHealth({ ts: Date.now(), provider: req.provider, tier, success: true, latencyMs: Date.now() - startedAt });
    } catch (firstError: any) {
        recordHealth({ ts: Date.now(), provider: req.provider, tier, success: false, latencyMs: Date.now() - startedAt });
        // Do not mask user-requested cancellation with provider fallbacks
        if (token.isCancellationRequested) throw firstError;
        // Try provider-level fallback: rank alternatives by health, try each
        const fallbackProviders = await rankProviders(secrets, tier, [req.provider]);
        let lastError = firstError;
        for (const fb of fallbackProviders) {
            // Skip if the original provider already tried this one (e.g. openrouter fallback)
            if (fb === req.provider) continue;
            if (token.isCancellationRequested) break;
            req.onReset?.();
            try {
                const fbModel = modelFor(fb, tier);
                result = await attemptCall(fb, fbModel);
                recordHealth({ ts: Date.now(), provider: fb, tier, success: true });
                recordFallbackEvent(req.provider, model, `${fb}/${fbModel}`, 'provider fallback');
                break;
            } catch (e: any) {
                recordHealth({ ts: Date.now(), provider: fb, tier, success: false });
                lastError = e;
            }
        }
        if (!result.text && lastError) throw lastError;
    }
    
    result.durationMs = Date.now() - startedAt;
    
    recordUsage({
        timestamp: new Date().toISOString(),
        provider: req.provider,
        tier: req.tier,
        model: result.model,
        promptTokens: result.usage?.promptTokens ?? 0,
        completionTokens: result.usage?.completionTokens ?? 0,
        cachedPromptTokens: result.usage?.cachedPromptTokens,
        durationMs: result.durationMs
    });
    return result;
}

function capitalize(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}

/** OpenAI-compatible /chat/completions endpoint (used by OpenAI + DeepSeek).
 *
 * Uses SSE streaming (stream:true) to avoid HTTP timeouts on long outputs
 * and detect thinking/reasoning token consumption. 300s timeout per Google AI Mode.
 */
async function openaiCompat(
    apiKey: string,
    baseUrl: string,
    model: string,
    system: string,
    question: string,
    maxTokens: number,
    token: vscode.CancellationToken,
    provider: ProviderId,
    temperature?: number,
    onDelta?: (deltaText: string) => void
): Promise<ConsultResponse> {
    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    // Dynamic timeout — scales with token budget (200ms/token, floor 300s)
    const timeoutMs = computeTimeout(maxTokens);
    const timeoutId = setTimeout(() => controller.abort(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
    try {
        const url = baseUrl.replace(/\/$/, '') + '/chat/completions';
        const body: any = {
            model,
            messages: [
                { role: 'system', content: system },
                { role: 'user', content: question }
            ],
            max_tokens: maxTokens,
            temperature: temperature ?? 0.3,
            stream: true
        };
        // Models that reject or penalize explicit sampling parameters (`temperature`):
        // - K3 / K3.1 / K3.2 models use reasoning_effort instead of temperature
        //   (per Moonshot K3.2 Flash docs, avoid 'max' by default on K3.2 Flash to prevent over-long CoT; use 'medium')
        // - OpenAI GPT-6 / o-series reasoning models reject temperature with HTTP 400
        // - GLM 5.4 and Qwen 4 reasoning models use reasoning_effort
        if (/kimi-k3\.2-flash/i.test(model)) {
            delete body.temperature;
            body.reasoning_effort = 'medium';
        } else if (/^(kimi-k3|k3)(\b|[-_.])/i.test(model)) {
            delete body.temperature;
            body.reasoning_effort = 'max';
        } else if (/^(gpt-6|o[134]\b|glm-5\.4|qwen4)/i.test(model) || /kimi-k2\.7/i.test(model)) {
            delete body.temperature;
        }
        // DeepSeek thinking mode exposes a documented effort control (low/high/max).
        // Model-gated: only the V4 thinking models accept reasoning_effort.
        if (provider === 'deepseek' && /^deepseek-(flash|v4-)/.test(model)) {
            body.reasoning_effort = vscode.workspace.getConfiguration('harmony').get<string>('deepseekReasoningEffort') || 'high';
        }
        // NOTE: KimiCode does NOT accept a context_window parameter — K3's context
        // (256k vs 1M) is unlocked by plan tier (Allegretto+), not a request field.
        const r = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
            body: JSON.stringify(body),
            signal: controller.signal as any
        });
        if (!r.ok) {
            const errText = await r.text();
            throw new Error(sanitizeHttpError(r.status, errText, providerDisplayName(provider)));
        }
        // Parse SSE stream incrementally when live streaming is active (with fallback for mock responses)
        let content = '';
        let usage: any = undefined;
        let reasoningChars = 0;
        const processSseLine = (line: string) => {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith('data:')) return;
            const data = trimmed.slice(5).trim();
            if (data === '[DONE]') return;
            try {
                const chunk = JSON.parse(data);
                const delta = chunk?.choices?.[0]?.delta?.content;
                if (typeof delta === 'string' && delta.length > 0) {
                    content += delta;
                    onDelta?.(delta);
                }
                if (chunk?.usage) usage = chunk.usage;
                const reasoning = chunk?.choices?.[0]?.delta?.reasoning_content;
                if (typeof reasoning === 'string') {
                    reasoningChars += reasoning.length;
                }
            } catch { /* skip malformed SSE chunks */ }
        };

        if (onDelta && r.body && typeof (r.body as any).getReader === 'function') {
            const reader = (r.body as any).getReader();
            const decoder = new TextDecoder();
            const lineState = { buffer: '' };
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                const decoded = decoder.decode(value, { stream: true });
                for (const line of parseSseLinesIncremental(lineState, decoded, false)) {
                    processSseLine(line);
                }
            }
            const tailDecoded = decoder.decode();
            for (const line of parseSseLinesIncremental(lineState, tailDecoded, true)) {
                processSseLine(line);
            }
        } else {
            const rawStream = await r.text();
            for (const line of rawStream.split('\n')) {
                processSseLine(line);
            }
        }
        if (reasoningChars > 0) {
            console.log(`[Harmony] ${provider} reasoning consumed: ${reasoningChars} chars`);
        }
        // DeepSeek cache header
        const cachedPromptTokens = parseInt(r.headers.get('x-ds-usage-cached-tokens') ?? '0', 10) || undefined;
        // Thinking-token detection: compare completion_tokens vs visible text
        if (usage?.completion_tokens && content.length > 0) {
            const estimatedVisible = content.length / 4;
            const ratio = estimatedVisible / usage.completion_tokens;
            if (ratio < 0.5) {
                console.log(`[Harmony] ⚠️ ${provider} thinking-token alert: ~${(ratio * 100).toFixed(0)}% of ${usage.completion_tokens} completion tokens visible (${content.length} chars). Consider raising max_tokens.`);
            }
        }
        return {
            provider,
            model,
            text: content,
            usage: usage ? { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens, cachedPromptTokens } : undefined
        };
    } finally {
        clearTimeout(timeoutId);
        sub.dispose();
    }
}

/** Anthropic /v1/messages endpoint.
 *
 * Extended thinking is DISABLED by default (harmony.claude.enableThinking = false).
 * When enabled it fires at a separate per-token rate on top of normal output tokens,
 * which is what causes $10–20 charges on a single Opus call.
 * Enable via setting + budget cap; the caller must show a cost warning before enabling.
 */
async function anthropicCall(
    apiKey: string,
    model: string,
    system: string,
    question: string,
    maxTokens: number,
    token: vscode.CancellationToken,
    onDelta?: (deltaText: string) => void
): Promise<ConsultResponse> {
    const cfg = vscode.workspace.getConfiguration('harmony');
    const thinkingEnabled = cfg.get<boolean>('claude.enableThinking') ?? false;
    const thinkingBudget = Math.max(1000, Math.min(32000, cfg.get<number>('claude.thinkingBudgetTokens') ?? 4000));

    // Thinking config is model-specific (Anthropic Claude Platform Docs Dec 2026):
    //   - Always-on adaptive (Fable 5.x, Mythos 5.x, Opus 5.5/5.6, Sonnet 5.5/5.6):
    //     `{type:'disabled'}` and `budget_tokens` both return HTTP 400 — omit `thinking`
    //     so the model uses its native adaptive thinking (or pass `{type:'adaptive'}` if explicitly enabled on 5.0).
    //   - Claude 5.0 (Opus 5 / Sonnet 5) & Haiku 5.5: adaptive thinking (`budget_tokens` rejected with 400).
    //     Haiku 5.5 and 5.0 accept `{type:'adaptive'}` when enabled, or omit when disabled.
    //   - Haiku 4.5 + legacy Claude 3.7/4.x: extended thinking via `budget_tokens`, or explicit disabled.
    const modelLower = model.toLowerCase();
    const isAlwaysOnAdaptive =
        modelLower.includes('fable-5') ||
        modelLower.includes('mythos-5') ||
        modelLower.includes('opus-5-5') ||
        modelLower.includes('opus-5.5') ||
        modelLower.includes('opus-5-6') ||
        modelLower.includes('opus-5.6') ||
        modelLower.includes('sonnet-5-5') ||
        modelLower.includes('sonnet-5.5') ||
        modelLower.includes('sonnet-5-6') ||
        modelLower.includes('sonnet-5.6');
    const isAdaptiveCapableNoBudget =
        isAlwaysOnAdaptive ||
        modelLower.includes('opus-5') ||
        modelLower.includes('sonnet-5') ||
        modelLower.includes('haiku-5-5') ||
        modelLower.includes('haiku-5.5');
    const usesBudgetThinking = !isAdaptiveCapableNoBudget; // Haiku 4.5 + legacy models

    let thinkingParam: { type: string; budget_tokens?: number } | undefined;
    if (isAlwaysOnAdaptive) {
        thinkingParam = undefined; // always-on adaptive — `{type:'disabled'}` returns HTTP 400
    } else if (isAdaptiveCapableNoBudget) {
        thinkingParam = thinkingEnabled ? { type: 'adaptive' } : undefined;
    } else {
        thinkingParam = thinkingEnabled
            ? { type: 'enabled', budget_tokens: thinkingBudget }
            : { type: 'disabled' };
    }

    // budget_tokens only applies to the extended-thinking (Haiku/legacy) branch.
    const effectiveMaxTokens = (thinkingEnabled && usesBudgetThinking)
        ? Math.max(maxTokens, thinkingBudget + 1024)
        : maxTokens;

    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    const timeoutId = setTimeout(() => controller.abort(new Error(`Claude request timed out after ${Math.round(computeTimeout(effectiveMaxTokens) / 1000)}s`)), computeTimeout(effectiveMaxTokens));
    try {
        // Claude requires system to be non-empty; omit the field entirely if empty
        const claudeSystem = system?.trim() ? system : undefined;
        const body: any = {
            model,
            max_tokens: effectiveMaxTokens,
            messages: [{ role: 'user', content: question }]
        };
        if (thinkingParam !== undefined) {
            body.thinking = thinkingParam;
        }
        if (claudeSystem !== undefined) {
            body.system = claudeSystem;
        }
        if (onDelta) {
            body.stream = true;
        }
        const r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify(body),
            signal: controller.signal as any
        });
        if (!r.ok) {
            const errText = await r.text();
            throw new Error(sanitizeHttpError(r.status, errText, 'Claude'));
        }
        if (onDelta && r.body && typeof (r.body as any).getReader === 'function') {
            const reader = (r.body as any).getReader();
            const decoder = new TextDecoder();
            const lineState = { buffer: '' };
            let content = '';
            let promptTokens = 0;
            let completionTokens = 0;
            const processClaudeLine = (line: string) => {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) return;
                const data = trimmed.slice(5).trim();
                if (!data || data === '[DONE]') return;
                try {
                    const ev = JSON.parse(data);
                    if (ev?.type === 'content_block_delta' && ev?.delta?.type === 'text_delta' && typeof ev.delta.text === 'string') {
                        content += ev.delta.text;
                        onDelta(ev.delta.text);
                    } else if (ev?.type === 'message_start' && ev?.message?.usage) {
                        const u = ev.message.usage;
                        promptTokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
                        completionTokens = u.output_tokens ?? completionTokens;
                    } else if (ev?.type === 'message_delta' && ev?.usage?.output_tokens !== undefined) {
                        completionTokens = ev.usage.output_tokens;
                    }
                } catch { /* skip malformed SSE frame */ }
            };
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                for (const line of parseSseLinesIncremental(lineState, decoder.decode(value, { stream: true }), false)) {
                    processClaudeLine(line);
                }
            }
            for (const line of parseSseLinesIncremental(lineState, decoder.decode(), true)) {
                processClaudeLine(line);
            }
            return {
                provider: 'claude',
                model,
                text: content,
                usage: (promptTokens || completionTokens) ? { promptTokens, completionTokens } : undefined
            };
        }
        const text = await r.text();
        const json = JSON.parse(text);
        // Content may include thinking blocks; extract only text blocks for the response.
        const content = Array.isArray(json?.content)
            ? json.content
                .filter((p: any) => p?.type === 'text' && typeof p?.text === 'string')
                .map((p: any) => p.text as string)
                .join('\n')
            : '';
        const usage = json?.usage;
        // cache_read/cache_creation tokens included in input_tokens; output includes thinking tokens.
        return {
            provider: 'claude',
            model,
            text: content,
            usage: usage ? {
                promptTokens: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
                completionTokens: usage.output_tokens ?? 0
            } : undefined
        };
    } finally {
        clearTimeout(timeoutId);
        sub.dispose();
    }
}

/** Google Generative Language API (Gemini). */
async function geminiCall(
    apiKey: string,
    model: string,
    system: string,
    question: string,
    maxTokens: number,
    token: vscode.CancellationToken,
    onDelta?: (deltaText: string) => void
): Promise<ConsultResponse> {
    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    const baseTimeoutMs = computeTimeout(maxTokens);
    const isFrontierGemini4 = /(^|[-_.])(argon|carbon|neon)($|[-_.])/i.test(model);
    const ttfbMs = Math.max(baseTimeoutMs, isFrontierGemini4 ? 240_000 : 180_000);
    const outerTimeoutMs = Math.max(ttfbMs + 120_000, 300_000);
    const timeoutId = setTimeout(
        () => controller.abort(new Error(`Gemini request timed out after ${Math.round(outerTimeoutMs / 1000)}s`)),
        outerTimeoutMs
    );
    const proxyOpts = getVscodeHttpProxyOptions();
    try {
        const useSse = Boolean(onDelta);
        const rpcMethod = useSse ? 'streamGenerateContent' : 'generateContent';
        let reqInfo = await resolveGeminiGenerateContentRequestAsync(model, apiKey, rpcMethod, useSse);
        const body = {
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: question }] }],
            // Gemini: no sampling params — deprecated by Google.
            generationConfig: { maxOutputTokens: maxTokens }
        };
        const serializedBody = JSON.stringify(body);
        const runGeminiFetch = (url: string, headers: Record<string, string>) =>
            vpnResilientFetch(url, {
                method: 'POST',
                headers,
                body: serializedBody,
                signal: controller.signal,
                label: `Gemini (${model})`,
                ttfbTimeoutMs: ttfbMs,
                ...proxyOpts,
                onGuardEvent: (reason) => {
                    try { recordRouteGuardEvent('gemini', isFrontierGemini4 ? 'heavy' : 'native', model, reason); } catch { /* best-effort */ }
                },
            });
        let r = await runGeminiFetch(reqInfo.url, reqInfo.headers);
        if (r.status === 401 && reqInfo.backend === 'vertex' && reqInfo.vertexAuth?.cacheKey) {
            try { await r.body?.cancel(); } catch { /* ignore */ }
            invalidateVertexTokenCache(reqInfo.vertexAuth.cacheKey);
            try {
                recordRouteGuardEvent('gemini', isFrontierGemini4 ? 'heavy' : 'native', model, `Gemini (${model}) Vertex OAuth token expired (HTTP 401); refreshing token automatically`);
            } catch { /* best-effort */ }
            reqInfo = await resolveGeminiGenerateContentRequestAsync(model, apiKey, rpcMethod, useSse, { bypassVertexCache: true });
            r = await runGeminiFetch(reqInfo.url, reqInfo.headers);
        }
        if (!r.ok) {
            const errText = await r.text();
            if (reqInfo.backend === 'vertex') {
                throw new Error(enrichVertexHttpError(r.status, errText, model, reqInfo.vertexAuth));
            }
            throw new Error(sanitizeHttpError(r.status, errText, 'Gemini'));
        }
        if (useSse && onDelta) {
            let content = '';
            let usage: any = undefined;
            const processGeminiSseLine = (line: string) => {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) return;
                const data = trimmed.slice(5).trim();
                if (!data || data === '[DONE]') return;
                try {
                    const frame = JSON.parse(data);
                    const parts = frame?.candidates?.[0]?.content?.parts ?? [];
                    for (const p of parts) {
                        if (p?.thought === true) continue;
                        if (typeof p?.text === 'string' && p.text.length > 0) {
                            content += p.text;
                            onDelta(p.text);
                        }
                    }
                    if (frame?.usageMetadata) usage = frame.usageMetadata;
                } catch { /* skip malformed SSE frame */ }
            };
            if (r.body && typeof (r.body as any).getReader === 'function') {
                const reader = (r.body as any).getReader();
                const decoder = new TextDecoder();
                const lineState = { buffer: '' };
                const cfgIdleSec = vscode.workspace.getConfiguration('harmony').get<number>('streamIdleTimeoutSec');
                const baseIdleSec = (typeof cfgIdleSec === 'number' && Number.isFinite(cfgIdleSec) && cfgIdleSec >= 30)
                    ? Math.min(cfgIdleSec, 900)
                    : 120;
                const sseIdleMs = (baseIdleSec <= 120 && isFrontierGemini4) ? 240_000 : baseIdleSec * 1000;
                let streamDone = false;
                try {
                    while (true) {
                        const readPromise: Promise<{ value?: Uint8Array; done: boolean }> = reader.read();
                        readPromise.catch(() => {});
                        let idleTimer: ReturnType<typeof setTimeout> | undefined;
                        const idleGuard = new Promise<never>((_, reject) => {
                            idleTimer = setTimeout(() => {
                                controller.abort();
                                reject(new Error(`Gemini (${model}) stream idle timeout after ${Math.round(sseIdleMs / 1000)}s without data — connection stalled`));
                            }, sseIdleMs);
                        });
                        const { value, done } = await Promise.race([readPromise, idleGuard]).finally(() => {
                            if (idleTimer) clearTimeout(idleTimer);
                        });
                        if (done) {
                            streamDone = true;
                            break;
                        }
                        for (const line of parseSseLinesIncremental(lineState, decoder.decode(value, { stream: true }), false)) {
                            processGeminiSseLine(line);
                        }
                    }
                    for (const line of parseSseLinesIncremental(lineState, decoder.decode(), true)) {
                        processGeminiSseLine(line);
                    }
                } finally {
                    if (!streamDone) {
                        try { void Promise.resolve(reader.cancel()).catch(() => {}); } catch { /* ignore */ }
                    }
                    try { reader.releaseLock(); } catch { /* ignore */ }
                }
            } else {
                const rawSse = await r.text();
                for (const line of rawSse.split('\n')) {
                    processGeminiSseLine(line);
                }
            }
            return {
                provider: 'gemini',
                model,
                text: content,
                usage: usage ? { promptTokens: usage.promptTokenCount, completionTokens: usage.candidatesTokenCount } : undefined
            };
        }
        const text = await r.text();
        const json = JSON.parse(text);
        const parts = json?.candidates?.[0]?.content?.parts ?? [];
        const content = parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('\n');
        const usage = json?.usageMetadata;
        // Thinking-token detection for Gemini
        if (usage?.candidatesTokenCount && content.length > 0) {
            const estimatedVisible = content.length / 4;
            const ratio = estimatedVisible / usage.candidatesTokenCount;
            if (ratio < 0.5) {
                console.log(`[Harmony] ⚠️ gemini thinking-token alert: ~${(ratio * 100).toFixed(0)}% of ${usage.candidatesTokenCount} output tokens visible (${content.length} chars).`);
            }
        }
        return {
            provider: 'gemini',
            model,
            text: content,
            usage: usage ? { promptTokens: usage.promptTokenCount, completionTokens: usage.candidatesTokenCount } : undefined
        };
    } finally {
        clearTimeout(timeoutId);
        sub.dispose();
    }
}

function isPremiumModelName(model: string): boolean {
    return /(^|[-_.])pro($|[-_.])|(^|[-_.])opus($|[-_.])|(^|[-_.])o4($|[-_.])|(^|[-_.])astra($|[-_.])|(^|[-_.])fable($|[-_.])|(^|[-_.])argon($|[-_.])|(^|[-_.])carbon($|[-_.])|(^|[-_.])neon($|[-_.])/i.test(model);
}

export async function confirmPremiumModel(provider: ProviderId, tier: Tier, model: string, purpose = 'helper model call'): Promise<boolean> {
    const guarded = tier === 'heavy' || tier === 'premium' || isPremiumModelName(model);
    if (!guarded) return true;
    const cfg = vscode.workspace.getConfiguration('harmony');
    
    // Legacy migration check
    let mode = cfg.get<string>('bigGunsMode');
    if (!mode) {
        mode = cfg.get<boolean>('bigGunsAutoApprove') ? 'all' : 'off';
    }

    if (mode === 'all') return true;
    if (mode === 'deepseek-only' && provider === 'deepseek') return true;

    const kind = tier === 'premium' ? 'the premium tier (very expensive)' : tier === 'heavy' ? 'the heavy tier' : 'a premium model';
    const choice = await vscode.window.showWarningMessage(
        `Harmony wants to call ${kind} for ${purpose} on ${provider} (${model}, tier: ${tier}). This may cost more — please check your provider's current pricing, as rates change. Allow?`,
        { modal: false },
        'Allow once', 'Always allow this provider', 'Deny'
    );
    if (choice === 'Always allow this provider') {
        const newMode = (mode === 'off' && provider === 'deepseek') ? 'deepseek-only' : 'all';
        await cfg.update('bigGunsMode', newMode, true);
        return true;
    }
    return choice === 'Allow once';
}

/** Confirm cost guard for heavy or premium helper models when bigGunsMode is OFF. */
export async function confirmHeavyTier(provider: ProviderId, tier: Tier): Promise<boolean> {
    return confirmPremiumModel(provider, tier, modelFor(provider, tier));
}

/**
 * Live-discover models available on the user's API key for a given provider.
 * Returns an array of model id strings. Throws on missing key / HTTP error.
 *
 * Endpoints used:
 *   - openai/deepseek: GET /v1/models  (OpenAI-compatible)
 *   - claude:          GET /v1/models  (Anthropic)
 *   - gemini:          GET /v1beta/models?key=...
 */
export async function discoverModels(
    secrets: vscode.SecretStorage,
    provider: ProviderId,
    token: vscode.CancellationToken
): Promise<string[]> {
    const apiKey = await resolveProviderKey(secrets, provider);
    if (!apiKey) throw new Error(`No API key for ${provider}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const sub = token.onCancellationRequested(() => controller.abort());
    try {
        let url: string;
        const headers: Record<string, string> = {};
        switch (provider) {
            case 'openai':
                url = 'https://api.openai.com/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            case 'deepseek': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('deepseekBaseUrl') ?? 'https://api.deepseek.com/v1').replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'claude':
                url = 'https://api.anthropic.com/v1/models';
                headers['x-api-key'] = apiKey;
                headers['anthropic-version'] = '2023-06-01';
                break;
            case 'gemini': {
                const reqInfo = await resolveGeminiGenerateContentRequestAsync('gemini-3.8-flash', apiKey, 'generateContent', false);
                if (reqInfo.backend === 'ai-studio') {
                    url = 'https://generativelanguage.googleapis.com/v1beta/models';
                    Object.assign(headers, reqInfo.headers);
                    break;
                }
                // Vertex AI / custom endpoints may not expose a /v1beta/models list
                // with an Express API key; try the endpoint first and fall back to the
                // curated Gemini model catalog (including Argon, Carbon, and Hydrogen).
                try {
                    const keyQueryMatch = reqInfo.url.match(/[?&](key=[^&#]+)/);
                    const modelsBase = reqInfo.url.replace(/\/models\/[^/:?]+:generateContent.*$/, '/models');
                    const modelsUrl = keyQueryMatch ? `${modelsBase}?${keyQueryMatch[1]}` : modelsBase;
                    const rGem = await fetch(modelsUrl, {
                        method: 'GET',
                        headers: reqInfo.headers,
                        signal: controller.signal as any
                    });
                    if (rGem.ok) {
                        const jsonGem = JSON.parse(await rGem.text());
                        const itemsGem: any[] = jsonGem?.data ?? jsonGem?.models ?? [];
                        const parsedIds = Array.from(new Set(itemsGem.map((m: any) => {
                            const raw = m?.id ?? m?.name ?? '';
                            return typeof raw === 'string' ? raw.replace(/^models\//, '').replace(/^publishers\/google\/models\//, '') : '';
                        }).filter(Boolean))).sort();
                        if (parsedIds.length > 0) return parsedIds;
                    }
                } catch { /* fall through to curated Gemini list */ }
                return [
                    'gemini-helium',
                    'gemini-4-carbon',
                    'gemini-4-neon',
                    'gemini-4-hydrogen',
                    'gemini-3.8-flash',
                    'gemini-3.7-flash',
                    'gemini-3.6-flash',
                    'gemini-3.5-flash',
                    'gemini-3.1-flash-lite',
                    'gemini-3.1-pro-preview',
                    'gemini-4-argon'
                ];
            }
            case 'openrouter': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('openrouter.baseUrl') ?? 'https://openrouter.ai/api/v1').replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'moonshot': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('moonshot.baseUrl') ?? 'https://api.moonshot.ai/v1').replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'kimiCode': {
                // kimiCode uses the same Moonshot.cn endpoint — `/models` may not be
                // supported with all key types.  Gracefully fall back to a curated list.
                try {
                    const cfg = vscode.workspace.getConfiguration('harmony');
                    const baseUrl = (cfg.get<string>('kimiCode.baseUrl') ?? KIMICODE_DEFAULT_BASE_URL).replace(/\/$/, '');
                    const r2 = await fetch(`${baseUrl}/models`, {
                        method: 'GET',
                        headers: { 'Authorization': `Bearer ${apiKey}` },
                        signal: controller.signal as any
                    });
                    if (r2.ok) {
                        const json2 = JSON.parse(await r2.text());
                        const items2: any[] = json2?.data ?? json2?.models ?? [];
                        return Array.from(new Set(items2.map((m: any) => {
                            const raw = m?.id ?? m?.name ?? '';
                            return typeof raw === 'string' ? raw.replace(/^models\//, '') : '';
                        }).filter(Boolean))).sort();
                    }
                } catch { /* fall through to curated list */ }
                // Return curated list of known kimiCode models
                return [
                    'k3',
                    'kimi-for-coding',
                    'kimi-for-coding-highspeed'
                ];
            }
            case 'alibaba': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('alibaba.baseUrl') ?? 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1').replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'tencent': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('tencent.baseUrl') ?? 'https://api.hunyuan.cloud.tencent.com/v1').replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'zhipu': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('zhipu.baseUrl') ?? ZHIPU_DEFAULT_BASE_URL).replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'zhipu-coding': {
                url = `${ZHIPU_CODING_BASE_URL}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'doubao':
            case 'doubao-coding':
            case 'doubao-rewards': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('bytedance.baseUrl') ?? 'https://ark.cn-beijing.volces.com/api/v3').replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'byteplus':
            case 'byteplus-coding': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const baseUrl = (cfg.get<string>('byteplus.baseUrl') ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
            case 'stepfun': {
                const cfg = vscode.workspace.getConfiguration('harmony');
                const stepProfile = cfg.get<string>('stepfun.endpointProfile') ?? 'international';
                const baseUrl = stepProfile === 'mainland'
                    ? (cfg.get<string>('stepfun.baseUrl') ?? STEPFUN_MAINLAND_BASE_URL).replace(/\/$/, '')
                    : (cfg.get<string>('stepfun.baseUrl') ?? STEPFUN_INTERNATIONAL_BASE_URL).replace(/\/$/, '');
                url = `${baseUrl}/models`;
                headers['Authorization'] = `Bearer ${apiKey}`;
                break;
            }
        }
        const r = await fetch(url, { method: 'GET', headers, signal: controller.signal as any });
        const text = await r.text();
        if (!r.ok) throw new Error(`${provider} HTTP ${r.status}: ${text.slice(0, 600)}`);
        let json: any;
        try { json = JSON.parse(text); }
        catch { throw new Error(`${provider} returned non-JSON response: ${text.slice(0, 200)}`); }
        // OpenAI/DeepSeek/Claude all wrap as { data: [{id|name}, ...] }; Gemini as { models: [{name}, ...] }
        const items: any[] = json?.data ?? json?.models ?? [];
        const ids = items.map((m: any) => {
            if (typeof m === 'string') return m;
            const raw = m?.id ?? m?.name ?? '';
            // Gemini returns "models/gemini-3-pro" \u2014 strip the prefix.
            return typeof raw === 'string' ? raw.replace(/^models\//, '') : '';
        }).filter(Boolean);
        return Array.from(new Set(ids)).sort();
    } finally {
        clearTimeout(timer);
        sub.dispose();
    }
}

// ── Tencent Cloud API v3 Native Auth (HMAC-SHA256) ──

export const TENCENT_NATIVE_HOST = 'hunyuan.tencentcloudapi.com';
export const TENCENT_NATIVE_SERVICE = 'hunyuan';
export const TENCENT_NATIVE_REGION = 'ap-guangzhou';
export const TENCENT_NATIVE_VERSION = '2023-09-01';

export function sha256Hex(data: string): string {
    return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

export function hmacSha256(key: Buffer | string, data: string): Buffer {
    return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export function tencentSignV3(secretId: string, secretKey: string, payload: string, timestamp: number): { authorization: string; headers: Record<string, string> } {
    const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
    const algorithm = 'TC3-HMAC-SHA256';

    // Step 1: Canonical Request
    const httpRequestMethod = 'POST';
    const canonicalUri = '/';
    const canonicalQueryString = '';
    const canonicalHeaders = `content-type:application/json\nhost:${TENCENT_NATIVE_HOST}\n`;
    const signedHeaders = 'content-type;host';
    const hashedRequestPayload = sha256Hex(payload);
    const canonicalRequest = [
        httpRequestMethod,
        canonicalUri,
        canonicalQueryString,
        canonicalHeaders,
        signedHeaders,
        hashedRequestPayload
    ].join('\n');

    // Step 2: String to Sign
    const credentialScope = `${date}/${TENCENT_NATIVE_SERVICE}/tc3_request`;
    const hashedCanonicalRequest = sha256Hex(canonicalRequest);
    const stringToSign = [
        algorithm,
        String(timestamp),
        credentialScope,
        hashedCanonicalRequest
    ].join('\n');

    // Step 3: Signature
    const secretDate = hmacSha256(`TC3${secretKey}`, date);
    const secretService = hmacSha256(secretDate, TENCENT_NATIVE_SERVICE);
    const secretSigning = hmacSha256(secretService, 'tc3_request');
    const signature = hmacSha256(secretSigning, stringToSign).toString('hex');

    // Step 4: Authorization header
    const authorization = `${algorithm} Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    return {
        authorization,
        headers: {
            'Authorization': authorization,
            'Content-Type': 'application/json',
            'Host': TENCENT_NATIVE_HOST,
            'X-TC-Action': 'ChatCompletions',
            'X-TC-Version': TENCENT_NATIVE_VERSION,
            'X-TC-Region': TENCENT_NATIVE_REGION,
            'X-TC-Timestamp': String(timestamp)
        }
    };
}

/**
 * Call Tencent Hunyuan via native Cloud API v3 (SecretId + SecretKey HMAC signing).
 * Endpoint: POST https://hunyuan.tencentcloudapi.com/
 * This is the non-OpenAI-compatible path for mainland/international Tencent accounts.
 */
async function tencentNativeCall(
    secretId: string,
    secretKey: string,
    model: string,
    system: string,
    question: string,
    maxTokens: number,
    token: vscode.CancellationToken
): Promise<ConsultResponse> {
    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    const timeoutMs = computeTimeout(maxTokens);
    const timeoutId = setTimeout(() => controller.abort(new Error(`Tencent native request timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
    try {
        const payload = JSON.stringify({
            Model: model,
            Messages: [
                { Role: 'system', Content: system },
                { Role: 'user', Content: question }
            ],
            Stream: true
        });
        const timestamp = Math.floor(Date.now() / 1000);
        const { headers } = tencentSignV3(secretId, secretKey, payload, timestamp);

        const url = `https://${TENCENT_NATIVE_HOST}/`;
        const r = await fetch(url, {
            method: 'POST',
            headers,
            body: payload,
            signal: controller.signal as any
        });
        if (!r.ok) {
            const errText = await r.text();
            throw new Error(sanitizeHttpError(r.status, errText, 'Tencent / Hunyuan'));
        }
        // Parse SSE stream (Tencent native also uses SSE)
        const rawStream = await r.text();
        const lines = rawStream.split('\n');
        let content = '';
        let usage: any = undefined;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith('data:')) continue;
            const data = trimmed.slice(5).trim();
            if (data === '[DONE]') continue;
            try {
                const chunk = JSON.parse(data);
                // Tencent native response format: Choices[0].Delta.Content
                const delta = chunk?.Response?.Choices?.[0]?.Delta?.Content
                    ?? chunk?.Choices?.[0]?.Delta?.Content
                    ?? chunk?.choices?.[0]?.delta?.content;
                if (typeof delta === 'string') content += delta;
                // Try native usage format first, then OpenAI-compatible
                const u = chunk?.Response?.Usage ?? chunk?.Usage ?? chunk?.usage;
                if (u) usage = u;
            } catch { /* skip malformed SSE chunks */ }
        }
        return {
            provider: 'tencent',
            model,
            text: content,
            usage: usage ? {
                promptTokens: usage.PromptTokens ?? usage.prompt_tokens ?? usage.InputTokens ?? 0,
                completionTokens: usage.CompletionTokens ?? usage.completion_tokens ?? usage.OutputTokens ?? 0
            } : undefined
        };
    } finally {
        clearTimeout(timeoutId);
        sub.dispose();
    }
}

/**
 * Get the Tencent auth method to use based on available credentials.
 * Returns 'openai-compat' for single API key, 'native' for SecretId+SecretKey, or 'none'.
 */
async function tencentAuthMethod(secrets: vscode.SecretStorage): Promise<'openai-compat' | 'native' | 'none'> {
    const apiKey = await secrets.get('harmony.tencent.apiKey');
    if (apiKey) return 'openai-compat';
    const secretId = await secrets.get('harmony.tencent.secretId');
    const secretKey = await secrets.get('harmony.tencent.secretKey');
    if (secretId && secretKey) return 'native';
    return 'none';
}
