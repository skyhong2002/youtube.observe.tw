"""Root-owned systemd adapter. Use the existing pinned vocabulary worker."""
from pathlib import Path
import json, runpy, sys, re
worker = runpy.run_path('/usr/local/lib/youtube-board-ts-worker/ts-worker.py')
path = Path('/srv/youtube-board-ts/trends/trend.sqlite.register.json')
if not path.exists():
    sys.exit(0)
if not path.is_file() or path.is_symlink() or path.stat().st_size > 12 * 1024 * 1024:
    raise SystemExit('Invalid catalog input')
if sys.argv[1:] not in (['--execute'], ['--preview']):
    raise SystemExit('Specify --preview or --execute')
execute=sys.argv[1]=='--execute'
stamp=Path('/var/lib/youtube-board-catalog/version')
version=json.loads(path.read_bytes())['id']
if not isinstance(version, str) or not re.fullmatch('trends-[a-f0-9]{64}', version):
    raise SystemExit('Invalid catalog id')
if execute and stamp.exists() and stamp.read_text()==version:
    sys.exit(0)
script="""import {registerCatalog} from './jobs/src/register-catalog.ts';
try {console.log(JSON.stringify(await registerCatalog('/input/trend.sqlite.register.json',process.env.CATALOG_EXECUTE==='true')));}
catch(e){console.error('CATALOG_REGISTRATION_FAILED',/^[A-Z_0-9]+$/.test(e.code)?e.code:e.name);process.exitCode=1;}"""
result=worker['container']('quality',script,{'CATALOG_EXECUTE':str(execute).lower()},60,
    ['-v', str(path.parent)+':/input:ro'])
if result.get('id')!=version or result.get('pointerChanged')!=False:
    raise SystemExit('Registration mismatch')
if execute and result.get('registered'):
    stamp.parent.mkdir(mode=0o700,exist_ok=True)
    stamp.write_text(version)
print(json.dumps(result))
