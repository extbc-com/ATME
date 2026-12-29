// Generated from docs/atme1-registry.json by scripts/build-registry.ts. Do not edit.
import type { MetadataType } from './registry.ts';

export const metadataTypes: readonly MetadataType[] = [
 {
  "code": "0x0001",
  "value": 1,
  "name": "context",
  "status": "permanent",
  "schema_id": "org.atme.context/1",
  "description": "Context of the message: topic, role of the author, subject area.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.context/1",
   "type": "object",
   "properties": {
    "topic": {
     "type": "string",
     "minLength": 1
    },
    "role": {
     "type": "string",
     "minLength": 1
    },
    "domain": {
     "type": "string",
     "minLength": 1
    },
    "summary": {
     "type": "string",
     "minLength": 1
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "anyOf": [
    {
     "required": [
      "topic"
     ]
    },
    {
     "required": [
      "role"
     ]
    },
    {
     "required": [
      "domain"
     ]
    },
    {
     "required": [
      "summary"
     ]
    }
   ]
  },
  "example": {
   "topic": "Contract renewal",
   "domain": "sales",
   "role": "account_manager"
  }
 },
 {
  "code": "0x0002",
  "value": 2,
  "name": "entity_reference",
  "status": "permanent",
  "schema_id": "org.atme.entity_reference/1",
  "description": "References to external objects: customer, product, document, person.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.entity_reference/1",
   "type": "object",
   "properties": {
    "entities": {
     "type": "array",
     "minItems": 1,
     "maxItems": 64,
     "items": {
      "$ref": "#/$defs/Ref"
     }
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "entities"
   ]
  },
  "example": {
   "entities": [
    {
     "kind": "customer",
     "ns": "crm",
     "id": "C-1042",
     "name": "Acme Ltd"
    }
   ]
  }
 },
 {
  "code": "0x0003",
  "value": 3,
  "name": "structured_facts",
  "status": "permanent",
  "schema_id": "org.atme.structured_facts/1",
  "description": "Facts and attributes as name and value pairs.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.structured_facts/1",
   "type": "object",
   "properties": {
    "facts": {
     "type": "array",
     "minItems": 1,
     "maxItems": 64,
     "items": {
      "type": "object",
      "required": [
       "name",
       "value"
      ],
      "not": {
       "required": [
        "unit",
        "currency"
       ]
      },
      "properties": {
       "name": {
        "type": "string",
        "pattern": "^[a-z][a-z0-9_]*$"
       },
       "value": {
        "type": [
         "string",
         "integer",
         "boolean",
         "null"
        ]
       },
       "unit": {
        "type": "string",
        "minLength": 1
       },
       "currency": {
        "type": "string",
        "pattern": "^[A-Z]{3}$"
       },
       "subject": {
        "$ref": "#/$defs/Ref"
       },
       "confidence": {
        "type": "integer",
        "minimum": 0,
        "maximum": 100
       }
      }
     }
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "facts"
   ]
  },
  "example": {
   "facts": [
    {
     "name": "budget",
     "value": "1250.00",
     "currency": "EUR"
    },
    {
     "name": "weight",
     "value": 12,
     "unit": "kg"
    }
   ]
  }
 },
 {
  "code": "0x0004",
  "value": 4,
  "name": "classification",
  "status": "permanent",
  "schema_id": "org.atme.classification/1",
  "description": "Category, labels, priority, document class.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.classification/1",
   "type": "object",
   "properties": {
    "category": {
     "type": "string",
     "minLength": 1
    },
    "labels": {
     "type": "array",
     "minItems": 1,
     "maxItems": 64,
     "items": {
      "type": "string",
      "minLength": 1
     }
    },
    "priority": {
     "type": "string",
     "enum": [
      "low",
      "normal",
      "high",
      "urgent"
     ]
    },
    "doc_class": {
     "type": "string",
     "minLength": 1
    },
    "scheme": {
     "type": "string",
     "minLength": 1
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "anyOf": [
    {
     "required": [
      "category"
     ]
    },
    {
     "required": [
      "labels"
     ]
    },
    {
     "required": [
      "priority"
     ]
    },
    {
     "required": [
      "doc_class"
     ]
    }
   ]
  },
  "example": {
   "category": "sales",
   "priority": "high",
   "labels": [
    "vip",
    "renewal"
   ]
  }
 },
 {
  "code": "0x0005",
  "value": 5,
  "name": "constraints",
  "status": "permanent",
  "schema_id": "org.atme.constraints/1",
  "description": "Limits on interpretation and preferences. Not commands.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.constraints/1",
   "type": "object",
   "properties": {
    "rules": {
     "type": "array",
     "minItems": 1,
     "maxItems": 64,
     "items": {
      "type": "object",
      "required": [
       "kind",
       "value"
      ],
      "properties": {
       "kind": {
        "type": "string",
        "enum": [
         "language",
         "audience",
         "tone",
         "length",
         "scope",
         "confidentiality",
         "other"
        ]
       },
       "value": {
        "type": "string",
        "minLength": 1
       }
      }
     }
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "rules"
   ]
  },
  "example": {
   "rules": [
    {
     "kind": "language",
     "value": "en"
    },
    {
     "kind": "tone",
     "value": "formal"
    }
   ]
  }
 },
 {
  "code": "0x0006",
  "value": 6,
  "name": "provenance",
  "status": "permanent",
  "schema_id": "org.atme.provenance/1",
  "description": "Origin of the data: source, system, author, time.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.provenance/1",
   "type": "object",
   "properties": {
    "source": {
     "type": "string",
     "enum": [
      "user",
      "system",
      "import",
      "ai",
      "third_party"
     ]
    },
    "system": {
     "type": "string",
     "minLength": 1
    },
    "author": {
     "$ref": "#/$defs/Ref"
    },
    "obtained_at": {
     "type": "string",
     "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "uri": {
     "type": "string",
     "minLength": 1
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "source"
   ]
  },
  "example": {
   "source": "import",
   "system": "crm",
   "obtained_at": "2026-12-29T13:00:00+01:00"
  }
 },
 {
  "code": "0x0007",
  "value": 7,
  "name": "relations",
  "status": "permanent",
  "schema_id": "org.atme.relations/1",
  "description": "Relations between objects and fragments of the text.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.relations/1",
   "type": "object",
   "properties": {
    "relations": {
     "type": "array",
     "minItems": 1,
     "maxItems": 64,
     "items": {
      "type": "object",
      "required": [
       "from",
       "rel",
       "to"
      ],
      "properties": {
       "from": {
        "$ref": "#/$defs/Node"
       },
       "rel": {
        "type": "string",
        "pattern": "^[a-z][a-z0-9_]*$"
       },
       "to": {
        "$ref": "#/$defs/Node"
       }
      }
     }
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "relations"
   ]
  },
  "example": {
   "relations": [
    {
     "from": {
      "span": [
       17,
       8
      ]
     },
     "rel": "mentions",
     "to": {
      "kind": "customer",
      "ns": "crm",
      "id": "C-1042"
     }
    }
   ]
  }
 },
 {
  "code": "0x0008",
  "value": 8,
  "name": "task_context",
  "status": "permanent",
  "schema_id": "org.atme.task_context/1",
  "description": "Description of a task for further processing. Does not start any action.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.task_context/1",
   "type": "object",
   "properties": {
    "goal": {
     "type": "string",
     "minLength": 1
    },
    "expected": {
     "type": "string",
     "minLength": 1
    },
    "deadline": {
     "anyOf": [
      {
       "type": "string",
       "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
      },
      {
       "type": "string",
       "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
      }
     ]
    },
    "inputs": {
     "type": "array",
     "minItems": 1,
     "maxItems": 64,
     "items": {
      "$ref": "#/$defs/Ref"
     }
    },
    "status": {
     "type": "string",
     "enum": [
      "open",
      "in_progress",
      "done",
      "cancelled"
     ]
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "goal"
   ]
  },
  "example": {
   "goal": "Prepare a proposal",
   "deadline": "2026-12-30",
   "status": "open"
  }
 },
 {
  "code": "0x0009",
  "value": 9,
  "name": "event",
  "status": "permanent",
  "schema_id": "org.atme.event/1",
  "description": "Event: meeting, call, deadline, reminder, travel.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.event/1",
   "type": "object",
   "properties": {
    "kind": {
     "type": "string",
     "enum": [
      "meeting",
      "call",
      "deadline",
      "reminder",
      "travel",
      "other"
     ]
    },
    "start": {
     "anyOf": [
      {
       "type": "string",
       "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
      },
      {
       "type": "string",
       "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
      }
     ]
    },
    "end": {
     "anyOf": [
      {
       "type": "string",
       "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
      },
      {
       "type": "string",
       "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
      }
     ]
    },
    "tz": {
     "type": "string",
     "minLength": 1
    },
    "title": {
     "type": "string",
     "minLength": 1
    },
    "place": {
     "type": "string",
     "minLength": 1
    },
    "participants": {
     "type": "array",
     "minItems": 1,
     "maxItems": 64,
     "items": {
      "$ref": "#/$defs/Ref"
     }
    },
    "status": {
     "type": "string",
     "enum": [
      "confirmed",
      "tentative",
      "cancelled"
     ]
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "kind",
    "start"
   ]
  },
  "example": {
   "kind": "meeting",
   "start": "2026-12-30T15:00:00+01:00",
   "tz": "Europe/Bratislava",
   "participants": [
    {
     "kind": "customer",
     "ns": "crm",
     "id": "C-1042"
    }
   ]
  }
 },
 {
  "code": "0x000A",
  "value": 10,
  "name": "bundle",
  "status": "permanent",
  "schema_id": "org.atme.bundle/1",
  "description": "Several records of different types in one block with a shared anchor.",
  "schema": {
   "$schema": "https://json-schema.org/draft/2020-12/schema",
   "title": "org.atme.bundle/1",
   "type": "object",
   "properties": {
    "items": {
     "type": "array",
     "minItems": 1,
     "maxItems": 16,
     "items": {
      "type": "object",
      "required": [
       "type",
       "data"
      ],
      "properties": {
       "type": {
        "type": "integer",
        "minimum": 1,
        "maximum": 65535,
        "not": {
         "const": 10
        }
       },
       "data": {
        "type": "object"
       }
      }
     }
    },
    "v": {
     "type": "integer",
     "minimum": 1
    },
    "lang": {
     "type": "string",
     "minLength": 1
    },
    "anchor_hash": {
     "type": "string",
     "pattern": "^[0-9a-f]{16}$"
    },
    "ext": {
     "type": "object"
    }
   },
   "$defs": {
    "Ref": {
     "type": "object",
     "required": [
      "kind",
      "ns",
      "id"
     ],
     "properties": {
      "kind": {
       "type": "string",
       "pattern": "^[a-z][a-z0-9_]*$"
      },
      "ns": {
       "type": "string",
       "minLength": 1
      },
      "id": {
       "type": "string",
       "minLength": 1
      },
      "name": {
       "type": "string",
       "minLength": 1
      }
     }
    },
    "Span": {
     "type": "object",
     "required": [
      "span"
     ],
     "properties": {
      "span": {
       "type": "array",
       "minItems": 2,
       "maxItems": 2,
       "items": {
        "type": "integer",
        "minimum": 0
       }
      }
     }
    },
    "Node": {
     "anyOf": [
      {
       "$ref": "#/$defs/Ref"
      },
      {
       "$ref": "#/$defs/Span"
      }
     ]
    }
   },
   "required": [
    "items"
   ]
  },
  "example": {
   "items": [
    {
     "type": 9,
     "data": {
      "kind": "meeting",
      "start": "2026-12-30T15:00:00+01:00",
      "tz": "Europe/Bratislava",
      "participants": [
       {
        "kind": "customer",
        "ns": "crm",
        "id": "C-1042"
       }
      ]
     }
    },
    {
     "type": 4,
     "data": {
      "priority": "normal"
     }
    },
    {
     "type": 6,
     "data": {
      "source": "user"
     }
    }
   ]
  }
 }
];
