#!/bin/sh
# PAK rc13, user-managed Linux installation. Run a trusted copy from ~/Desktop/deploy.sh.
# bash ~/Desktop/deploy.sh --check
# bash ~/Desktop/deploy.sh --apply
# Optional for either command: --git <reviewed 40-character commit SHA>
set -eu
py="$HOME/Desktop/venv/bin/python"
if [ ! -x "$py" ]; then
    echo "Missing PAK interpreter: $py" >&2
    exit 1
fi
exec "$py" -I -B - "$@" <<'PAK_PY'
"""Deploy matched software. Optional OEE v1 installation needs --apply --enable-oee."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import select
import shutil
import signal
import socket
import subprocess as sp
import sys
import tempfile
import time
from urllib.parse import urlsplit

HOME = Path.home()
DESK = HOME / "Desktop"
DATA = DESK / "PAK-data"
CONFIG = DATA / "backend.env"
LOGS = DATA / "logs"
PID = LOGS / "uvicorn.pid"
BACK = DESK / "backend"
UI = DESK / "UI"
PY = str(DESK / "venv/bin/python")
REPO = "https://github.com/amiraliira/my-project.git"
DB = "pak_maintenance"
DOCKER = ["docker", "--host", "unix:///var/run/docker.sock"]
LIVE = "FanipakDB"
SOCKET = "/var/run/postgresql"
ENV = {k:v for k,v in os.environ.items() if not k.startswith(("PAK_", "PYTHON", "UVICORN_"))}
ENV.update(PAK_ENV_FILE=str(CONFIG), PYTHONDONTWRITEBYTECODE="1",
           PIP_DISABLE_PIP_VERSION_CHECK="1", GIT_TERMINAL_PROMPT="0")
PAUSED = dict(ENV, PAK_AUTOMATIC_BACKUP_ENABLED="false", PAK_SCHEDULING_ENABLED="false")

def info(*parts):
    print(*parts, flush=True)

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def command(args, *, label, cwd=None, env=ENV, allowed=(0,), timeout=300, **kwargs):
    # Child output can contain database details. Never echo it on a failure.
    try:
        result = sp.run(args, cwd=cwd, env=env, timeout=timeout, stderr=sp.PIPE,
                        **{"stdout":sp.PIPE, **kwargs})
    except (OSError,sp.TimeoutExpired) as exc:
        raise RuntimeError(f"{label} failed ({type(exc).__name__})") from None
    require(result.returncode in allowed, f"{label} failed (exit {result.returncode})")
    return result

def docker(*args, **kw):
    return command([*DOCKER,*args], **kw)

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def tool(folder, name, *args, **kw):
    if name=="check_installation":
        label="Dependency or configuration check. See backend/README.md"
    elif name=="check_database":
        label="PostgreSQL check (see tools/check_database.py for core and OEE status)"
    else:
        label=name
    return command([PY,"-B","tools/"+name+".py",*args], label=label, cwd=folder, **kw)

def checkout(commit, dest):
    require(re.fullmatch("[0-9a-f]{40}", commit), "Use the full reviewed Git commit SHA")
    def git(*args):
        return command(["git","-C",str(dest),*args],label="Git "+args[0]).stdout
    dest.mkdir()
    git("init","-q")
    git("fetch","--no-tags","--depth=1",REPO,"refs/heads/develop")
    require(git("rev-parse","FETCH_HEAD").decode().strip()==commit, "The approved SHA is not the tip of my-project/develop. Review the current commit.")
    git("checkout","-q","--detach",commit)
    return dest

def stage(source, root):
    require(source.is_dir() and source.resolve()==source, "Choose an extracted, trusted release folder")
    require((source/"source-manifest.json").is_file(), "Missing source-manifest.json. Use the complete release.")
    # Verify a private snapshot. Unlisted local files, .env, caches and secrets never get copied.
    manifest=json.loads((source/"source-manifest.json").read_bytes())
    for name, spec in manifest["files"].items():
        parts=name.split("/")
        require(not any(p in ("",".","..") for p in parts) and "\\" not in name
                and not any(p in (".env","backend.env","PAK-data","pm-originals","seed",".git") for p in parts),
                "Unsafe release path")
        src=source/name
        require(src.resolve()==src and src.is_file(), f"Missing or linked release file {name}")
        target=root/name
        target.parent.mkdir(parents=True,exist_ok=True)
        with src.open("rb") as a, target.open("xb") as b:
            shutil.copyfileobj(a,b)
        require(target.stat().st_size==spec["bytes"] and digest(target)==spec["sha256"],
                f"Release mismatch in {name}")
    (root/"source-manifest.json").write_text(json.dumps(manifest),encoding="utf-8")
    tool(root,"verify_source")
    rel=json.loads((root/"RELEASE.json").read_bytes())
    require((rel["applicationVersion"],rel["coreSchemaVersion"],rel["apiVersion"])==("2.0.0-rc.13",13,8)
            and rel["packageRevision"]>=7 and not rel["startupMigrates"]
            and {"pm-manual-weekly-release-v1","pm-substitute-approval-v1","oee-machine-entry-v1"} <= set(rel["requiredCapabilities"])
            and rel["deploymentTool"].get("source")=="amiraliira/my-project"
            and rel["deploymentTool"].get("branch")=="develop",
            "Unsupported release. Use the manual upgrade procedure.")
    info("Verified",rel["applicationVersion"],rel.get("patch",""),"manifest",digest(source/"source-manifest.json"))
    return rel

def diagnose(folder):
    result=tool(folder,"check_database","--json",allowed=(0,2))
    report=json.loads(result.stdout)
    require((result.returncode,report["status"]) in ((0,"ready"),(2,"oee-missing"))
            and report["coreVerified"] and report["coreMarkers"]==[13]
            and report["database"]==DB and report["login"]=="pak" and not report["processOverrides"]
            and report["oee"]["status"]==report["status"],
            "Database contract is not ready. Inspect tools/check_database.py.")
    if report["status"]=="ready":
        lines=report["oee"]["activeLineCount"]
        info("OEE v1 ready. Active lines:",lines)
        if lines==0:
            info("A planner or technical head can add machines manually or match an XLSX file before entry.")
    return report["status"]

def preflight(folder,enable_oee=False):
    command([PY,"-B","-m","pip","check"],cwd=folder,label="Virtual environment")
    tool(folder,"check_installation","--config")
    # Use the same config reader as the candidate runtime, before any database connection.
    sys.path.insert(0,str(folder))
    import app
    from app.settings import load_config
    from pak_maintenance.database import Database
    config=load_config(environ=ENV)
    db=config.database
    endpoint=urlsplit(config.listen_url)
    require(db.host in ("127.0.0.1","localhost") and db.port==5432 and db.database==DB and db.user=="pak",
            "Expected local PostgreSQL on 5432, database pak_maintenance, login pak")
    require(not config.development and not config.scheduling_enabled,
            "Expected production settings with manual PM issuance. Check backend.env.")
    require(endpoint.scheme=="http" and endpoint.hostname=="192.168.12.92" and endpoint.port in (None,80),
            "This package targets the existing HTTP Nginx server at 192.168.12.92")
    verify_data_paths(config)
    status=diagnose(folder)
    info("Core 13 verified.",status)
    if status=="oee-missing":
        info("OEE v1 installation planned after the restore drill." if enable_oee else
             "OEE absent. Use --enable-oee with --apply to install it.")
    meta=json.loads(docker("inspect","--type","container",LIVE,label="Inspect FanipakDB").stdout)[0]
    cid,image=meta["Id"],meta["Image"]
    require(meta["State"]["Running"] and re.fullmatch("sha256:[0-9a-f]{64}",image)
            and re.fullmatch("[0-9a-f]{64}",cid),"Invalid PostgreSQL container identity")
    docker("image","inspect",image,"--format","{{.Id}}",label="Check local restore image")
    # A name alone would not prove the backup covers the DB used by the app.
    nonce="pak_probe_"+secrets.token_hex(12)
    with Database(db).transaction(write=False) as c:
        pid=int(c.scalar("SELECT pg_backend_pid()"))
        c.scalar("SELECT set_config('application_name',:name,true)",{"name":nonce})
        proof=sql(cid,"admin",DB,f"SELECT count(*) FROM pg_stat_activity WHERE pid={pid} "
                  f"AND datname='{DB}' AND usename='pak' AND application_name='{nonce}'")
        require(proof.strip()==b"1","The Docker container does not match the runtime database")
    return cid,image,endpoint.netloc

def sql(cid,role,db,query):
    return docker("exec",cid,"psql","-X","-qAt","-w","-v","ON_ERROR_STOP=1",
                  "-h",SOCKET,"-U",role,"-d",db,"-c",query,label="PostgreSQL verification").stdout

OEE_TABLES={"oee_module","oee_lines","oee_sheets","oee_sheet_revisions"}

def install_oee(folder,cid,reference):
    # Called only by --apply --enable-oee after a successful restore and data comparison.
    before=json.loads(reference.read_bytes())
    old=before["tables"]
    status=diagnose(folder)
    if status=="ready":
        require(OEE_TABLES<=old.keys(),"OEE changed since the backup. Check other writers.")
        return reference
    require(status=="oee-missing" and len(old)==33 and not OEE_TABLES.intersection(old),
            "OEE state differs from the verified backup")
    ddl=(folder/"schema/postgresql-oee-v1.sql").read_text(encoding="utf-8")
    # Disallow replacement of a leftover evidence function, even on a concurrent install.
    ddl=ddl.replace("CREATE OR REPLACE FUNCTION pak_oee_immutable()", "CREATE FUNCTION pak_oee_immutable()")
    transaction="""
BEGIN;
SET LOCAL search_path TO public,pg_catalog;
SET LOCAL lock_timeout='10s';
SELECT pg_advisory_xact_lock(158137761,1);
DO $guard$
BEGIN
 IF current_database()<>'pak_maintenance' OR current_user<>'admin'
    OR (SELECT array_agg(version) FROM public.schema_version) IS DISTINCT FROM ARRAY[13] THEN
   RAISE EXCEPTION 'Unexpected database, role or core schema';
 END IF;
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='pak' AND rolcanlogin AND NOT
     (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
     OR has_schema_privilege('pak','public','CREATE') THEN
   RAISE EXCEPTION 'A limited runtime role is required';
 END IF;
 IF EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
     AND relname IN ('oee_module','oee_lines','oee_sheets','oee_sheet_revisions','ix_oee_sheet_period'))
     OR to_regprocedure('public.pak_oee_immutable()') IS NOT NULL THEN
   RAISE EXCEPTION 'Existing OEE objects require review';
 END IF;
END;
$guard$;
""" + ddl + """
REVOKE ALL ON public.oee_module,public.oee_lines,public.oee_sheets,public.oee_sheet_revisions FROM PUBLIC,pak;
GRANT SELECT ON public.oee_module TO pak;
GRANT SELECT,INSERT,UPDATE ON public.oee_lines,public.oee_sheets TO pak;
GRANT SELECT,INSERT ON public.oee_sheet_revisions TO pak;
COMMIT;
"""
    checkpoint()
    info("Installing OEE v1 on the verified database. A software rollback keeps a committed module.")
    docker("exec","-i",cid,"psql","-X","-q","-w","-v","ON_ERROR_STOP=1",
           "-h",SOCKET,"-U","admin","-d",DB,input=transaction.encode("utf-8"),
           label="Guarded OEE installation")
    require(diagnose(folder)=="ready","OEE runtime verification failed. Inspect tools/check_database.py.")
    after_path=reference.with_name("after-oee.json")
    tool(folder,"check_continuity","--record",str(after_path),env=PAUSED,timeout=3600)
    after=json.loads(after_path.read_bytes())
    new=after["tables"]
    require(before["format"]==after["format"] and before["core"]==after["core"]==13
            and new.keys()==old.keys()|OEE_TABLES and all(new[k]==v for k,v in old.items())
            and all(new[k]["rows"]==int(k=="oee_module") for k in OEE_TABLES),
            "Unexpected data changes after OEE installation. Inspect both snapshots.")
    info("Verified all 33 original tables and four new OEE tables.")
    return after_path

def rehearse(image, dump, reference):
    # A disposable container uses its own empty volume, no network and no exposed ports.
    # No live database, Docker socket or host folder is mounted inside it.
    name="pak-drill-"+secrets.token_hex(10)
    env=dict(ENV,POSTGRES_PASSWORD=secrets.token_hex(32))
    tmp=docker("run","--rm","-d","--pull=never","--network","none","--name",name,
               "-e","POSTGRES_PASSWORD",image,env=env,label="Start isolated restore drill").stdout.decode().strip()
    require(re.fullmatch("[0-9a-f]{64}",tmp),"Unknown rehearsal container")
    try:
        for _ in range(90):
            r=docker("exec",tmp,"sh","-c",'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres',
                     label="Restore readiness",allowed=(0,1,2),timeout=10)
            if r.returncode==0:
                break
            time.sleep(1)
        else:
            raise RuntimeError("Restore container did not start")
        with dump.open("rb") as source:
            docker("exec","-i",tmp,"pg_restore","-w","-h",SOCKET,"-U","postgres","-d","postgres",
                   "--no-owner","--no-privileges","--exit-on-error","--single-transaction",
                   stdin=source,timeout=3600,label="Isolated restore")
        tables=json.loads(reference.read_bytes())["tables"]
        require(len(tables) in (33,37) and {"users","orders","schema_version"} <= tables.keys(),
                "Unexpected table inventory")
        for table,expected in tables.items():
            require(re.fullmatch("[a-z_][a-z0-9_]*",table),"Unexpected table name")
            query=("SET TIME ZONE 'UTC'; SET DateStyle TO 'ISO,YMD'; "
                   "SELECT encode(d,'hex') FROM (SELECT sha256(convert_to(row_to_json(t)::text,'UTF8')) d "
                   f'FROM public."{table}" t) q ORDER BY d')
            # Bound memory even for large tables. Only digests leave the temporary database.
            with tempfile.TemporaryFile(dir=dump.parent) as stream:
                docker("exec",tmp,"psql","-X","-qAt","-w","-v","ON_ERROR_STOP=1","-h",SOCKET,
                       "-U","postgres","-d","postgres","-c",query,stdout=stream,label="Compare restored "+table)
                stream.seek(0)
                count=0
                fingerprint=hashlib.sha256()
                for line in stream:
                    fingerprint.update(bytes.fromhex(line.decode()))
                    count+=1
                require(expected=={"rows":count,"sha256":fingerprint.hexdigest()},
                        "Restored data differ in "+table)
        info("Isolated restore matched",len(tables),"tables.")
    finally:
        docker("stop","-t","25",tmp,label="Stop isolated rehearsal",timeout=60)

def backup(folder,run,cid,image):
    ref=run/"before.json"
    tool(folder,"check_continuity","--record",str(ref),env=PAUSED,timeout=3600)
    dump=run/"before.dump"
    with dump.open("xb") as out:
        docker("exec",cid,"pg_dump","-w","-h",SOCKET,"-U","admin","-d",DB,"-Fc",
               stdout=out,label="PostgreSQL backup",timeout=3600)
        out.flush()
        os.fsync(out.fileno())
    require(dump.stat().st_size>0,"Empty backup")
    sha=digest(dump)
    (run/"before.dump.sha256").write_text(sha+"  before.dump\n")
    rehearse(image,dump,ref)
    require(digest(dump)==sha,"Backup changed during rehearsal")
    tool(folder,"check_continuity","--compare",str(ref),env=PAUSED,timeout=3600)
    return ref

def uvicorn(port):
    return ["app.main:app","--host","127.0.0.1","--port",str(port),"--workers","1","--no-proxy-headers"]

def serving(pid,port):
    inode=set()
    for line in Path("/proc/net/tcp").read_text().splitlines()[1:]:
        cols=line.split()
        if cols[1]==f"0100007F:{port:04X}" and cols[3]=="0A":
            inode.add("socket:["+cols[9]+"]")
    if len(inode)!=1:
        return False
    for fd in Path(f"/proc/{pid}/fd").iterdir():
        try:
            if os.readlink(fd) in inode:
                return True
        except FileNotFoundError:
            pass
    return False

def verify_running(pid):
    proc=Path("/proc")/str(pid)
    require(pid>1 and proc.is_dir() and proc.stat().st_uid==os.getuid() and (proc/"cwd").resolve()==BACK,
            "The recorded PID does not belong to this backend")
    args=(proc/"cmdline").read_bytes().rstrip(b"\0").decode().split("\0")
    prefix=args[:-len(uvicorn(5187))]
    require(args[len(prefix):]==uvicorn(5187) and prefix and
            (prefix[1:] in (["-m","uvicorn"],["-B","-m","uvicorn"],[str(Path(PY).parent/"uvicorn")]))
            and (proc/"exe").resolve()==Path(PY).resolve() and serving(pid,5187),
            "The recorded process is not the expected single-worker Uvicorn on 5187")
    entries = (pair.split(b"=", 1) for pair in (proc/"environ").read_bytes().split(b"\0") if b"=" in pair)
    return active_file(entries)

def service_socket():
    rows = [line.split() for line in Path("/proc/net/tcp").read_text().splitlines()[1:]]
    sockets = [row for row in rows if row[1] == f"0100007F:{5187:04X}" and row[3] == "0A"]
    require(sockets, "No listener on 127.0.0.1:5187. Check whether the current backend is running.")
    require(len(sockets) == 1, "Multiple listening sockets on 127.0.0.1:5187. Check for duplicate services.")
    require(sockets[0][7] == str(os.getuid()), "The 5187 listener is owned by a different account. Expected pak.")
    return "socket:[" + sockets[0][9] + "]"

def has_socket(proc, socket_name):
    for fd in (proc / "fd").iterdir():
        try:
            if os.readlink(fd) == socket_name:
                return True
        except FileNotFoundError:
            continue
    return False

def listener_pids():
    # Resolve the socket once. All matching processes must be accounted for,
    # including a supervisor sharing the socket with a worker.
    socket_name = service_socket()
    matches = []
    for proc in Path("/proc").iterdir():
        if not proc.name.isdecimal():
            continue
        try:
            if proc.stat().st_uid != os.getuid() or not has_socket(proc, socket_name):
                continue
            require((proc / "cwd").resolve(strict=True) == BACK,
                    "The 5187 listener runs outside ~/Desktop/backend. Check the service working directory.")
            matches.append(int(proc.name))
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue
    return matches

def service_pid():
    # A previous manual restart may leave a perfectly numeric, unrelated PID.
    # Never signal it or edit the PID file to make a preflight pass.
    recorded = None
    if os.path.lexists(PID):
        require(PID.is_file() and PID.resolve() == PID, "Unexpected uvicorn.pid path")
        raw = PID.read_text().strip()
        require(re.fullmatch("[1-9][0-9]{0,8}", raw), "Invalid uvicorn.pid. Check the existing process.")
        recorded = int(raw)
    matches = listener_pids()
    require(matches, "Cannot identify a pak-owned listener in ~/Desktop/backend on 5187. Check /proc access.")
    require(len(matches) == 1 and matches[0] > 1, "Ambiguous 5187 listener. Expected one standalone Uvicorn process.")
    candidate = matches[0]
    if recorded != candidate:
        info("PID file:", recorded if recorded is not None else "missing", "| Active listener:", candidate,
             "| Verifying Uvicorn before proceeding.")
    return candidate

def settings_reader():
    # Called only after stage() has checked the release manifest. Never import
    # executable code from the running backend to inspect its configuration.
    require("reader_root" in globals(), "Release settings reader not initialized")
    sys.path.insert(0,str(reader_root))
    try:
        from app import settings
        require(settings.BACKEND_DIRECTORY == reader_root, "Wrong release settings reader")
        return settings
    finally:
        sys.path.remove(str(reader_root))

def verify_data_paths(config):
    seed = Path(config.seed_directory).resolve()
    backup = Path(config.backup_directory)
    require(seed.is_relative_to(DATA), "Expected seed under ~/Desktop/PAK-data")
    legacy = DESK / "PAK-backups"
    require(backup.resolve().is_relative_to(DATA) or
            (backup == legacy and backup.resolve() == legacy and backup.is_dir() and not backup.is_symlink()),
            "Expected backups under ~/Desktop/PAK-data or the existing ~/Desktop/PAK-backups directory")

def different_fields(left, right):
    # Only output field names from the known schema, never data or raw environment keys.
    from dataclasses import fields
    names = []
    for field in fields(left):
        if field.name == "database":
            for sub in fields(left.database):
                if getattr(left.database,sub.name) != getattr(right.database,sub.name):
                    names.append("database." + sub.name)
        elif getattr(left,field.name) != getattr(right,field.name):
            names.append(field.name)
    return ", ".join(sorted(names))

def active_file(entries):
    env = {}
    for key, value in entries:
        if key.startswith(b"PAK_"):
            require(key not in env, "Duplicate PAK setting in Uvicorn environment")
            env[key] = value
        elif key == b"HOME":
            require(value == os.fsencode(HOME), "Uvicorn and installer have different home directories")
    selector = env.pop(b"PAK_ENV_FILE", None)
    selected = BACK / ".env"
    if selector is not None:
        available = (CONFIG, BACK / "backend.env", BACK / ".env")
        selected = next((p for p in available if os.fsencode(p) == selector), None)
        require(selected is not None, "Unexpected PAK_ENV_FILE. Expected an absolute path under the PAK installation.")
    if not env:
        return selected
    reader = settings_reader()
    overrides = {k: os.fsdecode(env[k.encode()]) for k in reader.ENV_NAMES if k.encode() in env}
    if not overrides:
        return selected
    # PAK_ENV_FILE takes precedence over the implicit backend/.env. Without
    # either file, the real loader requires a complete environment-only setup.
    live_env = dict(overrides)
    if selector is not None:
        live_env["PAK_ENV_FILE"] = str(selected)
    if selector is not None or os.path.lexists(selected):
        settings_bytes(selected)
    try:
        live = reader.load_config(environ=live_env, backend_directory=BACK)
    except Exception:
        raise RuntimeError("Cannot validate the active Uvicorn settings. No values were exported.") from None
    info("Checking effective Uvicorn settings against local files. Recognized overrides:", len(overrides))
    # Prefer the same verified source even after prepare_settings creates a
    # byte-identical private copy. If the private copy already existed with
    # different formatting, use it only if its effective configuration matches.
    equivalent = []
    hints = []
    for path in dict.fromkeys((selected, BACK / "backend.env", CONFIG)):
        if not os.path.lexists(path):
            continue
        initial = settings_digest(path)
        try:
            standalone = reader.load_config(environ={"PAK_ENV_FILE": str(path)}, backend_directory=BACK)
        except Exception:
            reason = "incomplete or invalid"
        else:
            reason = different_fields(live, standalone) if standalone != live else ""
            if not reason:
                require(standalone == live, "Unrecognized settings difference")
        require(settings_digest(path) == initial, "Settings file changed during comparison")
        if reason:
            hints.append(str(path.relative_to(DESK)) + " (" + reason + ")")
            if path == CONFIG:
                raise RuntimeError("Settings mismatch in PAK-data/backend.env: " + reason + ". No file was overwritten.")
        else:
            equivalent.append(path)
    require(equivalent, "No existing settings file matches the running service. " +
            ("; ".join(hints) if hints else "Expected PAK-data/backend.env, backend/backend.env or backend/.env."))
    chosen = equivalent[0]
    if CONFIG in equivalent and settings_digest(CONFIG) != settings_digest(chosen):
        chosen = CONFIG
    info("File-only settings match the running service.")
    return chosen

def settings_bytes(path):
    import stat
    require(path.is_file() and path.resolve() == path, "Missing or linked settings file: " + str(path))
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        require(stat.S_ISREG(os.fstat(fd).st_mode), "Settings must be a regular file")
        data = stream.read(65537)
    require(0 < len(data) <= 65536, "Settings must be a non-empty file of at most 64 KiB")
    return data

def settings_digest(path):
    return hashlib.sha256(settings_bytes(path)).hexdigest()

def select_settings(path):
    # Mutate in place: command() binds ENV as its default when defined.
    for env in (ENV, PAUSED):
        env["PAK_ENV_FILE"] = str(path)

def compare_settings(active, expected, must_exist=False):
    require(settings_digest(active) == expected, "The active configuration changed during deployment")
    if active != CONFIG and (must_exist or os.path.lexists(CONFIG)):
        require(settings_digest(CONFIG) == expected,
                "PAK-data/backend.env differs from the active backend settings. Resolve this conflict before updating.")

def prepare_settings(active, expected):
    # Apply only, while holding the deployment lock and before sending any signal.
    compare_settings(active, expected)
    if active != CONFIG and not os.path.lexists(CONFIG):
        content = settings_bytes(active)
        require(hashlib.sha256(content).hexdigest() == expected, "The active configuration changed before copying")
        with tempfile.NamedTemporaryFile(dir=DATA, prefix=".pak-config-") as tmp:
            os.fchmod(tmp.fileno(), 0o600)
            tmp.write(content)
            tmp.flush()
            os.fsync(tmp.fileno())
            compare_settings(active, expected)
            try:
                os.link(tmp.name, CONFIG)
            except FileExistsError:
                raise RuntimeError("PAK-data/backend.env appeared during deployment. Check again before updating.") from None
        directory = os.open(DATA, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
        info("Created private PAK-data/backend.env from the live settings. Original retained.")
    compare_settings(active, expected, must_exist=True)
    select_settings(CONFIG)

def stop_old(pid,active,config_hash):
    # A pidfd cannot be redirected to a later process by recycling a PID.
    fd=os.pidfd_open(pid)
    try:
        require(service_pid()==pid,"The active listener changed during deployment. Repeat preflight.")
        require(verify_running(pid)==active,"The running backend configuration path changed")
        compare_settings(active,config_hash,must_exist=True)
        checkpoint()
        signal.pidfd_send_signal(fd,signal.SIGTERM)
        if not select.select([fd],[],[],60)[0]:
            info("Waiting for Uvicorn shutdown. Check logs. No second instance will start.")
            require(select.select([fd],[],[],120)[0],"Old process is still stopping. Check PID and logs.")
    finally:
        os.close(fd)

def start(folder,port):
    with (LOGS/"uvicorn.log").open("ab") as log:
        return sp.Popen([PY,"-B","-m","uvicorn",*uvicorn(port)],cwd=folder,
                        env=PAUSED if port==5188 else ENV,stdin=sp.DEVNULL,
                        stdout=log,stderr=sp.STDOUT,start_new_session=True)

def stop_child(proc):
    if proc.poll() is None:
        proc.terminate()
        proc.wait(timeout=45)

def fetch(host,port,path):
    connection=http.client.HTTPConnection("127.0.0.1",port,timeout=5)
    try:
        headers={"Host":host,"Cache-Control":"no-cache","Accept-Encoding":"identity"}
        if port!=80:
            headers.update({"X-Forwarded-Proto":"http","X-Forwarded-For":"127.0.0.1"})
        connection.request("GET",path,headers=headers)
        response=connection.getresponse()
        require(response.status==200, f"HTTP {response.status} for {path} on port {port}")
        return response.read(4*1024*1024)
    finally:
        connection.close()

def health(host,port,release=None):
    data=json.loads(fetch(host,port,"/api/health"))
    ready=json.loads(fetch(host,port,"/api/ready"))
    require(data["status"]=="ok" and data["schemaVersion"]==13 and ready["status"]=="ready",
            "Core or readiness mismatch")
    if release:
        require(data["version"]==release["applicationVersion"].replace("-rc.","rc")
                and data["packageRevision"]==release["packageRevision"]
                and data["apiVersion"]==release["apiVersion"]
                and set(release["requiredCapabilities"])<=set(data["capabilities"]),
                "The running API does not match the candidate release")
    return data

def wait_ready(proc,port,host,release):
    for _ in range(60):
        require(proc.poll() is None, "Uvicorn exited. Check PAK-data/logs/uvicorn.log")
        if serving(proc.pid,port):
            health(host,port,release)
            return
        time.sleep(1)
    raise RuntimeError(f"Uvicorn did not become ready on {port}")

def publish_pid(pid):
    new=LOGS/("pid-"+secrets.token_hex(8))
    new.write_text(str(pid)+"\n")
    new.replace(PID)

def proxy(host,release):
    health(host,80,release)
    index=fetch(host,80,"/index.html")
    require(index==(UI/"index.html").read_bytes(),"Nginx served the wrong UI")
    for asset in re.findall(rb'(?:src|href)="/(assets/[a-zA-Z0-9._-]+\.(?:js|css))"',index):
        name=asset.decode()
        require(fetch(host,80,"/"+name)==(UI/name).read_bytes(), "Wrong Nginx asset "+name)

def update(root,run,rel,cid,image,host,pid,active,config_hash,enable_oee=False):
    # Preserve the old directories under a private run directory on the same filesystem.
    pairs=[(BACK,root/"backend",run/"previous-backend"),(UI,root/"frontend/dist",run/"previous-UI")]
    child=None
    stopped=False
    try:
        checkpoint()
        info("Stopping verified Uvicorn PID",pid)
        stop_old(pid,active,config_hash)
        stopped=True
        checkpoint()
        info("Backing up PostgreSQL and testing the dump in a disposable container...")
        reference=backup(root/"backend",run,cid,image)
        checkpoint()
        compare_settings(active,config_hash,must_exist=True)
        if enable_oee:
            reference=install_oee(root/"backend",cid,reference)
            checkpoint()
        info("Testing candidate on loopback port 5188...")
        child=start(root/"backend",5188)
        wait_ready(child,5188,host,rel)
        tool(root/"backend","check_continuity","--compare",str(reference),env=PAUSED,timeout=3600)
        stop_child(child)
        child=None
        checkpoint()
        compare_settings(active,config_hash,must_exist=True)
        info("Switching backend and UI...")
        for live,stage_dir,old in pairs:
            live.rename(old)
            stage_dir.rename(live)
        child=start(BACK,5187)
        wait_ready(child,5187,host,rel)
        proxy(host,rel)
        checkpoint()
        publish_pid(child.pid)
        info("Deployment passed. Keep the backup and previous folders in",run)
    except BaseException:
        if stopped:
            info("Update failed. Recovering the previous application. No database restore will run.")
            if child is not None:
                stop_child(child)
            for live,stage_dir,old in reversed(pairs):
                if old.exists():
                    if live.exists():
                        live.rename(run/("failed-"+live.name))
                    old.rename(live)
            require(settings_digest(CONFIG)==config_hash,"Configuration changed. Inspect it before restarting the old app.")
            previous=start(BACK,5187)
            publish_pid(previous.pid)
            wait_ready(previous,5187,host,None)
            proxy(host,None)
            info("Previous service and UI passed health checks.")
        raise

cancelled=False

def interrupt(sig,frame):
    # Never unwind between a rename or a signal to Uvicorn and tracking its state.
    # A cancellation during recovery must not interrupt that recovery.
    global cancelled
    cancelled=True

def checkpoint():
    require(not cancelled,"Cancelled at a safe boundary")

def main(argv=None):
    parser=argparse.ArgumentParser(description="PAK Linux update. Default: preflight only.")
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument("--check",action="store_true",help="Verify without switching the running app")
    mode.add_argument("--apply",action="store_true",help="Run during a maintenance window with other writers paused")
    parser.add_argument("--enable-oee",action="store_true",
                        help="Check OEE v1, and with --apply install it only when entirely absent")
    source=parser.add_mutually_exclusive_group()
    source.add_argument("--git",metavar="FULL_SHA",help="Fetch this approved commit from "+REPO)
    source.add_argument("--source",type=Path,default=DESK/"PAK-Project",help="Trusted complete extracted release")
    args=parser.parse_args(argv)
    require(sys.platform=="linux" and os.getuid()!=0,"Run on Linux as the existing unprivileged PAK user")
    require(hasattr(os,"pidfd_open") and hasattr(signal,"pidfd_send_signal") and sys.version_info>=(3,11),
            "Linux pidfd support and Python 3.11+ required")
    import fcntl
    os.umask(0o077)
    for path in (DATA,LOGS,UI,BACK,UI/"index.html",BACK/"app/main.py"):
        require(path.exists() and path.resolve()==path, "Missing or unexpected path "+str(path))
    require(not (LOGS/"uvicorn.log").is_symlink(),"Unexpected log symlink")
    require(DATA.stat().st_dev==UI.stat().st_dev==BACK.stat().st_dev,"Folders must share a filesystem")
    require(shutil.which("docker"),"Docker CLI missing")
    # Lock a persistent directory, without creating a lock file or locking a replaceable PID file.
    lock=os.open(DATA,os.O_RDONLY|os.O_DIRECTORY)
    try:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another PAK deployment is in progress") from None
        for sig in (signal.SIGHUP,signal.SIGTERM,signal.SIGINT):
            signal.signal(sig,interrupt)
        pid=service_pid()
        with tempfile.TemporaryDirectory(prefix=".pak-check-",dir=DATA) as work:
            folder=Path(work)
            src=checkout(args.git.lower(),folder/"repo") if args.git is not None else args.source.resolve()
            root=folder/"release"
            rel=stage(src,root)
            global reader_root
            reader_root=root/"backend"
            active=verify_running(pid)
            info("Verified PAK Uvicorn PID:",pid,"on 127.0.0.1:5187")
            config_hash=settings_digest(active)
            compare_settings(active,config_hash)
            select_settings(active)
            info("Verified settings file:",active)
            if active != CONFIG and not os.path.lexists(CONFIG):
                info("Apply will copy the verified settings file to PAK-data/backend.env before stopping the service.")
            cid,image,host=preflight(root/"backend",args.enable_oee)
            current=health(host,5187)
            require(current["packageRevision"]<=rel["packageRevision"],"Refusing a revision downgrade")
            proxy(host,None)
            try:
                with socket.socket() as test:
                    test.bind(("127.0.0.1",5188))
            except OSError:
                raise RuntimeError("Validation port 5188 is unavailable") from None
            compare_settings(active,config_hash)
            checkpoint()
            if not args.apply:
                info("Preflight passed. No switch or backup was performed. Use --apply in a maintenance window.")
                return
            location=DATA/"deployments"
            require(location.resolve()==location,"Unexpected deployment path")
            location.mkdir(mode=0o700,exist_ok=True)
            run=Path(tempfile.mkdtemp(prefix=time.strftime("%Y%m%d-%H%M%S-"),dir=location))
            info("Private deployment directory:",run)
            # New directories need normal read/traverse permission for the existing Nginx worker.
            for p in (root/"frontend/dist").rglob("*"):
                p.chmod(0o755 if p.is_dir() else 0o644)
            (root/"frontend/dist").chmod(0o755)
            checkpoint()
            prepare_settings(active,config_hash)
            update(root,run,rel,cid,image,host,pid,active,config_hash,args.enable_oee)
    finally:
        os.close(lock)

if __name__=="__main__":
    try:
        main()
    except Exception as exc:
        # Keep credentials, configuration and raw subprocess output off the console.
        info("STOP:",str(exc) if isinstance(exc,RuntimeError) else type(exc).__name__)
        if isinstance(exc,OSError) and exc.filename:
            info("Check path and permissions:",exc.filename)
        sys.exit(1)
PAK_PY
