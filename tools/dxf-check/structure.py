"""Strict raw R2000 structure checks that run on the file bytes before ezdxf repairs anything on load."""

from dataclasses import dataclass, field
import re

REQUIRED_SECTIONS = ("HEADER", "CLASSES", "TABLES", "BLOCKS", "ENTITIES", "OBJECTS")
REQUIRED_TABLES = ("VPORT", "LTYPE", "LAYER", "STYLE", "VIEW", "UCS", "APPID", "DIMSTYLE", "BLOCK_RECORD")
# Group 67 selects the space of an ENTITIES record.
SPACES = {"0": "*MODEL_SPACE", "1": "*PAPER_SPACE"}
HANDLED_SECTIONS = ("TABLES", "BLOCKS", "ENTITIES", "OBJECTS")
OWNED_SECTIONS = ("BLOCKS", "ENTITIES")
MARKERS = ("SECTION", "ENDSEC", "ENDTAB")
NULL_HANDLE = "0"
HEX = re.compile(r"[0-9A-F]+")


@dataclass
class Group:
    code: int
    value: str
    line: int


@dataclass
class Record:
    type: str
    line: int
    groups: list = field(default_factory=list)
    section: str = ""
    block: str = ""


def text_lines(data):
    """Splits on LF only, dropping one trailing CR; latin-1 keeps every byte, so names cannot break pairs."""
    lines = data.decode("latin-1").split("\n")
    if lines[-1] == "":
        lines.pop()
    return [line[:-1] if line.endswith("\r") else line for line in lines]


def read_groups(data):
    """Reads code/value pairs up to 0/EOF, without comments; raises ValueError on a malformed pair."""
    lines = text_lines(data)
    groups = []
    for index in range(0, len(lines), 2):
        try:
            code = int(lines[index])
        except ValueError:
            raise ValueError(f"line {index + 1}: {lines[index].strip()[:40]!r} is not a DXF group code") from None
        if index + 1 == len(lines):
            raise ValueError(f"line {index + 1}: group code {code} has no value")
        value = lines[index + 1]
        if code == 999:
            continue
        groups.append(Group(code, value, index + 1))
        if code == 0 and value.strip() == "EOF":
            break
    return groups


def first_value(record, code):
    """The stripped value of the record's first group with this code, or an empty string."""
    return next((group.value.strip() for group in record.groups if group.code == code), "")


def read_records(groups):
    """Splits groups into records labelled with their section and enclosing block name."""
    records = []
    for group in groups:
        if group.code == 0:
            records.append(Record(group.value.strip(), group.line))
        elif records:
            records[-1].groups.append(group)
    section, block = "", ""
    for record in records:
        if record.type == "SECTION":
            section = first_value(record, 2).upper()
        if record.type == "BLOCK":
            block = first_value(record, 2).upper()
        record.section, record.block = section, block
        if record.type == "ENDSEC":
            section = ""
        if record.type == "ENDBLK":
            block = ""
    return records


def top_level(groups):
    """Yields groups outside application groups (102), such as reactors and extension dictionaries."""
    in_app_group = False
    for group in groups:
        if group.code == 102:
            in_app_group = group.value.startswith("{")
        elif not in_app_group:
            yield group


def base_groups(record):
    """Groups in the base record, before any subclass and outside application data."""
    for group in top_level(record.groups):
        if group.code == 100:
            break
        yield group


def handle_key(value):
    """Uppercase hex without leading zeros, or None if the value is not hex."""
    text = value.strip().upper()
    return (text.lstrip("0") or NULL_HANDLE) if HEX.fullmatch(text) else None


def problem(line, message):
    """One structure problem entry."""
    return {"line": line, "message": message}


def needs_handle(record):
    """Table, block, entity and object records carry handles; section and table markers do not."""
    return record.section in HANDLED_SECTIONS and record.type not in MARKERS


def collect_handles(records, problems):
    """Maps each handle to its line, reporting missing, malformed, zero and duplicate handles."""
    handles = {}
    for record in filter(needs_handle, records):
        code = 105 if record.type == "DIMSTYLE" else 5
        groups = [group for group in base_groups(record) if group.code == code]
        if len(groups) != 1:
            problems.append(problem(record.line, f"{record.type} needs exactly one handle (group {code})."))
            continue
        group = groups[0]
        key = handle_key(group.value)
        if key in (None, NULL_HANDLE):
            message = f"{record.type} handle {group.value.strip()!r} is not a nonzero hex value."
            problems.append(problem(group.line, message))
        elif key in handles:
            problems.append(problem(group.line, f"Duplicate handle {key}; first used on line {handles[key]}."))
        else:
            handles[key] = group.line
    return handles


def header_variables(header):
    """Pairs each group 9 name with all its values up to the next variable or the end of HEADER."""
    name, values = None, []
    for group in header.groups:
        if group.code == 9:
            if name is not None:
                yield name, values
            name, values = group, []
        elif name is not None:
            values.append(group)
    if name is not None:
        yield name, values


def check_handle_seed(records, handles, problems):
    """Requires $HANDSEED to be a hex handle above every handle in the file."""
    seeds = [
        (name, values) for header in records if header.type == "SECTION" and header.section == "HEADER"
        for name, values in header_variables(header) if name.value.strip() == "$HANDSEED"
    ]
    if not seeds:
        problems.append(problem(1, "$HANDSEED is missing or not a hex handle (group 5)."))
        return
    if len(seeds) > 1:
        problems.append(problem(seeds[1][0].line, "Duplicate $HANDSEED in HEADER."))
        return
    name, values = seeds[0]
    if len(values) != 1 or values[0].code != 5:
        problems.append(problem(name.line, "$HANDSEED needs exactly one group 5 hex handle."))
        return
    seed = values[0]
    key = handle_key(seed.value)
    if key is None:
        problems.append(problem(seed.line, "$HANDSEED needs exactly one group 5 hex handle."))
    elif handles and int(key, 16) <= max(int(handle, 16) for handle in handles):
        problems.append(problem(seed.line, f"$HANDSEED {key} is not above the highest handle."))


def is_pointer(code):
    """Pointer and owner codes (330-369) and plot style handles (390-399)."""
    return 330 <= code <= 369 or 390 <= code <= 399


def check_pointers(records, handles, problems):
    """Every nonzero pointer, reactors and extension dictionaries included, must name a handle in the file."""
    for record in records:
        for group in record.groups:
            key = handle_key(group.value) if is_pointer(group.code) else NULL_HANDLE
            if key != NULL_HANDLE and key not in handles:
                message = f"Group {group.code} points to missing handle {group.value.strip()!r}."
                problems.append(problem(group.line, message))


def space_records(records, problems):
    """Maps block names to their BLOCK_RECORD handles, requiring model and paper space records and blocks."""
    owners = {}
    for record in records:
        if record.type == "BLOCK_RECORD" and record.section == "TABLES":
            owners.setdefault(first_value(record, 2).upper(), handle_key(first_value(record, 5)))
    blocks = {record.block for record in records if record.type == "BLOCK" and record.section == "BLOCKS"}
    for name in SPACES.values():
        if name not in owners:
            problems.append(problem(1, f"Missing {name} BLOCK_RECORD."))
        if name not in blocks:
            problems.append(problem(1, f"Missing {name} block definition."))
    return owners


def base_owners(record):
    """Owner groups (330) before the first subclass marker, outside application groups."""
    return [handle_key(group.value) for group in base_groups(record) if group.code == 330]


def owning_space(record):
    """The block whose BLOCK_RECORD must own this record: its block, or model or paper space in ENTITIES."""
    if record.section == "BLOCKS":
        return record.block
    space = next((group.value.strip() for group in top_level(record.groups) if group.code == 67), "0")
    return SPACES.get(space, SPACES["0"])


def is_owned(record):
    """Blocks, their contents and ENTITIES records need a BLOCK_RECORD owner."""
    return record.section in OWNED_SECTIONS and record.type not in MARKERS


def check_owners(records, owners, problems):
    """Check space ownership and the parent of each compound entity's closing SEQEND."""
    parent = None
    child_type = None
    for record in records:
        if record.type == "SEQEND" and is_owned(record):
            if parent is None or base_owners(record) != [parent]:
                problems.append(problem(record.line, "SEQEND must be owned by its enclosing POLYLINE or INSERT."))
            parent, child_type = None, None
            continue
        if record.type != child_type:
            parent, child_type = None, None
        if not is_owned(record):
            continue
        if record.type == "POLYLINE" or (record.type == "INSERT" and first_value(record, 66) == "1"):
            parent = handle_key(first_value(record, 5))
            child_type = "VERTEX" if record.type == "POLYLINE" else "ATTRIB"
        space = owning_space(record)
        expected = owners.get(space)
        if expected is None:
            if record.type == "BLOCK" and space not in SPACES.values():
                problems.append(problem(record.line, f"Block {space} has no BLOCK_RECORD."))
            continue
        if base_owners(record) != [expected]:
            message = f"{record.type} is not owned by the {space} BLOCK_RECORD ({expected})."
            problems.append(problem(record.line, message))


def structure_problems(data):
    """Lists raw structure problems in an ASCII DXF file; raises ValueError if it cannot be split into groups."""
    records = read_records(read_groups(data))
    sections = {record.section for record in records if record.type == "SECTION"}
    problems = [problem(1, f"Missing {name} section.") for name in REQUIRED_SECTIONS if name not in sections]
    tables = set()
    for record in records:
        if record.type == "TABLE":
            if record.section == "TABLES":
                tables.add(first_value(record, 2).upper())
            else:
                problems.append(problem(record.line, "TABLE belongs in the TABLES section."))
    problems += [problem(1, f"Missing {name} table.") for name in REQUIRED_TABLES if name not in tables]
    handles = collect_handles(records, problems)
    check_handle_seed(records, handles, problems)
    check_pointers(records, handles, problems)
    check_owners(records, space_records(records, problems), problems)
    return problems
