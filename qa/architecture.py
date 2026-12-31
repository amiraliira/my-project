"""Static, local-only architecture inventory. No application import or database."""
import ast
import json
from pathlib import Path
import sys
from graphlib import TopologicalSorter, CycleError

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "backend/src/pak_maintenance"
LEGACY_IMPORTS = {
    "backend/src/pak_maintenance/" + name + ".py" for name in
    ("api", "backup", "database", "maintenance_reset", "master_data", "migration")
} | {"backend/tools/prepare_acceptance_data.py", "backend/tools/run_checks.py"}


def sqlite_modules():
    """Track remaining direct imports, including local imports inside functions."""
    for folder in ("backend/app", "backend/src", "backend/tools", "qa"):
        for path in (ROOT / folder).rglob("*.py"):
            if "node_modules" in path.parts or path.is_symlink():
                continue
            text = path.read_text(encoding="utf-8-sig")
            if "sqlite3" not in text:
                continue
            for node in ast.walk(ast.parse(text, filename=str(path))):
                if ((isinstance(node, ast.ImportFrom) and node.module == "sqlite3")
                        or (isinstance(node, ast.Import) and any(
                            alias.name.split(".")[0] == "sqlite3" for alias in node.names))):
                    yield path.relative_to(ROOT).as_posix()
                    break


def dependency(node):
    if isinstance(node, ast.ImportFrom):
        if node.level and not node.module:
            yield from (alias.name for alias in node.names)
        elif node.level == 1:
            yield node.module.split(".")[0]
        elif not node.level and node.module and node.module.startswith("pak_maintenance."):
            yield node.module.split(".")[1]
    if isinstance(node, ast.Import):
        for alias in node.names:
            if alias.name.startswith("pak_maintenance."):
                yield alias.name.split(".")[1]


def inventory():
    graph, sizes, candidates = {}, {}, []
    for path in sorted(PACKAGE.glob("*.py")):
        source = path.read_text(encoding="utf-8-sig")
        tree = ast.parse(source, filename=str(path))
        sizes[path.name] = len(source.splitlines())
        graph[path.stem] = {target for node in tree.body for target in dependency(node)}
        for node in ast.walk(tree):
            if isinstance(node, (ast.For, ast.While, ast.AsyncFor)):
                # "for row in c.query(...)" runs the query once, outside that loop's body.
                repeated = [*node.body] + ([node.test] if isinstance(node, ast.While) else [])
                for call in (item for statement in repeated for item in ast.walk(statement)):
                    if (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute)
                            and call.func.attr in {"execute", "query", "one", "scalar"}
                            and isinstance(call.func.value, ast.Name)
                            and call.func.value.id in {"c", "connection", "conn"}):
                        candidates.append(f"{path.name}:{call.lineno}")
    ui = {p.name: len(p.read_text(encoding="utf8").splitlines())
          for p in (ROOT / "frontend/src").glob("*.tsx")}
    cycle = []
    try:
        tuple(TopologicalSorter(graph).static_order())
    except CycleError as exc:
        cycle = exc.args[1]

    def largest(values):
        return sorted(values.items(), key=lambda item: (-item[1], item[0]))[:6]

    return {"packageModules": len(graph), "tsxFiles": len(ui), "topLevelCycle": cycle,
            "largestPython": largest(sizes), "largestTsx": largest(ui),
            "sqliteImports": sorted(sqlite_modules()), "querySitesInLoops": sorted(set(candidates))}


def main():
    report = inventory()
    if "--json" in sys.argv:
        print(json.dumps(report, indent=2))
    else:
        print(f"{report['packageModules']} Python modules, {report['tsxFiles']} TSX files, "
              f"{len(report['querySitesInLoops'])} SQL call sites inside loops (review candidates).")
        print("Top-level cycle:", report["topLevelCycle"] or "none detected")
        print("Legacy SQLite import sites:", len(report["sqliteImports"]))
    if not report["packageModules"] or not report["tsxFiles"]:
        raise SystemExit("Missing project sources")
    if report["topLevelCycle"]:
        raise SystemExit("Review the unconditional package import cycle")
    extra = set(report["sqliteImports"]) - LEGACY_IMPORTS
    if extra:
        raise SystemExit("New SQLite imports outside legacy paths: " + ", ".join(sorted(extra)))


if __name__ == "__main__":
    main()
