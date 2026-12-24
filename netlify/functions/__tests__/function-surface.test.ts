import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Netlify turns every top-level file in netlify/functions into a function,
 * and every subdirectory that holds an index.* or <dirname>.* file too.
 * A stray *.test.ts at the top level once broke a deploy. These checks guard
 * the shape of that folder without importing any function (imports can pull
 * in env vars or the network).
 */
const FUNCTIONS_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FUNCTIONS_DIR, '..', '..');

const FUNCTION_EXTENSIONS = new Set(['.ts', '.js', '.mts', '.mjs']);
const ALLOWED_NON_FUNCTION_FILES = new Set(['README.md', '.gitkeep']);

const entries = readdirSync(FUNCTIONS_DIR).map((name) => ({
  name,
  isDir: statSync(path.join(FUNCTIONS_DIR, name)).isDirectory(),
}));
const topLevelFiles = entries.filter((e) => !e.isDir).map((e) => e.name);
const subDirs = entries.filter((e) => e.isDir).map((e) => e.name);
const functionFiles = topLevelFiles.filter((f) => FUNCTION_EXTENSIONS.has(path.extname(f)));

describe('netlify/functions surface', () => {
  it('has top-level function files', () => {
    expect(functionFiles.length).toBeGreaterThan(0);
  });

  it('has no test or spec files at the top level', () => {
    expect(topLevelFiles.filter((f) => /\.(test|spec)\./.test(f))).toEqual([]);
  });

  it('has no unexpected non-function files at the top level', () => {
    const odd = topLevelFiles.filter(
      (f) => !FUNCTION_EXTENSIONS.has(path.extname(f)) && !ALLOWED_NON_FUNCTION_FILES.has(f)
    );
    expect(odd).toEqual([]);
  });

  it('has no type declaration files at the top level', () => {
    expect(topLevelFiles.filter((f) => /\.d\.(ts|mts)$/.test(f))).toEqual([]);
  });

  it.each(functionFiles.filter((f) => /\.m?ts$/.test(f)))(
    '%s exports a handler or a default',
    (file) => {
      const source = readFileSync(path.join(FUNCTIONS_DIR, file), 'utf8');
      const exportsHandler =
        /export\s+(?:async\s+)?(?:const|let|var|function)\s+handler\b/.test(source) ||
        /export\s*\{[^}]*\bhandler\b[^}]*\}/.test(source) ||
        /export\s+default\b/.test(source) ||
        /export\s*\{[^}]*\bas\s+default\b[^}]*\}/.test(source);
      expect(exportsHandler, `${file} must export "handler" or a default function`).toBe(true);
    }
  );

  it('maps every netlify.toml function redirect target to a top-level file', () => {
    const toml = readFileSync(path.join(REPO_ROOT, 'netlify.toml'), 'utf8');
    const targets = new Set<string>();
    for (const match of toml.matchAll(/to\s*=\s*"\/\.netlify\/functions\/([^"]+)"/g)) {
      targets.add(match[1]);
    }
    expect(targets.size).toBeGreaterThan(0);
    const names = new Set(functionFiles.map((f) => f.replace(/\.[^.]+$/, '')));
    const missing = [...targets]
      // ":splat" is the catch-all; it resolves to whichever function the URL names.
      .filter((t) => !t.startsWith(':'))
      .filter((t) => !names.has(t));
    expect(missing).toEqual([]);
  });

  it('gives no v2 function with a custom path a matching netlify.toml redirect', () => {
    // A redirect and a function `path` for the same route conflict; a v2
    // function with a custom path is also not reachable at /.netlify/functions/<name>,
    // so a redirect to it would point nowhere.
    const toml = readFileSync(path.join(REPO_ROOT, 'netlify.toml'), 'utf8');
    const redirectFroms = new Set<string>();
    for (const match of toml.matchAll(/from\s*=\s*"([^"]+)"/g)) redirectFroms.add(match[1]);
    const redirectTargets = new Set<string>();
    for (const match of toml.matchAll(/to\s*=\s*"\/\.netlify\/functions\/([^"]+)"/g)) {
      redirectTargets.add(match[1]);
    }

    const customPaths: Array<{ file: string; route: string }> = [];
    for (const file of functionFiles.filter((f) => /\.m?ts$/.test(f))) {
      const source = readFileSync(path.join(FUNCTIONS_DIR, file), 'utf8');
      const route = /export\s+const\s+config\b[^=]*=\s*\{[^}]*?\bpath:\s*'([^']+)'/s.exec(source)?.[1];
      if (route) customPaths.push({ file, route });
    }
    expect(customPaths.length).toBeGreaterThan(0);
    for (const { file, route } of customPaths) {
      expect(route.startsWith('/api/'), `${file} path ${route} must be under /api/`).toBe(true);
      expect(redirectFroms.has(route), `${file}: remove the netlify.toml redirect for ${route}`).toBe(false);
      const name = file.replace(/\.[^.]+$/, '');
      expect(redirectTargets.has(name), `${file}: a redirect targets /.netlify/functions/${name}`).toBe(false);
    }
  });

  it('keeps the unauthenticated data proxies on a rate-limited custom path', () => {
    const proxies = [
      'daily-forecast',
      'historical-data',
      'loc-lookup',
      'wb-indicators',
      'soil-properties',
      'sentinel',
      'config-status',
    ];
    for (const name of proxies) {
      const source = readFileSync(path.join(FUNCTIONS_DIR, `${name}.ts`), 'utf8');
      expect(source, `${name} must declare path /api/${name}`).toContain(`path: '/api/${name}'`);
      expect(source, `${name} must declare a rateLimit`).toMatch(/rateLimit:\s*\{/);
      expect(source, `${name} must not send a CORS header`).not.toMatch(/Access-Control-Allow-Origin/i);
    }
  });

  it('keeps the admin model check admin-only, rate-limited and on a custom path', () => {
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'ai-model-check.ts'), 'utf8');
    expect(source).toContain("path: '/api/ai-model-check'");
    expect(source).toMatch(/rateLimit:\s*\{/);
    expect(source).not.toMatch(/Access-Control-Allow-Origin/i);
    // The token check and the admin check both come before the key is read.
    const authAt = source.indexOf('authenticate(request)');
    const adminAt = source.indexOf('isAdminUser(user)');
    const keyAt = source.indexOf('process.env.GEMINI_API_KEY');
    expect(authAt).toBeGreaterThan(-1);
    expect(adminAt).toBeGreaterThan(authAt);
    expect(keyAt).toBeGreaterThan(adminAt);
  });

  it('keeps the assistant authenticated, quota-charged, rate-limited and on a custom path', () => {
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'assistant.ts'), 'utf8');
    expect(source).toContain("path: '/api/assistant'");
    expect(source).toMatch(/rateLimit:\s*\{/);
    expect(source).not.toMatch(/Access-Control-Allow-Origin/i);
    // Token, then App Check, then the allowance, all before the model is called.
    const authAt = source.indexOf('authenticate(request)');
    const appCheckAt = source.indexOf('verifyAppCheck(request)');
    const quotaAt = source.indexOf('countAiUsageToday(');
    const turnAt = source.indexOf('runAssistantTurn(req');
    expect(authAt).toBeGreaterThan(-1);
    expect(appCheckAt).toBeGreaterThan(authAt);
    expect(quotaAt).toBeGreaterThan(appCheckAt);
    expect(turnAt).toBeGreaterThan(quotaAt);
    expect(source).toContain("recordAiUsage(user.uid, idToken, dayNumber, 'text')");
    expect(source).toContain("chargeGlobalAiCall('text', 1, undefined, user.isGuest)");
    // A safety block is a 400 with the shared safety code, so the client can recognise it.
    expect(source).toContain('jsonResponse(400, { error: SAFETY_BLOCK_MESSAGE, code: SAFETY_BLOCK_CODE })');
    // Slow feeds start before the farmer facts are awaited, and tools reuse them.
    const factsAt = source.indexOf('await loadFarmerFacts(');
    expect(source.indexOf('bulletinOnce(\'dam\').catch')).toBeGreaterThan(-1);
    expect(source.indexOf('bulletinOnce(\'dam\').catch')).toBeLessThan(factsAt);
    expect(source.indexOf('if (req.location) prefetchFeed(')).toBeLessThan(factsAt);
    expect(source).toContain('reading: req.today');
    expect(source).toContain('quickAnswer: quickAnswerFromTools');
    // The last call keeps the declarations and turns calling off with mode NONE.
    expect(source).toContain('FunctionCallingConfigMode.NONE');
    expect(source).not.toMatch(/tools:\s*null/);
    // Helpers live in _shared/, never next to the functions.
    expect(topLevelFiles).not.toContain('assistant-core.ts');
    expect(topLevelFiles).not.toContain('assistant-tools.ts');
    expect(topLevelFiles).not.toContain('assistant-actions.ts');
  });

  it('keeps the assistant tools read-only on Firestore (Phase 10 proposals are saved by the app, not the server)', () => {
    const shared = path.join(FUNCTIONS_DIR, '_shared');
    for (const file of ['assistant-tools.ts', 'assistant-actions.ts', 'assistant-core.ts']) {
      const source = readFileSync(path.join(shared, file), 'utf8');
      expect(source, `${file} must not send a write method`).not.toMatch(/method:\s*['"](POST|PATCH|PUT|DELETE)['"]/i);
      expect(source, `${file} must not commit or batch-write`).not.toMatch(/:commit\b|:batchWrite\b|toFirestoreValue|toFirestoreFields|toFirestoreDocument/);
    }
    const actions = readFileSync(path.join(shared, 'assistant-actions.ts'), 'utf8');
    expect(actions).not.toMatch(/adminFetch/);
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'assistant.ts'), 'utf8');
    expect(source).not.toMatch(/method:\s*['"](PATCH|PUT|DELETE)['"]/i);
    // The amount guard: the farmer's own words (new message + last 2 user turns) reach the proposal tools.
    expect(source).toContain('farmerTexts: farmerTextsOf(req)');
  });

  it('mirrors /api/assistant in the dev server with the same handler', () => {
    const server = readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf8');
    expect(server).toContain('import assistantHandler from "./netlify/functions/assistant.ts"');
    expect(server).toMatch(/app\.post\("\/api\/assistant",[^\n]*callFetchHandler\(assistantHandler/);
  });

  it('keeps the live tool endpoint authenticated, App-Check-gated, rate-limited, AI-free, quota-free and mirrored', () => {
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'live-tool.ts'), 'utf8');
    expect(source).toContain("path: '/api/live-tool'");
    expect(source).toMatch(/rateLimit:\s*\{\s*windowLimit:\s*60,\s*windowSize:\s*60/);
    expect(source).not.toMatch(/Access-Control-Allow-Origin/i);
    expect(source).toMatch(/\bauthenticate,/);
    expect(source).toMatch(/\bverifyAppCheck,/);
    // The core: token, then App Check, then the body; never a model call or the farmer's allowance.
    const core = readFileSync(path.join(FUNCTIONS_DIR, '_shared', 'live-tools.ts'), 'utf8');
    const authAt = core.indexOf('deps.authenticate(request)');
    const appCheckAt = core.indexOf('deps.verifyAppCheck(request)');
    const bodyAt = core.indexOf('request.text()');
    expect(authAt).toBeGreaterThan(-1);
    expect(appCheckAt).toBeGreaterThan(authAt);
    expect(bodyAt).toBeGreaterThan(appCheckAt);
    expect(core).toContain('validateTodayReading(body.today, nowMs)');
    for (const file of [source, core]) {
      expect(file).not.toMatch(/@google\/genai|GEMINI_API_KEY|recordAiUsage|chargeGlobalAiCall|countAiUsageToday/);
      expect(file).not.toMatch(/method:\s*['"](POST|PATCH|PUT|DELETE)['"]/i);
    }
    expect(topLevelFiles).not.toContain('live-tools.ts');
    const server = readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf8');
    expect(server).toContain('import liveToolHandler from "./netlify/functions/live-tool.ts"');
    expect(server).toMatch(/const liveToolLimiter = rateLimit\(/);
    expect(server).toMatch(/app\.post\("\/api\/live-tool", liveToolLimiter,[^\n]*callFetchHandler\(liveToolHandler/);
  });

  it('keeps the expert alert authenticated, App-Check-gated, rate-limited, AI-free and mirrored', () => {
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'expert-alert.ts'), 'utf8');
    expect(source).toContain("path: '/api/expert-alert'");
    expect(source).toMatch(/rateLimit:\s*\{\s*windowLimit:\s*10,\s*windowSize:\s*60/);
    expect(source).not.toMatch(/Access-Control-Allow-Origin/i);
    expect(source).toMatch(/\bauthenticate,/);
    expect(source).toMatch(/\bverifyAppCheck,/);
    // The core: token, then App Check, then the limits, then the body.
    const core = readFileSync(path.join(FUNCTIONS_DIR, '_shared', 'expert-alert-core.ts'), 'utf8');
    const authAt = core.indexOf('deps.authenticate(request)');
    const appCheckAt = core.indexOf('deps.verifyAppCheck(request)');
    const limitAt = core.indexOf('countHourly(`uid|');
    const bodyAt = core.indexOf('request.text()');
    expect(authAt).toBeGreaterThan(-1);
    expect(appCheckAt).toBeGreaterThan(authAt);
    expect(limitAt).toBeGreaterThan(appCheckAt);
    expect(bodyAt).toBeGreaterThan(limitAt);
    // The only write is the alertedAt mark, guarded by the update time.
    expect(core).toContain("updateMask: { fieldPaths: ['alertedAt'] }");
    expect(core).toContain('currentDocument: { updateTime }');
    expect(core).not.toMatch(/method:\s*['"](PATCH|PUT|DELETE)['"]/i);
    for (const file of [source, core]) {
      expect(file).not.toMatch(/@google\/genai|GEMINI_API_KEY|recordAiUsage|chargeGlobalAiCall|countAiUsageToday/);
    }
    expect(topLevelFiles).not.toContain('expert-alert-core.ts');
    const server = readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf8');
    expect(server).toContain('import expertAlertHandler from "./netlify/functions/expert-alert.ts"');
    expect(server).toMatch(/const expertAlertLimiter = rateLimit\(/);
    expect(server).toMatch(/app\.post\("\/api\/expert-alert", expertAlertLimiter,[^\n]*callFetchHandler\(expertAlertHandler/);
  });

  it('keeps the live summary authenticated, App-Check-gated, validated before the charge, rate-limited and mirrored', () => {
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'live-summary.ts'), 'utf8');
    expect(source).toContain("path: '/api/live-summary'");
    expect(source).toMatch(/rateLimit:\s*\{/);
    expect(source).not.toMatch(/Access-Control-Allow-Origin/i);
    // Token, App Check, the body check, then the allowance and the charge, all before the model call.
    const authAt = source.indexOf('authenticate(request)');
    const appCheckAt = source.indexOf('verifyAppCheck(request)');
    const validateAt = source.indexOf('validateLiveSummaryRequest(raw)');
    const quotaAt = source.indexOf('countAiUsageToday(');
    const runAt = source.indexOf('runLiveSummary(req');
    expect(authAt).toBeGreaterThan(-1);
    expect(appCheckAt).toBeGreaterThan(authAt);
    expect(validateAt).toBeGreaterThan(appCheckAt);
    expect(quotaAt).toBeGreaterThan(validateAt);
    expect(runAt).toBeGreaterThan(quotaAt);
    expect(source).toContain("recordAiUsage(user.uid, idToken, dayNumber, 'text')");
    expect(source).toContain("chargeGlobalAiCall('text', 1, undefined, user.isGuest)");
    expect(source).toContain('jsonResponse(400, { error: SAFETY_BLOCK_MESSAGE, code: SAFETY_BLOCK_CODE })');
    expect(topLevelFiles).not.toContain('live-summary-core.ts');
    const server = readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf8');
    expect(server).toContain('import liveSummaryHandler from "./netlify/functions/live-summary.ts"');
    expect(server).toMatch(/app\.post\("\/api\/live-summary", aiLimiter,[^\n]*callFetchHandler\(liveSummaryHandler/);
  });

  it('keeps the briefing endpoint authenticated, App-Check-gated, rate-limited, on a custom path and AI-free', () => {
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'briefing.ts'), 'utf8');
    expect(source).toContain("path: '/api/briefing'");
    expect(source).toMatch(/rateLimit:\s*\{/);
    expect(source).not.toMatch(/Access-Control-Allow-Origin/i);
    const authAt = source.indexOf('authenticate(request)');
    const appCheckAt = source.indexOf('verifyAppCheck(request)');
    const bodyAt = source.indexOf('request.text()');
    expect(authAt).toBeGreaterThan(-1);
    expect(appCheckAt).toBeGreaterThan(authAt);
    expect(bodyAt).toBeGreaterThan(appCheckAt);
    expect(source).toContain('validateBriefingRequest(raw');
    // The `today` reading is checked exactly like /api/assistant's.
    expect(readFileSync(path.join(FUNCTIONS_DIR, '_shared', 'briefing-job.ts'), 'utf8')).toContain('validateTodayReading(body.today, nowMs)');
    // Never an AI call and never the farmer's AI allowance.
    expect(source).not.toMatch(/@google\/genai|GEMINI_API_KEY|recordAiUsage|chargeGlobalAiCall|countAiUsageToday/);
    expect(source).not.toMatch(/method:\s*['"](POST|PATCH|PUT|DELETE)['"]/i);
    expect(topLevelFiles).not.toContain('briefing-job.ts');
    expect(topLevelFiles).not.toContain('briefing-model.ts');
    expect(topLevelFiles).not.toContain('farm-feeds.ts');
  });

  it('runs the daily briefing on its schedule, only when push is configured, never charging the farmer', () => {
    const source = readFileSync(path.join(FUNCTIONS_DIR, 'briefing-daily.ts'), 'utf8');
    // Six passes, 05:30 to 05:55 in Dhaka.
    expect(source).toContain("schedule: '30-59/5 23 * * *'");
    expect(source).not.toMatch(/\bpath:\s*'/);
    expect(source).toContain('pushConfigured()');
    expect(source).not.toMatch(/recordAiUsage|countAiUsageToday/);
    expect(source).toMatch(/export\s+default\b/);
  });

  it('mirrors /api/briefing in the dev server with the same handler', () => {
    const server = readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf8');
    expect(server).toContain('import briefingHandler from "./netlify/functions/briefing.ts"');
    expect(server).toMatch(/app\.post\("\/api\/briefing",[^\n]*callFetchHandler\(briefingHandler/);
    // With its own per-IP limiter, like the other API routes there.
    expect(server).toMatch(/const briefingLimiter = rateLimit\(/);
    expect(server).toMatch(/app\.post\("\/api\/briefing", briefingLimiter,/);
  });

  it('gives the dev server no route code of its own: every /api route runs a Netlify handler', () => {
    const server = readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf8');
    const routes = server.split(/\r?\n/).filter((line) => /app\.(get|post|all)\("\/api\//.test(line) && !line.includes('"/api/health"'));
    expect(routes.length).toBeGreaterThan(15);
    for (const line of routes) expect(line).toMatch(/=> call(Fetch|Event)Handler\(\w+, req, res\)\);$/);
    // One route per function, except the scheduled ones.
    const imported = [...server.matchAll(/from "\.\/netlify\/functions\/([a-z0-9-]+)\.ts"/g)].map((m) => m[1]).sort();
    const scheduled = ['briefing-daily', 'price-refresh', 'price-snapshot', 'push-daily'];
    expect(imported).toEqual(topLevelFiles.map((f) => f.replace(/\.[^.]+$/, '')).filter((f) => !scheduled.includes(f)).sort());
  });

  it.each(subDirs)('subdirectory %s is not treated as a function', (dir) => {
    const inner = readdirSync(path.join(FUNCTIONS_DIR, dir));
    const offending = inner.filter((f) => {
      const base = f.replace(/\.[^.]+$/, '');
      return base === 'index' || base === dir;
    });
    expect(offending, `${dir}/ must not hold index.* or ${dir}.*`).toEqual([]);
  });
});
