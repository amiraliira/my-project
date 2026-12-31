"""Explicit read-only PostgreSQL/core/OEE diagnosis using the active app settings.

No migrations, grants, initialization, seed import or password changes are run.
Unknown connection/driver errors are redacted rather than printed verbatim.
"""
import argparse
import json
from pathlib import Path
import sys

BACKEND = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(BACKEND / 'src'))
from pak_maintenance.oee_status import (
    OEE_COLUMNS, OEE_GUARDS, OEE_RIGHTS, RIGHT_KEYS, catalog_objects, inspect_oee,
)

EXIT_CODES = {'ready':0,'oee-missing':2,'oee-partial':3,'oee-permissions':4}
NEXT_STEPS = {
    'ready': 'Database and OEE checks passed. The planner or technical head can configure lines and enter daily sheets.',
    'core-upgrade-required': 'The connected database uses an earlier supported core schema. Follow the explicit upgrade in backend/schema/README.md after a verified backup. Existing OEE version-1 data is preserved; do not reinstall it.',
    'core-invalid': 'Use backend/schema/README.md to inspect the actual core contract. Do not change a marker or initialize a replacement database.',
    'runtime-privileged': 'Use the limited runtime login from the selected private file. Inspect overrides/role ownership; do not weaken the startup guard.',
    'oee-missing': 'Core is ready but OEE is absent in THIS database. Follow backend/oee/README.md after a verified backup; activation is an explicit owner action.',
    'oee-partial': 'Existing OEE objects are incomplete or incompatible. Preserve their data and inspect the reported mismatch; do not recreate them.',
    'oee-permissions': 'OEE objects exist but runtime rights differ from the documented limited grants. Have the schema owner inspect the exact rights.',
}


def diagnose(database):
    """Return only bounded metadata; every database transaction is read-only."""
    if database.config.provider != 'postgresql':
        raise ValueError('This diagnostic requires the configured PostgreSQL provider')
    result = {'readOnly':True, 'host':database.config.host, 'port':database.config.port,
        'database':database.config.database, 'login':database.config.user,
        'requiredCoreSchema':database.schema_version, 'requiredOeeVersion':1, 'coreVerified':False}
    with database.transaction(write=False) as connection:
        identity = connection.one('SELECT current_database() AS database, current_user AS login')
        result.update(database=identity['database'],login=identity['login'])
        role = connection.one('SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls '
                              'FROM pg_roles WHERE rolname=current_user')
        result['runtimeRole'] = {key:bool(role[key]) for key in
            ('rolsuper','rolcreatedb','rolcreaterole','rolreplication','rolbypassrls')} if role else None
        result['publicSchemaCreate'] = bool(connection.scalar("SELECT has_schema_privilege(current_user,'public','CREATE')"))
        result['ownedPublicTables'] = connection.scalar("SELECT COUNT(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'MEMBER')")
        # Catalog presence must not depend on the runtime role's table grants.
        objects = catalog_objects(connection)
        core_readable = (objects.get('schema_version') in ('r','p') and
            connection.scalar("SELECT has_table_privilege(current_user,'public.schema_version','SELECT')"))
        result['coreMarkers'] = [row['version'] for row in connection.query('SELECT version FROM public.schema_version')] if core_readable else None
        result['oee'] = oee = inspect_oee(connection, objects, count_lines=True)
    result['postgresqlVersion'] = database.server_version
    # Full core validation runs in its own read-only transaction. A failed SQL
    # statement must not poison the metadata transaction above.
    from pak_maintenance.database import SchemaMismatchError
    try:
        database.verify_schema()
        result['coreVerified'] = True
    except SchemaMismatchError:
        pass
    privileged = (result['runtimeRole'] is None or any(result['runtimeRole'].values()) or
                  result['publicSchemaCreate'] or result['ownedPublicTables'] != 0)
    if result['coreMarkers'] != [result['requiredCoreSchema']]:
        markers = result['coreMarkers']
        status = ('core-upgrade-required' if isinstance(markers,list) and len(markers)==1 and
                  type(markers[0]) is int and markers[0] in (8,9,10,11,12) and
                  markers[0] < result['requiredCoreSchema'] else 'core-invalid')
    elif privileged:
        status = 'runtime-privileged'
    elif not result['coreVerified']:
        status = 'core-invalid'
    else:
        status = oee['status']
    result.update(status=status,nextStep=NEXT_STEPS[status])
    return result


def exit_code(report):
    return EXIT_CODES.get(report['status'],1)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--json',action='store_true',help='Print the complete safe metadata report as JSON')
    arguments = parser.parse_args(argv)
    sys.path.insert(0,str(BACKEND))
    try:
        import app  # Select this delivered package, without importing app.main.
        from app.settings import configuration_source, load_config
        from pak_maintenance.database import Database
        source = configuration_source()
        config = load_config()
    except (ImportError,ValueError,OSError):
        print('[ERROR] Configuration could not be loaded. Run tools/check_installation.py --config first; private values were not printed.',file=sys.stderr)
        return 1
    try:
        report = diagnose(Database(config.database))
    except Exception:
        print('[ERROR] Database diagnosis could not complete. Check connectivity, credentials and read permissions; driver details were redacted. No repair was attempted.',file=sys.stderr)
        return 1
    report['configurationFile'] = source.path
    report['processOverrides'] = list(source.environment_settings)
    if arguments.json:
        print(json.dumps(report,sort_keys=True,indent=2))
    else:
        print('[INFO] Configuration file: '+source.path)
        print('[INFO] Process overrides (names only): '+(', '.join(source.environment_settings) or 'none'))
        print(f"[INFO] PostgreSQL: {report['host']}:{report['port']} / {report['database']} / login {report['login']}")
        print('[INFO] PostgreSQL version: '+report['postgresqlVersion'])
        print('[INFO] Core markers: '+json.dumps(report['coreMarkers']))
        print('[INFO] Full core/runtime verification: '+('passed' if report['coreVerified'] else 'failed'))
        print('[INFO] OEE tables: '+(', '.join(report['oee']['presentTables']) or 'none'))
        print('[INFO] OEE marker: '+json.dumps(report['oee']['versionMarkers']))
        print('[INFO] OEE status: '+report['oee']['status'])
        print('[INFO] Status: '+report['status'])
        if report['status']=='ready' and report['oee'].get('activeLineCount')==0:
            print('[INFO] OEE is installed but has no active lines. The planner or technical head must define or activate a line before daily entry.')
        print('[NEXT] '+report['nextStep'])
        print('[INFO] Read-only diagnosis completed; no data, roles or schema were changed. Use --json for guard and privilege details.')
    return exit_code(report)


if __name__=='__main__':
    raise SystemExit(main())
