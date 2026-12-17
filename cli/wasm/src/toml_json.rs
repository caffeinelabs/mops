use serde_json::{Map, Number, Value as Json};
use toml_edit::{Array, ArrayOfTables, DocumentMut, InlineTable, Item, Table, Value};

/// The values of a TOML document as JSON. Datetimes become strings.
pub fn to_json(text: &str) -> Result<Json, String> {
    let doc: DocumentMut = text.parse().map_err(|e| format!("{e}"))?;
    table_to_json(doc.as_table())
}

/// A TOML table holding the values of a JSON object, laid out as `smol-toml`
/// did: objects become `[tables]`, arrays of objects `[[arrays of tables]]`.
/// `null` values are left out.
pub fn from_json(object: &Map<String, Json>) -> Table {
    let mut table = Table::new();
    for (key, value) in object {
        match value {
            Json::Null => {}
            Json::Object(object) => {
                table.insert(key, Item::Table(from_json(object)));
            }
            Json::Array(items) if !items.is_empty() && items.iter().all(Json::is_object) => {
                let mut array = ArrayOfTables::new();
                for item in items.iter().filter_map(Json::as_object) {
                    array.push(from_json(item));
                }
                table.insert(key, Item::ArrayOfTables(array));
            }
            value => {
                table.insert(key, Item::Value(json_to_value(value)));
            }
        }
    }
    // `[a.b]` without an empty `[a]` above it, but keep an empty `[a]`
    table.set_implicit(!table.is_empty() && table.iter().all(|(_, item)| !item.is_value()));
    table
}

fn table_to_json(table: &Table) -> Result<Json, String> {
    let mut object = Map::new();
    for (key, item) in table {
        let value = match item {
            Item::None => continue,
            Item::Value(value) => value_to_json(value)?,
            Item::Table(table) => table_to_json(table)?,
            Item::ArrayOfTables(array) => {
                Json::Array(array.iter().map(table_to_json).collect::<Result<_, _>>()?)
            }
        };
        object.insert(key.to_string(), value);
    }
    Ok(Json::Object(object))
}

/// JavaScript numbers hold integers exactly only up to 2^53 - 1.
const MAX_SAFE_INTEGER: i64 = (1 << 53) - 1;

fn value_to_json(value: &Value) -> Result<Json, String> {
    Ok(match value {
        Value::String(s) => Json::String(s.value().clone()),
        Value::Integer(i) if i.value().abs() > MAX_SAFE_INTEGER => {
            return Err(format!(
                "integer {} cannot be represented losslessly",
                i.value()
            ))
        }
        Value::Integer(i) => Json::Number((*i.value()).into()),
        Value::Float(f) => Number::from_f64(*f.value()).map_or(Json::Null, Json::Number),
        Value::Boolean(b) => Json::Bool(*b.value()),
        Value::Datetime(d) => Json::String(d.value().to_string()),
        Value::Array(array) => {
            Json::Array(array.iter().map(value_to_json).collect::<Result<_, _>>()?)
        }
        Value::InlineTable(table) => Json::Object(
            table
                .iter()
                .map(|(key, value)| Ok((key.to_string(), value_to_json(value)?)))
                .collect::<Result<_, String>>()?,
        ),
    })
}

fn json_to_value(json: &Json) -> Value {
    match json {
        Json::String(s) => s.as_str().into(),
        Json::Bool(b) => (*b).into(),
        Json::Number(n) => match n.as_i64() {
            Some(i) => i.into(),
            None => n.as_f64().unwrap_or(f64::NAN).into(),
        },
        Json::Array(items) => {
            let array: Array = items
                .iter()
                .filter(|item| !item.is_null())
                .map(json_to_value)
                .collect();
            Value::Array(array)
        }
        Json::Object(object) => {
            let mut table = InlineTable::new();
            for (key, value) in object {
                if !value.is_null() {
                    table.insert(key, json_to_value(value));
                }
            }
            Value::InlineTable(table)
        }
        Json::Null => unreachable!("nulls are filtered out by the callers"),
    }
}
