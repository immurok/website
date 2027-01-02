// Redirects /download/<target> to the latest GitHub release asset for that
// platform, so the download page never has to be edited when a new version
// ships.
//
// GET /download/mac        -> latest .pkg from immurok/app-macos
// GET /download/win-x64    -> latest *-x64-setup.exe from immurok/app-win
// GET /download/win-arm64  -> latest *-arm64-setup.exe from immurok/app-win
// GET /download/linux-deb-x64    -> latest *_amd64.deb from immurok/app-linux-rs
// GET /download/linux-deb-arm64  -> latest *_arm64.deb
// GET /download/linux-rpm-x64    -> latest *.x86_64.rpm
// GET /download/linux-rpm-arm64  -> latest *.aarch64.rpm
// GET /download/linux-arch-x64   -> latest *-x86_64.pkg.tar.zst (Arch / pacman)
// GET /download/linux-arch-arm64 -> latest *-aarch64.pkg.tar.zst
// GET /download/firmware         -> latest *.imfw from immurok/firmware
//
// Add ?channel=beta to get the newest published release of any kind, i.e. the
// current pre-release when one is out, otherwise the latest stable build:
// GET /download/win-x64?channel=beta -> newest *-x64-setup.exe, betas included
// The download page's Stable / Beta switch (js/download.js) adds the parameter.
//
// GET /download/versions returns the current version of every product on both
// channels as JSON, for the version labels on the download page:
//   { "mac": { "stable": "1.6.17", "beta": "1.6.18-beta.2" }, "win": {...},
//     "linux": {...}, "firmware": {...} }
// "beta" is the newest published release of any kind, so it equals "stable"
// when no pre-release is newer. A product GitHub could not answer for is left
// out. Cached like the redirects.
//
// Resolved URLs are cached at Cloudflare's edge (Cache API) under two keys:
//   * a fresh copy (CACHE_TTL) that normally answers requests, and
//   * a long-lived copy (STALE_TTL) used as a fallback when GitHub cannot be
//     reached or answers with an error.
//
// GITHUB_TOKEN (Pages secret) MUST be set in production. Without it the
// request is unauthenticated and GitHub rate-limits it per source IP
// (60 req/hour). Workers share Cloudflare's egress IPs with every other
// Worker on the platform, so that quota is almost always already exhausted
// by other tenants and the lookup fails with 403 regardless of our own
// traffic. A fine-grained token with no permissions is enough for public
// repos and raises the limit to 5000 req/hour, counted per token.
//
// When the lookup fails and no stale copy exists either, the user is sent to
// the repo's releases page instead of getting a 502, and that fallback is
// cached briefly so a cold edge node does not hammer GitHub on every request.

const TARGETS = {
  'mac': { repo: 'immurok/app-macos', match: /\.pkg$/i },
  'win-x64': { repo: 'immurok/app-win', match: /-x64-setup\.exe$/i },
  'win-arm64': { repo: 'immurok/app-win', match: /-arm64-setup\.exe$/i },
  'linux-deb-x64': { repo: 'immurok/app-linux-rs', match: /_amd64\.deb$/i },
  'linux-deb-arm64': { repo: 'immurok/app-linux-rs', match: /_arm64\.deb$/i },
  'linux-rpm-x64': { repo: 'immurok/app-linux-rs', match: /\.x86_64\.rpm$/i },
  'linux-rpm-arm64': { repo: 'immurok/app-linux-rs', match: /\.aarch64\.rpm$/i },
  'linux-arch-x64': { repo: 'immurok/app-linux-rs', match: /-x86_64\.pkg\.tar\.zst$/i },
  'linux-arch-arm64': { repo: 'immurok/app-linux-rs', match: /-aarch64\.pkg\.tar\.zst$/i },
  'firmware': { repo: 'immurok/firmware', match: /\.imfw$/i },
};

const CACHE_TTL = 600;             // seconds, normal re-resolve interval
const STALE_TTL = 7 * 24 * 3600;   // seconds, last-known-good fallback
const FAILURE_TTL = 60;            // seconds, back off after a failed lookup

function redirect(location, ttl) {
  return new Response(null, {
    status: 302,
    headers: {
      'Location': location,
      'Cache-Control': `public, max-age=${ttl}`,
    },
  });
}

function githubHeaders(env) {
  const headers = {
    'User-Agent': 'immurok-website',
    'Accept': 'application/vnd.github+json',
  };
  if (env.GITHUB_TOKEN) headers['Authorization'] = `Bearer ${env.GITHUB_TOKEN}`;
  return headers;
}

function githubError(apiRes, env) {
  return new Error(`GitHub API ${apiRes.status} ` +
    `(ratelimit remaining=${apiRes.headers.get('x-ratelimit-remaining')}, ` +
    `token=${env.GITHUB_TOKEN ? 'yes' : 'NO'})`);
}

async function resolveLatestAsset(target, env) {
  const apiRes = await fetch(`https://api.github.com/repos/${target.repo}/releases/latest`, { headers: githubHeaders(env) });
  if (!apiRes.ok) throw githubError(apiRes, env);
  const release = await apiRes.json();
  const asset = (release.assets || []).find((a) => target.match.test(a.name));
  if (!asset) throw new Error(`no asset matching ${target.match} in ${release.tag_name}`);
  return asset.browser_download_url;
}

// Beta channel: /releases/latest never returns a pre-release, so list the
// recent releases and take the newest published one (pre-release or not) that
// carries a matching asset.
async function resolveNewestAsset(target, env) {
  const apiRes = await fetch(`https://api.github.com/repos/${target.repo}/releases?per_page=20`, { headers: githubHeaders(env) });
  if (!apiRes.ok) throw githubError(apiRes, env);
  const releases = (await apiRes.json())
    .filter((r) => !r.draft && r.published_at)
    .sort((a, b) => (a.published_at < b.published_at ? 1 : -1));
  for (const release of releases) {
    const asset = (release.assets || []).find((a) => target.match.test(a.name));
    if (asset) return asset.browser_download_url;
  }
  throw new Error(`no release with an asset matching ${target.match}`);
}

// One product per download card (plus firmware); any asset pattern of the
// product will do, it only proves the release carries installers.
const PRODUCTS = {
  mac: TARGETS['mac'],
  win: TARGETS['win-x64'],
  linux: TARGETS['linux-deb-x64'],
  firmware: TARGETS['firmware'],
};

function json(body, ttl) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttl}`,
    },
  });
}

async function resolveVersions(env) {
  const out = {};
  await Promise.all(Object.entries(PRODUCTS).map(async ([key, target]) => {
    try {
      const apiRes = await fetch(`https://api.github.com/repos/${target.repo}/releases?per_page=20`, { headers: githubHeaders(env) });
      if (!apiRes.ok) throw githubError(apiRes, env);
      const releases = (await apiRes.json())
        .filter((r) => !r.draft && r.published_at && (r.assets || []).some((a) => target.match.test(a.name)))
        .sort((a, b) => (a.published_at < b.published_at ? 1 : -1));
      const ver = (r) => (r ? String(r.tag_name).replace(/^v/i, '') : null);
      const stable = ver(releases.find((r) => !r.prerelease));
      const beta = ver(releases[0]);
      if (stable || beta) out[key] = { stable, beta };
    } catch (err) {
      console.error(`download/versions ${key}: ${err.message}`);
    }
  }));
  return out;
}

async function versionsResponse(env) {
  const cache = caches.default;
  const freshKey = new Request('https://immurok-download-cache.internal/versions');
  const staleKey = new Request('https://immurok-download-cache.internal/stale/versions');
  const fresh = await cache.match(freshKey);
  if (fresh) return fresh;

  const versions = await resolveVersions(env);
  if (Object.keys(versions).length === Object.keys(PRODUCTS).length) {
    await cache.put(freshKey, json(versions, CACHE_TTL));
    await cache.put(staleKey, json(versions, STALE_TTL));
    return json(versions, CACHE_TTL);
  }
  // Partial or empty answer: prefer the last complete one, and back off.
  const stale = await cache.match(staleKey);
  const fallback = stale ? json(await stale.json(), FAILURE_TTL) : json(versions, FAILURE_TTL);
  await cache.put(freshKey, fallback.clone());
  return fallback;
}

export async function onRequestGet({ params, env, request }) {
  if (params.target === 'versions') return versionsResponse(env);
  const target = TARGETS[params.target];
  if (!target) return new Response('not found', { status: 404 });

  const beta = new URL(request.url).searchParams.get('channel') === 'beta';
  const slot = beta ? `beta/${params.target}` : params.target;

  const cache = caches.default;
  const freshKey = new Request(`https://immurok-download-cache.internal/${slot}`);
  const staleKey = new Request(`https://immurok-download-cache.internal/stale/${slot}`);

  const fresh = await cache.match(freshKey);
  if (fresh) return fresh;

  try {
    const url = await (beta ? resolveNewestAsset(target, env) : resolveLatestAsset(target, env));
    await cache.put(freshKey, redirect(url, CACHE_TTL));
    await cache.put(staleKey, redirect(url, STALE_TTL));
    return redirect(url, CACHE_TTL);
  } catch (err) {
    console.error(`download/${slot}: ${err.message}`);
    const stale = await cache.match(staleKey);
    const fallback = stale
      ? redirect(stale.headers.get('Location'), FAILURE_TTL)
      : redirect(`https://github.com/${target.repo}/releases${beta ? '' : '/latest'}`, FAILURE_TTL);
    await cache.put(freshKey, fallback.clone());
    return fallback;
  }
}
