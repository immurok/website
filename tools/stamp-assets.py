#!/usr/bin/env python3
"""Keep ?v=<hash> on /css and /js references in the hand-written pages.

Cloudflare Pages serves our CSS and JS as `max-age=14400, must-revalidate`
with no hash in the filename, so for four hours after a deploy a returning
visitor can run new HTML against their cached old assets. That does not
degrade gracefully: markup written for rules the old stylesheet lacks renders
as unstyled text, which is how the pre-order progress track shipped broken on
2026-11-06. A query string per asset makes a changed file a new URL while an
unchanged one keeps its cache.

build-pages.py and build-lang-pages.py stamp the pages they generate. This
covers the rest: the hand-written pages and the Hugo partial every blog post
is built from. Blog output only picks up a new hash on the next `hugo` run,
which is fine — the partial is the source of truth.

Usage:
    python3 tools/stamp-assets.py          # rewrite stale ?v= values
    python3 tools/stamp-assets.py --check  # exit 1 if any are stale
"""

import argparse
import importlib.util
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# Pages no generator owns. Paths are relative to website/.
TARGETS = [
    'index.html',
    '404.html',
    'download/index.html',
    os.path.join('blog-src', 'themes', 'immurok', 'layouts', 'partials', 'head.html'),
]

# href="/css/style.css" / src="js/main.js" / src="/js/shop.js?v=deadbeef"
REF = re.compile(r'(?P<attr>href|src)="(?P<path>/?(?:css|js)/[A-Za-z0-9._-]+)(?:\?v=[0-9a-f]+)?"')

# The blog's own stylesheet is referenced through a Hugo expression, so the
# regex above cannot see it. Hash the theme's source file rather than Hugo's
# copy of it: stamping runs before `hugo`, so the copy may be a build behind.
HUGO_REF = re.compile(r'(?P<expr>\{\{ "css/blog\.css" \| relURL \}\})(?:\?v=[0-9a-f]+)?')
HUGO_SRC = os.path.join('blog-src', 'themes', 'immurok', 'static', 'css', 'blog.css')

_spec = importlib.util.spec_from_file_location('build_pages', os.path.join(HERE, 'build-pages.py'))
_bp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_bp)


def stamped(text):
    def sub(m):
        return '%s="%s"' % (m.group('attr'), _bp.stamp(m.group('path')))
    text = REF.sub(sub, text)
    v = _bp.asset_version(HUGO_SRC)
    if v:
        text = HUGO_REF.sub(lambda m: m.group('expr') + '?v=' + v, text)
    return text


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    args = ap.parse_args()
    stale = []
    for rel in TARGETS:
        path = os.path.join(ROOT, rel)
        if not os.path.exists(path):
            continue
        with open(path, encoding='utf-8') as fh:
            current = fh.read()
        new = stamped(current)
        if current == new:
            continue
        if args.check:
            stale.append(rel)
            continue
        with open(path, 'w', encoding='utf-8') as fh:
            fh.write(new)
        print('stamped %s' % rel)
    if args.check:
        if stale:
            print('stale asset versions: %s' % ', '.join(stale), file=sys.stderr)
            return 1
        print('asset versions up to date')
    return 0


if __name__ == '__main__':
    sys.exit(main())
