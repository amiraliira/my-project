"""Run backend tests against a fresh synthetic PostgreSQL 18 cluster.

Example: python -B qa/pg.py --runtime /usr/lib/postgresql/18 --smoke
Supply the installation directory containing bin/, never a data directory.
Uses the backend dependencies, cryptography and (for HTTP tests) httpx.
"""
import argparse
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time


ROOT = Path(__file__).absolute().parents[1]
sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "backend/src")]
from source_inventory import source_files
from pak_maintenance.local_postgres import _create_private_directory, _private_bytes
from pak_maintenance.network_policy import validate_file_path


HOST = "127.0.0.1"
SMOKE = (
    "test_postgresql_integration.PostgreSQLAcceptance.test_verified_tls_and_restricted_runtime_account",
    "test_postgresql_integration.PostgreSQLAcceptance.test_untrusted_certificate_authority_is_rejected",
    "test_postgresql_integration.PostgreSQLAcceptance.test_sql_decimal_score_functions_match_python_exact_values",
)
HIDDEN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
# Run in a separate interpreter so timeouts cannot strand the postmaster.
# Use unittest's result object, because its normal CLI treats skips as success.
FOCUSED_RUNNER = """
import unittest
result = unittest.main(module=None, verbosity=2, exit=False).result
if result.skipped:
    print("Focused QA requires every selected test to run.", flush=True)
raise SystemExit(0 if result.testsRun and result.wasSuccessful() and not result.skipped else 1)
"""


def local_path(value):
    path = validate_file_path(os.path.abspath(value))
    if path.startswith(("\\\\", "//")):
        raise ValueError("QA needs a local directory")
    return Path(path)


def runtime_tools(runtime):
    tools = {}
    for name in ("postgres", "initdb", "pg_ctl", "pg_dump", "pg_restore"):
        path = local_path(runtime / "bin" / (name + (".exe" if os.name == "nt" else "")))
        if not path.is_file():
            raise FileNotFoundError(f"Missing local PostgreSQL utility: {path}")
        version = subprocess.check_output([path, "--version"], timeout=10, creationflags=HIDDEN,
                                          stdin=subprocess.DEVNULL).decode("ascii", "replace").strip()
        if not re.match(rf"^{name} \(PostgreSQL\) 18\.", version):
            raise ValueError(f"{name} must be from PostgreSQL 18")
        if name == "postgres":
            print(version, flush=True)
        tools[name] = path
    return tools


@contextmanager
def workspace(parent):
    # Protect even the generated credentials on Windows. Do not edit the
    # parent's ACLs or delete a directory that was present before this run.
    directory = parent / (".pak-qa-" + secrets.token_hex(8))
    _create_private_directory(directory)
    try:
        yield directory
    finally:
        for attempt in range(10):
            try:
                shutil.rmtree(local_path(directory))
                break
            except OSError:
                if attempt == 9:
                    raise
                time.sleep(0.3)  # Windows may still be closing handles.


def stage_source(directory):
    # Some tests look for optional private inputs beside the checkout. Run
    # from a public copy so these paths and test-created files stay isolated.
    project = directory / "project"
    for name, path in source_files(ROOT):
        if name in {"RELEASE.json", "frontend/package.json", "frontend/src/compatibility.ts"} or name.startswith(
                ("backend/", "tools/", "frontend/dist/")):
            target = project / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
    backend = project / "backend"
    (backend / ".build").mkdir()
    return backend


def create_tls(tls):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

    tls.mkdir()
    now = datetime.now(timezone.utc)
    ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "PAK ephemeral QA CA")])

    def certificate(subject, public_key, ca):
        builder = (x509.CertificateBuilder().issuer_name(issuer).subject_name(subject)
                   .public_key(public_key).serial_number(x509.random_serial_number())
                   .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(days=1))
                   .add_extension(x509.BasicConstraints(ca=ca, path_length=0 if ca else None), critical=True)
                   .add_extension(x509.SubjectKeyIdentifier.from_public_key(public_key), critical=False)
                   .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False)
                   .add_extension(x509.KeyUsage(digital_signature=True, key_encipherment=not ca,
                                  key_cert_sign=ca, crl_sign=ca, content_commitment=False, data_encipherment=False,
                                  key_agreement=False, encipher_only=None, decipher_only=None), critical=True))
        if not ca:
            builder = (builder.add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip_address(HOST))]), False)
                       .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False))
        return builder.sign(ca_key, hashes.SHA256()).public_bytes(serialization.Encoding.PEM)

    (tls / "root.pem").write_bytes(certificate(issuer, ca_key.public_key(), True))
    server = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, HOST)])
    (tls / "server.pem").write_bytes(certificate(server, key.public_key(), False))
    _private_bytes(tls / "server.key", key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))


def initialize(tools, directory, bootstrap, password):
    data = directory / "data"
    pwfile = directory / "init-password"
    _private_bytes(pwfile, password.encode("ascii"))
    try:
        subprocess.run([tools["initdb"], "-D", data, "--username", bootstrap, "--pwfile", pwfile,
                        "--auth", "scram-sha-256", "--encoding", "UTF8", "--locale", "C"],
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, check=True, timeout=120,
                       creationflags=HIDDEN)
    finally:
        pwfile.unlink()
    with socket.socket() as reservation:
        if os.name == "nt":
            reservation.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        reservation.bind((HOST, 0))
        port = reservation.getsockname()[1]
    (data / "postgresql.conf").write_text(f"""
listen_addresses = '{HOST}'
port = {port}
unix_socket_directories = ''
ssl = on
ssl_min_protocol_version = 'TLSv1.2'
ssl_cert_file = '../tls/server.pem'
ssl_key_file = '../tls/server.key'
password_encryption = 'scram-sha-256'
shared_buffers = '32MB'
timezone = 'UTC'
log_statement = 'none'
log_min_error_statement = 'panic'
""", encoding="ascii")
    (data / "pg_hba.conf").write_text(
        f"hostssl all all {HOST}/32 scram-sha-256\nhost all all 0.0.0.0/0 reject\nhost all all ::0/0 reject\n",
        encoding="ascii")
    return port


@contextmanager
def postmaster(tools, directory):
    data = directory / "data"
    with (directory / "postgres.log").open("wb") as log:
        child = subprocess.Popen([tools["postgres"], "-D", data], creationflags=HIDDEN,
                                 stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
        try:
            yield child
        finally:
            if child.poll() is None:
                try:
                    pid = (data / "postmaster.pid").read_text(encoding="utf-8").splitlines()[0]
                    if pid == str(child.pid) and child.poll() is None:
                        subprocess.run([tools["pg_ctl"], "-D", data, "-m", "fast", "-t", "120", "-w", "stop"],
                                       timeout=125, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                       creationflags=HIDDEN, check=True)
                    child.wait(timeout=3)
                except (OSError, IndexError, subprocess.SubprocessError) as error:
                    # The handle belongs to this invocation. Never signal an
                    # external PID, process name, port owner or system service.
                    if child.poll() is None:
                        child.terminate()
                        try:
                            child.wait(timeout=5)
                        except subprocess.TimeoutExpired:
                            child.kill()
                            child.wait(timeout=5)
                    raise RuntimeError("The temporary PostgreSQL cluster did not stop cleanly") from error
                if child.returncode:
                    raise RuntimeError("The temporary PostgreSQL cluster exited abnormally")
                print("Temporary PostgreSQL stopped cleanly.", flush=True)


def configure(child, directory, runtime, port, bootstrap, password):
    import psycopg
    from psycopg import sql

    tls = directory / "tls"
    common = dict(host=HOST, port=port, sslmode="verify-full", sslrootcert=str(tls / "root.pem"))
    deadline = time.monotonic() + 40
    while True:
        if child.poll() is not None:
            raise RuntimeError(f"QA PostgreSQL exited during startup (status {child.returncode})")
        try:
            connection = psycopg.connect(**common, hostaddr=HOST, dbname="postgres", user=bootstrap,
                                         password=password, connect_timeout=2, autocommit=True,
                                         sslcertmode="disable", sslcrl=common["sslrootcert"] + ".crl",
                                         gssencmode="disable", require_auth="scram-sha-256", channel_binding="require")
            break
        except psycopg.OperationalError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.2)
    database = "pak_qa_" + secrets.token_hex(8)
    config = {"allowDestructiveTesting": True}
    with connection:
        data, address, actual_port, user = connection.execute(
            "SELECT current_setting('data_directory'), current_setting('listen_addresses'), "
            "inet_server_port(), current_user").fetchone()
        if (child.poll() is not None or Path(data) != directory / "data"
                or (address, actual_port, user) != (HOST, port, bootstrap)):
            raise RuntimeError("The QA server identity does not match the freshly initialized cluster")
        for role in ("owner", "runtime"):
            name, secret = f"pak_qa_{role}_" + secrets.token_hex(6), secrets.token_urlsafe(32)
            connection.execute(sql.SQL("CREATE ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
                                       "NOREPLICATION NOBYPASSRLS PASSWORD {}").format(
                sql.Identifier(name), sql.Literal(secret)))
            config[role] = dict(common, user=name, password=secret, provider="postgresql",
                                database=database, development=True, connect_timeout=5)
        db = sql.Identifier(database)
        connection.execute(sql.SQL("CREATE DATABASE {} OWNER {} TEMPLATE template0 ENCODING 'UTF8'").format(
            db, sql.Identifier(config["owner"]["user"])))
        connection.execute(sql.SQL("REVOKE ALL ON DATABASE {} FROM PUBLIC").format(db))
        connection.execute(sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(
            db, sql.Identifier(config["runtime"]["user"])))
    _private_bytes(directory / "bootstrap.pgpass", f"{HOST}:{port}:*:{bootstrap}:{password}\n".encode("ascii"))
    _private_bytes(directory / "qa-config.json", json.dumps(config).encode("utf-8"))
    (directory / "provenance.json").write_text(json.dumps(dict(
        bootstrapUser=bootstrap, runtime=str(runtime), syntheticOnly=True, host=HOST, port=port)), encoding="utf-8")


def run(args):
    runtime = local_path(args.runtime)
    parent = local_path(args.work_dir or tempfile.gettempdir())
    # No inherited libpq profile, deployment configuration or proxy settings.
    keep = {"SYSTEMROOT", "WINDIR", "COMSPEC", "PATH", "PATHEXT", "LANG", "LC_ALL", "PYTHONPATH"}
    for key in list(os.environ):
        if key.upper() not in keep:
            del os.environ[key]
    tools = runtime_tools(runtime)
    with workspace(parent) as directory:
        for key in ("HOME", "USERPROFILE", "APPDATA", "TMP", "TEMP", "TMPDIR"):
            os.environ[key] = str(directory)
        backend = stage_source(directory)
        create_tls(directory / "tls")
        bootstrap, password = "pak_qa_boot_" + secrets.token_hex(6), secrets.token_urlsafe(32)
        port = initialize(tools, directory, bootstrap, password)
        with postmaster(tools, directory) as child:
            configure(child, directory, runtime, port, bootstrap, password)
            paths = [str(backend / "src"), str(backend / "tests"), os.environ.get("PYTHONPATH", "")]
            env = dict(os.environ, PYTHONPATH=os.pathsep.join(filter(None, paths)), PYTHONUTF8="1",
                       PAK_POSTGRES_TEST_CONFIG=str(directory / "qa-config.json"),
                       PAK_QA_TLS_DIRECTORY=str(directory / "tls"))
            selection = (["-m", "unittest", "discover", "-v", "-s", "tests", "-p", "test_*.py"]
                         if args.full else ["-c", FOCUSED_RUNNER, *(args.tests or SMOKE)])
            print("Fresh loopback TLS cluster verified. Running synthetic backend tests.", flush=True)
            result = subprocess.run([sys.executable, "-B", "-u", *selection],
                                    cwd=backend, env=env, stdin=subprocess.DEVNULL, timeout=args.timeout)
            if child.poll() is not None:
                raise RuntimeError("QA PostgreSQL stopped unexpectedly")
            return result.returncode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", required=True, help="Local PostgreSQL 18 installation containing bin/")
    parser.add_argument("--work-dir", help="Parent for the new private workspace (default: system temp)")
    parser.add_argument("--timeout", type=int, default=3600, help="Test timeout in seconds (default: 3600)")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--smoke", action="store_true", help="Run three PostgreSQL smoke checks (default)")
    mode.add_argument("--full", action="store_true", help="Discover all backend tests, allowing normal fixture/platform skips")
    parser.add_argument("tests", nargs="*", help="Explicit test_* module names or dotted unittest IDs (no skips)")
    args = parser.parse_args()
    if args.tests and (args.smoke or args.full):
        parser.error("Choose either --smoke, --full or explicit test names")
    if args.timeout <= 0:
        parser.error("--timeout must be positive")
    for name in args.tests:
        if (not re.fullmatch(r"test_[a-zA-Z0-9_]+(?:\.[a-zA-Z][a-zA-Z0-9_]*){0,2}", name)
                or not (ROOT / "backend/tests" / (name.split(".")[0] + ".py")).is_file()):
            parser.error("Expected an existing test_* module or dotted unittest ID")
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        parser.error("Run as a non-root user")
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    return run(args)


if __name__ == "__main__":
    raise SystemExit(main())
