#!/usr/bin/env node
'use strict';
/**
 * 1-Command Public Release Asset Uploader (`ehai` GitHub + `gitee` Gitee OpenAPI v5)
 *
 * Eliminates manual browser `.vsix` uploads while enforcing strict safety gates:
 *  - Defaults to `--dry-run` (safe readiness & SHA-256 receipt; uploads nothing unless `--publish` is passed).
 *  - Hard-blocks `origin` (`FORBIDDEN_REMOTES`) — only `ehai` and `gitee` are permitted.
 *  - Runs `scripts/check-repo.js --vsix <vsixPath>` BEFORE any network upload so an unverified `.vsix`
 *    can never be uploaded publicly.
 *  - Verifies remote tag `v<version>` already exists on target remote(s) before creating/updating a release
 *    (pair after `node scripts/publish-clean-release.js --push`).
 *  - Streams `.vsix` multipart uploads to Gitee OpenAPI v5 (`/api/v5/repos/{owner}/{repo}/releases/{id}/attach_files`)
 *    without buffering 67+ MB into V8 heap memory, using token from `GITEE_TOKEN`, `HARMONY_GITEE_TOKEN`,
 *    or `~/.harmony-hygiene/gitee-token.txt` (never hardcoded, never printed).
 *  - Publishes to GitHub (`ehai`) via `gh release create` / `gh release upload`.
 *  - Includes `--self-test` behavioral suite using an ephemeral loopback mock Gitee v5 HTTP server.
 *
 * Usage:
 *   node scripts/publish-release-assets.js                              # dry-run check + SHA-256 receipt
 *   node scripts/publish-release-assets.js --self-test                  # behavioral loopback self-test
 *   node scripts/publish-release-assets.js --remotes ehai,gitee --publish --clobber
 */

const assert = require('assert');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FORBIDDEN_REMOTES = new Set(['origin']);
const ALLOWED_RELEASE_REMOTES = new Set(['ehai', 'gitee']);
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SAFE_SLUG_RE = /^(?!\.+$)[A-Za-z0-9][A-Za-z0-9._-]*$/;

function stripUrlCredentials(u) {
  return String(u || '').trim().replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, '$1');
}

function normalizeGitUrl(u) {
  const stripped = stripUrlCredentials(u).replace(/\.git$/i, '').replace(/\/+$/, '');
  const httpsMatch = stripped.match(/^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)$/i);
  if (httpsMatch) {
    return `${httpsMatch[1].toLowerCase()}/${httpsMatch[2].toLowerCase()}/${httpsMatch[3].toLowerCase()}`;
  }
  const sshMatch = stripped.match(/^(?:[^@]+@)?([^:/]+):([^/]+)\/([^/]+)$/i);
  if (sshMatch) {
    return `${sshMatch[1].toLowerCase()}/${sshMatch[2].toLowerCase()}/${sshMatch[3].toLowerCase()}`;
  }
  return stripped.toLowerCase();
}

function redactSecrets(text, secrets) {
  let out = String(text || '');
  for (const s of secrets || []) {
    if (s && typeof s === 'string' && s.length >= 4) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  out = out.replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|gitee_pat_[A-Za-z0-9_]{8,})\b/g, '[REDACTED]');
  out = out.replace(/((?:access_token|private_token)\s*[=:]\s*["']?)([^\s"',}&]+)/gi, '$1[REDACTED]');
  return out;
}

function parseRemoteOwnerRepo(remoteUrl) {
  const cleaned = stripUrlCredentials(remoteUrl).replace(/\.git$/i, '').replace(/\/+$/, '');
  // Supports https://host/owner/repo and git@host:owner/repo
  const httpsMatch = cleaned.match(/^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)$/i);
  if (httpsMatch) {
    const [, host, owner, repo] = httpsMatch;
    if (SAFE_SLUG_RE.test(host) && SAFE_SLUG_RE.test(owner) && SAFE_SLUG_RE.test(repo)) {
      return { host: host.toLowerCase(), owner, repo };
    }
  }
  const sshMatch = cleaned.match(/^[^@]+@([^:]+):([^/]+)\/([^/]+)$/i);
  if (sshMatch) {
    const [, host, owner, repo] = sshMatch;
    if (SAFE_SLUG_RE.test(host) && SAFE_SLUG_RE.test(owner) && SAFE_SLUG_RE.test(repo)) {
      return { host: host.toLowerCase(), owner, repo };
    }
  }
  throw new Error(`Cannot parse owner/repo from remote URL "${stripUrlCredentials(remoteUrl)}"`);
}

function resolveWorkspaceContainedPath(rootDir, candidatePath, label) {
  const abs = path.resolve(rootDir, candidatePath);
  const rel = path.relative(rootDir, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`${label} must reside inside the workspace root (${rootDir}).`);
  }
  return abs;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex').toUpperCase();
}

function resolveGiteeToken() {
  const fromEnv = String(process.env.GITEE_TOKEN || process.env.HARMONY_GITEE_TOKEN || '').trim();
  if (fromEnv) return { token: fromEnv, source: 'env' };
  try {
    const home = os.homedir();
    if (home) {
      const tokenFile = path.join(home, '.harmony-hygiene', 'gitee-token.txt');
      if (fs.existsSync(tokenFile)) {
        const raw = fs.readFileSync(tokenFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
        if (raw) return { token: raw, source: '~/.harmony-hygiene/gitee-token.txt' };
      }
    }
  } catch { /* ignore */ }
  return { token: '', source: 'missing' };
}

function isAlreadyBilingualMarkdown(text) {
  const hasAsciiH1 = /^#\s+[A-Za-z0-9]/m.test(text);
  const hasCjkH1 = /^#\s+.*[\u4e00-\u9fff]/m.test(text);
  return hasAsciiH1 && hasCjkH1;
}

function buildReleaseNotesBody({ rootDir, version, vsixName, vsixBytes, vsixSha256, explicitNotesFile }) {
  const sections = [];
  let notesSource = 'synthesized';

  if (explicitNotesFile) {
    const abs = resolveWorkspaceContainedPath(rootDir, explicitNotesFile, '--notes-file');
    if (!fs.existsSync(abs)) {
      throw new Error(`Explicit --notes-file not found: ${abs}`);
    }
    sections.push(fs.readFileSync(abs, 'utf8').trim());
    notesSource = path.relative(rootDir, abs).replace(/\\/g, '/');
  } else {
    const enPath = path.join(rootDir, `release-notes-v${version}.md`);
    const zhPath = path.join(rootDir, `release-notes-v${version}.zh.md`);
    const hasEn = fs.existsSync(enPath);
    const hasZh = fs.existsSync(zhPath);
    if (hasEn && hasZh) {
      const enText = fs.readFileSync(enPath, 'utf8').trim();
      const zhText = fs.readFileSync(zhPath, 'utf8').trim();
      if (isAlreadyBilingualMarkdown(enText)) {
        sections.push(enText);
        notesSource = `release-notes-v${version}.md (bilingual)`;
      } else if (isAlreadyBilingualMarkdown(zhText)) {
        sections.push(zhText);
        notesSource = `release-notes-v${version}.zh.md (bilingual)`;
      } else {
        sections.push(enText);
        sections.push('---\n\n' + zhText);
        notesSource = `release-notes-v${version}.md + release-notes-v${version}.zh.md`;
      }
    } else if (hasEn) {
      sections.push(fs.readFileSync(enPath, 'utf8').trim());
      notesSource = `release-notes-v${version}.md`;
    } else if (hasZh) {
      sections.push(fs.readFileSync(zhPath, 'utf8').trim());
      notesSource = `release-notes-v${version}.zh.md`;
    } else {
      sections.push(`# Harmony Extension v${version}\n\nClean public release of The Harmony Extension \`v${version}\`.`);
    }
  }

  const mb = (vsixBytes / (1024 * 1024)).toFixed(2);
  sections.push(
    [
      '---',
      '### 📦 Verified VSIX Artifact Receipt',
      `- **File:** \`${vsixName}\` (${mb} MB / ${vsixBytes.toLocaleString('en-US')} bytes)`,
      `- **SHA-256:** \`${vsixSha256}\``,
      `- **Install:** \`code --install-extension ${vsixName} --force\``,
    ].join('\n')
  );

  return { body: sections.join('\n\n') + '\n', notesSource };
}

function requestJson(baseApiUrl, method, apiPath, { token, jsonBody, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const base = new URL(baseApiUrl.endsWith('/') ? baseApiUrl : `${baseApiUrl}/`);
    const target = new URL(apiPath.replace(/^\/+/, ''), base);
    const transport = target.protocol === 'http:' ? http : https;
    const payloadBuf = jsonBody !== undefined ? Buffer.from(JSON.stringify(jsonBody), 'utf8') : null;
    const headers = {
      'Accept': 'application/json',
      'User-Agent': 'Harmony-Release-Uploader/1.0',
    };
    if (token) {
      headers['Authorization'] = `token ${token}`;
    }
    if (payloadBuf) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = String(payloadBuf.length);
    }

    const req = transport.request(target, { method, headers, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let data = raw;
        try {
          data = raw ? JSON.parse(raw) : null;
        } catch { /* retain text */ }
        resolve({ status: res.statusCode || 0, data, raw });
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error(`Gitee API ${method} ${target.pathname} timed out after ${timeoutMs}ms`));
    });
    req.on('error', (err) => {
      reject(new Error(redactSecrets(err.message, [token])));
    });
    if (payloadBuf) req.write(payloadBuf);
    req.end();
  });
}

/**
 * Streams a `.vsix` file as `multipart/form-data` to Gitee OpenAPI v5 without loading
 * the full binary into memory.
 */
function uploadMultipartFile(baseApiUrl, apiPath, { token, filePath, fileName, timeoutMs = 600000, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const stat = fs.statSync(filePath);
    const boundary = `----HarmonyReleaseBoundary${crypto.randomBytes(12).toString('hex')}`;
    const safeFileName = String(fileName || path.basename(filePath)).replace(/["\\\r\n]/g, '_');

    const preambleParts = [];
    if (token) {
      preambleParts.push(
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="access_token"\r\n\r\n` +
        `${token}\r\n`
      );
    }
    preambleParts.push(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${safeFileName}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`
    );
    const headerBuf = Buffer.from(preambleParts.join(''), 'utf8');
    const footerBuf = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const totalLength = headerBuf.length + stat.size + footerBuf.length;

    const base = new URL(baseApiUrl.endsWith('/') ? baseApiUrl : `${baseApiUrl}/`);
    const target = new URL(apiPath.replace(/^\/+/, ''), base);
    const transport = target.protocol === 'http:' ? http : https;

    const headers = {
      'Accept': 'application/json',
      'User-Agent': 'Harmony-Release-Uploader/1.0',
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': String(totalLength),
    };
    if (token) {
      headers['Authorization'] = `token ${token}`;
    }

    let settled = false;
    const stream = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
    const failOnce = (err) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      reject(new Error(redactSecrets(err && err.message ? err.message : String(err), [token])));
    };

    const req = transport.request(target, { method: 'POST', headers, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', failOnce);
      res.on('end', () => {
        if (settled) return;
        settled = true;
        const raw = Buffer.concat(chunks).toString('utf8');
        let data = raw;
        try {
          data = raw ? JSON.parse(raw) : null;
        } catch { /* retain text */ }
        resolve({ status: res.statusCode || 0, data, raw });
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error(`Gitee multipart upload timed out after ${timeoutMs}ms`));
    });
    req.on('error', failOnce);
    req.on('close', () => {
      if (!settled) stream.destroy();
    });

    req.write(headerBuf);
    let uploadedBytes = 0;
    let nextPctMilestone = 20;

    stream.on('data', (chunk) => {
      uploadedBytes += chunk.length;
      if (typeof onProgress === 'function' && stat.size > 0) {
        const pct = Math.floor((uploadedBytes / stat.size) * 100);
        if (pct >= nextPctMilestone) {
          onProgress(pct, uploadedBytes, stat.size);
          while (nextPctMilestone <= pct) nextPctMilestone += 20;
        }
      }
    });
    stream.on('error', (err) => {
      req.destroy();
      failOnce(err);
    });
    stream.on('end', () => {
      req.end(footerBuf);
    });
    stream.pipe(req, { end: false });
  });
}

async function publishToGitee({
  apiBaseUrl = 'https://gitee.com/api/v5',
  owner,
  repo,
  tagName,
  branch = 'main',
  title,
  notesBody,
  vsixPath,
  vsixName,
  token,
  clobber = false,
  updateNotes = false,
  prerelease = false,
  quiet = false,
}) {
  if (!token) {
    throw new Error(
      'Missing Gitee Personal Access Token. Set GITEE_TOKEN env var or save token in ~/.harmony-hygiene/gitee-token.txt.'
    );
  }
  const log = (...args) => { if (!quiet) console.log(...args); };

  // 1. Lookup existing release by tag
  const tagLookup = await requestJson(
    apiBaseUrl,
    'GET',
    `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/tags/${encodeURIComponent(tagName)}`,
    { token }
  );

  let releaseId;
  let releaseAction = 'existing';
  if (tagLookup.status === 200 && tagLookup.data && tagLookup.data.id) {
    releaseId = tagLookup.data.id;
    if (updateNotes) {
      const patchRes = await requestJson(
        apiBaseUrl,
        'PATCH',
        `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/${encodeURIComponent(String(releaseId))}`,
        {
          token,
          jsonBody: {
            access_token: token,
            tag_name: tagName,
            name: title,
            body: notesBody,
            prerelease: Boolean(prerelease),
          },
        }
      );
      if (patchRes.status < 200 || patchRes.status >= 300) {
        throw new Error(`Gitee PATCH release ${releaseId} failed (HTTP ${patchRes.status}): ${redactSecrets(patchRes.raw, [token]).slice(0, 240)}`);
      }
      releaseAction = 'updated';
    }
  } else if (tagLookup.status === 404 || (tagLookup.status === 200 && !tagLookup.data)) {
    const createRes = await requestJson(
      apiBaseUrl,
      'POST',
      `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases`,
      {
        token,
        jsonBody: {
          access_token: token,
          tag_name: tagName,
          name: title,
          body: notesBody,
          prerelease: Boolean(prerelease),
          target_commitish: branch,
        },
      }
    );
    if (createRes.status < 200 || createRes.status >= 300 || !createRes.data || !createRes.data.id) {
      throw new Error(`Gitee POST release ${tagName} failed (HTTP ${createRes.status}): ${redactSecrets(createRes.raw, [token]).slice(0, 240)}`);
    }
    releaseId = createRes.data.id;
    releaseAction = 'created';
  } else {
    throw new Error(`Gitee GET release tag ${tagName} failed (HTTP ${tagLookup.status}): ${redactSecrets(tagLookup.raw, [token]).slice(0, 240)}`);
  }

  // 2. Inspect existing attachments on the release
  const listAttach = await requestJson(
    apiBaseUrl,
    'GET',
    `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/${encodeURIComponent(String(releaseId))}/attach_files`,
    { token }
  );
  if (listAttach.status < 200 || listAttach.status >= 300 || !Array.isArray(listAttach.data)) {
    throw new Error(`Gitee GET attach_files failed (HTTP ${listAttach.status}): ${redactSecrets(listAttach.raw, [token]).slice(0, 240)}`);
  }

  const existingAsset = listAttach.data.find((item) => item && item.name === vsixName);
  if (existingAsset && !clobber) {
    return {
      ok: true,
      releaseId,
      assetId: existingAsset.id,
      releaseAction,
      assetAction: 'kept-existing',
      browserDownloadUrl: existingAsset.browser_download_url || '',
    };
  }

  // 3. Reversible clobber (AGENTS.md Rule 3): stream upload FIRST so a transient failure or expired token
  // never leaves the live release with zero downloadable VSIX! Only fall back to delete-then-upload if
  // Gitee rejects duplicate attachment names (HTTP 400/409/422) after auth is already proven.
  const attachEndpoint = `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/${encodeURIComponent(String(releaseId))}/attach_files`;
  const runStreamUpload = () => {
    log(`[release-assets] Streaming ${vsixName} to Gitee release ${tagName} (id=${releaseId})...`);
    return uploadMultipartFile(apiBaseUrl, attachEndpoint, {
      token,
      filePath: vsixPath,
      fileName: vsixName,
      onProgress: (pct, sent, total) => {
        log(`  [gitee] ${pct}% (${(sent / (1024 * 1024)).toFixed(1)} / ${(total / (1024 * 1024)).toFixed(1)} MB)`);
      },
    });
  };

  let uploadRes = await runStreamUpload();
  if (existingAsset && (uploadRes.status === 400 || uploadRes.status === 409 || uploadRes.status === 422)) {
    log(`[release-assets] Gitee rejected duplicate filename (HTTP ${uploadRes.status}); replacing existing attachment id=${existingAsset.id}...`);
    const delRes = await requestJson(
      apiBaseUrl,
      'DELETE',
      `${attachEndpoint}/${encodeURIComponent(String(existingAsset.id))}`,
      { token }
    );
    if (delRes.status < 200 || delRes.status >= 300) {
      throw new Error(`Gitee DELETE attach_file ${existingAsset.id} failed (HTTP ${delRes.status}): ${redactSecrets(delRes.raw, [token]).slice(0, 240)}`);
    }
    uploadRes = await runStreamUpload();
  }

  if (uploadRes.status < 200 || uploadRes.status >= 300) {
    throw new Error(`Gitee attach_files upload failed (HTTP ${uploadRes.status}): ${redactSecrets(uploadRes.raw, [token]).slice(0, 240)}`);
  }

  const newAssetId = uploadRes.data && uploadRes.data.id;
  if (existingAsset && newAssetId && String(newAssetId) !== String(existingAsset.id)) {
    log(`[release-assets] Upload verified (new id=${newAssetId}); cleaning up superseded Gitee attachment id=${existingAsset.id}...`);
    const cleanupRes = await requestJson(
      apiBaseUrl,
      'DELETE',
      `${attachEndpoint}/${encodeURIComponent(String(existingAsset.id))}`,
      { token }
    );
    if (cleanupRes.status < 200 || cleanupRes.status >= 300) {
      log(`[release-assets] Warning: new VSIX is live (id=${newAssetId}), but removing old attachment ${existingAsset.id} returned HTTP ${cleanupRes.status}.`);
    }
  }

  return {
    ok: true,
    releaseId,
    assetId: newAssetId,
    releaseAction,
    assetAction: existingAsset ? 'replaced' : 'uploaded',
    browserDownloadUrl: (uploadRes.data && uploadRes.data.browser_download_url) || `https://gitee.com/${owner}/${repo}/releases/tag/${tagName}`,
  };
}

function publishToGitHubCli({ owner, repo, tagName, title, notesBody, vsixPath, clobber = false, updateNotes = false, prerelease = false }) {
  const repoSlug = `${owner}/${repo}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harmony-gh-notes-'));
  const notesFile = path.join(tmpDir, 'release-notes.md');
  fs.writeFileSync(notesFile, notesBody, 'utf8');
  try {
    let exists = false;
    try {
      cp.execFileSync('gh', ['release', 'view', tagName, '--repo', repoSlug], {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      exists = true;
    } catch {
      exists = false;
    }

    if (!exists) {
      const createArgs = ['release', 'create', tagName, vsixPath, '--repo', repoSlug, '--title', title, '--notes-file', notesFile, '--verify-tag'];
      if (prerelease) createArgs.push('--prerelease');
      cp.execFileSync('gh', createArgs, { cwd: ROOT, stdio: 'inherit' });
      return {
        ok: true,
        releaseAction: 'created',
        assetAction: 'uploaded',
        url: `https://github.com/${repoSlug}/releases/tag/${tagName}`,
      };
    }

    const uploadArgs = ['release', 'upload', tagName, vsixPath, '--repo', repoSlug];
    if (clobber) uploadArgs.push('--clobber');
    cp.execFileSync('gh', uploadArgs, { cwd: ROOT, stdio: 'inherit' });
    if (updateNotes) {
      cp.execFileSync('gh', ['release', 'edit', tagName, '--repo', repoSlug, '--title', title, '--notes-file', notesFile], {
        cwd: ROOT,
        stdio: 'inherit',
      });
    }
    return {
      ok: true,
      releaseAction: updateNotes ? 'updated' : 'existing',
      assetAction: clobber ? 'replaced' : 'uploaded',
      url: `https://github.com/${repoSlug}/releases/tag/${tagName}`,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function validateAllowedRemoteName(remoteName) {
  const lower = String(remoteName || '').trim().toLowerCase();
  if (FORBIDDEN_REMOTES.has(lower) || !ALLOWED_RELEASE_REMOTES.has(lower)) {
    throw new Error(
      `Remote "${remoteName}" is not in ALLOWED_RELEASE_REMOTES (${[...ALLOWED_RELEASE_REMOTES].join(', ')}). Protected remotes like origin are strictly blocked.`
    );
  }
  return lower;
}

function parseCliArgs(argv) {
  const opts = {
    publish: false,
    clobber: false,
    updateNotes: false,
    prerelease: false,
    selfTest: false,
    remotes: ['ehai', 'gitee'],
    branch: 'main',
    vsix: '',
    version: '',
    notesFile: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--publish') opts.publish = true;
    else if (a === '--dry-run') opts.publish = false;
    else if (a === '--clobber') opts.clobber = true;
    else if (a === '--update-notes') opts.updateNotes = true;
    else if (a === '--prerelease') opts.prerelease = true;
    else if (a === '--self-test') opts.selfTest = true;
    else if (a === '--remotes' && argv[i + 1]) {
      opts.remotes = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '--branch' && argv[i + 1]) {
      opts.branch = argv[++i].trim();
    } else if (a === '--vsix' && argv[i + 1]) {
      opts.vsix = argv[++i].trim();
    } else if (a === '--version' && argv[i + 1]) {
      opts.version = argv[++i].trim().replace(/^v/i, '');
    } else if (a === '--notes-file' && argv[i + 1]) {
      opts.notesFile = argv[++i].trim();
    }
  }
  return opts;
}

async function runSelfTest() {
  console.log('[check:release-assets] running behavioral self-tests...');
  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  };

  // 1. Remote allowlist & URL parser
  await check('hard-blocks origin and parses HTTPS + SSH owner/repo slugs', async () => {
    assert.throws(() => validateAllowedRemoteName('origin'), /strictly blocked/);
    assert.throws(() => validateAllowedRemoteName('custom'), /ALLOWED_RELEASE_REMOTES/);
    assert.strictEqual(validateAllowedRemoteName('ehai'), 'ehai');
    assert.strictEqual(validateAllowedRemoteName('gitee'), 'gitee');

    assert.deepStrictEqual(
      parseRemoteOwnerRepo('https://user:secret_pat@gitee.com/example-mirror/the-harmony-extension.git'),
      { host: 'gitee.com', owner: 'example-mirror', repo: 'the-harmony-extension' }
    );
    assert.deepStrictEqual(
      parseRemoteOwnerRepo('git@github.com:example-public/the-harmony-extension.git'),
      { host: 'github.com', owner: 'example-public', repo: 'the-harmony-extension' }
    );
    assert.strictEqual(
      normalizeGitUrl('git@github.com:example-private/the-harmony-extension.git'),
      normalizeGitUrl('https://github.com/example-private/the-harmony-extension')
    );
    assert.throws(() => parseRemoteOwnerRepo('https://gitee.com/../the-harmony-extension.git'), /Cannot parse/);
    assert.throws(() => resolveWorkspaceContainedPath(ROOT, '../outside.md', '--notes-file'), /must reside inside/);
  });

  // 2. Token redaction & SHA-256 streaming hash
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harmony-release-assets-test-'));
  try {
    const sampleVsix = path.join(tmpDir, 'harmony-extension-0.4.24.vsix');
    const samplePayload = Buffer.from('PK\x03\x04MOCK_VSIX_BINARY_PAYLOAD_'.repeat(512), 'utf8');
    fs.writeFileSync(sampleVsix, samplePayload);
    const expectedSha = crypto.createHash('sha256').update(samplePayload).digest('hex').toUpperCase();

    await check('computes exact streaming SHA-256 and builds verified artifact receipt block', async () => {
      assert.strictEqual(sha256File(sampleVsix), expectedSha);
      fs.writeFileSync(path.join(tmpDir, 'release-notes-v0.4.24.md'), '# EN Notes\nGreat update.', 'utf8');
      fs.writeFileSync(path.join(tmpDir, 'release-notes-v0.4.24.zh.md'), '# 中文说明\n重大更新。', 'utf8');
      const built = buildReleaseNotesBody({
        rootDir: tmpDir,
        version: '0.4.24',
        vsixName: 'harmony-extension-0.4.24.vsix',
        vsixBytes: samplePayload.length,
        vsixSha256: expectedSha,
      });
      assert.ok(built.body.includes('# EN Notes') && built.body.includes('# 中文说明'), 'bilingual notes merged');
      assert.strictEqual(built.body.split('# EN Notes').length - 1, 1, 'EN heading emitted once');
      assert.strictEqual(built.body.split('# 中文说明').length - 1, 1, 'ZH heading emitted once');
      assert.ok(built.body.includes(expectedSha), 'SHA-256 included in release receipt');

      // Already-bilingual files (EN+ZH in .md and ZH+EN in .zh.md) must NOT duplicate sections!
      fs.writeFileSync(path.join(tmpDir, 'release-notes-v0.4.24.md'), '# Harmony Extension v0.4.24\nEN body.\n\n---\n\n# Harmony 扩展 v0.4.24 发布说明\n中文内容。', 'utf8');
      fs.writeFileSync(path.join(tmpDir, 'release-notes-v0.4.24.zh.md'), '# Harmony 扩展 v0.4.24 发布说明\n中文内容。\n\n---\n\n# Harmony Extension v0.4.24\nEN body.', 'utf8');
      const deduped = buildReleaseNotesBody({
        rootDir: tmpDir,
        version: '0.4.24',
        vsixName: 'harmony-extension-0.4.24.vsix',
        vsixBytes: samplePayload.length,
        vsixSha256: expectedSha,
      });
      assert.strictEqual(deduped.body.split('# Harmony Extension v0.4.24').length - 1, 1, 'already-bilingual EN heading must appear once');
      assert.strictEqual(deduped.body.split('# Harmony 扩展 v0.4.24 发布说明').length - 1, 1, 'already-bilingual ZH heading must appear once');
      assert.strictEqual(redactSecrets('error with superSecretToken999 in msg', ['superSecretToken999']), 'error with [REDACTED] in msg');
    });

    // 3. Full loopback Gitee OpenAPI v5 behavioral test (create release + stream multipart .vsix + clobber replace + error redaction)
    await check('streams multipart .vsix to mock Gitee OpenAPI v5 (create -> keep-existing -> clobber replace) with byte-exact fidelity', async () => {
      const fakeToken = 'gitee_pat_mock_secret_8842';
      const state = {
        releasesByTag: new Map(),
        nextReleaseId: 700,
        nextAssetId: 9000,
      };

      const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const rawBuf = Buffer.concat(chunks);
          const auth = req.headers['authorization'] || '';
          if (auth !== `token ${fakeToken}`) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ message: `Unauthorized for ${fakeToken}` }));
            return;
          }

          const urlPath = req.url.split('?')[0];
          // GET /api/v5/repos/:o/:r/releases/tags/:tag
          const tagMatch = urlPath.match(/^\/api\/v5\/repos\/[^/]+\/[^/]+\/releases\/tags\/([^/]+)$/);
          if (req.method === 'GET' && tagMatch) {
            const tag = decodeURIComponent(tagMatch[1]);
            const rel = state.releasesByTag.get(tag);
            if (!rel) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ message: 'Not Found' }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ id: rel.id, tag_name: rel.tag_name, name: rel.name }));
            return;
          }

          // POST /api/v5/repos/:o/:r/releases
          if (req.method === 'POST' && /^\/api\/v5\/repos\/[^/]+\/[^/]+\/releases$/.test(urlPath)) {
            const body = JSON.parse(rawBuf.toString('utf8'));
            const rel = {
              id: ++state.nextReleaseId,
              tag_name: body.tag_name,
              name: body.name,
              body: body.body,
              assets: [],
            };
            state.releasesByTag.set(body.tag_name, rel);
            res.writeHead(201, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ id: rel.id, tag_name: rel.tag_name }));
            return;
          }

          // GET /api/v5/repos/:o/:r/releases/:id/attach_files
          const listMatch = urlPath.match(/^\/api\/v5\/repos\/[^/]+\/[^/]+\/releases\/(\d+)\/attach_files$/);
          if (req.method === 'GET' && listMatch) {
            const rel = [...state.releasesByTag.values()].find((r) => String(r.id) === listMatch[1]);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(rel ? rel.assets : []));
            return;
          }

          // DELETE /api/v5/repos/:o/:r/releases/:id/attach_files/:aid
          const delMatch = urlPath.match(/^\/api\/v5\/repos\/[^/]+\/[^/]+\/releases\/(\d+)\/attach_files\/(\d+)$/);
          if (req.method === 'DELETE' && delMatch) {
            const rel = [...state.releasesByTag.values()].find((r) => String(r.id) === delMatch[1]);
            if (rel) rel.assets = rel.assets.filter((a) => String(a.id) !== delMatch[2]);
            res.writeHead(204);
            res.end();
            return;
          }

          // POST /api/v5/repos/:o/:r/releases/:id/attach_files
          if (req.method === 'POST' && listMatch) {
            const declaredLen = Number(req.headers['content-length'] || 0);
            assert.strictEqual(rawBuf.length, declaredLen, 'streamed multipart byte count must match Content-Length header exactly');
            const ct = String(req.headers['content-type'] || '');
            const bMatch = ct.match(/boundary=(.+)$/);
            assert.ok(bMatch, 'missing multipart boundary');
            // Verify uploaded binary bytes are contained intact inside multipart payload
            const markerIdx = rawBuf.indexOf(samplePayload);
            assert.ok(markerIdx !== -1, 'exact binary .vsix payload not found in streamed multipart body');
            const fnMatch = rawBuf.subarray(0, markerIdx).toString('utf8').match(/filename="([^"]+)"/);
            const uploadedName = fnMatch ? fnMatch[1] : 'unknown.vsix';
            const rel = [...state.releasesByTag.values()].find((r) => String(r.id) === listMatch[1]);
            const asset = {
              id: ++state.nextAssetId,
              name: uploadedName,
              size: samplePayload.length,
              browser_download_url: `http://127.0.0.1/download/${uploadedName}`,
            };
            rel.assets.push(asset);
            res.writeHead(201, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(asset));
            return;
          }

          res.writeHead(404);
          res.end('unhandled');
        });
      });

      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const port = server.address().port;
      const apiBaseUrl = `http://127.0.0.1:${port}/api/v5`;
      try {
        // First run: creates release + streams .vsix
        const first = await publishToGitee({
          apiBaseUrl,
          owner: 'example-mirror',
          repo: 'the-harmony-extension',
          tagName: 'v0.4.24',
          title: 'Harmony Extension v0.4.24',
          notesBody: 'Release notes',
          vsixPath: sampleVsix,
          vsixName: 'harmony-extension-0.4.24.vsix',
          token: fakeToken,
          clobber: false,
          quiet: true,
        });
        assert.strictEqual(first.releaseAction, 'created');
        assert.strictEqual(first.assetAction, 'uploaded');

        // Second run without --clobber: safely keeps existing attachment
        const second = await publishToGitee({
          apiBaseUrl,
          owner: 'example-mirror',
          repo: 'the-harmony-extension',
          tagName: 'v0.4.24',
          title: 'Harmony Extension v0.4.24',
          notesBody: 'Release notes',
          vsixPath: sampleVsix,
          vsixName: 'harmony-extension-0.4.24.vsix',
          token: fakeToken,
          clobber: false,
          quiet: true,
        });
        assert.strictEqual(second.releaseAction, 'existing');
        assert.strictEqual(second.assetAction, 'kept-existing');

        // Third run with --clobber: uploads new asset FIRST, then cleans up superseded old asset
        const third = await publishToGitee({
          apiBaseUrl,
          owner: 'example-mirror',
          repo: 'the-harmony-extension',
          tagName: 'v0.4.24',
          title: 'Harmony Extension v0.4.24',
          notesBody: 'Release notes',
          vsixPath: sampleVsix,
          vsixName: 'harmony-extension-0.4.24.vsix',
          token: fakeToken,
          clobber: true,
          quiet: true,
        });
        assert.strictEqual(third.assetAction, 'replaced');
        assert.ok(third.assetId > first.assetId, 'replaced asset must receive new id');
        const relAfterClobber = state.releasesByTag.get('v0.4.24');
        assert.strictEqual(relAfterClobber.assets.length, 1, 'old attachment cleaned up after new upload verified');

        // Negative control: invalid token on --clobber MUST NOT delete the live published attachment!
        await assert.rejects(
          () => publishToGitee({
            apiBaseUrl,
            owner: 'example-mirror',
            repo: 'the-harmony-extension',
            tagName: 'v0.4.24',
            title: 'Harmony Extension v0.4.24',
            notesBody: 'Release notes',
            vsixPath: sampleVsix,
            vsixName: 'harmony-extension-0.4.24.vsix',
            token: 'wrong_token_secret_777',
            clobber: true,
            quiet: true,
          }),
          (err) => !err.message.includes('wrong_token_secret_777') && !err.message.includes(fakeToken)
        );
        assert.strictEqual(relAfterClobber.assets.length, 1, 'failed clobber must leave existing live attachment intact');
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`[check:release-assets] ALL ${passed}/${passed} CHECKS PASSED ✅`);
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.selfTest) {
    await runSelfTest();
    return;
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = opts.version || String(pkg.version || '').trim();
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Invalid semver "${version}".`);
  }
  const tagName = `v${version}`;
  const title = `Harmony Extension ${tagName}`;
  const vsixPath = opts.vsix
    ? resolveWorkspaceContainedPath(ROOT, opts.vsix, '--vsix')
    : path.join(ROOT, `harmony-extension-${version}.vsix`);
  const vsixName = path.basename(vsixPath);

  if (!fs.existsSync(vsixPath)) {
    throw new Error(`VSIX artifact not found: ${vsixPath}. Run "npm run package" first or pass --vsix <path>.`);
  }
  const vsixStat = fs.statSync(vsixPath);
  if (!vsixStat.isFile() || vsixStat.size < 1024 * 1024) {
    throw new Error(`VSIX artifact ${vsixPath} is unexpectedly small (${vsixStat.size} bytes) — aborting.`);
  }

  let originUrlNorm = '';
  try {
    originUrlNorm = normalizeGitUrl(cp.execFileSync('git', ['remote', 'get-url', '--push', 'origin'], { cwd: ROOT, encoding: 'utf8' }));
  } catch { /* ignore */ }

  const targets = [];
  for (const r of opts.remotes) {
    const cleanName = validateAllowedRemoteName(r);
    const remoteUrl = cp.execFileSync('git', ['remote', 'get-url', '--push', cleanName], { cwd: ROOT, encoding: 'utf8' }).trim();
    const safeRemoteUrl = stripUrlCredentials(remoteUrl);
    if (originUrlNorm && normalizeGitUrl(remoteUrl) === originUrlNorm) {
      throw new Error(`Remote "${cleanName}" resolves to protected origin URL "${safeRemoteUrl}" — aborting.`);
    }
    const parsed = parseRemoteOwnerRepo(remoteUrl);
    targets.push({ name: cleanName, url: safeRemoteUrl, rawUrl: remoteUrl, ...parsed });
  }

  // Mandatory pre-upload privacy scan on the exact .vsix binary (hard-required, never skippable)!
  const checkRepoScript = path.join(ROOT, 'scripts', 'check-repo.js');
  if (!fs.existsSync(checkRepoScript)) {
    throw new Error(`Mandatory privacy gate script missing at ${checkRepoScript} — refusing to proceed.`);
  }
  console.log(`[release-assets] Running check-repo.js --vsix ${vsixName}...`);
  cp.execFileSync(process.execPath, [checkRepoScript, '--vsix', vsixPath], { cwd: ROOT, stdio: 'inherit' });

  const vsixSha256 = sha256File(vsixPath);
  const { body: notesBody, notesSource } = buildReleaseNotesBody({
    rootDir: ROOT,
    version,
    vsixName,
    vsixBytes: vsixStat.size,
    vsixSha256,
    explicitNotesFile: opts.notesFile,
  });

  const giteeAuth = resolveGiteeToken();

  console.log('\n[release-assets] Public VSIX Release Plan:');
  console.log(`  Version / Tag   : ${tagName}`);
  console.log(`  VSIX Artifact   : ${vsixName} (${(vsixStat.size / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(`  SHA-256         : ${vsixSha256}`);
  console.log(`  Release Notes   : ${notesSource}`);
  for (const t of targets) {
    const authStatus = t.name === 'gitee'
      ? `Gitee API v5 token: ${giteeAuth.token ? `ready (${giteeAuth.source})` : 'NOT SET (set GITEE_TOKEN or ~/.harmony-hygiene/gitee-token.txt)'}`
      : 'GitHub CLI (`gh release`)';
    console.log(`  Target          : ${t.name} -> ${t.host}/${t.owner}/${t.repo} [${authStatus}]`);
  }

  if (!opts.publish) {
    console.log('\n[release-assets] DRY-RUN PASSED ✅ (no assets uploaded).');
    console.log('When ready to publish code + VSIX to both public remotes in 2 commands:');
    console.log(`  1. node scripts/publish-clean-release.js --remotes ${targets.map((t) => t.name).join(',')} --push`);
    console.log(`  2. node scripts/publish-release-assets.js --remotes ${targets.map((t) => t.name).join(',')} --publish --clobber\n`);
    return;
  }

  // Verify remote tags exist on every target before creating releases
  for (const t of targets) {
    const remoteTag = cp.execFileSync('git', ['ls-remote', '--tags', t.rawUrl || t.url, `refs/tags/${tagName}`], {
      cwd: ROOT,
      encoding: 'utf8',
    }).trim();
    if (!remoteTag) {
      throw new Error(
        `Tag ${tagName} is not pushed on remote "${t.name}" (${t.url}) yet. Run "node scripts/publish-clean-release.js --remotes ${t.name} --push" first.`
      );
    }
  }

  const results = [];
  for (const t of targets) {
    if (t.name === 'ehai' || t.host.includes('github.com')) {
      console.log(`\n[release-assets] Publishing ${vsixName} to GitHub (${t.owner}/${t.repo} @ ${tagName})...`);
      const ghRes = publishToGitHubCli({
        owner: t.owner,
        repo: t.repo,
        tagName,
        title,
        notesBody,
        vsixPath,
        clobber: opts.clobber,
        updateNotes: opts.updateNotes,
        prerelease: opts.prerelease,
      });
      results.push({ remote: t.name, ...ghRes });
    } else if (t.name === 'gitee' || t.host.includes('gitee.com')) {
      console.log(`\n[release-assets] Publishing ${vsixName} to Gitee (${t.owner}/${t.repo} @ ${tagName})...`);
      const gtRes = await publishToGitee({
        owner: t.owner,
        repo: t.repo,
        tagName,
        branch: opts.branch,
        title,
        notesBody,
        vsixPath,
        vsixName,
        token: giteeAuth.token,
        clobber: opts.clobber,
        updateNotes: opts.updateNotes,
        prerelease: opts.prerelease,
      });
      results.push({ remote: t.name, ...gtRes });
    }
  }

  // Write local release receipt under .harmony/release/
  try {
    const receiptDir = path.join(ROOT, '.harmony', 'release');
    fs.mkdirSync(receiptDir, { recursive: true });
    const receiptPath = path.join(receiptDir, `release-assets-${tagName}.json`);
    fs.writeFileSync(
      receiptPath,
      JSON.stringify(
        {
          version,
          tag: tagName,
          publishedAt: new Date().toISOString(),
          vsixName,
          vsixBytes: vsixStat.size,
          vsixSha256,
          notesSource,
          results,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log(`\n[release-assets] Saved receipt -> .harmony/release/release-assets-${tagName}.json`);
  } catch (receiptErr) {
    console.warn(`[release-assets] WARNING: Failed to write release receipt (.harmony/release/release-assets-${tagName}.json): ${receiptErr && receiptErr.message ? receiptErr.message : String(receiptErr)}`);
  }

  console.log(`\n[release-assets] PUBLISHED ${vsixName} (${tagName}) ✅`);
  for (const r of results) {
    console.log(`  - ${r.remote}: release=${r.releaseAction}, asset=${r.assetAction} -> ${r.url || r.browserDownloadUrl || 'ok'}`);
  }
}

if (require.main === module) {
  main().catch((err) => {
    const giteeTok = resolveGiteeToken().token;
    const msg = redactSecrets(err && err.message ? err.message : String(err), [giteeTok]);
    console.error(`\n[release-assets] ABORT: ${msg}`);
    process.exit(1);
  });
}

module.exports = {
  parseRemoteOwnerRepo,
  validateAllowedRemoteName,
  sha256File,
  redactSecrets,
  buildReleaseNotesBody,
  publishToGitee,
};
