"""ATME-1.0 metadata type registry: descriptions, JSON Schemas, examples. 

python registry.py           compare with ../docs/atme1-registry.json, change nothing
python registry.py --write   update that file
"""
import json, sys
from pathlib import Path

T = {"type": "string", "minLength": 1}
DT = {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$"}
DATE = {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$"}
WHEN = {"anyOf": [DT, DATE]}
def ref(n): return {"$ref": "#/$defs/" + n}
def enum(*v): return {"type": "string", "enum": list(v)}
def arr(item, mx=64): return {"type": "array", "minItems": 1, "maxItems": mx, "items": item}

DEFS = {
    "Ref": {"type": "object", "required": ["kind", "ns", "id"], "properties": {
        "kind": {"type": "string", "pattern": "^[a-z][a-z0-9_]*$"}, "ns": T, "id": T, "name": T}},
    "Span": {"type": "object", "required": ["span"], "properties": {
        "span": {"type": "array", "minItems": 2, "maxItems": 2, "items": {"type": "integer", "minimum": 0}}}},
    "Node": {"anyOf": [{"$ref": "#/$defs/Ref"}, {"$ref": "#/$defs/Span"}]},
}
COMMON = {"v": {"type": "integer", "minimum": 1}, "lang": T, "ext": {"type": "object"}}

def schema(name, props, required=(), any_of=None):
    s = {"$schema": "https://json-schema.org/draft/2020-12/schema", "title": f"org.atme.{name}/1", "type": "object",
         "properties": {**props, **COMMON}, "$defs": DEFS}
    if required: s["required"] = list(required)
    if any_of: s["anyOf"] = [{"required": [f]} for f in any_of]
    return s

FACT = {"type": "object", "required": ["name", "value"], "not": {"required": ["unit", "currency"]}, "properties": {
    "name": {"type": "string", "pattern": "^[a-z][a-z0-9_]*$"}, "value": {"type": ["string", "integer", "boolean", "null"]},
    "unit": T, "currency": {"type": "string", "pattern": "^[A-Z]{3}$"}, "subject": ref("Ref"),
    "confidence": {"type": "integer", "minimum": 0, "maximum": 100}}}

CLIENT = {"kind": "customer", "ns": "crm", "id": "C-1042"}
TYPES = [
    (0x0001, "context", "Context of the message: topic, role of the author, subject area.",
     schema("context", {"topic": T, "role": T, "domain": T, "summary": T}, any_of=["topic", "role", "domain", "summary"]),
     {"topic": "Contract renewal", "domain": "sales", "role": "account_manager"}),
    (0x0002, "entity_reference", "References to external objects: customer, product, document, person.",
     schema("entity_reference", {"entities": arr(ref("Ref"))}, ["entities"]),
     {"entities": [{**CLIENT, "name": "Acme Ltd"}]}),
    (0x0003, "structured_facts", "Facts and attributes as name and value pairs.",
     schema("structured_facts", {"facts": arr(FACT)}, ["facts"]),
     {"facts": [{"name": "budget", "value": "1250.00", "currency": "EUR"}, {"name": "weight", "value": 12, "unit": "kg"}]}),
    (0x0004, "classification", "Category, labels, priority, document class.",
     schema("classification", {"category": T, "labels": arr(T), "priority": enum("low", "normal", "high", "urgent"),
                               "doc_class": T, "scheme": T}, any_of=["category", "labels", "priority", "doc_class"]),
     {"category": "sales", "priority": "high", "labels": ["vip", "renewal"]}),
    (0x0005, "constraints", "Limits on interpretation and preferences. Not commands.",
     schema("constraints", {"rules": arr({"type": "object", "required": ["kind", "value"], "properties": {
         "kind": enum("language", "audience", "tone", "length", "scope", "confidentiality", "other"), "value": T}})}, ["rules"]),
     {"rules": [{"kind": "language", "value": "en"}, {"kind": "tone", "value": "formal"}]}),
    (0x0006, "provenance", "Origin of the data: source, system, author, time.",
     schema("provenance", {"source": enum("user", "system", "import", "ai", "third_party"), "system": T,
                           "author": ref("Ref"), "obtained_at": DT, "uri": T}, ["source"]),
     {"source": "import", "system": "crm", "obtained_at": "2026-12-29T13:00:00+01:00"}),
    (0x0007, "relations", "Relations between objects and fragments of the text.",
     schema("relations", {"relations": arr({"type": "object", "required": ["from", "rel", "to"], "properties": {
         "from": ref("Node"), "rel": {"type": "string", "pattern": "^[a-z][a-z0-9_]*$"}, "to": ref("Node")}})}, ["relations"]),
     {"relations": [{"from": {"span": [17, 8]}, "rel": "mentions", "to": CLIENT}]}),
    (0x0008, "task_context", "Description of a task for further processing. Does not start any action.",
     schema("task_context", {"goal": T, "expected": T, "deadline": WHEN, "inputs": arr(ref("Ref")),
                             "status": enum("open", "in_progress", "done", "cancelled")}, ["goal"]),
     {"goal": "Prepare a proposal", "deadline": "2026-12-30", "status": "open"}),
    (0x0009, "event", "Event: meeting, call, deadline, reminder, travel.",
     schema("event", {"kind": enum("meeting", "call", "deadline", "reminder", "travel", "other"), "start": WHEN, "end": WHEN,
                      "tz": T, "title": T, "place": T, "participants": arr(ref("Ref")),
                      "status": enum("confirmed", "tentative", "cancelled")}, ["kind", "start"]),
     {"kind": "meeting", "start": "2026-12-30T15:00:00+01:00", "tz": "Europe/Bratislava", "participants": [CLIENT]}),
    (0x000A, "bundle", "Several records of different types in one block with a shared anchor.",
     schema("bundle", {"items": arr({"type": "object", "required": ["type", "data"], "properties": {
         "type": {"type": "integer", "minimum": 1, "maximum": 65535, "not": {"const": 10}}, "data": {"type": "object"}}}, 16)}, ["items"]),
     {"items": [{"type": 9, "data": {"kind": "meeting", "start": "2026-12-30T15:00:00+01:00", "tz": "Europe/Bratislava",
                                     "participants": [CLIENT]}},
                {"type": 4, "data": {"priority": "normal"}}, {"type": 6, "data": {"source": "user"}}]}),
    (0x000B, "text", "Plain text without fields. The payload is the text itself in UTF-8.",
     {"$schema": "https://json-schema.org/draft/2020-12/schema", "title": "org.atme.text/1", **T}, "Call back on Monday."),
]
RANGES = [
    ("0x0000", "Not assigned"), ("0x0001–0x000B", "Base registry of ATME-1.0"),
    ("0x000C–0x00FF", "Reserved for the base registry"), ("0x0100–0x7FFF", "Registered extensions"),
    ("0x8000–0xFEFF", "Private types (vendor-specific)"), ("0xFF00–0xFFFF", "Experiments and tests; not for production data"),
]

def registry():
    return {"registry": "ATME metadata_type", "spec": "ATME-1.0", "date": "2026-12-30",
            "ranges": [{"range": r.replace("–", "-"), "use": u} for r, u in RANGES],
            "types": [{"code": f"0x{c:04X}", "value": c, "name": n, "status": "permanent", "schema_id": f"org.atme.{n}/1",
                       "description": d, "payload_format": 0 if isinstance(e, str) else 1, "schema": s, "example": e} for c, n, d, s, e in TYPES]}

if __name__ == "__main__":
    path = Path(__file__).resolve().parent.parent / "docs" / "atme1-registry.json"
    if "--write" in sys.argv: path.write_text(json.dumps(registry(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    same = json.loads(path.read_text(encoding="utf-8")) == registry()
    print(len(TYPES), "types;", "same as" if same else "DIFFERENT from", path.name)
    sys.exit(not same)
