"""Read-only module inspection shared by the operator CLI and settings screen."""
from collections import defaultdict


OEE_COLUMNS = {
    'oee_module': {'version'},
    'oee_lines': {'id','code','name','asset_id','version','active','body'},
    'oee_sheets': {'id','line_id','work_date','shift','version','state','start_minute',
                   'end_minute','body','facts','payload_hash','actor_id','updated_at'},
    'oee_sheet_revisions': {'sheet_id','version','body','actor_id','created_at'},
}
OEE_GUARDS = {('oee_sheets','oee_sheets_no_delete'),
              ('oee_sheet_revisions','oee_revisions_immutable')}
OEE_RIGHTS = {
    'oee_module': (True,False,False,False,False,False),
    'oee_lines': (True,True,True,False,False,False),
    'oee_sheets': (True,True,True,False,False,False),
    'oee_sheet_revisions': (True,True,False,False,False,False),
}
RIGHT_KEYS = ('select','insert','update','delete','truncate','trigger')


def _module_status(oee):
    """Keep optional-module findings visible even when the core needs upgrade."""
    if not oee['presentTables']:
        return 'oee-missing'
    if oee['missingTables'] or oee['wrongObjectKinds'] or oee['missingColumns'] or oee['missingEvidenceGuards']:
        return 'oee-partial'
    if not oee['runtimeRights'].get('oee_module',{}).get('select'):
        return 'oee-permissions'
    if oee['versionMarkers'] != [1]:
        return 'oee-partial'
    if not oee['rightsMatch']:
        return 'oee-permissions'
    return 'ready'


def catalog_objects(connection) -> dict:
    objects = connection.query("SELECT c.relname AS name,c.relkind AS kind FROM pg_class c "
        "JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' "
        "AND c.relname IN ('schema_version','oee_module','oee_lines','oee_sheets','oee_sheet_revisions')")
    return {row['name']: row['kind'] for row in objects}


def inspect_oee(connection, objects, *, count_lines: bool = False) -> dict:
    present = sorted(set(objects) & set(OEE_COLUMNS))
    oee = {'presentTables':present, 'missingTables':sorted(set(OEE_COLUMNS)-set(present)),
           'wrongObjectKinds':[name for name in present if objects[name] not in ('r','p')],
           'versionMarkers':None, 'missingColumns':{}, 'enabledEvidenceGuards':[],
           'missingEvidenceGuards':[], 'runtimeRights':{}, 'rightsMatch':False}
    if present:
        columns = defaultdict(set)
        for row in connection.query("SELECT c.relname AS table_name,a.attname AS column_name FROM pg_attribute a "
            "JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped "
            "AND c.relname IN ('oee_module','oee_lines','oee_sheets','oee_sheet_revisions')"):
            columns[row['table_name']].add(row['column_name'])
        oee['missingColumns'] = {name:sorted(OEE_COLUMNS[name]-columns[name]) for name in present
                                 if OEE_COLUMNS[name]-columns[name]}
        for row in connection.query("SELECT c.relname AS table_name,"
            "has_table_privilege(current_user,c.oid,'SELECT') AS can_select,"
            "has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,"
            "has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,"
            "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,"
            "has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,"
            "has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger "
            "FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') "
            "AND c.relname IN ('oee_module','oee_lines','oee_sheets','oee_sheet_revisions')"):
            oee['runtimeRights'][row['table_name']] = {key:row['can_'+key] is True for key in RIGHT_KEYS}
        oee['rightsMatch'] = (set(oee['runtimeRights']) == set(OEE_RIGHTS) and all(
            tuple(oee['runtimeRights'][name][key] for key in RIGHT_KEYS) == expected
            for name,expected in OEE_RIGHTS.items()))
        marker_readable = (objects.get('oee_module') in ('r','p') and
            'oee_module' not in oee['missingColumns'] and
            oee['runtimeRights'].get('oee_module',{}).get('select'))
        if marker_readable:
            oee['versionMarkers'] = [row['version'] for row in connection.query('SELECT version FROM public.oee_module LIMIT 2')]
        guards = connection.query("SELECT c.relname AS table_name,t.tgname AS name FROM pg_trigger t "
            "JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled IN ('O','A') "
            "AND c.relname IN ('oee_sheets','oee_sheet_revisions') "
            "AND t.tgname IN ('oee_revisions_immutable','oee_sheets_no_delete')")
        enabled = {(row['table_name'],row['name']) for row in guards}
        oee['enabledEvidenceGuards'] = sorted(name for table,name in enabled & OEE_GUARDS)
        oee['missingEvidenceGuards'] = sorted(name for table,name in OEE_GUARDS-enabled)
        if (count_lines and not (oee['missingTables'] or oee['wrongObjectKinds'] or oee['missingColumns'] or
                 oee['missingEvidenceGuards']) and oee['rightsMatch'] and
                oee['versionMarkers'] == [1]):
            oee['activeLineCount'] = connection.scalar('SELECT COUNT(*) FROM public.oee_lines WHERE active=1')
    oee['status'] = _module_status(oee)
    return oee
