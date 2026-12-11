use toml_edit::{Array, ArrayOfTables, DocumentMut, InlineTable, Item, Table, Value};

/// Rewrites `original` so that it holds the values of `updated`, keeping the
/// comments, whitespace and formatting of every key whose value is unchanged.
/// Changed values keep their surrounding comments; new keys are appended.
pub fn patch(original: &str, updated: &str) -> Result<String, String> {
    let mut doc: DocumentMut = original.parse().map_err(|e| format!("{e}"))?;
    let new: DocumentMut = updated.parse().map_err(|e| format!("{e}"))?;
    patch_table(doc.as_table_mut(), new.as_table());
    let mut text = doc.to_string();
    if !original.ends_with('\n') && text.ends_with('\n') {
        text.pop();
    }
    if original.contains("\r\n") {
        text = text.replace("\r\n", "\n").replace('\n', "\r\n");
    }
    Ok(text)
}

fn patch_table(old: &mut Table, new: &Table) {
    old.retain(|key, _| new.contains_key(key));
    for (key, new_item) in new.iter() {
        match old.get_mut(key) {
            Some(old_item) => {
                let had_header = has_header(old_item);
                patch_item(old_item, new_item);
                // `key = value` spacing would otherwise end up inside `[table.key ]`
                if has_header(old_item) != had_header {
                    if let Some(mut key) = old.key_mut(key) {
                        key.leaf_decor_mut().clear();
                    }
                }
            }
            None => {
                old.insert(key, fresh_item(new_item));
            }
        }
    }
}

fn has_header(item: &Item) -> bool {
    item.is_table() || item.is_array_of_tables()
}

fn patch_inline_table(old: &mut InlineTable, new: &InlineTable) {
    old.retain(|key, _| new.contains_key(key));
    for (key, new_value) in new.iter() {
        match old.get_mut(key) {
            Some(old_value) => patch_value(old_value, new_value),
            None => {
                old.insert(key, fresh_value(new_value));
            }
        }
    }
}

fn patch_item(old: &mut Item, new: &Item) {
    match (&mut *old, new) {
        (Item::Table(old), Item::Table(new)) => patch_table(old, new),
        (Item::Value(Value::InlineTable(old)), Item::Table(new)) => {
            patch_inline_table(old, &new.clone().into_inline_table())
        }
        (Item::Value(old), Item::Value(new)) => patch_value(old, new),
        (Item::ArrayOfTables(old), Item::ArrayOfTables(new)) if old.len() == new.len() => {
            for (old, new) in old.iter_mut().zip(new.iter()) {
                patch_table(old, new);
            }
        }
        (Item::ArrayOfTables(_), Item::Value(Value::Array(new)))
            if new.iter().all(Value::is_inline_table) =>
        {
            let tables = new.iter().filter_map(Value::as_inline_table);
            let mut array = ArrayOfTables::new();
            for table in tables {
                array.push(table.clone().into_table());
            }
            patch_item(old, &Item::ArrayOfTables(array));
        }
        (Item::Value(Value::Array(old)), Item::ArrayOfTables(new)) => {
            let mut array = Array::new();
            for table in new.iter() {
                array.push(table.clone().into_inline_table());
            }
            patch_array(old, &array);
        }
        _ => *old = fresh_item(new),
    }
}

fn patch_array(old: &mut Array, new: &Array) {
    if old.len() == new.len() {
        for (old, new) in old.iter_mut().zip(new.iter()) {
            patch_value(old, new);
        }
    } else {
        let decor = old.decor().clone();
        *old = new.iter().map(fresh_value).collect();
        *old.decor_mut() = decor;
    }
}

fn patch_value(old: &mut Value, new: &Value) {
    if let (Value::InlineTable(old), Value::InlineTable(new)) = (&mut *old, new) {
        patch_inline_table(old, new);
    } else if let (Value::Array(old), Value::Array(new)) = (&mut *old, new) {
        patch_array(old, new);
    } else if !values_equal(old, new) {
        let decor = old.decor().clone();
        *old = fresh_value(new);
        *old.decor_mut() = decor;
    }
}

fn values_equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::String(a), Value::String(b)) => a.value() == b.value(),
        (Value::Integer(a), Value::Integer(b)) => a.value() == b.value(),
        (Value::Float(a), Value::Float(b)) => a.value() == b.value(),
        // Values come back from JavaScript numbers, which lose the int/float split.
        (Value::Integer(a), Value::Float(b)) | (Value::Float(b), Value::Integer(a)) => {
            *a.value() as f64 == *b.value()
        }
        (Value::Boolean(a), Value::Boolean(b)) => a.value() == b.value(),
        (Value::Datetime(a), Value::Datetime(b)) => a.value() == b.value(),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b.iter()).all(|(a, b)| values_equal(a, b))
        }
        (Value::InlineTable(a), Value::InlineTable(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, a)| b.get(key).is_some_and(|b| values_equal(a, b)))
        }
        _ => false,
    }
}

/// A copy of `item` from the updated document, without its document position,
/// so that new tables are placed after their siblings.
fn fresh_item(item: &Item) -> Item {
    match item {
        Item::Table(table) => Item::Table(fresh_table(table)),
        Item::ArrayOfTables(array) => {
            let mut fresh = ArrayOfTables::new();
            for table in array.iter() {
                fresh.push(fresh_table(table));
            }
            Item::ArrayOfTables(fresh)
        }
        Item::Value(value) => Item::Value(fresh_value(value)),
        Item::None => Item::None,
    }
}

fn fresh_table(table: &Table) -> Table {
    let mut fresh = Table::new();
    fresh.set_implicit(table.is_implicit());
    fresh.set_dotted(table.is_dotted());
    for (key, item) in table.iter() {
        fresh.insert(key, fresh_item(item));
    }
    fresh
}

fn fresh_value(value: &Value) -> Value {
    match value {
        Value::Array(array) => {
            let mut fresh: Array = array.iter().map(fresh_value).collect();
            fresh.set_trailing_comma(false);
            Value::Array(fresh)
        }
        Value::InlineTable(table) => {
            let mut fresh = InlineTable::new();
            for (key, value) in table.iter() {
                fresh.insert(key, fresh_value(value));
            }
            Value::InlineTable(fresh)
        }
        other => {
            let mut fresh = other.clone();
            fresh.decor_mut().clear();
            fresh
        }
    }
}
