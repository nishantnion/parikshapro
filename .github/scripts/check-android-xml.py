#!/usr/bin/env python3
"""Fail if any Android resource file is not well-formed XML.

The Android resource merge is far stricter than it looks. A "--" anywhere
inside an XML comment is illegal, so writing a CSS custom property the obvious
way — --accent — in a comment aborts :app:mergeDebugResources and takes the
whole APK build with it.

That has now broken the APK twice, both times only visible on master, because
the APK workflow runs on push to master and never on a pull request. This check
runs in CI on every PR so the failure surfaces before the merge, not after.
"""
import glob
import sys
import xml.dom.minidom

ROOT = 'frontend/android/app/src/main'

files = sorted(glob.glob(f'{ROOT}/**/*.xml', recursive=True))
if not files:
    sys.exit(f'No XML found under {ROOT} — has the Android project moved?')

bad = []
for path in files:
    try:
        xml.dom.minidom.parse(path)
    except Exception as err:
        bad.append((path, err))

print(f'Checked {len(files)} Android XML resources under {ROOT}.')
if bad:
    print('::error::Malformed Android XML — the APK build will fail on this:')
    for path, err in bad:
        print(f'  {path}: {err}')
    sys.exit(1)
print('All well-formed.')
