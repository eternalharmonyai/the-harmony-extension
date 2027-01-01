#!/usr/bin/env node
/**
 * check:web-search — behavioral & security gate for DeepSeek Search API (2026-12-25)
 * and Gemini 4 Argon dropdown visibility.
 *
 * Verifies:
 *  1. Text search supports queries >128 chars up to 10,000 Unicode chars (and clamps >10,000).
 *  2. Freshness ('week') appends native `after:YYYY-MM-DD` for text search without polluting image search.
 *  3. `text_to_image` sends `type: "text_to_image"`, parses `image` links + interleaved `content[]` segments,
 *     and rejects `image_url`/`image_path` on `text_to_image` (DeepSeek HTTP 400 prevention).
 *  4. `image_to_image` works with `image_url` + `image_region` AND with workspace `image_path` (standard base64,
 *     no `data:` prefix), with optional `query` omitted.
 *  5. Security negative controls:
 *     - `image_path` outside workspace (`../...`) is blocked before any network call.
 *     - `image_path` pointing to `.env` or non-image text is blocked before any network call.
 *     - `image_url` with embedded `user:pass@` credentials is blocked before any network call.
 *     - Invalid `image_region` (`x_max <= x_min`) is blocked cleanly.
 *  6. Cache key isolation: `depth: "basic"` vs `depth: "advanced"` do NOT collide in cache.
 *  7. `gemini-4-argon` remains featured (`featured !== false`) in `providerModels.ts` for Vertex AI & existing projects.
 */

const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'vscode') {
        return { workspace: { getConfiguration: () => ({ get: () => undefined }) } };
    }
    return origLoad.apply(this, arguments);
};

const root = path.resolve(__dirname, '..');
const { runSearch, resetSearchStateForTests } = require(path.join(root, 'out', 'webSearchCore.js'));
const { getProviderModels } = require(path.join(root, 'out', 'providerModels.js'));

// Minimal valid 1x1 transparent PNG (67 bytes)
const TINY_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
);
// Minimal valid GIF89a header + trailer (14 bytes) for file-replacement cache invalidation test
const TINY_GIF = Buffer.from('474946383961010001000000003b', 'hex');

let passed = 0;
let failed = 0;

async function check(name, fn) {
    try {
        await fn();
        passed += 1;
        console.log(`  PASS  ${name}`);
    } catch (err) {
        failed += 1;
        console.error(`  FAIL  ${name}: ${err && err.message ? err.message : String(err)}`);
    }
}

function makeMockHost(workspaceRoot, handler) {
    const captured = [];
    const host = {
        workspaceRoot,
        getConfig: (_k, dflt) => dflt,
        getSecret: async (k) => (k === 'harmony.deepseekApiKey' ? 'ds-test-key' : undefined),
        fetchImpl: async (url, init) => {
            const body = JSON.parse(String(init.body || '{}'));
            captured.push({ url: String(url), headers: init.headers, body });
            return handler(body, captured.length);
        },
    };
    return { host, captured };
}

function jsonResponse(status, payload) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => payload,
        text: async () => JSON.stringify(payload),
    };
}

async function main() {
    console.log('[check:web-search] verifying DeepSeek 12/25 Image Search, 10K query cap, security guards & Argon visibility');

    const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'harmony-web-search-gate-'));
    const outsideFile = path.join(os.tmpdir(), `outside-secret-${process.pid}.png`);
    fs.writeFileSync(outsideFile, TINY_PNG);
    fs.writeFileSync(path.join(tmpWs, 'sample.png'), TINY_PNG);
    fs.mkdirSync(path.join(tmpWs, '.harmony', 'private'), { recursive: true });
    fs.mkdirSync(path.join(tmpWs, '.harmony', 'screenshots'), { recursive: true });
    fs.writeFileSync(path.join(tmpWs, '.harmony', 'private', 'secret.png'), TINY_PNG);
    fs.writeFileSync(path.join(tmpWs, '.harmony', 'screenshots', 'ui.png'), TINY_PNG);
    fs.writeFileSync(path.join(tmpWs, '.env'), TINY_PNG);
    fs.writeFileSync(path.join(tmpWs, '.npmrc'), TINY_PNG);
    fs.writeFileSync(path.join(tmpWs, 'not-an-image.txt'), 'hello world not an image bytes');

    try {
        resetSearchStateForTests();
        await check('10,000-char query upgrade preserves >128 chars and clamps >10,000 chars', async () => {
            const longQuery = 'DeepSeek-V4.1-Flash-1214 '.repeat(20) + 'end-marker'; // ~510 chars (>128!)
            const { host, captured } = makeMockHost(tmpWs, async () => jsonResponse(200, {
                type: 'text',
                results: [{
                    rerank_score: 2.6,
                    title: 'Update Doc',
                    url: 'https://api-docs.deepseek.com/updates/',
                    snippet: 'short',
                    summary: 'long summary',
                    content: '',
                    site_name: 'DeepSeek Docs',
                    date: '2026-12-25T08:00:00+08:00',
                    authority: 4,
                }],
            }));
            const out = await runSearch(host, { query: longQuery, freshness: 'week' });
            assert.strictEqual(captured.length, 1);
            assert.ok(captured[0].body.query.includes('end-marker'), 'query was truncated at 128 chars');
            assert.match(captured[0].body.query, /\bafter:\d{4}-\d{2}-\d{2}$/, 'expected native after:YYYY-MM-DD operator');
            assert.strictEqual(out.citations[0].authority, 4);
            assert.strictEqual(out.citations[0].site_name, 'DeepSeek Docs');
            assert.strictEqual(out.citations[0].published_at, '2026-12-25T08:00:00+08:00');

            const over10k = 'あ'.repeat(10_250);
            const { host: host2, captured: cap2 } = makeMockHost(tmpWs, async () => jsonResponse(200, { type: 'text', results: [] }));
            await runSearch(host2, { query: over10k, engines: ['deepseek'] });
            assert.strictEqual(Array.from(cap2[0].body.query).length, 10_000);
        });

        await check('cache isolates basic vs advanced depth (no stale snippet returned for advanced)', async () => {
            let calls = 0;
            const { host } = makeMockHost(tmpWs, async (body) => {
                calls += 1;
                return jsonResponse(200, {
                    type: 'text',
                    results: [{
                        title: 'Cache Test',
                        url: 'https://example.com/cache',
                        snippet: 'lead snippet',
                        summary: 'lead summary',
                        content: body.need_content ? 'FULL OPERATIVE CONTENT' : '',
                    }],
                });
            });
            const basic = await runSearch(host, { query: 'unique-cache-isolation-query', depth: 'basic', engines: ['deepseek'] });
            const adv = await runSearch(host, { query: 'unique-cache-isolation-query', depth: 'advanced', engines: ['deepseek'] });
            assert.strictEqual(calls, 2, 'advanced search must not hit basic cache entry');
            assert.strictEqual(basic.citations[0].evidence_tier, 'snippet');
            assert.strictEqual(adv.citations[0].evidence_tier, 'content');
            assert.strictEqual(adv.citations[0].verbatim, 'FULL OPERATIVE CONTENT');
        });

        await check('text_to_image parses image links + interleaved content[] segments and rejects image params', async () => {
            const { host, captured } = makeMockHost(tmpWs, async () => jsonResponse(200, {
                type: 'text_to_image',
                results: [{
                    image: {
                        originurl: 'https://img.example.com/poster.png',
                        image_alt: 'Release poster',
                        url: 'https://img-cdn.deepseek.com/temp/full-123',
                        thumbnail_url: 'https://img-cdn.deepseek.com/temp/thumb-123',
                    },
                    rerank_score: 2.3,
                    title: 'Poster Page',
                    url: 'https://example.com/posters/1',
                    snippet: 'short',
                    summary: 'summary',
                    content: [
                        { type: 'text', text: 'First paragraph.' },
                        { type: 'image', img_url: 'https://img.example.com/poster.png', img_alt: 'Release poster' },
                        { type: 'text', text: 'Second paragraph.' },
                    ],
                    authority: 3,
                }],
            }));
            const out = await runSearch(host, {
                query: 'DeepSeek release poster',
                search_type: 'text_to_image',
                depth: 'advanced',
                engines: ['ddg', 'deepseek'],
            });
            assert.strictEqual(captured.length, 1);
            assert.strictEqual(captured[0].body.type, 'text_to_image');
            assert.strictEqual(captured[0].body.image, undefined);
            assert.ok(out.enginesSkipped.some((s) => s.engine === 'ddg' && s.reason.includes('deepseek')));
            assert.strictEqual(out.citations.length, 1);
            assert.strictEqual(out.citations[0].evidence_tier, 'content');
            assert.ok(out.citations[0].verbatim.includes('First paragraph.'));
            assert.ok(out.citations[0].verbatim.includes('[image: Release poster](https://img.example.com/poster.png)'));
            assert.strictEqual(out.citations[0].image.url, 'https://img-cdn.deepseek.com/temp/full-123');

            // Passing image_url with text_to_image must be rejected locally (prevents HTTP 400)
            const { host: badHost, captured: badCap } = makeMockHost(tmpWs, async () => jsonResponse(200, { results: [] }));
            const badOut = await runSearch(badHost, {
                query: 'poster',
                search_type: 'text_to_image',
                image_url: 'https://example.com/a.png',
            });
            assert.strictEqual(badCap.length, 0, 'invalid text_to_image + image_url should fail before network');
            assert.strictEqual(badOut.citations.length, 0);
            assert.ok(badOut.enginesSkipped.some((s) => s.reason.includes('only accepted when search_type="image_to_image"')));
        });

        await check('image_to_image supports workspace image_path (base64 without data: prefix), crop region, and optional query', async () => {
            const { host, captured } = makeMockHost(tmpWs, async () => jsonResponse(200, {
                type: 'image_to_image',
                results: [{
                    image: {
                        originurl: 'https://img.example.com/match.png',
                        image_alt: 'Matched icon',
                        url: 'https://img-cdn.deepseek.com/temp/match-1',
                        thumbnail_url: 'https://img-cdn.deepseek.com/temp/match-thumb-1',
                    },
                    rerank_score: 2.8,
                    title: 'Icon Library',
                    url: 'https://example.com/icons',
                    snippet: 'Matched visual icon',
                    summary: 'Detailed summary of matched visual icon',
                    content: [],
                    authority: 2,
                }],
            }));
            const out = await runSearch(host, {
                search_type: 'image_to_image',
                image_path: 'sample.png',
                image_region: { x_min: 0.1, y_min: 0.2, x_max: 0.9, y_max: 0.8 },
            });
            assert.strictEqual(captured.length, 1);
            assert.strictEqual(captured[0].body.type, 'image_to_image');
            assert.strictEqual(captured[0].body.query, undefined, 'omitted query should not send empty string');
            assert.strictEqual(captured[0].body.ori_question, null);
            assert.strictEqual(captured[0].body.image.base64, TINY_PNG.toString('base64'));
            assert.ok(!captured[0].body.image.base64.startsWith('data:'), 'base64 must not contain data: prefix');
            assert.deepStrictEqual(captured[0].body.image.region, { x_min: 0.1, y_min: 0.2, x_max: 0.9, y_max: 0.8 });
            assert.strictEqual(out.query, '(image_to_image)');
            assert.strictEqual(out.citations.length, 1);

            // Safe Harmony screenshots folder is allowed
            const outShot = await runSearch(host, {
                search_type: 'image_to_image',
                image_path: '.harmony/screenshots/ui.png',
            });
            assert.strictEqual(outShot.citations.length, 1);
            assert.strictEqual(captured.length, 2);

            // Overwriting sample.png with different bytes/size invalidates cache and sends new base64
            fs.writeFileSync(path.join(tmpWs, 'sample.png'), TINY_GIF);
            await runSearch(host, {
                search_type: 'image_to_image',
                image_path: 'sample.png',
                image_region: { x_min: 0.1, y_min: 0.2, x_max: 0.9, y_max: 0.8 },
            });
            assert.strictEqual(captured.length, 3, 'modified image_path must not serve stale cached result');
            assert.strictEqual(captured[2].body.image.base64, TINY_GIF.toString('base64'));
        });

        await check('security negative controls block outside-workspace paths, dotfiles (.env/.npmrc/.harmony/private), non-images, credential URLs, bad crop regions, and empty text queries', async () => {
            const { host, captured } = makeMockHost(tmpWs, async () => jsonResponse(200, { results: [] }));

            const relOutside = path.relative(tmpWs, outsideFile);
            const rOutside = await runSearch(host, { search_type: 'image_to_image', image_path: relOutside });
            assert.strictEqual(rOutside.citations.length, 0);
            assert.ok(rOutside.enginesSkipped[0].reason.includes('inside the open workspace'));

            for (const blockedRel of ['.env', '.npmrc', '.harmony/private/secret.png']) {
                const rBlocked = await runSearch(host, { search_type: 'image_to_image', image_path: blockedRel });
                assert.strictEqual(rBlocked.citations.length, 0, `expected ${blockedRel} to be blocked`);
                assert.ok(rBlocked.enginesSkipped[0].reason.includes('protected path'), `unexpected reason for ${blockedRel}: ${rBlocked.enginesSkipped[0].reason}`);
            }

            if (process.platform === 'win32') {
                const rDriveRel = await runSearch(host, { search_type: 'image_to_image', image_path: 'C:sample.png' });
                assert.strictEqual(rDriveRel.citations.length, 0);
                assert.ok(rDriveRel.enginesSkipped[0].reason.includes('disallowed path characters'));
            }

            for (const mode of ['resolve', 'corroborate', 'federate']) {
                await assert.rejects(
                    () => runSearch(host, { query: '   ', mode, search_type: 'text' }),
                    /missing query/,
                    `expected empty query in mode=${mode} to throw missing query`
                );
            }

            const rTxt = await runSearch(host, { search_type: 'image_to_image', image_path: 'not-an-image.txt' });
            assert.strictEqual(rTxt.citations.length, 0);
            assert.ok(rTxt.enginesSkipped[0].reason.includes('valid PNG, JPEG, GIF, or WebP'));

            const rCredUrl = await runSearch(host, {
                search_type: 'image_to_image',
                image_url: 'https://admin:secret@example.com/private.png',
            });
            assert.strictEqual(rCredUrl.citations.length, 0);
            assert.ok(rCredUrl.enginesSkipped[0].reason.includes('credentials'));

            const rBadRegion = await runSearch(host, {
                search_type: 'image_to_image',
                image_url: 'https://example.com/ok.png',
                image_region: { x_min: 0.8, y_min: 0.1, x_max: 0.2, y_max: 0.9 },
            });
            assert.strictEqual(rBadRegion.citations.length, 0);
            assert.ok(rBadRegion.enginesSkipped[0].reason.includes('x_max > x_min'));

            assert.strictEqual(captured.length, 0, 'all negative-control requests must be blocked before network fetch');
        });

        await check('gemini-4-argon is visible (featured) in Gemini dropdown models alongside Carbon, Neon, and Helium', async () => {
            const geminiModels = getProviderModels('gemini').filter((m) => m.featured !== false);
            const ids = geminiModels.map((m) => m.id);
            for (const expected of ['gemini-helium', 'gemini-4-carbon', 'gemini-4-neon', 'gemini-4-argon']) {
                assert.ok(ids.includes(expected), `expected ${expected} in featured Gemini dropdown models, got: ${ids.join(', ')}`);
            }
        });
    } finally {
        try { fs.rmSync(tmpWs, { recursive: true, force: true }); } catch {}
        try { fs.rmSync(outsideFile, { force: true }); } catch {}
    }

    console.log(`\n[check:web-search] ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
}

main().catch((err) => {
    console.error('[check:web-search] fatal:', err);
    process.exit(1);
});
