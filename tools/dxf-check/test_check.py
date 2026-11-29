import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import ezdxf

from structure import structure_problems

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures/dxf/r2000"
HEADER_AND_LINE = (
    "0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$HANDSEED\n5\n100\n0\nENDSEC\n"
    "0\nSECTION\n2\nENTITIES\n0\nLINE\n5\n2A\n8\n0\n10\n0\n20\n0\n30\n0\n11\n1\n21\n1\n31\n0\n"
    "0\nENDSEC\n0\nEOF\n"
)


def records_of(text):
    """Splits DXF text into records of [code, value] pairs, codes stripped."""
    lines = text.splitlines()
    records = []
    for index in range(0, len(lines), 2):
        if lines[index].strip() == "0":
            records.append([])
        records[-1].append([lines[index].strip(), lines[index + 1]])
    return records


def text_of(records):
    """Joins records back into DXF text."""
    return "".join(f"{code}\n{value}\n" for record in records for code, value in record)


def record_with(records, code, value):
    """The first record holding this exact group."""
    return next(record for record in records if [code, value] in record)


def set_group(record, code, value):
    """Replaces the value of the record's first group with this code."""
    next(pair for pair in record if pair[0] == code)[1] = value


def remove_handle_seed(records):
    """Deletes the $HANDSEED variable and its value from the HEADER record."""
    header = record_with(records, "9", "$HANDSEED")
    index = header.index(["9", "$HANDSEED"])
    del header[index:index + 2]


def sample_drawing():
    """An R2000 drawing with model space, paper space and block content, plus its key handles."""
    doc = ezdxf.new("R2000")
    model = doc.modelspace()
    handles = {
        "line": model.add_line((0, 0), (1, 1)).dxf.handle,
        "circle": doc.paperspace().add_circle((0, 0), 1).dxf.handle,
        "model": model.block_record.dxf.handle,
        "model block": model.block_record.block.dxf.handle,
        "paper": doc.paperspace().block_record.dxf.handle,
    }
    doc.blocks.new("symbol").add_line((0, 0), (1, 1))
    model.add_blockref("symbol", (0, 0))
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "sample.dxf"
        doc.saveas(path)
        return path.read_text(), handles


class CheckerTests(unittest.TestCase):
    def run_check(self, doc):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "drawing with spaces.dxf"
            doc.saveas(path)
            original = path.read_bytes()
            result = self.run_cli(str(path))
            self.assertEqual(path.read_bytes(), original)
        return result, json.loads(result.stdout) if result.stdout else None

    def run_cli(self, *args):
        return subprocess.run(
            [sys.executable, str(Path(__file__).with_name("check.py")), *args],
            capture_output=True, text=True, check=False,
        )

    def test_geometry_properties_spaces_and_units(self):
        for code, name in ((0, "Unitless"), (1, "Inches"), (4, "Millimeters")):
            with self.subTest(units=code):
                doc = ezdxf.new("R2000", units=code)
                layer = doc.layers.add("墙", color=3, lineweight=25)
                layer.off()
                layer.freeze()
                layer.lock()
                space = doc.modelspace()
                space.add_line((1, 2, 3), (4, 5, 6), dxfattribs={"layer": "墙", "color": 2})
                space.add_circle((3, 4), 5)
                space.add_arc((5, 6), 7, 350, 10, dxfattribs={"extrusion": (0, 0, -1)})
                space.add_lwpolyline([(1, 2, 3, 4, -0.5), (5, 6, 0, 0, 0)], close=True)
                space.add_text("unsupported")
                doc.paperspace().add_circle((0, 0), 1)
                doc.blocks.new("symbol").add_line((0, 0), (1, 1))
                result, summary = self.run_check(doc)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(summary["version"], "AC1015")
                self.assertEqual(summary["units"], {"code": code, "name": name})
                spaces = {space["name"]: space["entities"] for space in summary["spaces"]}
                line, circle, arc, polyline, text = spaces["*Model_Space"]
                self.assertEqual(line["geometry"]["end"], [4, 5, 6])
                self.assertEqual((line["layer"], line["color"], circle["color"]), ("墙", 2, 256))
                self.assertEqual((circle["geometry"]["center"], circle["geometry"]["radius"]), ([3, 4, 0], 5))
                self.assertEqual((arc["geometry"]["start_angle"], arc["geometry"]["end_angle"]), (350, 10))
                self.assertEqual(arc["extrusion"], [0, 0, -1])
                self.assertTrue(polyline["geometry"]["closed"])
                self.assertEqual(polyline["geometry"]["vertices"][0], {
                    "x": 1, "y": 2, "start_width": 3, "end_width": 4, "bulge": -0.5,
                })
                self.assertEqual(text["type"], "TEXT")
                self.assertIsNone(text["geometry"])
                self.assertEqual(len(spaces["*Paper_Space"]), 1)
                self.assertEqual(len(spaces["symbol"]), 1)
                reported_layer = next(layer for layer in summary["layers"] if layer["name"] == "墙")
                self.assertEqual(reported_layer, {
                    "name": "墙", "color": -3, "off": True, "frozen": True,
                    "locked": True, "linetype": "Continuous", "lineweight": 25,
                })

    def test_audit_repairs_fail_and_summary_precedes_repair(self):
        doc = ezdxf.new("R2000")
        doc.modelspace().add_line((0, 0), (1, 1), dxfattribs={"linetype": "MISSING"})
        result, summary = self.run_check(doc)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertTrue(summary["audit"]["fixes"])
        model = next(space for space in summary["spaces"] if space["name"] == "*Model_Space")
        self.assertEqual(model["entities"][0]["linetype"], "MISSING")

    def test_unfixable_audit_errors_fail(self):
        doc = ezdxf.new("R2000")
        doc.blocks.new("cycle").add_blockref("cycle", (0, 0))
        result, summary = self.run_check(doc)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertTrue(summary["audit"]["errors"])

    def test_missing_and_malformed_input_fail_cleanly(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "invalid.dxf"
            for content in (None, "not a DXF file\n"):
                with self.subTest(content=content):
                    if content is not None:
                        path.write_text(content)
                    result = self.run_cli(str(path))
                    self.assertEqual(result.returncode, 2)
                    self.assertIn("DXF check failed:", result.stderr)
                    self.assertNotIn("Traceback", result.stderr)
                    self.assertEqual(result.stdout, "")

    def test_nonfinite_geometry_fails(self):
        doc = ezdxf.new("R2000")
        doc.modelspace().add_line((float("nan"), 0), (1, 1))
        result, _ = self.run_check(doc)
        self.assertEqual(result.returncode, 2)
        self.assertIn("DXF check failed:", result.stderr)

    def check_text(self, text):
        """Runs the checker on DXF text; returns the result and its structure problem messages."""
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "edited.dxf"
            path.write_text(text)
            result = self.run_cli(str(path))
        summary = json.loads(result.stdout) if result.stdout else {"structure": []}
        return result, [item["message"] for item in summary["structure"]]

    def assert_structure_fails(self, text, *messages):
        """Expects exit 1 and every given message among the structure problems."""
        result, problems = self.check_text(text)
        self.assertEqual(result.returncode, 1, result.stderr)
        for message in messages:
            self.assertIn(message, problems)
        self.assertIn("raw structure:", result.stderr)

    def ezdxf_accepts(self, text):
        """True when ezdxf loads the text strictly and its audit finds nothing to report or repair."""
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "accepted.dxf"
            path.write_text(text)
            auditor = ezdxf.readfile(path, errors="strict").audit()
        return not auditor.errors and not auditor.fixes

    def test_ezdxf_r2000_output_has_no_structure_problems(self):
        text, _ = sample_drawing()
        result, problems = self.check_text(text)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(problems, [])

    def test_header_plus_one_line_fails_although_ezdxf_accepts_it(self):
        self.assertTrue(self.ezdxf_accepts(HEADER_AND_LINE))
        self.assert_structure_fails(
            HEADER_AND_LINE,
            "Missing CLASSES section.", "Missing OBJECTS section.", "Missing BLOCK_RECORD table.",
            "Missing *MODEL_SPACE BLOCK_RECORD.", "Missing *PAPER_SPACE block definition.",
        )

    def test_line_owned_by_the_model_space_block_fails_although_ezdxf_accepts_it(self):
        text, handles = sample_drawing()
        records = records_of(text)
        set_group(record_with(records, "5", handles["line"]), "330", handles["model block"])
        edited = text_of(records)
        self.assertTrue(self.ezdxf_accepts(edited))
        self.assert_structure_fails(edited, f"LINE is not owned by the *MODEL_SPACE BLOCK_RECORD ({handles['model']}).")

    def test_reactors_and_padded_handles_keep_their_owner(self):
        text, handles = sample_drawing()
        records = records_of(text)
        line = record_with(records, "5", handles["line"])
        owner = line.index(["330", handles["model"]])
        line[owner:owner + 1] = [
            ["102", "{ACAD_REACTORS"], ["330", handles["circle"]], ["102", "}"], ["330", f"00{handles['model']}"],
        ]
        self.assertEqual(structure_problems(text_of(records).encode("ascii")), [])
        line.append(["330", handles["circle"]])
        self.assertEqual(structure_problems(text_of(records).encode("ascii")), [])
        line[owner + 1][1] = "FFFE"
        self.assertEqual(
            [item["message"] for item in structure_problems(text_of(records).encode("ascii"))],
            ["Group 330 points to missing handle 'FFFE'."],
        )

    def test_zero_handle_fails_the_raw_pass(self):
        text, handles = sample_drawing()
        records = records_of(text)
        set_group(record_with(records, "5", handles["line"]), "5", "0")
        problems = [item["message"] for item in structure_problems(text_of(records).encode("ascii"))]
        self.assertIn("LINE handle '0' is not a nonzero hex value.", problems)

    def test_second_base_owner_fails(self):
        text, handles = sample_drawing()
        records = records_of(text)
        line = record_with(records, "5", handles["line"])
        line.insert(line.index(["330", handles["model"]]), ["330", handles["model"]])
        self.assert_structure_fails(
            text_of(records), f"LINE is not owned by the *MODEL_SPACE BLOCK_RECORD ({handles['model']}).",
        )

    def test_paper_space_entity_owned_by_model_space_fails(self):
        text, handles = sample_drawing()
        records = records_of(text)
        set_group(record_with(records, "5", handles["circle"]), "330", handles["model"])
        self.assert_structure_fails(
            text_of(records), f"CIRCLE is not owned by the *PAPER_SPACE BLOCK_RECORD ({handles['paper']}).",
        )

    def test_handle_problems_fail(self):
        text, handles = sample_drawing()
        records = records_of(text)
        header = record_with(records, "9", "$HANDSEED")
        handles_in_file = [
            value for record in records if record is not header for key, value in record if key in ("5", "105")
        ]
        highest = max(int(value, 16) for value in handles_in_file)
        cases = {
            "duplicate": (lambda records: set_group(record_with(records, "5", handles["line"]), "5", handles["circle"]),
                          f"Duplicate handle {handles['circle']}; first used on line"),
            "missing": (lambda records: record_with(records, "5", handles["line"]).remove(["5", handles["line"]]),
                        "LINE needs exactly one handle (group 5)."),
            "low seed": (lambda records: set_group(record_with(records, "9", "$HANDSEED"), "5", format(highest, "X")),
                         f"$HANDSEED {highest:X} is not above the highest handle."),
            "no seed": (remove_handle_seed, "$HANDSEED is missing or not a hex handle (group 5)."),
        }
        for name, (edit, message) in cases.items():
            with self.subTest(case=name):
                records = records_of(text)
                edit(records)
                result, problems = self.check_text(text_of(records))
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertTrue(any(problem.startswith(message) for problem in problems), problems)

    def test_unresolved_owner_and_reference_handles_fail(self):
        text, handles = sample_drawing()
        records = records_of(text)
        set_group(record_with(records, "2", "0"), "390", "FFFF")
        set_group(record_with(records, "5", handles["line"]), "330", "ABCDE")
        self.assert_structure_fails(
            text_of(records),
            "Group 390 points to missing handle 'FFFF'.", "Group 330 points to missing handle 'ABCDE'.",
        )

    def test_missing_tables_and_space_records_fail(self):
        text, _ = sample_drawing()
        records = records_of(text)
        view = records.index(record_with(records, "2", "VIEW"))
        del records[view:view + 2]
        records.remove(record_with(records, "2", "*Paper_Space"))
        records.remove(record_with(records, "2", "symbol"))
        self.assert_structure_fails(
            text_of(records),
            "Missing VIEW table.", "Missing *PAPER_SPACE BLOCK_RECORD.", "Block SYMBOL has no BLOCK_RECORD.",
        )

    def test_required_table_in_classes_fails_although_ezdxf_accepts_it(self):
        records = records_of((FIXTURES.parent / "writer/primitives-r2000.dxf").read_text())
        start = records.index(record_with(records, "2", "VPORT"))
        table = records[start:start + 2]
        self.assertEqual(table[-1], [["0", "ENDTAB"]])
        del records[start:start + 2]
        at = records.index(record_with(records, "2", "CLASSES")) + 1
        records[at:at] = table
        edited = text_of(records)
        self.assertTrue(self.ezdxf_accepts(edited))
        self.assert_structure_fails(edited, "Missing VPORT table.", "TABLE belongs in the TABLES section.")

    def test_a_second_handle_seed_fails_even_if_the_first_is_valid(self):
        original = (FIXTURES.parent / "writer/primitives-r2000.dxf").read_text()
        for second in ("1", "FFFFFF"):
            with self.subTest(second=second):
                records = records_of(original)
                record_with(records, "9", "$HANDSEED").extend([["9", "$HANDSEED"], ["5", second]])
                edited = text_of(records)
                self.assertTrue(self.ezdxf_accepts(edited))
                self.assert_structure_fails(edited, "Duplicate $HANDSEED in HEADER.")

    def test_handle_seed_requires_one_value_with_group_five(self):
        original, _ = sample_drawing()
        for fields in ([], [["5", "FFFF"], ["5", "FFFE"]], [["1", "FFFF"]]):
            with self.subTest(fields=fields):
                records = records_of(original)
                header = record_with(records, "9", "$HANDSEED")
                index = header.index(["9", "$HANDSEED"]) + 1
                header[index:index + 1] = fields
                problems = structure_problems(text_of(records).encode("ascii"))
                self.assertIn("$HANDSEED needs exactly one group 5 hex handle.", [item["message"] for item in problems])

    def test_handle_in_subclass_cannot_supply_an_entity_identity(self):
        original, handles = sample_drawing()
        records = records_of(original)
        line = record_with(records, "5", handles["line"])
        line.remove(["5", handles["line"]])
        line.insert(line.index(["100", "AcDbEntity"]) + 1, ["5", handles["line"]])
        self.assert_structure_fails(text_of(records), "LINE needs exactly one handle (group 5).")

    def test_sequence_end_uses_the_enclosing_entity_owner(self):
        doc = ezdxf.new("R2000")
        block = doc.blocks.new("Symbol")
        block.add_attdef("TAG", (0, 0))
        block.add_polyline2d([(0, 0), (1, 2)])
        for space in [doc.modelspace(), doc.paperspace()]:
            space.add_blockref("Symbol", (0, 0)).add_auto_attribs({"TAG": "text"})
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "compound.dxf"
            doc.saveas(path)
            result = self.run_cli(str(path))
            self.assertEqual(result.returncode, 0, result.stderr)
            records = records_of(path.read_text())
        end = record_with(records, "0", "SEQEND")
        set_group(end, "330", doc.modelspace().block_record.dxf.handle)
        problems = structure_problems(text_of(records).encode("ascii"))
        self.assertIn("SEQEND must be owned by its enclosing POLYLINE or INSERT.", [p["message"] for p in problems])

    def test_raw_pass_keeps_pairs_across_crlf_and_cp1252_bytes(self):
        text, _ = sample_drawing()
        data = text.encode("ascii").replace(b"\n", b"\r\n")
        renamed = data.replace(b"\r\nsymbol\r\n", b"\r\nsym\x85bol\r\n")
        self.assertNotEqual(renamed, data)
        self.assertEqual(structure_problems(renamed), [])
        self.assertEqual(structure_problems(renamed + b"not\r\ngroups"), [])
        commented = renamed.replace(b"$HANDSEED\r\n", b"$HANDSEED\r\n999\r\nnote\r\n")
        self.assertNotEqual(commented, renamed)
        self.assertEqual(structure_problems(commented), [])
        with self.assertRaisesRegex(ValueError, "line 3: group code 9 has no value"):
            structure_problems(b"0\nSECTION\n9")

    def test_committed_fixtures_match_their_known_structure(self):
        for path in sorted((FIXTURES / "ezdxf").glob("*.dxf")):
            with self.subTest(fixture=path.name):
                self.assertEqual(structure_problems(path.read_bytes()), [])
        for path in sorted((FIXTURES / "librecad").glob("*.dxf")):
            with self.subTest(fixture=path.name):
                quirks = json.loads(path.with_suffix(".expected.json").read_text())["nativeQuirks"]
                problems = [item["message"] for item in structure_problems(path.read_bytes())]
                owners = [message for message in problems if "not owned by the *MODEL_SPACE" in message]
                self.assertEqual(len(owners), len(quirks["missingEntityOwners"]))

    def test_basic_cad_empty_drawing_passes_every_check(self):
        path = FIXTURES.parent / "writer/empty-r2000.dxf"
        original = path.read_bytes()
        result = self.run_cli(str(path))
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual(summary["structure"], [])
        self.assertEqual(summary["audit"], {"errors": [], "fixes": []})
        self.assertEqual(summary["version"], "AC1015")
        self.assertEqual(summary["units"], {"code": 4, "name": "Millimeters"})
        self.assertEqual(ezdxf.readfile(path).header["$MEASUREMENT"], 1)
        spaces = {space["name"]: space["entities"] for space in summary["spaces"]}
        self.assertEqual(spaces, {"*Model_Space": [], "*Paper_Space": []})
        self.assertIn("0", [layer["name"] for layer in summary["layers"]])
        self.assertEqual(path.read_bytes(), original)

    def test_basic_cad_layers_read_back_in_ezdxf(self):
        path = FIXTURES.parent / "writer/layers-r2000.dxf"
        result = self.run_cli(str(path))
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual((summary["structure"], summary["audit"]), ([], {"errors": [], "fixes": []}))
        layers = {layer.pop("name"): layer for layer in summary["layers"]}
        expected = {
            "0": (7, False, False, False, -3),
            "Outline": (3, False, False, True, 35),
            "Hidden": (-1, True, False, False, 0),
            "Frozen": (-5, True, True, False, 211),
            "Plan 2": (255, False, False, False, -3),
        }
        for name, (color, off, frozen, locked, lineweight) in expected.items():
            self.assertEqual(layers[name], {
                "color": color, "off": off, "frozen": frozen, "locked": locked,
                "linetype": "Continuous", "lineweight": lineweight,
            }, name)
        # ezdxf adds Defpoints while loading, as it does for every file without one.
        self.assertEqual(set(layers) - set(expected), {"Defpoints"})

    def test_basic_cad_primitives_match_the_document_in_ezdxf(self):
        path = FIXTURES.parent / "writer/primitives-r2000.dxf"
        result = self.run_cli(str(path))
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual((summary["structure"], summary["audit"]), ([], {"errors": [], "fixes": []}))
        spaces = {space["name"]: space["entities"] for space in summary["spaces"]}
        self.assertEqual(spaces["*Paper_Space"], [])
        # Type, layer, color, linetype, lineweight, then geometry; clockwise arcs read counterclockwise.
        expected = [
            ("LINE", "Outline", 2, "Continuous", 25, {"start": [1, 2, 0], "end": [11, 2, 0]}),
            ("CIRCLE", "0", 256, "ByLayer", -2, {"center": [20, 5, 0], "radius": 3}),
            ("ARC", "0", 256, "ByBlock", -3, {"center": [30, 5, 0], "radius": 4, "start_angle": 350, "end_angle": 10}),
            ("ARC", "0", 256, "ByLayer", -1, {"center": [0, 0, 0], "radius": 2, "start_angle": 30, "end_angle": 120}),
            ("ARC", "0", 255, "ByLayer", -1, {"center": [-5, 1, 0], "radius": 0.5, "start_angle": 340, "end_angle": 10}),
        ]
        entities = spaces["*Model_Space"]
        self.assertEqual(len(entities), len(expected))
        for entity, (kind, layer, color, linetype, lineweight, geometry) in zip(entities, expected):
            with self.subTest(handle=entity["handle"]):
                properties = tuple(entity[key] for key in ("type", "layer", "color", "linetype", "lineweight"))
                self.assertEqual(properties, (kind, layer, color, linetype, lineweight))
                self.assertEqual(entity["extrusion"], [0, 0, 1])
                for key, wanted in geometry.items():
                    actual = entity["geometry"][key]
                    pairs = zip(actual, wanted, strict=True) if isinstance(wanted, list) else [(actual, wanted)]
                    for got, value in pairs:
                        self.assertAlmostEqual(got, value, places=9, msg=key)

    def test_basic_cad_polylines_match_the_document_in_ezdxf(self):
        path = FIXTURES.parent / "writer/polylines-r2000.dxf"
        result = self.run_cli(str(path))
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual((summary["structure"], summary["audit"]), ([], {"errors": [], "fixes": []}))
        entities = next(space for space in summary["spaces"] if space["name"] == "*Model_Space")["entities"]
        # Layer, color, lineweight, closed flag, then each vertex as x, y and bulge.
        expected = [
            ("0", 256, 50, False, [(0, 0, -1), (10, 0, 0), (10, 10, 0)]),
            ("Outline", 4, -2, True, [(0, 0, 0), (10, 0, 1), (10, 10, 0), (0, 10, 1)]),
        ]
        self.assertEqual(len(entities), len(expected))
        for entity, (layer, color, lineweight, closed, vertices) in zip(entities, expected):
            with self.subTest(handle=entity["handle"]):
                geometry = entity["geometry"]
                self.assertEqual((entity["type"], entity["layer"], entity["color"]), ("LWPOLYLINE", layer, color))
                self.assertEqual((entity["lineweight"], entity["extrusion"]), (lineweight, [0, 0, 1]))
                self.assertEqual((geometry["closed"], geometry["elevation"], geometry["constant_width"]), (closed, 0, 0))
                self.assertEqual(len(geometry["vertices"]), len(vertices))
                for vertex, (x, y, bulge) in zip(geometry["vertices"], vertices):
                    self.assertEqual((vertex["x"], vertex["y"]), (x, y))
                    self.assertEqual((vertex["start_width"], vertex["end_width"]), (0, 0))
                    self.assertAlmostEqual(vertex["bulge"], bulge, places=12)

    def test_basic_cad_unicode_names_and_units_read_back_in_ezdxf(self):
        path = FIXTURES.parent / "writer/unicode-r2000.dxf"
        self.assertTrue(path.read_bytes().isascii())
        result = self.run_cli(str(path))
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual((summary["structure"], summary["audit"]), ([], {"errors": [], "fixes": []}))
        self.assertEqual(summary["units"], {"code": 1, "name": "Inches"})
        self.assertEqual(summary["current_layer"], "Emoji 😀")
        self.assertEqual(ezdxf.readfile(path).header["$MEASUREMENT"], 0)
        # The surrogate-pair escapes decode to the emoji itself, not to two separate code points.
        names = {layer["name"] for layer in summary["layers"]}
        self.assertLessEqual({"0", "План", "墙", "Café", "Emoji 😀"}, names)
        model = next(space for space in summary["spaces"] if space["name"] == "*Model_Space")["entities"]
        layers = [(entity["type"], entity["layer"]) for entity in model]
        self.assertEqual(layers, [("LINE", "План"), ("CIRCLE", "Emoji 😀")])

    def test_missing_argument_fails(self):
        self.assertEqual(self.run_cli().returncode, 2)

    def test_unknown_entity_type_stays_in_inventory(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "unknown.dxf"
            doc = ezdxf.new("R2000")
            doc.modelspace().add_line((0, 0), (1, 1), dxfattribs={"color": 3})
            doc.saveas(path)
            path.write_text(path.read_text().replace("\nLINE\n", "\nCUSTOM_ENTITY\n"))
            original = path.read_bytes()
            result = self.run_cli(str(path))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(path.read_bytes(), original)
            spaces = json.loads(result.stdout)["spaces"]
            entity = next(space for space in spaces if space["name"] == "*Model_Space")["entities"][0]
            self.assertEqual((entity["type"], entity["color"], entity["geometry"]), ("CUSTOM_ENTITY", 3, None))


if __name__ == "__main__":
    unittest.main()
