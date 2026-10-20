"""Build current baseline and app-private candidate; output must be outside the checkout.

JAVA_HOME/ANDROID_HOME must identify the same JDK/SDK for both builds.
Usage: python3 scripts/compare-r8-releases.py /absolute/evidence/directory
No web builds, native sync, resources or dependency versions are changed.
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]).resolve()
if out == root or root in out.parents or out.exists():
    raise SystemExit('Use a new evidence directory outside the project')
out.mkdir(parents=True)
consumer = root / 'node_modules/@capacitor/android/capacitor/proguard-rules.pro'
source = consumer.read_text()
start = source.index('-keep,allowoptimization public class !com.algo.insight.**')
end = source.index('\n\n# Rules for Capacitor v2', start)
baseline = source[:start] + '-keep,allowoptimization public class * extends com.getcapacitor.Plugin { *; }' + source[end:]
command = ['./android/gradlew', '-p', 'android', 'clean', ':app:bundleRelease', ':app:dependencies',
           '--configuration', 'releaseRuntimeClasspath', '--no-daemon', '--console=plain', '--stacktrace']
try:
    for label, rules in [('baseline', baseline), ('optimized', source)]:
        consumer.write_text(rules)
        dest = out / label
        dest.mkdir()
        with (dest / 'build.log').open('w') as log:
            result = subprocess.run(command, cwd=root, env=os.environ.copy(), stdout=log, stderr=subprocess.STDOUT)
        for folder, name in [(root / 'android/app/build', 'app-build'), (root / 'android/build', 'root-build')]:
            if folder.exists():
                shutil.move(str(folder), dest / name)
        if result.returncode:
            raise RuntimeError(f'{label} failed; inspect {dest / "build.log"}')
        subprocess.run([sys.executable, str(root / 'scripts/measure-dex.py'),
                        str(dest / 'app-build/outputs/bundle/release/app-release.aab'),
                        str(dest / 'metrics.json')], check=True)
finally:
    consumer.write_text(source)